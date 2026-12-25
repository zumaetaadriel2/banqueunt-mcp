import { z } from 'zod';

export const LETRAS = ['A', 'B', 'C', 'D', 'E'] as const;

// Por qué se descarta una alternativa: un texto o, en los bancos actuales, desglosado en el motivo, datos
// sueltos («Uso», «Riesgo»…) y en qué caso sí sería la respuesta. "" en la clave.
export const Descarte = z.union([
  z.string(),
  z.strictObject({
    no: z.string(),
    ficha: z.record(z.string(), z.string()).default({}),
    si: z.string().optional(),
  }),
]);

// Igual que en examen-pwa, solo `correcta` es obligatoria. Los bancos viejos traen un párrafo de
// `descarte`; los demás, `alternativas` en el orden original de `opciones`. `otraPosible.opcion` también
// es un índice original.
export const Fundamento = z.strictObject({
  correcta: z.string().min(1),
  idea: z.string().optional(),
  descarte: z.string().optional(),
  alternativas: z.array(Descarte).optional(),
  recordar: z.union([z.string(), z.array(z.string())]).optional(),
  referencia: z.string().optional(),
  otraPosible: z.strictObject({ opcion: z.int().nonnegative(), motivo: z.string() }).optional(),
});

export const Pregunta = z
  .object({
    id: z.string().min(1),
    categoriaId: z.string().min(1),
    anio: z.string(),
    especialidad: z.string(),
    tema: z.string(),
    dificultad: z.string(),
    pregunta: z.string().min(1),
    opciones: z.array(z.string()).min(4).max(5),
    respuestaCorrecta: z.int().nonnegative(),
    fundamentoDetallado: Fundamento,
    examen: z.string().optional(),
    fuente: z.string().optional(),
    numero: z.int().optional(),
    // Sin el campo, la clave se toma como oficial (igual que en la app)
    claveOficial: z.boolean().optional(),
    fundamentoGenerado: z.boolean().optional(),
    prioritaria: z.boolean().optional(),
    imagen: z.string().optional(),
  })
  .superRefine((q, ctx) => {
    if (q.respuestaCorrecta >= q.opciones.length) {
      ctx.addIssue({ code: 'custom', path: ['respuestaCorrecta'], message: 'Clave fuera de rango' });
    }
    const fd = q.fundamentoDetallado;
    if (fd.alternativas && fd.alternativas.length !== q.opciones.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['fundamentoDetallado', 'alternativas'],
        message: 'Debe tener una entrada por opción',
      });
    }
    if (fd.otraPosible && fd.otraPosible.opcion >= q.opciones.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['fundamentoDetallado', 'otraPosible', 'opcion'],
        message: 'Opción fuera de rango',
      });
    }
  });

export const Banco = z.array(Pregunta);

export const IndiceBancos = z.object({
  version: z.unknown().optional(),
  categorias: z.record(
    z.string(),
    z.object({
      preguntas: z.int().nonnegative(),
      examenes: z.int().nonnegative().optional(),
      archivos: z.array(z.string()),
      versiones: z.record(z.string(), z.string()).default({}),
    }),
  ),
});

export type Pregunta = z.infer<typeof Pregunta>;
export type Fundamento = z.infer<typeof Fundamento>;

/**
 * Una pregunta tal como la da una fuente. En el Worker viene del catálogo: sin la explicación (se lee
 * aparte, con `exp`) y con lo caro ya calculado al subir el banco.
 */
export type PreguntaBanco = Omit<Pregunta, 'fundamentoDetallado'> & {
  fundamentoDetallado?: Fundamento;
  /** Ya salió antes en el curso con la misma firma */
  repetida?: boolean;
  /** resumenFirma(firmaPregunta(q)) */
  h?: string;
  /** Posición y largo en bytes dentro de explicaciones.ndjson */
  exp?: [number, number];
};
export type IndiceBancos = z.infer<typeof IndiceBancos>;
