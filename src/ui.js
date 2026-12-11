/**
 * ui.js — La interfaz encima del 3D.
 *
 * Arma la barra superior (logo, ciudad, selector de las 8 zonas, botón
 * "Volver al estadio"), el panel con el mapa 2D de la zona (abajo y
 * deslizable en celular, a la derecha en PC), la ventana para escribir el
 * nombre (máx. 10 caracteres), las tarjetas con la cuenta regresiva del
 * apartado y los avisos cortos.
 *
 * El mapa se dibuja en un <canvas> (hasta 7,200 butacas por zona).
 * Fila 0 abajo, junto a la franja "CANCHA". Colores leídos de las variables CSS.
 *
 * Funciones públicas (ver docs/CONTRATO.md):
 *   crearUI(raiz, eventos), mostrarZona(zona, butacas), actualizarButaca(butaca),
 *   pedirNombre(butaca), mostrarContador(butaca), avisar(texto, tipo), modoPOV(activo)
 */
import { ZONAS, FILAS, zonaPorId } from './zonas.js';

// ---------- Estado interno ----------
let ev = {};               // callbacks recibidos en crearUI
let el = {};               // referencias a elementos del DOM
let zonaActual = null;     // objeto zona de zonas.js
let butacasPorId = new Map();
let rejilla = [];          // rejilla[fila * columnas + col] = id (o 0)
let seleccion = null;      // id de la butaca tocada
let tam = 10;              // tamaño de cada celda en px CSS
const ALTO_CANCHA = 26;    // alto de la franja "CANCHA" en px CSS
const MARGEN = 6;
const contadores = new Map(); // id → { tarjeta, intervalo }

// ---------- Utilidades ----------

/** Crea un elemento con clase y texto opcional. */
function crear(tag, clase, texto) {
  const n = document.createElement(tag);
  if (clase) n.className = clase;
  if (texto != null) n.textContent = texto;
  return n;
}

/** Lee una variable CSS de :root resolviendo var(--x) anidados. */
function colorCSS(nombre) {
  let v = getComputedStyle(document.documentElement).getPropertyValue(nombre).trim();
  let vueltas = 0;
  while (v.startsWith('var(') && vueltas++ < 5) {
    const interno = v.slice(4, v.indexOf(')')).split(',')[0].trim();
    v = getComputedStyle(document.documentElement).getPropertyValue(interno).trim();
  }
  return v || '#888';
}

// Paleta en caché (se relee en cada dibujo completo para no consultar CSS 7,200 veces)
let pal = null;
function paleta() {
  if (!pal) {
    pal = {};
    for (const n of ['libre', 'apartado', 'vendido', 'mia', 'superficie', 'texto', 'verde', 'borde']) pal[n] = colorCSS('--' + n);
  }
  return pal;
}

/** Color de relleno según el estado de la butaca. */
function colorDe(b) {
  const p = paleta();
  if (!b) return p.borde;
  if (b.mine && b.status !== 'libre') return p.mia;
  if (b.status === 'apartado') return p.apartado;
  if (b.status === 'vendido') return p.vendido;
  return p.libre;
}

/** Texto "Zona A · Fila 3 · Col 40" para una butaca. */
function describir(b) {
  const z = zonaPorId(b.zone);
  return `${z ? z.nombre : 'Zona'} (${b.zone}) · Fila ${b.row + 1} · Col ${b.col + 1}`;
}

// ---------- API pública ----------

/**
 * Arma toda la interfaz dentro de `raiz` (#ui).
 * Recibe: raiz (HTMLElement) y eventos { alElegirZona(zonaId), alTocarButaca(id),
 *   alReservar(id, nombre), alConfirmar(id), alVolver() }.
 * Devuelve: nada.
 */
