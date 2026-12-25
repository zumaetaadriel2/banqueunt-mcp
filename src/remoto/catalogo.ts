import { z } from 'zod';
import { Fundamento, type PreguntaBanco } from '../datos/esquema.js';
import { CursoNoDisponible, elegirCursos, type FuenteBanco } from '../datos/fuentes.js';
import type { BucketBanco } from './banco-r2.js';

/**
 * Banco preparado para el Worker (lo genera scripts/preparar-banco.ts, ya validado). Cada curso son dos
 * archivos inmutables en v2/<curso>/<version>/:
 * - catalogo.json: las preguntas sin explicación, con lo que cuesta CPU ya calculado (repetida, h);
 * - explicaciones.ndjson: una explicación por línea; se lee solo el trozo de cada pregunta (exp).
 * Así cargar un curso cabe en el plan gratuito de Workers aunque tenga miles de preguntas.
 */
export const CLAVE_INDICE_V2 = 'v2/index.json';

export const IndiceCatalogo = z.object({
  formato: z.literal(2),
  cursos: z.record(
    z.string(),
    z.object({
      version: z.string().min(1),
      preguntas: z.int().nonnegative(),
      unicas: z.int().nonnegative(),
    }),
  ),
  /** Versiones ya sustituidas: se borran en la subida siguiente, cuando ningún isolate las usa */
  retirar: z.array(z.object({ curso: z.string(), version: z.string() })).default([]),
});
export type IndiceCatalogo = z.infer<typeof IndiceCatalogo>;

export const claveCatalogo = (curso: string, version: string) => `v2/${curso}/${version}/catalogo.json`;
export const claveExplicaciones = (curso: string, version: string) =>
  `v2/${curso}/${version}/explicaciones.ndjson`;

export class BancoCatalogo implements FuenteBanco {
  readonly origen = 'r2';
  private indice?: Promise<IndiceCatalogo>;
  private readonly catalogos = new Map<string, Promise<PreguntaBanco[]>>();

  constructor(
    private readonly bucket: BucketBanco,
    private readonly habilitados: string[],
  ) {}

  private leerIndice(): Promise<IndiceCatalogo> {
    if (!this.indice) {
      this.indice = this.leer(CLAVE_INDICE_V2).then((t) => IndiceCatalogo.parse(JSON.parse(t)));
      this.indice.catch(() => (this.indice = undefined)); // un fallo no queda en caché
    }
    return this.indice;
  }

  async cursos(): Promise<string[]> {
    const { cursos } = await this.leerIndice();
    return elegirCursos(this.habilitados, Object.keys(cursos));
  }

  preguntas(curso: string): Promise<PreguntaBanco[]> {
    let catalogo = this.catalogos.get(curso);
    if (!catalogo) {
      catalogo = this.version(curso).then(async (v) => JSON.parse(await this.leer(claveCatalogo(curso, v))));
      catalogo.catch(() => this.catalogos.delete(curso));
      this.catalogos.set(curso, catalogo);
    }
    return catalogo;
  }

  async fundamento(q: PreguntaBanco): Promise<Fundamento> {
    if (!q.exp) throw new Error(`La pregunta ${q.id} no tiene explicación en el catálogo.`);
    const [offset, length] = q.exp;
    const clave = claveExplicaciones(q.categoriaId, await this.version(q.categoriaId));
    return Fundamento.parse(JSON.parse(await this.leer(clave, { range: { offset, length } })));
  }

  private async version(curso: string): Promise<string> {
    if (!(await this.cursos()).includes(curso)) throw new CursoNoDisponible(curso);
    return (await this.leerIndice()).cursos[curso]!.version;
  }

  private async leer(clave: string, opciones?: { range: { offset: number; length: number } }) {
    const objeto = await this.bucket.get(clave, opciones);
    if (!objeto) throw new Error(`Falta ${clave} en el bucket del banco (vuelve a correr subir-banco).`);
    return objeto.text();
  }
}
