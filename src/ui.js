/**
 * ui.js — La interfaz encima del 3D (v2).
 *
 * Arma: pantalla de registro (nombre, 1–10 caracteres), barra superior (logo,
 * usuario, "Volver al estadio"), un panel con el mini mapa SVG del estadio
 * (8 zonas partidas en secciones tocables) y el mapa 2D de UNA sección
 * (36 filas × ~25 columnas) que llena el ancho sin scroll horizontal.
 * El panel es hoja inferior en celular y lateral en PC (≥ 900 px), y se pliega.
 *
 * Funciones públicas (ver docs/CONTRATO.md, "Versión 2"):
 *   crearUI(raiz, eventos), pedirRegistro(nombreActual), mostrarUsuario(nombre),
 *   mostrarSeccion(zonaId, seccionId, butacas), confirmarApartado(butaca, nombre),
 *   actualizarButaca(butaca), mostrarContador(butaca), avisar(texto, tipo), modoPOV(activo)
 */
import { ZONAS, FILAS, zonaPorId, seccionesDe, seccionDe } from './zonas.js';

// ---------- Estado interno ----------
let ev = {};               // callbacks recibidos en crearUI
let el = {};               // referencias al DOM
let zonaActual = null;     // zona visible en el mapa 2D
let seccionActual = null;  // sección visible { id, zona, numero, desde, hasta }
let butacasPorId = new Map();
let rejilla = [];          // rejilla[fila * cols + (col - desde)] = id (o 0)
let seleccion = null;      // id de la butaca tocada
let celda = 12;            // lado de cada celda en px CSS
let nombreUsuario = '';
const GUTTER = 22;         // ancho para los números de fila
const ALTO_CANCHA = 24;    // alto de la franja "CANCHA"
const SEP = 2;             // separación entre butacas
const contadores = new Map(); // id → { tarjeta, intervalo }
const NS = 'http://www.w3.org/2000/svg';

// ---------- Utilidades ----------

/** Crea un elemento HTML con clase y texto opcional. */
function crear(tag, clase, texto) {
  const n = document.createElement(tag);
  if (clase) n.className = clase;
  if (texto != null) n.textContent = texto;
  return n;
}

/** Crea un elemento SVG con atributos. */
function svg(tag, attrs = {}) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  return n;
}

/** Lee una variable CSS de :root resolviendo var(--x) anidados. */
function colorCSS(nombre) {
  const cs = getComputedStyle(document.documentElement);
  let v = cs.getPropertyValue(nombre).trim();
  let vueltas = 0;
  while (v.startsWith('var(') && vueltas++ < 5) {
    v = cs.getPropertyValue(v.slice(4, v.indexOf(')')).split(',')[0].trim()).trim();
  }
  return v || '#888';
}