export function crearUI(raiz, eventos = {}) {
  ev = eventos;
  raiz.innerHTML = '';

  // Barra superior
  const barra = crear('header', 'barra');
  const marca = crear('div', 'marca');
  const logo = crear('h1', 'logo');
  logo.innerHTML = 'TuButaca <b>3D</b>';
  marca.append(logo, crear('span', 'etiqueta-mono', 'SAN SALVADOR'));
  const volver = crear('button', 'btn btn-volver', '← Volver al estadio');
  volver.type = 'button';
  volver.hidden = true;
  volver.addEventListener('click', () => ev.alVolver && ev.alVolver());
  marca.append(volver);

  const chips = crear('nav', 'chips');
  chips.setAttribute('aria-label', 'Zonas');
  for (const z of ZONAS) {
    const c = crear('button', 'chip');
    c.type = 'button';
    c.dataset.zona = z.id;
    c.append(crear('span', 'chip-letra', z.id), crear('span', 'chip-nombre', z.nombre));
    c.addEventListener('click', () => ev.alElegirZona && ev.alElegirZona(z.id));
    chips.append(c);
  }
  barra.append(marca, chips);

  // Panel del mapa
  const panel = crear('section', 'panel');
  panel.hidden = true;
  const asa = crear('button', 'asa');
  asa.type = 'button';
  asa.setAttribute('aria-label', 'Mostrar u ocultar el mapa');
  const cab = crear('div', 'panel-cab');
  const titulo = crear('h2', 'panel-titulo', 'Elegí una zona');
  const sub = crear('span', 'etiqueta-mono', '');
  cab.append(titulo, sub);
  const leyenda = crear('div', 'leyenda');
  for (const [clase, txt] of [['libre', 'Libre'], ['apartado', 'Apartado'], ['vendido', 'Vendido'], ['mia', 'Mía']]) {
    const it = crear('span', 'ley');
    it.append(crear('i', 'punto ' + clase), document.createTextNode(txt));
    leyenda.append(it);
  }
  const marco = crear('div', 'mapa-marco');
  const lienzo = crear('canvas', 'mapa');
  marco.append(lienzo);
  panel.append(asa, cab, leyenda, marco);

  // Capas: contadores, toasts, modal
  const pilaContadores = crear('div', 'contadores');
  const toasts = crear('div', 'toasts');
  toasts.setAttribute('aria-live', 'polite');

  raiz.append(barra, panel, pilaContadores, toasts);
  el = { raiz, barra, chips, volver, panel, asa, titulo, sub, marco, lienzo, pilaContadores, toasts };

  // Tocar butaca (click no se dispara si el dedo hizo scroll)
  lienzo.addEventListener('click', alClicMapa);

  // Panel deslizable: tocar el asa alterna; arrastrar hacia abajo/arriba también
  let y0 = null;
  let arrastro = false;
  asa.addEventListener('click', () => {
    if (arrastro) { arrastro = false; return; }
    panel.classList.toggle('plegado');
  });
  asa.addEventListener('pointerdown', (e) => { y0 = e.clientY; arrastro = false; });
  window.addEventListener('pointerup', (e) => {
    if (y0 == null) return;
    const dy = e.clientY - y0;
    y0 = null;
    if (dy > 30) { panel.classList.add('plegado'); arrastro = true; }
    else if (dy < -30) { panel.classList.remove('plegado'); arrastro = true; }
  });

  window.addEventListener('resize', () => { if (zonaActual) dibujarTodo(); });
}

/**
 * Dibuja el mapa 2D de una zona.
 * Recibe: zonaId ('A'..'H') y butacas (array de Butaca del contrato).
 * Devuelve: nada.
 */
export function mostrarZona(zonaId, butacas = []) {
  zonaActual = zonaPorId(zonaId);
  if (!zonaActual || !el.panel) return;
  butacasPorId = new Map();
  rejilla = new Array(FILAS * zonaActual.columnas).fill(0);
  for (const b of butacas) {
    butacasPorId.set(b.id, b);
    if (b.row >= 0 && b.row < FILAS && b.col >= 0 && b.col < zonaActual.columnas) {
      rejilla[b.row * zonaActual.columnas + b.col] = b.id;
    }
  }
  seleccion = null;
  for (const c of el.chips.children) c.classList.toggle('activo', c.dataset.zona === zonaId);
  el.titulo.textContent = `${zonaActual.nombre}`;
  el.sub.textContent = `ZONA ${zonaActual.id} · ${butacas.length.toLocaleString('es')} BUTACAS`;
  el.panel.hidden = false;
  el.panel.classList.remove('plegado');
  dibujarTodo();
  el.marco.scrollLeft = (el.marco.scrollWidth - el.marco.clientWidth) / 2;
  el.marco.scrollTop = el.marco.scrollHeight;
}

/**
 * Repinta una butaca en el mapa (si es de la zona visible) y actualiza su contador.
 * Recibe: butaca (objeto Butaca). Devuelve: nada.
 */
export function actualizarButaca(b) {
  if (!b) return;
  // Contador: si ya no está apartada, cerrar la tarjeta
  const cont = contadores.get(b.id);
  if (cont && b.status !== 'apartado') {
    if (b.status === 'vendido' && b.mine) avisar('¡Butaca confirmada!', 'ok');
    cerrarContador(b.id);
  }
  if (!zonaActual || b.zone !== zonaActual.id) return;
  const previa = butacasPorId.get(b.id);
  butacasPorId.set(b.id, previa ? { ...previa, ...b } : b);
  if (b.row >= 0 && b.row < FILAS && b.col >= 0 && b.col < zonaActual.columnas) {
    rejilla[b.row * zonaActual.columnas + b.col] = b.id;
    pintarCelda(b.row, b.col);
  }
}

/**
 * Abre la ventana para escribir el nombre (máx. 10 caracteres).
 * Recibe: butaca. Al apartar llama a alReservar(id, nombre). Devuelve: nada.
 */
