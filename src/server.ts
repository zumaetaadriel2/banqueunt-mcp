import { McpServer } from '@modelcontextprotocol/server';
import type { FuenteBanco } from './datos/fuentes.js';
import { Banco } from './dominio/banco.js';
import type { ProgresoRepo } from './persistencia/repo.js';
import { registrarPrompts } from './prompts.js';
import { registrarRecursos } from './recursos.js';
import { registrarBuscar } from './tools/buscar.js';
import type { Contexto } from './tools/contexto.js';
import { registrarEstadisticas } from './tools/estadisticas.js';
import { registrarProgreso } from './tools/progreso.js';
import { registrarSimulacros } from './tools/simulacros.js';

export const NOMBRE = 'banqueunt';
export const VERSION = '0.2.1';

const INSTRUCCIONES = `Banco de preguntas médicas de BanqueUNT (UNT, Perú) para practicar.
- Usa estadisticas_banco para ver cursos, especialidades y años antes de proponer un simulacro.
- Si hay varios cursos, las herramientas piden «curso»: pregúntale al alumno cuál si no lo dijo.
- Flujo de práctica: generar_simulacro → mostrar las preguntas → el alumno responde → corregir_simulacro.
- No resuelvas, insinúes ni adelantes las respuestas antes de corregir: el alumno está practicando.
- Después de corregir, explica las falladas con lo que devuelve la corrección y respeta sus avisos
  («Clave no oficial», «Explicación elaborada con IA»).
- mi_progreso dice qué temas reforzar (débiles y fallados recientes); explicar_pregunta repasa una pregunta
  ya corregida.`;

export interface OpcionesServidor {
  usuario?: string;
  ahora?: () => Date;
  rng?: () => number;
  nuevoId?: () => string;
  vigenciaSimulacroMs?: number;
  /** Preguntas que un usuario puede recibir al día; sin él (o null), no hay tope */
  topeDiario?: number | null;
}

/**
 * `fuente` puede ser un Banco ya creado: el Worker arma un servidor por petición y así reutiliza la
 * deduplicación y los índices que el Banco guarda en caché.
 */
export function crearServidor(
  fuente: FuenteBanco | Banco,
  repo: ProgresoRepo,
  opciones: OpcionesServidor = {},
): McpServer {
  const server = new McpServer({ name: NOMBRE, version: VERSION }, { instructions: INSTRUCCIONES });
  const ctx: Contexto = {
    banco: fuente instanceof Banco ? fuente : new Banco(fuente),
    repo,
    usuario: opciones.usuario ?? 'local',
    ahora: opciones.ahora ?? (() => new Date()),
    rng: opciones.rng ?? Math.random,
    // crypto global: existe en Node y en Workers
    nuevoId: opciones.nuevoId ?? (() => crypto.randomUUID().replace(/-/g, '').slice(0, 12)),
    vigenciaSimulacroMs: opciones.vigenciaSimulacroMs ?? 24 * 60 * 60 * 1000,
    topeDiario: opciones.topeDiario ?? null,
  };

  registrarEstadisticas(server, ctx);
  registrarBuscar(server, ctx);
  registrarSimulacros(server, ctx);
  registrarProgreso(server, ctx);
  registrarRecursos(server, ctx);
  registrarPrompts(server, ctx);
  return server;
}
