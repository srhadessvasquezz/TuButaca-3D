/**
 * zonas.js — Las 8 zonas del estadio. Fuente única para 3D, interfaz y base de datos.
 *
 * Cada zona es un arco de la gradería ovalada. Las filas van de la cancha hacia
 * afuera (fila 0 = la más cercana). La última fila de la zona H está incompleta
 * para que el total sea exactamente 44,836.
 *
 * Ángulos en grados, 0 = este, sentido antihorario visto desde arriba
 * (90 = norte). Cada zona ocupa un arco proporcional a sus columnas.
 */

export const TOTAL_BUTACAS = 44836;
export const FILAS = 36;

/** Lista de zonas en orden alrededor del óvalo, empezando en el este. */
export const ZONAS = [
  { id: 'E', nombre: 'Sombra Este',      columnas: 200, total: 7200 },
  { id: 'D', nombre: 'Preferente Norte', columnas: 128, total: 4608 },
  { id: 'C', nombre: 'Sol Norte',        columnas: 170, total: 6120 },
  { id: 'B', nombre: 'Preferente Oeste', columnas: 128, total: 4608 },
  { id: 'A', nombre: 'Tribuna Oeste',    columnas: 200, total: 7200 },
  { id: 'H', nombre: 'Preferente Sur',   columnas: 122, total: 4372 },
  { id: 'G', nombre: 'Sol Sur',          columnas: 170, total: 6120 },
  { id: 'F', nombre: 'Preferente Este',  columnas: 128, total: 4608 },
];

// Calcula el arco de cada zona (inicio y fin en grados), centrando la zona E en 0°.
const totalColumnas = ZONAS.reduce((s, z) => s + z.columnas, 0);
let angulo = -(ZONAS[0].columnas / totalColumnas) * 180;
for (const z of ZONAS) {
  z.desde = angulo;
  angulo += (z.columnas / totalColumnas) * 360;
  z.hasta = angulo;
}

/** Devuelve la zona por su letra. */
export const zonaPorId = (id) => ZONAS.find((z) => z.id === id);