export function pedirNombre(b) {
  cerrarModal();
  const fondo = crear('div', 'modal-fondo');
  const caja = crear('form', 'modal');
  caja.setAttribute('role', 'dialog');
  caja.setAttribute('aria-modal', 'true');
  const h = crear('h3', 'modal-titulo', 'Apartá tu butaca');
  const info = crear('p', 'etiqueta-mono modal-info', describir(b).toUpperCase());
  const lab = crear('label', 'campo');
  const span = crear('span', '', 'Tu nombre');
  const input = crear('input', 'entrada');
  input.type = 'text';
  input.maxLength = 10;
  input.autocomplete = 'given-name';
  input.placeholder = 'Ej. Ana';
  input.required = true;
  const pie = crear('div', 'campo-pie');
  const error = crear('span', 'campo-error', '');
  const cuenta = crear('span', 'etiqueta-mono', '0/10');
  pie.append(error, cuenta);
  lab.append(span, input, pie);
  const botones = crear('div', 'modal-botones');
  const cancelar = crear('button', 'btn btn-sec', 'Cancelar');
  cancelar.type = 'button';
  const apartar = crear('button', 'btn btn-pri', 'Apartar');
  apartar.type = 'submit';
  apartar.disabled = true;
  botones.append(cancelar, apartar);
  caja.append(h, info, lab, botones);
  fondo.append(caja);
  el.raiz.append(fondo);
  el.modal = fondo;

  const validar = () => {
    const v = input.value.trim();
    cuenta.textContent = `${input.value.length}/10`;
    const ok = v.length > 0 && v.length <= 10;
    apartar.disabled = !ok;
    error.textContent = input.value.length > 0 && !ok ? 'Escribí un nombre' : '';
    return ok;
  };
  input.addEventListener('input', validar);
  cancelar.addEventListener('click', cerrarModal);
  fondo.addEventListener('click', (e) => { if (e.target === fondo) cerrarModal(); });
  caja.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarModal(); });
  caja.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!validar()) { error.textContent = 'Escribí un nombre (máx. 10)'; return; }
    const nombre = input.value.trim().slice(0, 10);
    cerrarModal();
    if (ev.alReservar) ev.alReservar(b.id, nombre);
  });
  setTimeout(() => input.focus(), 50);
}

/**
 * Muestra una tarjeta con la cuenta regresiva del apartado (mm:ss) y el botón "Confirmar".
 * Recibe: butaca (con held_until). Al confirmar llama a alConfirmar(id). Devuelve: nada.
 */
export function mostrarContador(b) {
  if (!el.pilaContadores || !b) return;
  cerrarContador(b.id);
  const fin = b.held_until ? new Date(b.held_until).getTime() : Date.now() + 120000;
  const t = crear('div', 'contador');
  const info = crear('div', 'contador-info');
  info.append(
    crear('span', 'etiqueta-mono', `APARTADA${b.name ? ' · ' + String(b.name).toUpperCase() : ''}`),
    crear('strong', 'contador-desc', describir(b))
  );
  const reloj = crear('span', 'reloj', '--:--');
  const btn = crear('button', 'btn btn-pri', 'Confirmar');
  btn.type = 'button';
  btn.addEventListener('click', () => { if (ev.alConfirmar) ev.alConfirmar(b.id); });
  const cerrar = crear('button', 'contador-x', '×');
  cerrar.type = 'button';
  cerrar.setAttribute('aria-label', 'Cerrar');
  cerrar.addEventListener('click', () => cerrarContador(b.id));
  t.append(info, reloj, btn, cerrar);
  el.pilaContadores.append(t);

  const tic = () => {
    const resta = Math.max(0, Math.round((fin - Date.now()) / 1000));
    if (resta <= 0) {
      reloj.textContent = 'Se venció';
      reloj.classList.add('vencido');
      btn.disabled = true;
      clearInterval(registro.intervalo);
      setTimeout(() => { if (contadores.get(b.id) === registro) cerrarContador(b.id); }, 4000);
      return;
    }
    const m = String(Math.floor(resta / 60)).padStart(2, '0');
    const s = String(resta % 60).padStart(2, '0');
    reloj.textContent = `${m}:${s}`;
    reloj.classList.toggle('urgente', resta <= 20);
  };
  const registro = { tarjeta: t, intervalo: setInterval(tic, 1000) };
  contadores.set(b.id, registro);
  tic();
}

/**
 * Muestra un mensaje corto que desaparece solo.
 * Recibe: texto y tipo ('ok' | 'error' | 'info'). Devuelve: nada.
 */