let pal = null; // paleta en caché
/** Devuelve los colores del mapa leídos de las variables CSS. */
function paleta() {
  if (!pal) {
    pal = { mono: colorCSS('--mono') };
    for (const n of ['libre', 'apartado', 'vendido', 'mia', 'superficie', 'texto', 'texto-suave', 'verde', 'borde']) pal[n] = colorCSS('--' + n);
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

/** Texto "Sección E3 · Fila 5 · Asiento 12" para una butaca. */
function describir(b) {
  const s = seccionDe(b.zone, b.col);
  const asiento = s ? b.col - s.desde + 1 : b.col + 1;
  return `Sección ${s ? s.id : b.zone} · Fila ${b.row + 1} · Asiento ${asiento}`;
}

// ---------- API pública ----------

/**
 * Arma toda la interfaz dentro de `raiz` (#ui).
 * Recibe: raiz (HTMLElement) y eventos { alRegistrar(nombre)→Promise<{ok,error?}>,
 *   alElegirSeccion(zonaId, seccionId), alTocarButaca(id), alReservar(id),
 *   alConfirmar(id), alVolver() }.
 * Devuelve: nada.
 */
export function crearUI(raiz, eventos = {}) {
  ev = eventos;
  raiz.innerHTML = '';

  // Barra superior
  const barra = crear('header', 'barra');
  const logo = crear('h1', 'logo');
  logo.innerHTML = 'TuButaca <b>3D</b>';
  const usuario = crear('div', 'usuario');
  usuario.hidden = true;
  usuario.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-7 8-7s8 3 8 7"/></svg>';
  const usuarioNombre = crear('span', 'usuario-nombre');
  const cambiar = crear('button', 'usuario-cambiar', 'cambiar');
  cambiar.type = 'button';
  cambiar.addEventListener('click', () => pedirRegistro(nombreUsuario));
  usuario.append(usuarioNombre, cambiar);
  const volver = crear('button', 'btn btn-volver', '← Volver al estadio');
  volver.type = 'button';
  volver.hidden = true;
  volver.addEventListener('click', () => ev.alVolver && ev.alVolver());
  barra.append(logo, usuario, volver);

  // Panel
  const panel = crear('section', 'panel');
  const asa = crear('button', 'asa');
  asa.type = 'button';
  asa.setAttribute('aria-label', 'Mostrar u ocultar el mapa');
  const cuerpo = crear('div', 'panel-cuerpo');

  const miniWrap = crear('div', 'mini-wrap');
  const mini = construirMiniMapa();
  const miniPie = crear('div', 'mini-pie');
  miniPie.innerHTML = '<span class="etiqueta-mono">Tocá una sección del estadio</span>';
  miniWrap.append(mini, miniPie);

  const seccion = crear('div', 'seccion');
  seccion.hidden = true;
  const cab = crear('div', 'sec-cab');
  const titulo = crear('h2', 'sec-titulo');
  const libres = crear('span', 'libres', '0 libres');
  cab.append(titulo, libres);
  const nav = crear('div', 'sec-nav');
  const ant = crear('button', 'btn btn-sec', '‹ Sección anterior');
  const sig = crear('button', 'btn btn-sec', 'Siguiente ›');
  ant.type = sig.type = 'button';
  ant.addEventListener('click', () => moverSeccion(-1));
  sig.addEventListener('click', () => moverSeccion(1));
  nav.append(ant, sig);
  const leyenda = crear('div', 'leyenda');
  for (const [clase, txt] of [['libre', 'Libre'], ['apartado', 'Apartado'], ['vendido', 'Vendido'], ['mia', 'Mía']]) {
    const it = crear('span', 'ley');
    it.append(crear('i', 'punto ' + clase), document.createTextNode(txt));
    leyenda.append(it);
  }
  const marco = crear('div', 'mapa-marco');
  const lienzo = crear('canvas', 'mapa');
  marco.append(lienzo);
  seccion.append(cab, nav, leyenda, marco);

  cuerpo.append(miniWrap, seccion);
  panel.append(asa, cuerpo);

  const pilaContadores = crear('div', 'contadores');
  const toasts = crear('div', 'toasts');
  toasts.setAttribute('aria-live', 'polite');

  const leyenda3d = crear('div', 'leyenda leyenda-3d');
  for (const [clase, txt] of [['libre', 'Libre'], ['apartado', 'Apartada'], ['vendido', 'Vendida'], ['mia', 'Mía']]) {
    const it = crear('span', 'ley');
    it.append(crear('i', 'punto ' + clase), document.createTextNode(txt));
    leyenda3d.append(it);
  }
  barra.append(leyenda3d);

  raiz.append(barra, panel, pilaContadores, toasts);
  el = { raiz, barra, usuario, usuarioNombre, volver, panel, asa, mini, miniPie, seccion, titulo, libres, ant, sig, marco, lienzo, pilaContadores, toasts };

  lienzo.addEventListener('click', alClicMapa);
  asa.addEventListener('click', () => panel.classList.toggle('plegado'));
  // Redibujar si cambia el ancho disponible (giro de pantalla, panel plegado/abierto)
  // Redibuja solo si cambia el ancho de verdad (evita el bucle barra de scroll ↔ tamaño del mapa).
  let anchoPrevio = 0;
  if (window.ResizeObserver) new ResizeObserver(() => {
    const w = marco.clientWidth;
    if (lienzo.style.width && Math.abs(w - anchoPrevio) < 24) return;
    anchoPrevio = w;
    if (seccionActual) dibujarTodo();
  }).observe(marco);
}

/** Mini estadio SVG (gradería ovalada con butacas que parpadean) + boleto con el nombre en vivo. */
function crearBoleto() {
  const caja = crear('div', 'portada-visual');
  let pts = '';
  for (let anillo = 0; anillo < 3; anillo++) {
    const rx = 150 - anillo * 20, ry = 78 - anillo * 11, n = 34 - anillo * 5;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = (180 + Math.cos(a) * rx).toFixed(1), y = (95 + Math.sin(a) * ry).toFixed(1);
      const k = (i * 7 + anillo * 3) % 11;
      const c = k === 0 ? 'ambar' : k < 4 ? 'gris' : 'verde';
      pts += `<circle class="bt ${c}" style="--d:${(k * 0.37).toFixed(2)}s" cx="${x}" cy="${y}" r="3.3"/>`;
    }
  }
  caja.innerHTML = `<svg class="estadio-mini" viewBox="0 0 360 190" aria-hidden="true">
    <ellipse cx="180" cy="95" rx="166" ry="90" class="est-borde"/>
    <rect x="124" y="64" width="112" height="62" rx="8" class="est-cancha"/>
    <line x1="180" y1="64" x2="180" y2="126" class="est-linea"/><circle cx="180" cy="95" r="10" class="est-linea"/>${pts}</svg>`;
  const boleto = crear('div', 'boleto');
  const nombre = crear('b', 'boleto-nombre', 'TU NOMBRE');
  const cab = crear('div', 'boleto-cab');
  cab.append(crear('span', '', 'TUBUTACA 3D'), crear('span', '', 'ENTRADA'));
  const cuerpo = crear('div', 'boleto-cuerpo');
  const titular = crear('div', 'boleto-titular');
  titular.append(crear('small', '', 'TITULAR'), nombre);
  const datos = crear('div', 'boleto-datos');
  datos.append(crear('span', '', 'ZONA · —'), crear('span', '', 'SECCIÓN · —'), crear('span', '', 'BUTACA · —'));
  cuerpo.append(titular, datos);
  boleto.append(cab, cuerpo, crear('div', 'boleto-barras'));
  caja.append(boleto);
  return { caja, nombre };
}

/**
 * Muestra la pantalla de registro a pantalla completa.
 * Recibe: nombreActual (string, opcional; si existe se puede cancelar).
 * Al pulsar "Entrar" llama a alRegistrar(nombre); si ok se cierra, si no muestra el error.
 * Devuelve: nada.
 */
export function pedirRegistro(nombreActual = '') {
  if (!el.raiz) return;
  cerrarRegistro();
  const fondo = crear('div', 'registro');
  const form = crear('form', 'registro-tarjeta');
  form.noValidate = true;
  const logo = crear('h2', 'registro-logo');
  logo.innerHTML = 'TuButaca <b>3D</b>';
  const pasos = crear('ol', 'pasos');
  [
    'Escribí tu nombre',
    'Elegí zona y sección',
    'Tocá una butaca verde y confirmá en 2 min · máx. 2',
  ].forEach((t, i) => {
    const li = crear('li');
    li.append(crear('span', 'num', String(i + 1)), crear('span', '', t));
    pasos.append(li);
  });
  // Qué significa cada color, antes de ver el estadio.
  const colores = crear('div', 'colores');
  colores.append(crear('span', 'etiqueta-mono', 'Colores de las butacas'));
  for (const [clase, titulo, detalle] of [
    ['libre', 'Verde', 'Libre: tocala para apartarla'],
    ['apartado', 'Ámbar', 'Apartada: alguien la tiene 2 min'],
    ['vendido', 'Gris', 'Vendida: ya tiene dueño'],
  ]) {
    const fila = crear('div', 'color-fila');
    const txt = crear('span', '');
    txt.append(crear('b', '', titulo + ' · '), document.createTextNode(detalle));
    fila.append(crear('i', 'punto grande ' + clase), txt);
    colores.append(fila);
  }
  const contexto = crear('p', 'contexto',
    'Inspirado en el Estadio Cuscatlán (San Salvador): gradería ovalada de un nivel con 44,836 butacas alrededor de una cancha de 105 × 68 m. Es una aproximación, no el plano oficial.');
  const campo = crear('label', 'campo');
  const input = crear('input', 'entrada');
  input.type = 'text';
  input.maxLength = 10;
  input.autocomplete = 'given-name';
  input.placeholder = 'Ej: Maria';
  input.value = nombreActual || '';
  const pie = crear('div', 'campo-pie');
  const error = crear('span', 'campo-error', '');
  error.setAttribute('role', 'alert');
  const cuenta = crear('span', 'etiqueta-mono', '0/10');
  pie.append(error, cuenta);
  campo.append(crear('span', '', 'Tu nombre (1 a 10 caracteres)'), input, pie);
  const entrar = crear('button', 'btn btn-pri btn-portada', 'Entrar al estadio');
  entrar.type = 'submit';
  form.classList.add('portada');
  const boleto = crearBoleto();
  const izq = crear('div', 'portada-izq');
  const gancho = crear('h3', 'registro-titulo');
  gancho.innerHTML = 'Reservá tu butaca <em>en vivo</em> y mirá la cancha desde tu asiento';
  izq.append(logo, crear('span', 'registro-etiqueta', 'BUILDER DAY · SAN SALVADOR'), gancho, boleto.caja);
  const der = crear('div', 'portada-der');
  const detalles = crear('div', 'portada-detalles');
  detalles.append(crear('span', 'etiqueta-mono', 'Cómo funciona'), pasos, colores, contexto);
  der.append(campo, entrar);
  form.append(izq, der, detalles);
  if (nombreActual) {
    const c = crear('button', 'registro-cerrar', 'Cancelar');
    c.type = 'button';
    c.addEventListener('click', cerrarRegistro);
    form.append(c);
  }
  fondo.append(form);
  el.raiz.append(fondo);
  el.registro = fondo;

  const valido = () => { const v = input.value.trim(); return v.length >= 1 && v.length <= 10; };
  const actualizar = () => {
    cuenta.textContent = `${input.value.length}/10`; error.textContent = '';
    const v = input.value.trim();
    boleto.nombre.textContent = v ? v.toUpperCase() : 'TU NOMBRE';
    boleto.nombre.classList.toggle('vacio', !v);
    boleto.caja.classList.toggle('listo', !!v);
  };
  input.addEventListener('input', actualizar);
  actualizar();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (entrar.disabled) return;
    if (!valido()) { error.textContent = 'Usá de 1 a 10 caracteres'; input.focus(); return; }
    entrar.disabled = true;
    entrar.textContent = 'Registrando…';
    let res;
    try { res = ev.alRegistrar ? await ev.alRegistrar(input.value.trim()) : { ok: true }; }
    catch { res = { ok: false, error: 'red' }; }
    if (res && res.ok) { cerrarRegistro(); return; }
    entrar.disabled = false;
    entrar.textContent = 'Entrar al estadio';
    error.textContent = res && res.error === 'nombre' ? 'Usá de 1 a 10 caracteres' : 'No se pudo registrar, probá de nuevo';
  });
  setTimeout(() => input.focus(), 50);
}

