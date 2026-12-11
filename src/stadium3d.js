/**
 * stadium3d.js — El estadio en 3D.
 *
 * Dibuja una gradería ovalada de un nivel alrededor de una cancha de 105 × 68 m
 * con 44,836 butacas en 8 zonas (ver src/zonas.js). Cada zona es un solo
 * InstancedMesh (una caja baja por butaca, color por instancia) para que corra
 * fluido en celular.
 *
 * Convención de ejes (metros):
 *   +x = este, −x = oeste, −z = norte, +z = sur, +y = arriba.
 *   El eje largo de la cancha (105 m) va norte-sur (eje z); el ancho (68 m) en x.
 *   Un ángulo θ de zonas.js (0° = este, 90° = norte, antihorario visto desde
 *   arriba) se convierte así:  x = Rx·cos θ,  z = −Rz·sin θ.
 *
 * Gradería: fila 0 = la más cercana a la cancha (óvalo Rx = 60, Rz = 75).
 * Cada fila sube 0.45 m y se aleja 0.8 m.
 *
 * Ids: se numeran desde 1 en el orden de ZONAS; dentro de cada zona por fila
 * y luego por columna. Es el mismo orden que usa la base de datos.
 *
 * Funciones públicas (ver docs/CONTRATO.md):
 *   crearEstadio(contenedor, opciones), pintarButacas(butacas),
 *   verDesde(id), vistaGeneral(), posicionButaca(zona, fila, col),
 *   idDe(zona, fila, col), ubicacionDe(id), enfocarSeccion(zonaId, seccionId)
 */
import * as THREE from 'three';
import { ZONAS, FILAS, seccionesDe } from './zonas.js';

// ---------- Medidas ----------
const RADIO_X = 60;          // radio del óvalo en x para la fila 0
const RADIO_Z = 75;          // radio del óvalo en z para la fila 0
const PASO_FILA = 0.8;       // cuánto se aleja cada fila (m)
const ALTO_FILA = 0.45;      // cuánto sube cada fila (m)
const PASILLO = 0.5;         // grados libres en cada borde de zona (pasillos)
const OJOS = 1.2;            // altura de los ojos sobre la butaca (m)
const LARGO = 105;
const ANCHO = 68;

// ---------- Índices de ids ----------
// Primer id - 1 de cada zona, en el orden de ZONAS.
const INICIO = [];
{
  let acumulado = 0;
  for (const z of ZONAS) {
    INICIO.push(acumulado);
    acumulado += z.total;
  }
}
const indiceZona = (zona) => ZONAS.findIndex((z) => z.id === (typeof zona === 'string' ? zona : zona.id));

/**
 * idDe(zona, fila, col) — id de base de datos de una butaca.
 * Recibe la letra de zona ('A'..'H'), fila (0..35) y columna (0..columnas-1).
 * Devuelve el id numérico (1..44836) o null si no existe.
 */
export function idDe(zona, fila, col) {
  const i = indiceZona(zona);
  if (i < 0) return null;
  const z = ZONAS[i];
  const local = fila * z.columnas + col;
  if (fila < 0 || col < 0 || col >= z.columnas || local >= z.total) return null;
  return INICIO[i] + local + 1;
}

/**
 * ubicacionDe(id) — inverso de idDe.
 * Recibe un id (1..44836) y devuelve { zona, fila, col } o null si no existe.
 */
export function ubicacionDe(id) {
  const n = Number(id) - 1;
  for (let i = ZONAS.length - 1; i >= 0; i--) {
    if (n >= INICIO[i]) {
      const z = ZONAS[i];
      const local = n - INICIO[i];
      if (local >= z.total) return null;
      return { zona: z.id, fila: Math.floor(local / z.columnas), col: local % z.columnas };
    }
  }
  return null;
}

// Ángulo (radianes) de una columna dentro de su zona.
function anguloColumna(z, col) {
  const desde = z.desde + PASILLO;
  const span = z.hasta - z.desde - 2 * PASILLO;
  return THREE.MathUtils.degToRad(desde + ((col + 0.5) / z.columnas) * span);
}

/**
 * posicionButaca(zona, fila, col) — centro del asiento en metros.
 * Recibe la letra de zona, fila y columna. Devuelve { x, y, z }.
 */
