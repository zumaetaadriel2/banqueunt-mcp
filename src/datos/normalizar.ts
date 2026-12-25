import { LETRAS, type Pregunta, type PreguntaBanco } from './esquema.js';

/** Explicación de una pregunta en un único formato, sea cual sea el del banco. */
export interface Explicacion {
  formato: 'antiguo' | 'ampliado';
  clave: string;
  idea?: string;
  correcta: string;
  /**
   * Por qué se descarta cada alternativa incorrecta (formato ampliado), con su letra original, datos
   * sueltos sobre ella (`ficha`) y en qué caso sí sería la respuesta (`seriaSi`)
   */
  alternativas: { letra: string; motivo: string; ficha?: Record<string, string>; seriaSi?: string }[];
  /** Párrafo de descarte tal cual (formato antiguo) */
  descarte?: string;
  recordar: string[];
  referencia?: string;
  otraPosible?: { letra: string; motivo: string };
  avisos: string[];
}

export const AVISO_CLAVE_NO_OFICIAL = 'Clave no oficial';
export const AVISO_GENERADO_IA = 'Explicación elaborada con IA';

export function letra(indice: number): string {
  return LETRAS[indice] ?? String(indice + 1);
}

export function avisosDe(q: PreguntaBanco): string[] {
  const avisos: string[] = [];
  if (q.claveOficial === false) avisos.push(AVISO_CLAVE_NO_OFICIAL);
  if (q.fundamentoGenerado === true) avisos.push(AVISO_GENERADO_IA);
  return avisos;
}

export function normalizarExplicacion(q: Pregunta): Explicacion {
  const fd = q.fundamentoDetallado;
  const base = { clave: letra(q.respuestaCorrecta), correcta: fd.correcta, avisos: avisosDe(q) };

  const recordar = (Array.isArray(fd.recordar) ? fd.recordar : [fd.recordar ?? ''])
    .map((r) => r.trim())
    .filter(Boolean);

  return {
    ...base,
    formato: fd.alternativas ? 'ampliado' : 'antiguo',
    idea: fd.idea || undefined,
    alternativas: (fd.alternativas ?? []).flatMap((a, i) => {
      const { no, ficha, si } = typeof a === 'string' ? { no: a, ficha: {}, si: undefined } : a;
      if (i === q.respuestaCorrecta || no.trim() === '') return [];
      return {
        letra: letra(i),
        motivo: no.trim(),
        ...(Object.keys(ficha).length > 0 ? { ficha } : {}),
        ...(si?.trim() ? { seriaSi: si.trim() } : {}),
      };
    }),
    descarte: fd.descarte || undefined,
    recordar,
    referencia: fd.referencia || undefined,
    otraPosible: fd.otraPosible
      ? { letra: letra(fd.otraPosible.opcion), motivo: fd.otraPosible.motivo }
      : undefined,
  };
}
