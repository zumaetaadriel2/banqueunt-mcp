import type { Pregunta, PreguntaBanco } from './esquema.js';

// Misma firma que questionSignature() de examen-pwa/app.js: enunciado y opciones normalizados
// (sin tildes ni signos, opciones sin su letra y ordenadas). Así una pregunta publicada en
// varios exámenes cuenta una sola vez.
const norm = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const sinLetra = (opcion: string) => opcion.replace(/^[A-E]\.\s*/, '');

export function firmaPregunta(q: Pick<Pregunta, 'pregunta' | 'opciones'>): string {
  return `${norm(q.pregunta)}|${q.opciones
    .map((o) => norm(sinLetra(o)))
    .sort()
    .join('|')}`;
}

/** Resumen corto y rápido de una firma (cyrb53): el catálogo lo trae calculado para no repetirlo en cada petición */
export function resumenFirma(firma: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < firma.length; i++) {
    const c = firma.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** ¿La pregunta (o la misma en otro examen) está entre las firmas que el alumno ya vio? */
export function detectorDeVistas(firmas: Set<string>): (q: PreguntaBanco) => boolean {
  if (firmas.size === 0) return () => false;
  const resumenes = new Set([...firmas].map(resumenFirma));
  return (q) => resumenes.has(q.h ?? resumenFirma(firmaPregunta(q)));
}

/** Deja la primera aparición de cada pregunta repetida, en el orden original. */
export function deduplicar<T extends Pick<PreguntaBanco, 'pregunta' | 'opciones' | 'repetida'>>(
  preguntas: T[],
): T[] {
  if (preguntas[0]?.repetida !== undefined) return preguntas.filter((q) => !q.repetida);
  const vistas = new Set<string>();
  return preguntas.filter((q) => {
    const firma = firmaPregunta(q);
    if (vistas.has(firma)) return false;
    vistas.add(firma);
    return true;
  });
}