export function posicionButaca(zona, fila, col) {
  const z = ZONAS[indiceZona(zona)];
  const a = anguloColumna(z, col);
  const off = fila * PASO_FILA;
  return {
    x: (RADIO_X + off) * Math.cos(a),
    y: fila * ALTO_FILA + 0.2,
    z: -(RADIO_Z + off) * Math.sin(a),
  };
}

// ---------- Colores (desde las variables CSS) ----------
function leerColor(nombre, defecto) {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(nombre).trim();
    if (v && !v.startsWith('var(')) return new THREE.Color(v);
  } catch (e) { /* sin CSS: usamos el valor por defecto */ }
  return new THREE.Color(defecto);
}
let COLORES = null;
function cargarColores() {
  COLORES = {
    libre: leerColor('--libre', '#3ecf8e'),
    apartado: leerColor('--apartado', '#f5a524'),
    vendido: leerColor('--vendido', '#3a3a3a'),
    mine: leerColor('--mia', '#a8f0cc'),
    fondo: leerColor('--fondo', '#121212'),
    verde: leerColor('--verde', '#3ecf8e'),
  };
}

// ---------- Estado del módulo ----------
let renderer, scene, camera, contenedorEl, raycaster;
let mallas = [];          // un InstancedMesh por zona (mismo orden que ZONAS)
let halo, rayo;           // marcador de la butaca elegida
let alTocar = null;
let modo = 'general';     // 'general' | 'pov'
let base = [];            // color de estado por zona (Float32Array rgb por butaca)
let foco = null;          // sección resaltada: { zi, desde, hasta } o null
let contorno = null;      // grupo con la franja verde de la sección
const centroOrbita = new THREE.Vector3(); // punto al que mira la vista general

// Órbita de la vista general.
const orbita = { theta: 0.6, phi: 0.95, dist: 190 };
// Vista desde la butaca.
const pov = { ojo: new THREE.Vector3(), yawBase: 0, pitchBase: 0, yaw: 0, pitch: 0, fov: 70 };
// Cámara suavizada: posición y punto al que mira actuales.
const camPos = new THREE.Vector3(150, 150, 150);
const camMira = new THREE.Vector3();

/**
 * crearEstadio(contenedor, { alTocarButaca }) — arma la escena 3D.
 * Recibe el elemento HTML donde dibujar y un callback alTocarButaca(id) que se
 * llama cuando el usuario toca (no arrastra) una butaca. No devuelve nada.
 */
export function crearEstadio(contenedor, { alTocarButaca } = {}) {
  contenedorEl = contenedor;
  alTocar = alTocarButaca || null;
  cargarColores();

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(COLORES.fondo);
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.touchAction = 'none';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  contenedor.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.background = COLORES.fondo.clone();
  scene.fog = new THREE.Fog(COLORES.fondo, 180, 520);

  camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1200);
  raycaster = new THREE.Raycaster();

  scene.add(new THREE.AmbientLight(0xcfe0ff, 1.3));
  const sol = new THREE.DirectionalLight(0xffffff, 1.4);
  sol.position.set(-80, 160, 60);
  scene.add(sol);

  construirCancha();
  construirGraderia();
  construirButacas();
  construirHalo();
  construirBanderas();

  ajustarTamano();
  if (window.ResizeObserver) new ResizeObserver(ajustarTamano).observe(contenedor);
  window.addEventListener('resize', ajustarTamano);

  instalarControles(renderer.domElement);
  vistaGeneral();
  camPos.copy(posicionOrbita());
  renderer.setAnimationLoop(cuadro);
}

