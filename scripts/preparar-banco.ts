import type { Pregunta } from '../src/datos/esquema.js';
import { firmaPregunta, resumenFirma } from '../src/datos/firma.js';
import { huellaDeTexto } from '../src/datos/fuentes.js';
import type { IndiceCatalogo } from '../src/remoto/catalogo.js';

// Lógica pura (sin red ni disco) de scripts/subir-banco.ts, para poder probarla.

export interface CursoPreparado {
  curso: string;
  version: string;
  preguntas: number;
  unicas: number;
  /** Preguntas con imagen: el asistente no puede mostrarla, así que no se suben */
  conImagen: number;
  catalogo: string;
  explicaciones: string;
}

/** Separa un curso (ya validado con el esquema) en catálogo ligero y explicaciones; ver src/remoto/catalogo.ts */
export async function prepararCurso(curso: string, todas: Pregunta[]): Promise<CursoPreparado> {
  const ids = new Set<string>();
  for (const q of todas) {
    if (ids.has(q.id)) throw new Error(`${curso}: el id ${q.id} está repetido.`);
    ids.add(q.id);
  }
  const preguntas = todas.filter((q) => !q.imagen);
  if (preguntas.length === 0) throw new Error(`${curso}: no queda ninguna pregunta para subir.`);

  const vistas = new Set<string>();
  const lineas: string[] = [];
  let offset = 0;
  const catalogo = preguntas.map(({ fundamentoDetallado, ...q }) => {
    const firma = firmaPregunta(q);
    const repetida = vistas.has(firma);
    vistas.add(firma);
    const linea = JSON.stringify(fundamentoDetallado);
    const length = Buffer.byteLength(linea);
    const exp: [number, number] = [offset, length];
    offset += length + 1; // el salto de línea
    lineas.push(linea);
    return { ...q, repetida, h: resumenFirma(firma), exp };
  });
  const textoCatalogo = JSON.stringify(catalogo);
  const explicaciones = lineas.join('\n') + '\n';
  return {
    curso,
    version: await huellaDeTexto(textoCatalogo + explicaciones),
    preguntas: preguntas.length,
    unicas: vistas.size,
    conImagen: todas.length - preguntas.length,
    catalogo: textoCatalogo,
    explicaciones,
  };
}

export interface PlanSubida {
  subir: string[];
  /** Versiones que se borran ahora: las que la subida anterior dejó marcadas */
  borrar: { curso: string; version: string }[];
  indice: IndiceCatalogo;
  sinCambios: boolean;
}

export function planDeSubida(
  cursos: Pick<CursoPreparado, 'curso' | 'version' | 'preguntas' | 'unicas'>[],
  remoto: IndiceCatalogo | null,
): PlanSubida {
  const nuevos: IndiceCatalogo['cursos'] = Object.fromEntries(
    cursos.map(({ curso, version, preguntas, unicas }) => [curso, { version, preguntas, unicas }]),
  );
  const enUso = (v: { curso: string; version: string }) => nuevos[v.curso]?.version === v.version;
  const subir = cursos.filter((c) => remoto?.cursos[c.curso]?.version !== c.version).map((c) => c.curso);
  const retirar = Object.entries(remoto?.cursos ?? {})
    .map(([curso, { version }]) => ({ curso, version }))
    .filter((v) => !enUso(v));
  const borrar = (remoto?.retirar ?? []).filter((v) => !enUso(v));
  return {
    subir,
    borrar,
    indice: { formato: 2, cursos: nuevos, retirar },
    sinCambios: remoto !== null && subir.length === 0 && retirar.length === 0 && borrar.length === 0,
  };
}