/**
 * Muestra el nombre registrado en la barra (con la opción "cambiar").
 * Recibe: nombre (string). Devuelve: nada.
 */
export function mostrarUsuario(nombre) {
  nombreUsuario = nombre || '';
  if (!el.usuario) return;
  el.usuarioNombre.textContent = nombreUsuario;
  el.usuario.hidden = !nombreUsuario;
}

/**
 * Dibuja el mapa 2D de UNA sección.
 * Recibe: zonaId ('A'..'H'), seccionId ('E3') y butacas (todas las de la zona;
 * se filtran por las columnas de la sección). Devuelve: nada.
 */
export function mostrarSeccion(zonaId, seccionId, butacas = []) {
  const zona = zonaPorId(zonaId);
  const sec = seccionesDe(zonaId).find((s) => s.id === seccionId);
  if (!zona || !sec || !el.panel) return;
  zonaActual = zona;
  seccionActual = sec;
  const cols = sec.hasta - sec.desde;
  butacasPorId = new Map();
  rejilla = new Array(FILAS * cols).fill(0);
  for (const b of butacas) {
    if (b.col < sec.desde || b.col >= sec.hasta || b.row < 0 || b.row >= FILAS) continue;
    butacasPorId.set(b.id, b);
    rejilla[b.row * cols + (b.col - sec.desde)] = b.id;
  }
  seleccion = null;
  marcarActiva(zonaId, seccionId);
  el.titulo.textContent = `Zona ${zona.id} · ${zona.nombre} — Sección ${sec.id}`;
  const lista = seccionesDe(zonaId);
  const i = lista.findIndex((s) => s.id === seccionId);
  el.ant.disabled = i <= 0;
  el.sig.disabled = i >= lista.length - 1;
  el.seccion.hidden = false;
  el.panel.classList.remove('plegado');
  actualizarLibres();
  dibujarTodo();
}

