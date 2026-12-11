/**
 * main.js — Arranca TuButaca 3D y une las piezas.
 *
 * Conecta tres módulos que no se conocen entre sí:
 *   api.js       → datos en Supabase (reservas y tiempo real)
 *   stadium3d.js → estadio 3D y vista desde la butaca
 *   ui.js        → mapa de zona, nombre, contador y avisos
 *
 * Contrato completo en docs/CONTRATO.md.
 */

// Fase 1: solo confirma que la página carga. La unión se hace en la fase 3.
document.getElementById('ui').innerHTML =
  '<div class="portada"><span class="etiqueta">SAN SALVADOR</span>' +
  '<h1>TuButaca <b>3D</b></h1><p>En construcción · Builder Day</p></div>';
