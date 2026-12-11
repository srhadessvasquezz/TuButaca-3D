# Contrato entre módulos

Así se pasan datos las piezas. Si algo de aquí cambia, se avisa a todos los agentes.

## Butaca

```js
{
  id: 12345,            // número único, 1..44836
  zone: 'A',            // zona 'A'..'H'
  row: 12,              // fila dentro de la zona (0 = la más cercana a la cancha)
  col: 40,              // columna dentro de la fila
  status: 'libre',      // 'libre' | 'apartado' | 'vendido'
  name: 'Ana',          // nombre de quien la tiene (máx. 10) o null
  held_until: '2026-…', // hasta cuándo dura el apartado, o null
  mine: false           // true si la tiene este dispositivo
}
```

## Zonas

| Zona | Nombre | Lado |
|---|---|---|
| A | Tribuna Oeste | lateral oeste |
| B | Preferente Oeste | lateral oeste, esquina norte |
| C | Sol Norte | cabecera norte |
| D | Preferente Norte | esquina noreste |
| E | Sombra Este | lateral este |
| F | Preferente Este | esquina sureste |
| G | Sol Sur | cabecera sur |
| H | Preferente Sur | esquina suroeste |

Las 8 zonas reparten los 44,836 asientos alrededor del óvalo. Geometría exacta en `src/stadium3d.js` (`ZONAS`).

## `src/api.js` (Supabase)

| Función | Qué hace | Devuelve |
|---|---|---|
| `cargarZona(zona)` | Trae todas las butacas de una zona | `Promise<Butaca[]>` |
| `reservar(id, nombre)` | Aparta una butaca 2 minutos | `Promise<{ ok, error? }>` |
| `confirmar(id)` | Convierte el apartado en vendido | `Promise<{ ok, error? }>` |
| `alCambiar(cb)` | Llama a `cb(butaca)` cada vez que una butaca cambia en la base | función para dejar de escuchar |

Errores posibles en `error`: `'ocupada'`, `'limite'` (ya tiene 2), `'nombre'` (vacío o más de 10), `'vencido'`.

## `src/stadium3d.js` (3D)

| Función | Qué hace |
|---|---|
| `crearEstadio(contenedor, { alTocarButaca })` | Dibuja el estadio dentro del elemento. Llama a `alTocarButaca(id)` al tocar una butaca. |
| `pintarButacas(butacas)` | Actualiza el color de las butacas recibidas. |
| `verDesde(id)` | Pone la cámara en esa butaca mirando a la cancha (POV con giro). |
| `vistaGeneral()` | Vuelve a la vista de todo el estadio. |

## `src/ui.js` (interfaz)

| Función | Qué hace |
|---|---|
| `crearUI(raiz, { alElegirZona, alTocarButaca, alReservar, alConfirmar, alVolver })` | Arma la interfaz y avisa lo que hace el usuario. |
| `mostrarZona(zona, butacas)` | Dibuja el mapa 2D de la zona. |
| `actualizarButaca(butaca)` | Cambia una butaca en el mapa. |
| `pedirNombre(butaca)` | Abre la ventana del nombre (máx. 10). |
| `mostrarContador(butaca)` | Muestra el tiempo que queda del apartado. |
| `avisar(texto, tipo)` | Mensaje corto: `'ok'`, `'error'`, `'info'`. |