/**
 * Repinta una butaca en el mapa (si está en la sección visible), actualiza el
 * contador de libres y cierra su tarjeta de cuenta regresiva si ya no está apartada.
 * Recibe: butaca (objeto Butaca). Devuelve: nada.
 */
export function actualizarButaca(b) {
  if (!b) return;
  const cont = contadores.get(b.id);
  if (cont && b.status !== 'apartado') {
    if (b.status === 'vendido' && b.mine) avisar('¡Butaca confirmada!', 'ok');
    cerrarContador(b.id);
  }
  if (!seccionActual || b.zone !== seccionActual.zona) return;
  if (b.col < seccionActual.desde || b.col >= seccionActual.hasta) return;
  const previa = butacasPorId.get(b.id);
  butacasPorId.set(b.id, previa ? { ...previa, ...b } : b);
  rejilla[b.row * (seccionActual.hasta - seccionActual.desde) + (b.col - seccionActual.desde)] = b.id;
  pintarCelda(b.row, b.col - seccionActual.desde);
  actualizarLibres();
}

/**
 * Ventana corta para confirmar el apartado.
 * Recibe: butaca y nombre registrado. "Apartar" llama a alReservar(id). Devuelve: nada.
 */
export function confirmarApartado(b, nombre) {
  cerrarModal();
  const fondo = crear('div', 'modal-fondo');
  const caja = crear('div', 'modal');
  caja.setAttribute('role', 'dialog');
  caja.setAttribute('aria-modal', 'true');
  const texto = crear('p', 'modal-texto');
  texto.append(`Apartar `, crear('strong', '', `Sección ${(seccionDe(b.zone, b.col) || { id: b.zone }).id} · Fila ${b.row + 1} · Asiento ${asientoDe(b)}`), ' a nombre de ', crear('strong', 'nombre', nombre || ''));
  const botones = crear('div', 'modal-botones');
  const cancelar = crear('button', 'btn btn-sec', 'Cancelar');
  const apartar = crear('button', 'btn btn-pri', 'Apartar');
  cancelar.type = apartar.type = 'button';
  botones.append(cancelar, apartar);
  caja.append(crear('h3', 'modal-titulo', 'Apartá tu butaca'), texto, botones);
  fondo.append(caja);
  el.raiz.append(fondo);
  el.modal = fondo;
  cancelar.addEventListener('click', cerrarModal);
  fondo.addEventListener('click', (e) => { if (e.target === fondo) cerrarModal(); });
  apartar.addEventListener('click', () => { cerrarModal(); if (ev.alReservar) ev.alReservar(b.id); });
  apartar.focus();
}

