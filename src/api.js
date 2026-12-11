/**
 * api.js — Todo lo que habla con Supabase.
 *
 * Usa tres funciones de Supabase:
 *   - Database: leer butacas y reservar mediante funciones SQL (db/schema.sql).
 *   - Realtime: escuchar cambios en la tabla `seats`.
 *   - Edge Functions: `registrar` valida y guarda el nombre del visitante.
 *
 * No hay login: cada navegador guarda un identificador propio (device_id) que
 * la base usa para el límite de 2 butacas por persona.
 *
 * Funciones públicas (ver docs/CONTRATO.md):
 *   registrar(nombre), nombreGuardado(), cargarZona(zona), reservar(id),
 *   confirmar(id), alCambiar(cb)
 */
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
const COLUMNAS = 'id, zone, row, col, status, name, held_until';

/** Identificador de este navegador; se crea una vez y se guarda. */
const DEVICE = (() => {
  let id = localStorage.getItem('tubutaca-device');
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem('tubutaca-device', id);
  }
  return id;
})();

/** Ids de las butacas que tiene este dispositivo (para marcarlas como "mías"). */
const mias = new Set();

/** Agrega `mine` a una butaca y normaliza apartados vencidos a libre. */
function preparar(b) {
  const vencido = b.status === 'apartado' && b.held_until && new Date(b.held_until) <= new Date();
  return { ...b, status: vencido ? 'libre' : b.status, mine: mias.has(b.id) && !vencido };
}

/** Actualiza la lista de butacas propias desde la base. */
export async function cargarMias() {
  const { data } = await supabase.rpc('mis_butacas', { p_device: DEVICE });
  mias.clear();
  (data || []).forEach((fila) => mias.add(typeof fila === 'number' ? fila : fila.mis_butacas));
  return [...mias];
}

/**
 * Trae todas las butacas de una zona.
 * Supabase devuelve como máximo 1,000 filas por consulta, así que se pide por partes.
 * @param {string} zona letra 'A'..'H'
 * @returns {Promise<object[]>} butacas según docs/CONTRATO.md
 */
export async function cargarZona(zona) {
  const PAGINA = 1000;
  const partes = [];
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await supabase
      .from('seats').select(COLUMNAS)
      .eq('zone', zona).order('id').range(desde, desde + PAGINA - 1);
    if (error) throw error;
    partes.push(...data);
    if (data.length < PAGINA) break;
  }
  return partes.map(preparar);
}

/**
 * Trae solo las butacas no vendidas de todo el estadio (≈5 %), para pintar el 3D.
 * @returns {Promise<object[]>}
 */
export async function cargarDisponibles() {
  const PAGINA = 1000;
  const partes = [];
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await supabase
      .from('seats').select(COLUMNAS)
      .neq('status', 'vendido').order('id').range(desde, desde + PAGINA - 1);
    if (error) throw error;
    partes.push(...data);
    if (data.length < PAGINA) break;
  }
  return partes.map(preparar);
}

/** Nombre registrado en este navegador, o null si todavía no se registró. */
export const nombreGuardado = () => localStorage.getItem('tubutaca-nombre');

/**
 * Registra el nombre del visitante con la Edge Function `registrar`.
 * @param {string} nombre 1 a 10 caracteres
 * @returns {Promise<{ok: boolean, nombre?: string, error?: string}>} error: 'nombre' | 'red'
 */
export async function registrar(nombre) {
  const { data, error } = await supabase.functions.invoke('registrar', { body: { device: DEVICE, nombre } });
  if (error) {
    const cuerpo = await error.context?.json?.().catch(() => null);
    return { ok: false, error: cuerpo?.error || 'red' };
  }
  if (!data?.ok) return { ok: false, error: data?.error || 'red' };
  localStorage.setItem('tubutaca-nombre', data.nombre);
  return { ok: true, nombre: data.nombre };
}

/**
 * Aparta una butaca 2 minutos con el nombre registrado de este dispositivo.
 * @returns {Promise<{ok: boolean, error?: string}>} error: 'ocupada' | 'limite' | 'registro'
 */
export async function reservar(id) {
  const { data, error } = await supabase.rpc('reservar', { p_id: id, p_device: DEVICE });
  if (error) return { ok: false, error: 'red' };
  if (data === 'ok') mias.add(id);
  return data === 'ok' ? { ok: true } : { ok: false, error: data };
}

/**
 * Convierte el apartado de este dispositivo en vendido.
 * @returns {Promise<{ok: boolean, error?: string}>} error: 'vencido'
 */
export async function confirmar(id) {
  const { data, error } = await supabase.rpc('confirmar', { p_id: id, p_device: DEVICE });
  if (error) return { ok: false, error: 'red' };
  return data === 'ok' ? { ok: true } : { ok: false, error: data };
}

/**
 * Escucha en tiempo real cualquier cambio de butaca.
 * @param {(butaca: object) => void} cb se llama con la butaca actualizada
 * @returns {() => void} función para dejar de escuchar
 */
export function alCambiar(cb) {
  const canal = supabase
    .channel('butacas')
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'seats' },
      ({ new: b }) => cb(preparar(b)))
    .subscribe();
  return () => supabase.removeChannel(canal);
}
