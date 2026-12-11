/**
 * main.js — Arranca TuButaca 3D y une las piezas.
 *
 * Conecta tres módulos que no se conocen entre sí:
 *   api.js       → datos en Supabase (reservas y tiempo real)
 *   stadium3d.js → estadio 3D y vista desde la butaca
 *   ui.js        → mapa de zona, nombre, contador y avisos
 *
 * Flujo: elegir zona → tocar butaca (mapa o 3D) → ver POV + escribir nombre →
 * apartado 2 min → confirmar → vendido. Todo cambio llega a todos por Realtime.
 * Contrato completo en docs/CONTRATO.md.
 */
import * as api from './api.js';
import * as estadio from './stadium3d.js';
import * as ui from './ui.js';
import { ZONAS } from './zonas.js';

/** Butacas conocidas en memoria, por id (zona abierta + disponibles del estadio). */
const butacas = new Map();
let zonaActual = ZONAS[0].id;

const MENSAJES = {
  ocupada: 'Esa butaca ya la tomó alguien',
  limite: 'Máximo 2 butacas por persona',
  nombre: 'Escribí un nombre de 1 a 10 letras',
  vencido: 'Se venció el apartado, volvé a intentarlo',
  red: 'Sin conexión, probá de nuevo',
};

/** Guarda la butaca y la repinta en 3D y en el mapa. */
function actualizar(b) {
  butacas.set(b.id, b);
  estadio.pintarButacas([b]);
  if (b.zone === zonaActual) ui.actualizarButaca(b);
}

/** Abre una zona: la carga completa y la muestra en el mapa 2D. */
async function abrirZona(zona) {
  zonaActual = zona;
  try {
    const lista = await api.cargarZona(zona);
    lista.forEach((b) => butacas.set(b.id, b));
    ui.mostrarZona(zona, lista);
  } catch {
    ui.avisar(MENSAJES.red, 'error');
  }
}

/** Al tocar una butaca: POV en 3D y, si está libre, pedir nombre. */
function tocarButaca(id) {
  estadio.verDesde(id);
  ui.modoPOV(true);
  let b = butacas.get(id);
  if (!b) {
    const u = estadio.ubicacionDe(id) || {};
    b = { id, zone: u.zona, row: u.fila, col: u.col, status: 'vendido' };
  }
  if (b.mine && b.status === 'apartado') ui.mostrarContador(b);
  else if (b.status === 'libre') ui.pedirNombre(b);
  else ui.avisar(b.name ? `Ocupada por ${b.name}` : 'Butaca ocupada', 'info');
}

/** Tarjeta de bienvenida: explica la app en 3 pasos. Se cierra con un toque. */
function bienvenida() {
  const fondo = document.createElement('div');
  fondo.className = 'bienvenida';
  fondo.innerHTML = `
    <div class="bienvenida-tarjeta">
      <span class="etiqueta">BUILDER DAY · SAN SALVADOR</span>
      <h2>Elegí tu butaca y mirá la cancha <b>desde ahí</b></h2>
      <ol>
        <li><b>Elegí una zona</b> arriba.</li>
        <li><b>Tocá una butaca verde</b> en el mapa o en el estadio: vas a ver la vista desde ese asiento.</li>
        <li><b>Escribí tu nombre</b> y confirmá antes de 2 minutos. Máximo 2 butacas.</li>
      </ol>
      <p>Todo pasa en vivo: si alguien aparta una butaca, la vas a ver cambiar al instante.</p>
      <button class="btn btn-pri" type="button">Empezar</button>
    </div>`;
  fondo.querySelector('button').addEventListener('click', () => fondo.remove());
  document.body.append(fondo);
}

async function iniciar() {
  bienvenida();
  estadio.crearEstadio(document.getElementById('escena'), { alTocarButaca: tocarButaca });

  ui.crearUI(document.getElementById('ui'), {
    alElegirZona: abrirZona,
    alTocarButaca: tocarButaca,
    alReservar: async (id, nombre) => {
      const r = await api.reservar(id, nombre);
      if (!r.ok) return ui.avisar(MENSAJES[r.error] || 'No se pudo apartar', 'error');
      const b = { ...butacas.get(id), status: 'apartado', name: nombre.trim(), mine: true,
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
      ui.modoPOV(false);
    },
  });

  // Realtime: cada cambio en la base se refleja en todos los navegadores.
  api.alCambiar((b) => actualizar({ ...b, mine: butacas.get(b.id)?.mine && b.status !== 'libre' }));

  try {
    await api.cargarMias();
    const disponibles = await api.cargarDisponibles();
    disponibles.forEach((b) => butacas.set(b.id, b));
    estadio.pintarButacas(disponibles);
  } catch {
    ui.avisar(MENSAJES.red, 'error');
  }
  abrirZona(zonaActual);
}

iniciar();
