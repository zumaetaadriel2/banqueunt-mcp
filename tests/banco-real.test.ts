// Valida el banco real de examen-pwa. Solo corre en local: BANQUEUNT_DATA=C:\...\examen-pwa\data npm test
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CarpetaLocal } from '../src/datos/fuentes-node.js';
import type { IndiceBancos } from '../src/datos/esquema.js';
import { normalizarExplicacion } from '../src/datos/normalizar.js';

const carpeta = process.env.BANQUEUNT_DATA;

describe.skipIf(!carpeta)('banco real (BANQUEUNT_DATA)', () => {
  it('todas las preguntas de todos los cursos cumplen el esquema y calzan con index.json', async () => {
    const { categorias } = JSON.parse(
      await readFile(path.join(carpeta!, 'index.json'), 'utf8'),
    ) as IndiceBancos;
    const avisos: string[] = [];
    const fuente = new CarpetaLocal(carpeta!, Object.keys(categorias), (m) => avisos.push(m));
    for (const curso of await fuente.cursos()) {
      const preguntas = await fuente.preguntas(curso);
      expect(preguntas.length, curso).toBe(categorias[curso]!.preguntas);
      expect(new Set(preguntas.map((q) => q.id)).size, curso).toBe(preguntas.length);
      for (const q of preguntas) expect(normalizarExplicacion(q).correcta).not.toBe('');
    }
    expect(avisos).toEqual([]);
  }, 30_000);
});
