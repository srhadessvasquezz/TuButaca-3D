# TuButaca 3D

Reserva de butacas **en tiempo real** para un estadio de **44,836 asientos**, con **vista 3D desde cada butaca**.
Hecho desde cero en el **Supabase Builder Day · San Salvador** (10 de diciembre de 2026).

- Sitio: https://tubutaca3d.vercel.app
- Licencia: Apache 2.0

## Qué hace

1. Elegís una zona del estadio.
2. Tocás una butaca libre y ves **cómo se ve la cancha desde ahí**.
3. Escribís tu nombre (máximo 10 letras) y la butaca queda **apartada 2 minutos**.
4. Confirmás y queda **vendida**. Todos los que tengan la página abierta lo ven al instante.

Cada dispositivo puede tener como máximo **2 butacas**.

## Con qué está hecho

| Pieza | Para qué |
|---|---|
| **Supabase Database** | Guarda las butacas y valida las reservas (nadie puede tomar una ocupada). |
| **Supabase Realtime** | Avisa a todos los navegadores cuando una butaca cambia. |
| **three.js** | Dibuja el estadio en 3D. *Librería externa, cargada desde CDN.* |
| **Vercel** | Publica el sitio. |

El estadio es una **aproximación** inspirada en el Estadio Cuscatlán (gradería ovalada de un nivel, cancha 105 × 68 m). No es el plano oficial.

## Cómo correrlo en tu computadora

No necesita instalar nada. Desde la carpeta del proyecto:

```bash
npx serve .
```

y abrí la dirección que aparece. Las claves de Supabase van en `src/config.js`.

## Estructura

| Archivo | Qué contiene |
|---|---|
| `index.html` | La página. |
| `src/main.js` | Arranca la app y une las piezas. |
| `src/api.js` | Habla con Supabase: cargar, reservar, confirmar, escuchar cambios. |
| `src/stadium3d.js` | El estadio en 3D y la vista desde la butaca. |
| `src/ui.js` | Mapa de la zona, ventana del nombre, contador y avisos. |
| `src/styles.css` | Colores y diseño para celular y PC. |
| `db/schema.sql` | Tabla de butacas, reglas y funciones de reserva. |
| `docs/CONTRATO.md` | Cómo se comunican las piezas entre sí. |
| `AGENTS.md` | Reglas para los agentes de IA que trabajan en el repo. |
| `CHANGELOG.md` | Historial de versiones. |
