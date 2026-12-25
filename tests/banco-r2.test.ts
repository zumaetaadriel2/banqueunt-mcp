import { describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { planDeSubida, prepararCurso } from '../scripts/preparar-banco.js';
import type { Pregunta } from '../src/datos/esquema.js';
import { huellaDeTexto, MuestraEmbebida } from '../src/datos/fuentes.js';
import { BancoR2, RECARGA_MS, SelectorBanco, type BucketBanco } from '../src/remoto/banco-r2.js';
import { Banco } from '../src/dominio/banco.js';
import { D1ProgresoRepo } from '../src/persistencia/d1.js';
import { BancoCatalogo, claveCatalogo, claveExplicaciones, CLAVE_INDICE_V2 } from '../src/remoto/catalogo.js';
import { crearServidor } from '../src/server.js';
import { d1EnMemoria } from './d1-falso.js';
import { pregunta } from './helpers.js';

/** Un bucket de R2 de mentira: claves → texto, con un etag que cambia en cada escritura */
function bucketFalso(objetos: Record<string, string> = {}) {
  const etags: Record<string, string> = {};
  let n = 0;
  const poner = (clave: string, texto: string) => {
    objetos[clave] = texto;
    etags[clave] = `etag-${++n}`;
  };
  for (const [k, v] of Object.entries(objetos)) poner(k, v);
  const lecturas: string[] = [];
  const bucket: BucketBanco = {
    async get(clave, opciones) {
      lecturas.push(clave);
      if (!(clave in objetos)) return null;
      // Como R2, el rango va en bytes
      const bytes = Buffer.from(objetos[clave]!);
      const { offset, length } = opciones?.range ?? { offset: 0, length: bytes.length };
      return { text: async () => bytes.subarray(offset, offset + length).toString() };
    },
    async head(clave) {
      return clave in objetos ? { etag: etags[clave]! } : null;
    },
  };
  return { bucket, poner, lecturas };
}

async function bancoSubido(huellaCorrecta = true): Promise<Record<string, string>> {
  const examen = JSON.stringify([pregunta({ id: 'R1' }), pregunta({ id: 'R2', pregunta: 'Otra' })]);
  const indice = {
    version: 1,
    categorias: {
      med2_unt: {
        preguntas: 2,
        archivos: ['data/med2_unt/examenes_2021.json'],
        versiones: {
          'data/med2_unt/examenes_2021.json': huellaCorrecta ? await huellaDeTexto(examen) : '000000000000',
        },
      },
    },
  };
  return { 'index.json': JSON.stringify(indice), 'med2_unt/examenes_2021.json': examen };
}

describe('BancoR2', () => {
  it('lee index.json y los archivos del curso desde el bucket', async () => {
    const { bucket } = bucketFalso(await bancoSubido());
    const fuente = new BancoR2(bucket, ['med2_unt']);
    expect(fuente.origen).toBe('r2');
    expect(await fuente.cursos()).toEqual(['med2_unt']);
    expect((await fuente.preguntas('med2_unt')).map((q) => q.id)).toEqual(['R1', 'R2']);
  });

  it('avisa si un archivo no coincide con su huella y falla si falta', async () => {
    const avisos: string[] = [];
    const objetos = await bancoSubido(false);
    expect(
      (
        await new BancoR2(bucketFalso(objetos).bucket, ['med2_unt'], (m) => avisos.push(m)).preguntas(
          'med2_unt',
        )
      ).length,
    ).toBe(2);
    expect(avisos).toHaveLength(1);

    delete objetos['med2_unt/examenes_2021.json'];
    await expect(
      new BancoR2(bucketFalso(objetos).bucket, ['med2_unt']).preguntas('med2_unt'),
    ).rejects.toThrow(/Falta med2_unt\/examenes_2021.json/);
  });
});

describe('SelectorBanco', () => {
  const muestra = () => new MuestraEmbebida([pregunta({ id: 'MUESTRA_1' })], ['med2_unt']);

  it('sin bucket o con el bucket vacío usa la muestra', async () => {
    expect((await new SelectorBanco(undefined, ['med2_unt'], muestra).banco()).origen).toBe('muestra');
    expect((await new SelectorBanco(bucketFalso().bucket, ['med2_unt'], muestra).banco()).origen).toBe(
      'muestra',
    );
  });

  it('usa R2 cuando hay banco subido y lo recarga solo si cambió index.json', async () => {
    let ahora = 1_000_000;
    const { bucket, poner } = bucketFalso();
    const selector = new SelectorBanco(bucket, ['med2_unt'], muestra, () => ahora);
    const primero = await selector.banco();
    expect(primero.origen).toBe('muestra');

    // Se sube el banco: hasta la próxima revisión sigue la muestra
    for (const [clave, texto] of Object.entries(await bancoSubido())) poner(clave, texto);
    expect(await selector.banco()).toBe(primero);
    ahora += RECARGA_MS;
    const r2 = await selector.banco();
    expect(r2.origen).toBe('r2');
    expect(await r2.unicas('med2_unt')).toHaveLength(2);

    // Sin cambios en el índice: el mismo Banco (con su caché)
    ahora += RECARGA_MS;
    expect(await selector.banco()).toBe(r2);

    // Índice nuevo: Banco nuevo
    poner('index.json', JSON.parse(JSON.stringify((await bancoSubido())['index.json'])));
    ahora += RECARGA_MS;
    expect(await selector.banco()).not.toBe(r2);
  });
});

/** Lo que subiría scripts/subir-banco.ts */
async function preparado(curso: string, preguntas: Pregunta[]): Promise<Record<string, string>> {
  const c = await prepararCurso(curso, preguntas);
  return {
    [CLAVE_INDICE_V2]: JSON.stringify(planDeSubida([c], null).indice),
    [claveCatalogo(curso, c.version)]: c.catalogo,
    [claveExplicaciones(curso, c.version)]: c.explicaciones,
  };
}

const desglosada: Pregunta['fundamentoDetallado'] = {
  idea: 'Idea ñandú',
  correcta: 'Porque sí, según la guía.',
  alternativas: [
    { no: 'Motivo A.', ficha: { Uso: 'otra cosa' }, si: 'preguntaran por otra cosa.' },
    { no: 'Motivo B.', ficha: {} },
    '',
    { no: 'Motivo D.', ficha: {} },
    { no: 'Motivo E.', ficha: {} },
  ],
  recordar: ['Trampa: dato'],
};
const lote = [
  pregunta({ id: 'P1', fundamentoDetallado: desglosada }),
  pregunta({ id: 'P1_BIS', fundamentoDetallado: desglosada }),
  pregunta({
    id: 'P2',
    pregunta: '¿Otra?',
    fundamentoDetallado: { ...desglosada, correcta: 'Tildes: á é í ó ú.' },
  }),
  pregunta({ id: 'IMG', pregunta: '¿Qué muestra la imagen?', imagen: 'imagenes/x.webp' }),
];

describe('banco preparado (v2)', () => {
  it('el catálogo no lleva explicaciones, imágenes ni repetidas sin marcar', async () => {
    const c = await prepararCurso('med2_unt', lote);
    expect(c).toMatchObject({ preguntas: 3, unicas: 2, conImagen: 1 });
    expect(c.catalogo).not.toContain('Motivo');
    expect(c.catalogo).not.toContain('fundamentoDetallado');
    await expect(prepararCurso('med2_unt', [lote[0]!, lote[0]!])).rejects.toThrow(/repetido/);
  });

  it('lee cada explicación por su rango, también con tildes', async () => {
    const { bucket, lecturas } = bucketFalso(await preparado('med2_unt', lote));
    const banco = new Banco(new BancoCatalogo(bucket, ['med2_unt', 'encib']));
    expect(await banco.cursos()).toEqual(['med2_unt']);
    expect((await banco.unicas('med2_unt')).map((q) => q.id)).toEqual(['P1', 'P2']);
    expect(lecturas.some((l) => l.endsWith('.ndjson'))).toBe(false);
    const p2 = await banco.explicar((await banco.buscarPorId('med2_unt', 'P2'))!);
    expect(p2.correcta).toBe('Tildes: á é í ó ú.');
    expect(p2.alternativas[0]).toEqual({
      letra: 'A',
      motivo: 'Motivo A.',
      ficha: { Uso: 'otra cosa' },
      seriaSi: 'preguntaran por otra cosa.',
    });
  });

  it('con «*», un curso nuevo aparece al subirlo, pero solo a quien lo tiene en su cuenta', async () => {
    const encib = lote.map((q) => ({ ...q, categoriaId: 'encib' }));
    const { bucket } = bucketFalso(await preparado('encib', encib));
    const banco = new Banco(new BancoCatalogo(bucket, ['*']));
    expect(await banco.cursos()).toEqual(['encib']);
    expect(await banco.restringido(['med2_unt']).cursos()).toEqual([]);
    await expect(banco.restringido(['med2_unt']).unicas('encib')).rejects.toThrow(/no está disponible/);
  });

  it('el selector prefiere el banco preparado al del formato anterior', async () => {
    const { bucket } = bucketFalso({ ...(await bancoSubido()), ...(await preparado('med2_unt', lote)) });
    const banco = await new SelectorBanco(bucket, ['med2_unt'], () => new MuestraEmbebida([], [])).banco();
    expect((await banco.unicas('med2_unt')).map((q) => q.id)).toEqual(['P1', 'P2']);
  });

  it('de punta a punta: nada se filtra antes de corregir, y no repite lo visto', async () => {
    const { bucket } = bucketFalso(await preparado('med2_unt', lote));
    let n = 0;
    const server = crearServidor(new BancoCatalogo(bucket, ['med2_unt']), new D1ProgresoRepo(d1EnMemoria()), {
      nuevoId: () => `s${++n}`,
    });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test', version: '0.0.0' });
    await Promise.all([server.connect(a), client.connect(b)]);
    const llamar = (name: string, args: Record<string, unknown> = {}) =>
      client.callTool({ name, arguments: args });

    const g = await llamar('generar_simulacro', { cantidad: 1 });
    const previo = JSON.stringify([g, await llamar('buscar_preguntas'), await llamar('estadisticas_banco')]);
    for (const x of ['respuestaCorrecta', 'fundamento', 'Motivo', 'ñandú', 'Insuficiencia', '"exp"', '"h"'])
      expect(previo).not.toContain(x);

    const c = await llamar('corregir_simulacro', { simulacro_id: 's1', respuestas: { 1: 'A' } });
    expect(c.isError).toBeFalsy();
    expect(JSON.stringify(c.content)).toContain(
      'Por qué no A: Motivo A. (Uso: otra cosa) Sería la respuesta si preguntaran por otra cosa.',
    );
    const otro = (await llamar('generar_simulacro', { cantidad: 1 })).structuredContent;
    expect(otro).toMatchObject({ nuevas: 1, repetidas: 0 });
  });

  it('si una explicación no se puede leer, la corrección se entrega igual', async () => {
    const objetos = await preparado('med2_unt', lote);
    for (const k of Object.keys(objetos)) if (k.endsWith('.ndjson')) delete objetos[k];
    const server = crearServidor(
      new BancoCatalogo(bucketFalso(objetos).bucket, ['med2_unt']),
      new D1ProgresoRepo(d1EnMemoria()),
      { nuevoId: () => 's1' },
    );
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test', version: '0.0.0' });
    await Promise.all([server.connect(a), client.connect(b)]);
    await client.callTool({ name: 'generar_simulacro', arguments: { cantidad: 1 } });
    const c = await client.callTool({
      name: 'corregir_simulacro',
      arguments: { simulacro_id: 's1', respuestas: { 1: 'A' } },
    });
    expect(c.isError).toBeFalsy();
    expect(JSON.stringify(c.content)).toContain('Sin explicación disponible');
  });
});

describe('Banco', () => {
  it('no entrega preguntas con imagen, ni de la caché de un curso ajeno', async () => {
    const banco = new Banco(new MuestraEmbebida(lote, ['med2_unt']));
    expect(await banco.buscarPorId('med2_unt', 'IMG')).toBeUndefined();
    await banco.unicas('med2_unt'); // ya en caché
    const ajeno = banco.restringido(['encib']);
    await expect(ajeno.unicas('med2_unt')).rejects.toThrow(/no está disponible/);
    await expect(ajeno.buscarPorId('med2_unt', 'P1')).rejects.toThrow(/no está disponible/);
  });
});

describe('planDeSubida', () => {
  const c = (curso: string, version: string) => ({ curso, version, preguntas: 2, unicas: 2 });

  it('sube solo los cursos que cambiaron y deja lo reemplazado para la próxima vez', () => {
    const primera = planDeSubida([c('a', '1'), c('b', '1')], null);
    expect(primera).toMatchObject({ subir: ['a', 'b'], borrar: [], sinCambios: false });

    const segunda = planDeSubida([c('a', '2')], primera.indice);
    expect(segunda.subir).toEqual(['a']);
    expect(segunda.borrar).toEqual([]);
    expect(segunda.indice.retirar).toEqual([
      { curso: 'a', version: '1' },
      { curso: 'b', version: '1' },
    ]);

    const tercera = planDeSubida([c('a', '2')], segunda.indice);
    expect(tercera).toMatchObject({ subir: [], sinCambios: false, borrar: segunda.indice.retirar });
    expect(planDeSubida([c('a', '2')], tercera.indice).sinCambios).toBe(true);
  });

  it('no borra una versión que volvió a usarse', () => {
    const indice = planDeSubida([c('a', '2')], planDeSubida([c('a', '1')], null).indice).indice;
    expect(planDeSubida([c('a', '1')], indice).borrar).toEqual([]);
  });
});