// ---------- Construcción de la escena ----------
function construirCancha() {
  // Pasto alrededor (más oscuro) y cancha.
  const entorno = new THREE.Mesh(
    new THREE.PlaneGeometry(2 * RADIO_X + 4, 2 * RADIO_Z + 4),
    new THREE.MeshLambertMaterial({ color: 0x14301f })
  );
  entorno.rotation.x = -Math.PI / 2;
  entorno.position.y = -0.05;
  scene.add(entorno);

  // Franjas de corte de pasto (10 franjas a lo largo).
  const franjas = 10;
  for (let i = 0; i < franjas; i++) {
    const f = new THREE.Mesh(
      new THREE.PlaneGeometry(ANCHO, LARGO / franjas),
      new THREE.MeshLambertMaterial({ color: i % 2 ? 0x1f6b3f : 0x237a48 })
    );
    f.rotation.x = -Math.PI / 2;
    f.position.set(0, 0, -LARGO / 2 + (i + 0.5) * (LARGO / franjas));
    scene.add(f);
  }

  // Líneas blancas.
  const p = [];
  const y = 0.03;
  const seg = (x1, z1, x2, z2) => p.push(x1, y, z1, x2, y, z2);
  const rect = (x1, z1, x2, z2) => { seg(x1, z1, x2, z1); seg(x2, z1, x2, z2); seg(x2, z2, x1, z2); seg(x1, z2, x1, z1); };
  const hx = ANCHO / 2, hz = LARGO / 2;
  rect(-hx, -hz, hx, hz);                 // borde
  seg(-hx, 0, hx, 0);                     // media cancha
  const circ = (r, n = 48) => {
    for (let i = 0; i < n; i++) {
      const a1 = (i / n) * Math.PI * 2, a2 = ((i + 1) / n) * Math.PI * 2;
      seg(r * Math.cos(a1), r * Math.sin(a1), r * Math.cos(a2), r * Math.sin(a2));
    }
  };
  circ(9.15);                              // círculo central
  for (const s of [-1, 1]) {
    rect(-20.16, s * hz, 20.16, s * (hz - 16.5)); // área grande
    rect(-9.16, s * hz, 9.16, s * (hz - 5.5));    // área chica
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  scene.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xffffff })));
}

function construirGraderia() {
  // Perfil escalonado (desplazamiento radial, altura) que se barre alrededor del óvalo.
  const perfil = [[-0.45, -0.1], [-0.45, -0.05]];
  for (let f = 0; f < FILAS; f++) {
    const r = f * PASO_FILA, h = f * ALTO_FILA;
    perfil.push([r - 0.4, h], [r + 0.4, h]);
  }
  const rFin = (FILAS - 1) * PASO_FILA + 0.4;
  const hFin = (FILAS - 1) * ALTO_FILA;
  perfil.push([rFin, hFin + 2.5], [rFin + 0.6, hFin + 2.5], [rFin + 0.6, -0.1]);

  const N = 256;
  const pos = [];
  const idx = [];
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    for (const [dr, h] of perfil) pos.push((RADIO_X + dr) * c, h, -(RADIO_Z + dr) * s);
  }
  const P = perfil.length;
  for (let i = 0; i < N; i++) {
    for (let k = 0; k < P - 1; k++) {
      const a = i * P + k, b = (i + 1) * P + k;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g = g.toNonIndexed();
  g.computeVertexNormals();
  const malla = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0x232323, side: THREE.DoubleSide }));
  scene.add(malla);
}

function construirButacas() {
  const geo = new THREE.BoxGeometry(0.32, 0.4, 0.38);
  geo.translate(0, -0.0, 0);
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const tmp = new THREE.Object3D();
  mallas = ZONAS.map((z, zi) => {
    const m = new THREE.InstancedMesh(geo, mat, z.total);
    for (let i = 0; i < z.total; i++) {
      const fila = Math.floor(i / z.columnas), col = i % z.columnas;
      const p = posicionButaca(z.id, fila, col);
      tmp.position.set(p.x, p.y, p.z);
      tmp.lookAt(0, p.y, 0);
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
      m.setColorAt(i, COLORES.vendido);
    }
    base[zi] = new Float32Array(z.total * 3);
    for (let i = 0; i < z.total; i++) COLORES.vendido.toArray(base[zi], i * 3);
    m.instanceMatrix.needsUpdate = true;
    m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
    m.userData.zona = zi;
    scene.add(m);
    return m;
  });
}

// ---------- Banderas (estilo plano) ----------

