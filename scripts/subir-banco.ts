// Prepara el banco real (la carpeta data/ de examen-pwa) y lo sube al bucket privado de R2 del Worker:
//   npm run subir-banco                       al R2 local de `wrangler dev` (para probar)
//   npm run subir-banco -- --simular          valida todo y muestra el plan, sin subir
//   npm run subir-banco -- --remoto           al bucket de producción (requiere `npx wrangler login`)
//   npm run subir-banco -- --remoto --borrar-formato-anterior   quita los archivos de la v0.2
// Lee BANQUEUNT_DATA. Los cursos son los de BANQUEUNT_CURSOS en wrangler.jsonc («*» = todos los de index.json), y scripts/excluidos.json
// dice qué archivos no se suben. Valida cada pregunta con el esquema del servidor y se detiene sin subir
// nada si alguna falla o si el índice está desfasado. El formato del bucket está en src/remoto/catalogo.ts.
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { IndiceBancos } from '../src/datos/esquema.js';
import { CarpetaLocal } from '../src/datos/fuentes-node.js';
import { leerCursos, rutaEnData, TODOS_LOS_CURSOS } from '../src/datos/fuentes.js';
import {
  CLAVE_INDICE_V2,
  claveCatalogo,
  claveExplicaciones,
  IndiceCatalogo,
} from '../src/remoto/catalogo.js';
import { planDeSubida, prepararCurso, type CursoPreparado } from './preparar-banco.js';

/** Tiene que coincidir con r2_buckets[].bucket_name de wrangler.jsonc */
const BUCKET = 'banqueunt-mcp-bancos';

const remoto = process.argv.includes('--remoto');
const simular = process.argv.includes('--simular');
const destino = remoto ? '--remote' : '--local';

const wrangler = path.join(
  path.dirname(createRequire(import.meta.url).resolve('wrangler/package.json')),
  'bin',
  'wrangler.js',
);
function r2(accion: 'get' | 'put' | 'delete', clave: string, ...args: string[]) {
  const r = spawnSync(
    process.execPath,
    [wrangler, 'r2', 'object', accion, `${BUCKET}/${clave}`, ...args, destino],
    {
      encoding: 'utf8',
      env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
      maxBuffer: 256 * 1024 * 1024,
    },
  );
  return { ok: r.status === 0, salida: r.stdout, error: r.stderr };
}
/** El JSON del bucket, o null si la clave no existe; cualquier otro fallo detiene el script */
function leerJson(clave: string): unknown {
  const r = r2('get', clave, '--pipe');
  if (r.ok) return JSON.parse(r.salida);
  if (/not found|does not exist|NoSuchKey|404/i.test(r.error)) return null;
  throw new Error(`No se pudo leer ${clave} del bucket:\n${r.error}`);
}
function borrar(clave: string) {
  const r = r2('delete', clave);
  console.log(r.ok ? `  - ${clave}` : `⚠ No se pudo borrar ${clave}: ${r.error}`);
}

const enBucket = leerJson(CLAVE_INDICE_V2);
const indiceRemoto = enBucket ? IndiceCatalogo.parse(enBucket) : null;
console.log(`Bucket ${BUCKET} (${remoto ? 'producción' : 'local de wrangler dev'})`);

if (process.argv.includes('--borrar-formato-anterior')) {
  if (!indiceRemoto)
    throw new Error('Todavía no hay banco en el formato nuevo: súbelo antes de borrar el anterior.');
  const viejo = leerJson('index.json');
  if (!viejo) {
    console.log('No quedan archivos del formato anterior.');
    process.exit(0);
  }
  const claves = Object.entries(IndiceBancos.parse(viejo).categorias).flatMap(([curso, e]) =>
    e.archivos.map((a) => rutaEnData(a, curso)),
  );
  console.log(`Borrar ${claves.length} archivos y index.json`);
  // El índice al final: si algo falla a medias, se puede volver a correr
  if (!simular) for (const clave of [...claves, 'index.json']) borrar(clave);
  process.exit(0);
}