export function avisar(texto, tipo = 'info') {
  if (!el.toasts) return;
  const t = crear('div', 'toast ' + tipo, texto);
  t.setAttribute('role', tipo === 'error' ? 'alert' : 'status');
  el.toasts.append(t);
  setTimeout(() => t.classList.add('saliendo'), 2600);
  setTimeout(() => t.remove(), 3000);
}

/**
 * Activa o desactiva el modo POV (vista desde la butaca).
 * Recibe: activo (boolean). Muestra "Volver al estadio" y pliega el panel. Devuelve: nada.
 */
export function modoPOV(activo) {
  if (!el.volver) return;
  el.volver.hidden = !activo;
  el.raiz.classList.toggle('en-pov', !!activo);
  if (activo && el.panel) el.panel.classList.add('plegado');
}

// ---------- Internos del mapa ----------

/** Cierra la ventana del nombre si está abierta. */
function cerrarModal() {
  if (el.modal) { el.modal.remove(); el.modal = null; }
}

/** Quita la tarjeta de cuenta regresiva de una butaca. */
function cerrarContador(id) {
  const c = contadores.get(id);
  if (!c) return;
  clearInterval(c.intervalo);
  c.tarjeta.remove();
  contadores.delete(id);
}

/** Ajusta el tamaño del canvas y dibuja todas las butacas. */
function dibujarTodo() {
  pal = null;
  const cols = zonaActual.columnas;
  const anchoDisp = Math.max(200, el.marco.clientWidth - MARGEN * 2);
  // Celda mínima de 9 px para poder tocar; si cabe, se agranda hasta 16
  tam = Math.max(9, Math.min(16, Math.floor(anchoDisp / cols)));
  const ancho = cols * tam + MARGEN * 2;
  const alto = FILAS * tam + ALTO_CANCHA + MARGEN * 2 + 4;
  const dpr = window.devicePixelRatio || 1;
  const c = el.lienzo;
  c.width = Math.round(ancho * dpr);
  c.height = Math.round(alto * dpr);
  c.style.width = ancho + 'px';
  c.style.height = alto + 'px';
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, ancho, alto);

  // Franja CANCHA abajo
  const yC = MARGEN + FILAS * tam + 4;
  ctx.fillStyle = colorCSS('--superficie');
  ctx.strokeStyle = colorCSS('--verde');
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(MARGEN, yC, cols * tam, ALTO_CANCHA - 4, 6);
  else ctx.rect(MARGEN, yC, cols * tam, ALTO_CANCHA - 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = colorCSS('--verde');
  ctx.font = `600 11px ${colorCSS('--mono')}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const yTexto = yC + (ALTO_CANCHA - 4) / 2;
  const paso = Math.max(240, el.marco.clientWidth);
  for (let x = MARGEN + Math.min(paso, cols * tam) / 2; x < MARGEN + cols * tam; x += paso) {
    ctx.fillText('C A N C H A', x, yTexto);
  }

  for (let f = 0; f < FILAS; f++) for (let k = 0; k < cols; k++) pintarCelda(f, k, ctx);
}

/** Pinta una sola celda (fila, columna) del mapa. */
function pintarCelda(fila, col, ctxDado) {
  const ctx = ctxDado || el.lienzo.getContext('2d');
  const cols = zonaActual.columnas;
  const id = rejilla[fila * cols + col];
  const b = id ? butacasPorId.get(id) : null;
  const x = MARGEN + col * tam;
  const y = MARGEN + (FILAS - 1 - fila) * tam;
  ctx.clearRect(x, y, tam, tam);
  const g = tam > 10 ? 2 : 1; // separación entre butacas
  ctx.fillStyle = b ? colorDe(b) : paleta().superficie;
  ctx.globalAlpha = b ? 1 : 0.5;
  ctx.fillRect(x + g / 2, y + g / 2, tam - g, tam - g);
  ctx.globalAlpha = 1;
  if (id && id === seleccion) {
    ctx.strokeStyle = paleta().texto;
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, tam - 2, tam - 2);
  }
}

/** Convierte el toque en el canvas a butaca y avisa con alTocarButaca(id). */
function alClicMapa(e) {
  if (!zonaActual) return;
  const r = el.lienzo.getBoundingClientRect();
  const x = e.clientX - r.left - MARGEN;
  const y = e.clientY - r.top - MARGEN;
  const col = Math.floor(x / tam);
  const filaVisual = Math.floor(y / tam);
  if (col < 0 || col >= zonaActual.columnas || filaVisual < 0 || filaVisual >= FILAS) return;
  const fila = FILAS - 1 - filaVisual;
  const id = rejilla[fila * zonaActual.columnas + col];
  if (!id) return;
  const anterior = seleccion;
  seleccion = id;
  if (anterior) {
    const a = butacasPorId.get(anterior);
    if (a) pintarCelda(a.row, a.col);
  }
  pintarCelda(fila, col);
  if (ev.alTocarButaca) ev.alTocarButaca(id);
}