/** Bandera de El Salvador simplificada: azul-blanco-azul con un emblema plano. */
function dibujarBanderaSV(ctx, x, y, w, h) {
  ctx.fillStyle = '#0f47af'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y + h / 3, w, h / 3);
  // Emblema plano: triángulo dorado con un círculo verde, sin detalles.
  const cx = x + w / 2, cy = y + h / 2, r = h / 7;
  ctx.fillStyle = '#e2b53e';
  ctx.beginPath(); ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r * 1.05, cy + r * 0.75); ctx.lineTo(cx - r * 1.05, cy + r * 0.75); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#2f8f4e';
  ctx.beginPath(); ctx.arc(cx, cy + r * 0.25, r * 0.32, 0, Math.PI * 2); ctx.fill();
}

/** Rayo plano verde estilo Supabase (dibujado a mano con polígonos simples). */
function dibujarRayo(ctx, x, y, s) {
  ctx.fillStyle = '#3ecf8e';
  ctx.beginPath();
  ctx.moveTo(x + s * 0.58, y);
  ctx.lineTo(x + s * 0.08, y + s * 0.6);
  ctx.lineTo(x + s * 0.5, y + s * 0.6);
  ctx.lineTo(x + s * 0.42, y + s);
  ctx.lineTo(x + s * 0.92, y + s * 0.4);
  ctx.lineTo(x + s * 0.5, y + s * 0.4);
  ctx.closePath(); ctx.fill();
}

/** Textura de un canvas 2D. */
function textura(w, h, dibujo) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  dibujo(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Banderitas en mástiles alrededor del borde de la gradería (El Salvador y
 * verde Supabase intercalados) y un cartel en el cielo con la bandera de
 * El Salvador y el rayo de Supabase, siempre de frente a la cámara.
 */
function construirBanderas() {
  const texSV = textura(192, 120, (ctx, w, h) => dibujarBanderaSV(ctx, 0, 0, w, h));
  const texSB = textura(192, 120, (ctx, w, h) => {
    ctx.fillStyle = '#1c1c1c'; ctx.fillRect(0, 0, w, h);
    dibujarRayo(ctx, w / 2 - 40, h / 2 - 40, 80);
  });
  const geoTela = new THREE.PlaneGeometry(6, 3.75);
  const geoMastil = new THREE.CylinderGeometry(0.12, 0.12, 10, 6);
  const matMastil = new THREE.MeshLambertMaterial({ color: 0x9a9a9a });
  const borde = FILAS * PASO_FILA + 2;
  const altura = FILAS * ALTO_FILA;
  const N = 16;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const x = (RADIO_X + borde) * Math.cos(a);
    const z = -(RADIO_Z + borde) * Math.sin(a);
    const mastil = new THREE.Mesh(geoMastil, matMastil);
    mastil.position.set(x, altura + 5, z);
    scene.add(mastil);
    const tela = new THREE.Mesh(geoTela, new THREE.MeshBasicMaterial({ map: i % 2 ? texSB : texSV, side: THREE.DoubleSide }));
    tela.position.set(x, altura + 8.2, z);
    tela.lookAt(0, altura + 8.2, 0); // de cara a la cancha
    tela.translateX(3);
    scene.add(tela);
  }

  // Cartel en el cielo: bandera de El Salvador + rayo de Supabase.
  const texCielo = textura(1024, 320, (ctx, w, h) => {
    dibujarBanderaSV(ctx, 0, 20, 440, 280);
    ctx.fillStyle = 'rgba(237,237,237,0.9)';
    ctx.font = 'bold 90px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText('×', 480, h / 2);
    dibujarRayo(ctx, 600, 40, 240);
    ctx.font = 'bold 70px system-ui, sans-serif';
    ctx.fillStyle = '#ededed';
  });
  const cartel = new THREE.Sprite(new THREE.SpriteMaterial({ map: texCielo, fog: false, depthWrite: false }));
  cartel.scale.set(96, 30, 1);
  cartel.position.set(0, 42, -140); // detrás de la cabecera norte
  scene.add(cartel);
}