/**
 * Tarjeta con cuenta regresiva (mm:ss) hasta held_until y botón "Confirmar".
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
    reloj.textContent = `${String(Math.floor(resta / 60)).padStart(2, '0')}:${String(resta % 60).padStart(2, '0')}`;
    reloj.classList.toggle('urgente', resta <= 20);
  };
  const registro = { tarjeta: t, intervalo: setInterval(tic, 1000) };
  contadores.set(b.id, registro);
  tic();
}

/**
 * Mensaje corto que desaparece solo.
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
 * Aviso grande en el centro de la pantalla (por ejemplo, "Butaca ocupada").
 * Recibe: titulo y detalle opcional. Se cierra solo o al tocarlo. Devuelve: nada.
 */
export function avisarCentro(titulo, detalle = '') {
  if (!el.raiz) return;
  el.raiz.querySelector('.aviso-centro')?.remove();
  const caja = crear('div', 'aviso-centro');
  caja.setAttribute('role', 'alert');
  caja.append(crear('strong', '', titulo));
  if (detalle) caja.append(crear('span', '', detalle));
  caja.addEventListener('click', () => caja.remove());
  el.raiz.append(caja);
  setTimeout(() => caja.classList.add('saliendo'), 2200);
  setTimeout(() => caja.remove(), 2600);
}

/**
 * Activa o desactiva el modo POV (vista desde la butaca).
 * Recibe: activo (boolean). Muestra "Volver al estadio" y pliega el panel. Devuelve: nada.
 */
