import { FuenteIndexada, type FuenteBanco } from '../datos/fuentes.js';
import { Banco } from '../dominio/banco.js';
import { BancoCatalogo, CLAVE_INDICE_V2 } from './catalogo.js';

/**
 * Lo mínimo de un bucket de Cloudflare R2 que usa el Worker. El binding real (`env.BANCO`) lo cumple; los
 * tests lo imitan con un Map.
 */
export interface BucketBanco {
  get(
    clave: string,
    opciones?: { range: { offset: number; length: number } },
  ): Promise<{ text(): Promise<string> } | null>;
  head(clave: string): Promise<{ etag: string } | null>;
}

export const CLAVE_INDICE = 'index.json';

/**
 * Formato anterior del bucket (v0.2): los archivos de data/ tal cual, en «index.json» y «<curso>/…». Se
 * sigue leyendo mientras no se suba el banco preparado (catalogo.ts).
 */
export class BancoR2 extends FuenteIndexada {
  readonly origen = 'r2';

  constructor(
    private readonly bucket: BucketBanco,
    habilitados: string[],
    avisar?: (mensaje: string) => void,
  ) {
    super(habilitados, avisar);
  }

  protected async leerTexto(relativa: string): Promise<string> {
    const objeto = await this.bucket.get(relativa);
    if (!objeto) throw new Error(`Falta ${relativa} en el bucket del banco (vuelve a correr subir-banco).`);
    return objeto.text();
  }
}

/** Cada cuánto se mira si cambió index.json en el bucket */
export const RECARGA_MS = 5 * 60 * 1000;

/**
 * Qué banco usa el Worker: el preparado de R2 (v2/index.json), el del formato anterior (index.json) o,
 * si no hay ninguno, la muestra. Cada RECARGA_MS compara el etag del índice; si cambió (se subió una
 * versión nueva), arma un Banco nuevo y la caché vieja se descarta. Entre revisiones no toca el bucket.
 */
export class SelectorBanco {
  private actual?: { banco: Banco; etag: string | null; revisado: number };

  constructor(
    private readonly bucket: BucketBanco | undefined,
    private readonly habilitados: string[],
    private readonly muestra: () => FuenteBanco,
    private readonly ahora: () => number = Date.now,
  ) {}

  async banco(): Promise<Banco> {
    const ahora = this.ahora();
    if (this.actual && ahora - this.actual.revisado < RECARGA_MS) return this.actual.banco;

    const v2 = (await this.bucket?.head(CLAVE_INDICE_V2))?.etag;
    const v1 = v2 ? undefined : (await this.bucket?.head(CLAVE_INDICE))?.etag;
    const etag = v2 ?? v1 ?? null;
    if (this.actual && this.actual.etag === etag) {
      this.actual.revisado = ahora;
      return this.actual.banco;
    }
    const fuente =
      !this.bucket || etag === null
        ? this.muestra()
        : v2
          ? new BancoCatalogo(this.bucket, this.habilitados)
          : new BancoR2(this.bucket, this.habilitados);
    this.actual = { banco: new Banco(fuente), etag, revisado: ahora };
    return this.actual.banco;
  }
}