function construirHalo() {
  halo = new THREE.Group();
  const anillo = new THREE.Mesh(
    new THREE.RingGeometry(0.45, 0.75, 32),
    new THREE.MeshBasicMaterial({ color: COLORES.verde, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  anillo.rotation.x = -Math.PI / 2;
  anillo.position.y = -0.18;
  halo.add(anillo);
  const brillo = new THREE.Mesh(
    new THREE.SphereGeometry(0.4, 16, 12),
    new THREE.MeshBasicMaterial({ color: COLORES.verde, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  halo.add(brillo);
  // Rayo vertical para ubicarla desde lejos (se oculta en la vista POV).
  rayo = new THREE.Mesh(
    new THREE.CylinderGeometry(0.25, 0.25, 30, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: COLORES.verde, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  rayo.position.y = 16;
  halo.add(rayo);
  halo.visible = false;
  scene.add(halo);
}

// ---------- Colores de butacas ----------

/**
 * pintarButacas(butacas) — actualiza el color de las butacas recibidas.
 * Recibe un arreglo de { id, status, mine } (status: 'libre' | 'apartado' |
 * 'vendido'). mine = true pinta en verde claro. No devuelve nada.
 */
export function pintarButacas(butacas) {
  if (!mallas.length || !butacas) return;
  const tocadas = new Set();
  for (const b of butacas) {
    const u = ubicacionDe(b.id);
    if (!u) continue;
    const zi = indiceZona(u.zona);
    const color = b.mine ? COLORES.mine : (COLORES[b.status] || COLORES.vendido);
    const i = u.fila * ZONAS[zi].columnas + u.col;
    color.toArray(base[zi], i * 3);   // se guarda el estado real
    aplicarColor(zi, i);              // y se pinta respetando el resalte
    tocadas.add(zi);
  }
  for (const zi of tocadas) mallas[zi].instanceColor.needsUpdate = true;
}

const _c = new THREE.Color();
// Pinta una butaca: color de estado, o atenuado (70 % hacia el fondo) si hay
// una sección resaltada y la butaca no pertenece a ella.
function aplicarColor(zi, i) {
  _c.fromArray(base[zi], i * 3);
  if (foco) {
    const col = i % ZONAS[zi].columnas;
    if (zi !== foco.zi || col < foco.desde || col >= foco.hasta) _c.lerp(COLORES.fondo, 0.7);
  }
  mallas[zi].setColorAt(i, _c);
}

/**
 * enfocarSeccion(zonaId, seccionId) — resalta una sección del estadio.
 * Recibe la letra de zona y el id de sección (ej. 'E3', de seccionesDe). Las
 * butacas de otras secciones se atenúan, la sección conserva sus colores y se
 * dibuja una franja verde con aura en su borde. En vista general la cámara se
 * acerca (suave) para mirarla de frente y algo desde arriba; en POV no se
 * mueve la cámara. enfocarSeccion(null) quita el resalte y vuelve a la órbita
 * general. No devuelve nada.
 */
export function enfocarSeccion(zonaId, seccionId) {
  if (!mallas.length) return;
  if (contorno) { scene.remove(contorno); contorno.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); contorno = null; }
  const sec = zonaId ? seccionesDe(zonaId).find((x) => x.id === seccionId) : null;
  foco = sec ? { zi: indiceZona(sec.zona), desde: sec.desde, hasta: sec.hasta } : null;
  for (let zi = 0; zi < mallas.length; zi++) {
    for (let i = 0; i < ZONAS[zi].total; i++) aplicarColor(zi, i);
    mallas[zi].instanceColor.needsUpdate = true;
  }
  if (!sec) {
    centroOrbita.set(0, 0, 0);
    if (modo === 'general') { orbita.phi = 0.95; orbita.dist = 190; }
    return;
  }
  const z = ZONAS[foco.zi];
  // Ángulos de los bordes de la sección (columnas -> grados de la zona).
  const span = z.hasta - z.desde - 2 * PASILLO;
  const ang = (c) => THREE.MathUtils.degToRad(z.desde + PASILLO + (c / z.columnas) * span);
  const a0 = ang(sec.desde), a1 = ang(sec.hasta);
  const pt = (a, r, dy) => new THREE.Vector3((RADIO_X + r * PASO_FILA) * Math.cos(a), r * ALTO_FILA + 0.2 + dy, -(RADIO_Z + r * PASO_FILA) * Math.sin(a));
  const N = 24, rIn = -0.5, rOut = FILAS - 0.5;
  const borde = (dy) => {
    const v = [];
    for (let i = 0; i <= N; i++) v.push(pt(a0 + (a1 - a0) * (i / N), rIn, dy));
    for (let i = 0; i <= N; i++) v.push(pt(a1, rIn + (rOut - rIn) * (i / N), dy));
    for (let i = 0; i <= N; i++) v.push(pt(a1 + (a0 - a1) * (i / N), rOut, dy));
    for (let i = 0; i <= N; i++) v.push(pt(a0, rOut + (rIn - rOut) * (i / N), dy));
    return v;
  };
  contorno = new THREE.Group();
  const matL = (op) => new THREE.LineBasicMaterial({ color: COLORES.verde, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending });
  // Línea principal y dos paralelas más tenues (aura) para dar grosor.
  for (const [dy, op] of [[0.35, 1], [0.7, 0.55], [0.0, 0.55], [1.1, 0.25]]) {
    contorno.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(borde(dy)), matL(op)));
  }
  // Velo verde translúcido sobre la gradería de la sección.
  const pos = [], idx = [];
  const R = 12;
  for (let r = 0; r <= R; r++) for (let i = 0; i <= N; i++) {
    const p = pt(a0 + (a1 - a0) * (i / N), rIn + (rOut - rIn) * (r / R), 0.5);
    pos.push(p.x, p.y, p.z);
  }
  for (let r = 0; r < R; r++) for (let i = 0; i < N; i++) {
    const a = r * (N + 1) + i, b = a + N + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const velo = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: COLORES.verde, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
  velo.name = 'velo';
  contorno.add(velo);
  scene.add(contorno);

  if (modo !== 'general') return;
  // Cámara: centro de la sección, mirándola desde la cancha y algo arriba.
  const centro = pt((a0 + a1) / 2, FILAS / 2, 0);
  const izq = pt(a0, FILAS / 2, 0), der = pt(a1, FILAS / 2, 0);
  const ancho = Math.max(izq.distanceTo(der), 2 * FILAS * PASO_FILA * 0.6);
  const aspect = camera.aspect || 1;
  const tanV = Math.tan(THREE.MathUtils.degToRad(25));
  const dist = Math.max((ancho * 0.62) / (tanV * aspect), (FILAS * PASO_FILA * 1.1) / tanV * 0.6);
  centroOrbita.copy(centro);
  orbita.theta = Math.atan2(-centro.x, -centro.z);
  orbita.phi = 1.0;
  orbita.dist = THREE.MathUtils.clamp(dist, 25, 320);
}

// ---------- Cámaras ----------

/**
 * verDesde(id) — cámara a la altura de los ojos en esa butaca, mirando al
 * centro de la cancha. Arrastrar gira la cabeza (±90° lados, +45°/−30°).
 * Recibe el id de la butaca. No devuelve nada.
 */
export function verDesde(id) {
  const u = ubicacionDe(id);
  if (!u || !camera) return;
  const p = posicionButaca(u.zona, u.fila, u.col);
  pov.ojo.set(p.x, p.y + OJOS, p.z);
  const dx = -pov.ojo.x, dy = -pov.ojo.y, dz = -pov.ojo.z;
  pov.yawBase = Math.atan2(dx, dz);
  pov.pitchBase = Math.atan2(dy, Math.hypot(dx, dz));
  pov.yaw = 0;
  pov.pitch = 0;
  pov.fov = 70;
  halo.position.set(p.x, p.y, p.z);
  halo.visible = true;
  rayo.visible = false;
  modo = 'pov';
}

/**
 * vistaGeneral() — vuelve a la cámara alta que orbita todo el estadio.
 * Si había una butaca elegida, su halo sigue visible con un rayo vertical.
 * No recibe nada ni devuelve nada.
 */
export function vistaGeneral() {
  modo = 'general';
  if (rayo) rayo.visible = true;
}

function posicionOrbita() {
  const s = Math.sin(orbita.phi);
  return new THREE.Vector3(
    orbita.dist * s * Math.sin(orbita.theta),
    orbita.dist * Math.cos(orbita.phi),
    orbita.dist * s * Math.cos(orbita.theta)
  );
}

function direccionPov() {
  const yaw = pov.yawBase + pov.yaw;
  const pitch = pov.pitchBase + pov.pitch;
  return new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
}

function cuadro(t) {
  let destinoPos, destinoMira, fov;
  if (modo === 'pov') {
    destinoPos = pov.ojo;
    destinoMira = pov.ojo.clone().add(direccionPov().multiplyScalar(20));
    fov = pov.fov;
  } else {
    destinoPos = posicionOrbita().add(centroOrbita);
    destinoMira = centroOrbita.clone();
    fov = 50;
  }
  camPos.lerp(destinoPos, 0.12);
  camMira.lerp(destinoMira, 0.2);
  camera.position.copy(camPos);
  camera.lookAt(camMira);
  if (Math.abs(camera.fov - fov) > 0.01) {
    camera.fov += (fov - camera.fov) * 0.2;
    camera.updateProjectionMatrix();
  }
  if (contorno) contorno.getObjectByName('velo').material.opacity = 0.12; // fijo: sin parpadeo
  if (halo.visible) {
    const k = 1 + 0.15 * Math.sin((t || 0) / 250);
    halo.children[0].scale.set(k, k, 1);
  }
  renderer.render(scene, camera);
}

function ajustarTamano() {
  if (!renderer) return;
  const w = contenedorEl.clientWidth || window.innerWidth;
  const h = contenedorEl.clientHeight || window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

// ---------- Controles (dedo y mouse) ----------
function instalarControles(el) {
  const punteros = new Map();   // pointerId -> { x, y }
  let inicio = null;            // { x, y, t, multi } del gesto actual
  let distPinch = 0;

  const girar = (dx, dy) => {
    if (modo === 'pov') {
      const k = (pov.fov / 70) * 0.005;
      pov.yaw = THREE.MathUtils.clamp(pov.yaw + dx * k, -Math.PI / 2, Math.PI / 2);
      pov.pitch = THREE.MathUtils.clamp(pov.pitch + dy * k, -Math.PI / 6, Math.PI / 4);
    } else {
      orbita.theta -= dx * 0.006;
      orbita.phi = THREE.MathUtils.clamp(orbita.phi - dy * 0.005, 0.12, 1.35);
    }
  };
  const zoom = (factor) => {
    if (modo === 'pov') pov.fov = THREE.MathUtils.clamp(pov.fov * factor, 25, 85);
    else orbita.dist = THREE.MathUtils.clamp(orbita.dist * factor, 20, 320);
  };
  const distancia = () => {
    const [a, b] = [...punteros.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture(e.pointerId);
    punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (punteros.size === 1) inicio = { x: e.clientX, y: e.clientY, t: performance.now(), multi: false };
    if (punteros.size === 2) { distPinch = distancia(); if (inicio) inicio.multi = true; }
  });

  el.addEventListener('pointermove', (e) => {
    const p = punteros.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (punteros.size === 1) girar(dx, dy);
    else if (punteros.size === 2) {
      const d = distancia();
      if (distPinch > 0 && d > 0) zoom(distPinch / d);
      distPinch = d;
    }
  });

  const soltar = (e) => {
    if (!punteros.has(e.pointerId)) return;
    punteros.delete(e.pointerId);
    if (punteros.size === 0 && inicio && !inicio.multi && e.type === 'pointerup') {
      const mov = Math.hypot(e.clientX - inicio.x, e.clientY - inicio.y);
      if (mov < 8 && performance.now() - inicio.t < 600) tocar(e.clientX, e.clientY);
    }
    if (punteros.size === 0) inicio = null;
    if (punteros.size === 1) {
      // Al levantar un dedo del pinch, el que queda sigue girando sin saltos.
      distPinch = 0;
    }
  };
  el.addEventListener('pointerup', soltar);
  el.addEventListener('pointercancel', soltar);

  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoom(e.deltaY > 0 ? 1.1 : 1 / 1.1);
  }, { passive: false });
}

function tocar(cx, cy) {
  if (!alTocar) return;
  const r = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(mallas, false);
  if (!hits.length || hits[0].instanceId == null) return;
  const zi = hits[0].object.userData.zona;
  const id = INICIO[zi] + hits[0].instanceId + 1;
  alTocar(id);
}