const carpeta = process.env.BANQUEUNT_DATA?.trim();
if (!carpeta) throw new Error('Falta BANQUEUNT_DATA: la carpeta data/ de examen-pwa.');
const config = await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
const cursos = leerCursos(/"BANQUEUNT_CURSOS":\s*"([^"]+)"/.exec(config)?.[1]);
const excluidos = JSON.parse(await readFile(new URL('./excluidos.json', import.meta.url), 'utf8')) as {
  archivos: string[];
};

const errores: string[] = [];
const fuente = new CarpetaLocal(carpeta, cursos, (m) => errores.push(m));
const disponibles = await fuente.cursos();
errores.push(
  ...cursos
    .filter((c) => c !== TODOS_LOS_CURSOS && !disponibles.includes(c))
    .map((c) => `${c} no está en index.json.`),
);

const idsExcluidos = new Set<string>();
for (const archivo of excluidos.archivos) {
  const texto = await readFile(path.join(carpeta, archivo.replace(/^data\//, '')), 'utf8').catch(() => null);
  if (!texto) errores.push(`${archivo}, de scripts/excluidos.json, no existe: corrige la ruta.`);
  else for (const q of JSON.parse(texto) as { id: string }[]) idsExcluidos.add(q.id);
}

const preparados: CursoPreparado[] = [];
for (const curso of disponibles) {
  try {
    const todas = await fuente.preguntas(curso);
    const permitidas = todas.filter((q) => !idsExcluidos.has(q.id));
    const c = await prepararCurso(curso, permitidas);
    preparados.push(c);
    console.log(
      `${curso}: ${c.preguntas} preguntas (${c.unicas} distintas) · sin subir: ${c.conImagen} con imagen, ` +
        `${todas.length - permitidas.length} excluidas · catálogo ${(c.catalogo.length / 1e6).toFixed(1)} MB`,
    );
  } catch (e) {
    errores.push(`${curso}: ${(e as Error).message}`);
  }
}
if (errores.length > 0) {
  console.error(`\nNo se sube nada:\n- ${errores.join('\n- ')}`);
  process.exit(1);
}
const suma = (campo: 'preguntas' | 'unicas') => preparados.reduce((n, c) => n + c[campo], 0);
console.log(
  `Total: ${suma('preguntas')} preguntas (${suma('unicas')} distintas) en ${preparados.length} cursos`,
);

const plan = planDeSubida(preparados, indiceRemoto);
if (plan.sinCambios) {
  console.log('El bucket ya está al día.');
  process.exit(0);
}
console.log(`Subir: ${plan.subir.join(', ') || 'nada'} · borrar versiones retiradas: ${plan.borrar.length}`);
if (simular) process.exit(0);

// Primero los cursos (cada versión tiene su carpeta, no se pisa nada), luego el índice que los nombra y al
// final las versiones que retiró la subida anterior.
const temporal = await mkdtemp(path.join(tmpdir(), 'banqueunt-banco-'));
try {
  const subir = async (clave: string, texto: string, tipo: string) => {
    const archivo = path.join(temporal, 'archivo');
    await writeFile(archivo, texto);
    const r = r2('put', clave, '--file', archivo, '--content-type', tipo);
    if (!r.ok) throw new Error(`No se pudo subir ${clave}:\n${r.error}`);
    console.log(`  + ${clave}`);
  };
  for (const c of preparados.filter((p) => plan.subir.includes(p.curso))) {
    await subir(claveExplicaciones(c.curso, c.version), c.explicaciones, 'application/x-ndjson');
    await subir(claveCatalogo(c.curso, c.version), c.catalogo, 'application/json');
  }
  await subir(CLAVE_INDICE_V2, JSON.stringify(plan.indice), 'application/json');
} finally {
  await rm(temporal, { recursive: true, force: true });
}
for (const { curso, version } of plan.borrar) {
  borrar(claveCatalogo(curso, version));
  borrar(claveExplicaciones(curso, version));
}
console.log('Listo. El Worker lo verá en menos de 5 minutos.');
if (plan.indice.retirar.length > 0) {
  console.log(
    'Pasados esos 5 minutos, vuelve a correr el comando para borrar las versiones que se reemplazaron.',
  );
}