export function modoPOV(activo) {
  if (!el.volver) return;
  el.volver.hidden = !activo;
  el.raiz.classList.toggle('en-pov', !!activo);
  // El menú queda siempre visible: en celular el estadio va arriba y el menú abajo.
  if (window.innerWidth >= 900) el.panel.classList.toggle('plegado', !!activo);
}

// ---------- Internos ----------

/** Número de asiento (1-based) dentro de su sección. */
function asientoDe(b) {
  const s = seccionDe(b.zone, b.col);
  return s ? b.col - s.desde + 1 : b.col + 1;
}

/** Cierra la pantalla de registro. */
function cerrarRegistro() {
  if (el.registro) { el.registro.remove(); el.registro = null; }
}

/** Cierra la ventana de confirmación. */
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

/** Va a la sección anterior (-1) o siguiente (+1) dentro de la zona. */
function moverSeccion(d) {
  if (!seccionActual) return;
  const lista = seccionesDe(seccionActual.zona);
  const i = lista.findIndex((s) => s.id === seccionActual.id) + d;
  if (i < 0 || i >= lista.length) return;
  marcarActiva(seccionActual.zona, lista[i].id);
  if (ev.alElegirSeccion) ev.alElegirSeccion(seccionActual.zona, lista[i].id);
}

/** Cuenta las butacas libres de la sección visible y actualiza la etiqueta. */
function actualizarLibres() {
  let n = 0;
  for (const b of butacasPorId.values()) if (b.status === 'libre') n++;
  el.libres.textContent = `${n} ${n === 1 ? 'libre' : 'libres'}`;
}

/** Resalta en el mini mapa la sección activa (y su zona) y escribe el pie. */
function marcarActiva(zonaId, seccionId) {
  for (const p of el.mini.querySelectorAll('.seg')) {
    p.classList.toggle('activa', p.dataset.sec === seccionId);
    p.classList.toggle('zona-act', p.dataset.zona === zonaId);
  }
  for (const t of el.mini.querySelectorAll('.letra')) t.classList.toggle('act', t.dataset.zona === zonaId);
  const z = zonaPorId(zonaId);
  el.miniPie.innerHTML = '';
  const b = crear('b', '', `Sección ${seccionId}`);
  el.miniPie.append(`Zona ${zonaId} · ${z.nombre} · `, b);
}

/** Construye el mini mapa SVG: óvalo, cancha y las 8 zonas partidas en secciones. */
function construirMiniMapa() {
  const RX = 84, RY = 60, R0 = 0.6, R1 = 1;
  const pt = (a, r) => {
    const rad = (a * Math.PI) / 180;
    return [(RX * r * Math.cos(rad)).toFixed(2), (-RY * r * Math.sin(rad)).toFixed(2)];
  };
  const s = svg('svg', { class: 'mini', viewBox: '-100 -76 200 152', role: 'group', 'aria-label': 'Mapa del estadio' });
  s.append(svg('ellipse', { class: 'cancha', rx: RX * 0.5, ry: RY * 0.5 }));
  const txt = svg('text', { class: 'cancha-txt' });
  txt.textContent = 'CANCHA';
  s.append(txt);
  for (const z of ZONAS) {
    const span = z.hasta - z.desde;
    for (const sec of seccionesDe(z.id)) {
      const a0 = z.desde + (sec.desde / z.columnas) * span + 0.7;
      const a1 = z.desde + (sec.hasta / z.columnas) * span - 0.7;
      const pasos = Math.max(2, Math.ceil((a1 - a0) / 4));
      const puntos = [];
      for (let i = 0; i <= pasos; i++) puntos.push(pt(a0 + ((a1 - a0) * i) / pasos, R1));
      for (let i = pasos; i >= 0; i--) puntos.push(pt(a0 + ((a1 - a0) * i) / pasos, R0));
      const p = svg('path', { class: 'seg', d: 'M' + puntos.map((q) => q.join(',')).join('L') + 'Z' });
      p.dataset.sec = sec.id;
      p.dataset.zona = z.id;
      const tt = svg('title');
      tt.textContent = `Sección ${sec.id} · ${z.nombre}`;
      p.append(tt);
      p.addEventListener('click', () => {
        marcarActiva(z.id, sec.id);
        if (ev.alElegirSeccion) ev.alElegirSeccion(z.id, sec.id);
      });
      s.append(p);
    }
    const [lx, ly] = pt((z.desde + z.hasta) / 2, 1.15);
    const l = svg('text', { class: 'letra', x: lx, y: ly });
    l.dataset.zona = z.id;
    l.textContent = z.id;
    s.append(l);
  }
  return s;
}

