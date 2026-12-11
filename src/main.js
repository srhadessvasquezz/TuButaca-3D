/**
 * main.js — Arranca TuButaca 3D y une las piezas.
 *
 * Conecta tres módulos que no se conocen entre sí:
 *   api.js       → Supabase: registro (Edge Function), reservas (Database) y tiempo real (Realtime)
 *   stadium3d.js → estadio 3D, resalte de sección y vista desde la butaca
 *   ui.js        → registro, selector de secciones, mapa, contador y avisos
 *
 * Flujo: escribir nombre → elegir zona y sección → tocar butaca (mapa o 3D) →
 * ver POV + apartar 2 min → confirmar → vendida. Todo cambio llega a todos por Realtime.
 * Contrato completo en docs/CONTRATO.md (versión 2).
 */
import * as api from './api.js';
import * as estadio from './stadium3d.js';
import * as ui from './ui.js';
import { ZONAS, seccionesDe, seccionDe } from './zonas.js';

/** Butacas conocidas en memoria, por id (zona abierta + disponibles del estadio). */
const butacas = new Map();
/** Zonas ya cargadas completas. */
const zonasCargadas = new Set();
let zonaActual = ZONAS[0].id;
let seccionActual = seccionesDe(zonaActual)[0].id;

const MENSAJES = {
  ocupada: 'Esa butaca ya la tomó alguien',
  limite: 'Máximo 2 butacas por persona',
  registro: 'Primero escribí tu nombre',
  vencido: 'Se venció el apartado, volvé a intentarlo',
  red: 'Sin conexión, probá de nuevo',
};

/** Guarda la butaca y la repinta en 3D y en el mapa. */
function actualizar(b) {
  butacas.set(b.id, b);
  estadio.pintarButacas([b]);
  ui.actualizarButaca(b);
}

/** Todas las butacas en memoria de una zona. */
const deZona = (zona) => [...butacas.values()].filter((b) => b.zone === zona);

/** Abre una sección: carga su zona si hace falta, la resalta en 3D y la muestra en el mapa. */
async function abrirSeccion(zona, seccion) {
  zonaActual = zona;
  seccionActual = seccion || seccionesDe(zona)[0].id;
  try { estadio.enfocarSeccion(zonaActual, seccionActual); } catch (e) { console.warn('3D', e); }
  try {
    if (!zonasCargadas.has(zona)) {
      const lista = await api.cargarZona(zona);
      lista.forEach((b) => butacas.set(b.id, b));
      zonasCargadas.add(zona);
    }
    if (zona === zonaActual) ui.mostrarSeccion(zona, seccionActual, deZona(zona));
  } catch (e) {
    console.error(e);
    ui.avisar(MENSAJES.red, 'error');
  }
}

/** Al tocar una butaca: POV en 3D y, si está libre, ofrecer apartarla. */
async function tocarButaca(id) {
  estadio.verDesde(id);
  ui.modoPOV(true);
  let b = butacas.get(id);
  if (!b) {
    const u = estadio.ubicacionDe(id) || {};
    b = { id, zone: u.zona, row: u.fila, col: u.col, status: 'vendido' };
  }
  // Si se tocó en el 3D una butaca de otra sección, abrir esa sección en el mapa.
  const sec = seccionDe(b.zone, b.col);
  if (sec && (b.zone !== zonaActual || sec.id !== seccionActual)) await abrirSeccion(b.zone, sec.id);

  if (b.mine && b.status === 'apartado') ui.mostrarContador(b);
  else if (b.status === 'libre') {
    const nombre = api.nombreGuardado();
    if (!nombre) ui.pedirRegistro();
    else ui.confirmarApartado(b, nombre);
  } else if (b.status === 'apartado') ui.avisarCentro('Butaca apartada', b.name ? `La tiene ${b.name} por 2 minutos` : 'Alguien la está apartando');
  else ui.avisarCentro('Butaca ocupada', b.name ? `Es de ${b.name}. Elegí una verde` : 'Elegí una butaca verde');
}

async function iniciar() {
  estadio.crearEstadio(document.getElementById('escena'), { alTocarButaca: tocarButaca });

  ui.crearUI(document.getElementById('ui'), {
    alRegistrar: async (nombre) => {
      const r = await api.registrar(nombre);
      if (r.ok) {
        ui.mostrarUsuario(r.nombre);
        ui.avisar(`¡Hola, ${r.nombre}! Elegí una sección`, 'ok');
      }
      return r;
    },
    alElegirSeccion: abrirSeccion,
    alTocarButaca: tocarButaca,
    alReservar: async (id) => {
      const r = await api.reservar(id);
      if (!r.ok) {
        if (r.error === 'registro') ui.pedirRegistro();
        if (r.error === 'ocupada') return ui.avisarCentro('Butaca ocupada', 'Alguien la tomó primero. Elegí otra verde');
        return ui.avisar(MENSAJES[r.error] || 'No se pudo apartar', 'error');
      }
      const b = { ...butacas.get(id), status: 'apartado', name: api.nombreGuardado(), mine: true,
                  held_until: new Date(Date.now() + 120000).toISOString() };
      actualizar(b);
      ui.mostrarContador(b);
      ui.avisar('Butaca apartada 2 minutos', 'ok');
    },
    alConfirmar: async (id) => {
      const r = await api.confirmar(id);
      if (!r.ok) return ui.avisar(MENSAJES[r.error] || 'No se pudo confirmar', 'error');
      actualizar({ ...butacas.get(id), status: 'vendido', held_until: null, mine: true });
      ui.avisar('¡Listo! La butaca es tuya', 'ok');
    },
    alVolver: () => {
      estadio.vistaGeneral();
      estadio.enfocarSeccion(zonaActual, seccionActual);
      ui.modoPOV(false);
    },
  });

  // Nombre primero: si no hay registro en este navegador, se pide al entrar.
  // Si ya hay nombre guardado, se vuelve a registrar en silencio para que
  // quede en Supabase aunque la base se haya reiniciado.
  const nombre = api.nombreGuardado();
  if (nombre) {
    ui.mostrarUsuario(nombre);
    api.registrar(nombre).then((r) => { if (!r.ok) ui.pedirRegistro(nombre); });
  } else ui.pedirRegistro();

  // Realtime: cada cambio en la base se refleja en todos los navegadores.
  api.alCambiar((b) => actualizar({ ...b, mine: butacas.get(b.id)?.mine && b.status !== 'libre' }));

  abrirSeccion(zonaActual, seccionActual); // primero la sección visible, sin esperar el resto
  try {
    await api.cargarMias();
    const disponibles = await api.cargarDisponibles();
    disponibles.forEach((b) => butacas.set(b.id, b));
    estadio.pintarButacas(disponibles);
  } catch {
    ui.avisar(MENSAJES.red, 'error');
  }
}

iniciar();