/** Ajusta el canvas al ancho del contenedor y dibuja la sección completa. */
function dibujarTodo() {
  if (!seccionActual) return;
  pal = null;
  const cols = seccionActual.hasta - seccionActual.desde;
  const disp = el.marco.clientWidth;
  if (disp < 100) return; // oculto: se redibuja cuando el ResizeObserver avise
  celda = Math.max(8, Math.min(30, (disp - GUTTER) / cols));
  const ancho = Math.floor(GUTTER + cols * celda);
  const alto = Math.ceil(FILAS * celda + 6 + ALTO_CANCHA);
  const dpr = window.devicePixelRatio || 1;
  const c = el.lienzo;
  c.width = Math.round(ancho * dpr);
  c.height = Math.round(alto * dpr);
  c.style.width = ancho + 'px';
  c.style.height = alto + 'px';
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, ancho, alto);
  const p = paleta();

  // Números de fila cada 5 (fila 1 abajo, junto a la cancha)
  ctx.fillStyle = p['texto-suave'];
  ctx.font = `10px ${p.mono}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let f = 0; f < FILAS; f++) {
    if (f === 0 || (f + 1) % 5 === 0) ctx.fillText(String(f + 1), GUTTER - 5, (FILAS - 1 - f) * celda + celda / 2);
  }

  // Franja CANCHA abajo
  const yC = FILAS * celda + 6;
  ctx.fillStyle = p.superficie;
  ctx.strokeStyle = p.verde;
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(GUTTER, yC, cols * celda, ALTO_CANCHA - 2, 6);
  else ctx.rect(GUTTER, yC, cols * celda, ALTO_CANCHA - 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = p.verde;
  ctx.font = `600 11px ${p.mono}`;
  ctx.textAlign = 'center';
  ctx.fillText('C A N C H A', GUTTER + (cols * celda) / 2, yC + (ALTO_CANCHA - 2) / 2);

  for (let f = 0; f < FILAS; f++) for (let k = 0; k < cols; k++) pintarCelda(f, k, ctx);
}

/** Pinta una celda (fila, columna relativa a la sección). */
function pintarCelda(fila, k, ctxDado) {
  const ctx = ctxDado || el.lienzo.getContext('2d');
  const cols = seccionActual.hasta - seccionActual.desde;
  const id = rejilla[fila * cols + k];
  const b = id ? butacasPorId.get(id) : null;
  const x = GUTTER + k * celda;
  const y = (FILAS - 1 - fila) * celda;
  const p = paleta();
  ctx.clearRect(x, y, celda, celda);
  ctx.fillStyle = b ? colorDe(b) : p.superficie;
  ctx.globalAlpha = b ? 1 : 0.5;
  const lado = celda - SEP;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x + SEP / 2, y + SEP / 2, lado, lado, Math.min(3, lado / 3));
  else ctx.rect(x + SEP / 2, y + SEP / 2, lado, lado);
  ctx.fill();
  ctx.globalAlpha = 1;
  if (id && id === seleccion) {
    ctx.strokeStyle = p.texto;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

/** Convierte el toque en el canvas a una butaca y avisa con alTocarButaca(id). */
function alClicMapa(e) {
  if (!seccionActual) return;
  const cols = seccionActual.hasta - seccionActual.desde;
  const r = el.lienzo.getBoundingClientRect();
  const k = Math.floor((e.clientX - r.left - GUTTER) / celda);
  const visual = Math.floor((e.clientY - r.top) / celda);
  if (k < 0 || k >= cols || visual < 0 || visual >= FILAS) return;
  const fila = FILAS - 1 - visual;
  const id = rejilla[fila * cols + k];
  if (!id) return;
  const anterior = seleccion;
  seleccion = id;
  if (anterior) {
    const a = butacasPorId.get(anterior);
    if (a) pintarCelda(a.row, a.col - seccionActual.desde);
  }
  pintarCelda(fila, k);
  if (ev.alTocarButaca) ev.alTocarButaca(id);
}
