# Historial de cambios

Formato: cada versión dice qué se agregó, mejoró o arregló, en lenguaje simple.
Numeración `MAYOR.MENOR.ARREGLO`: `0.x` = en construcción, `1.0.0` = entrega del reto.

## Cómo se trabaja

- Rama principal: `main` (lo que está publicado en Vercel).
- Cambios grandes en una rama `tipo/descripcion` (por ejemplo `nuevo/estadio-3d`) y se unen con un Pull Request.
- Cada Pull Request lleva: qué cambia, cómo probarlo y la línea que se suma a este archivo.

## [1.0.0] — 2026-12-10 · Entrega Builder Day

### Nuevo
- Estadio en 3D con 44,836 butacas en 8 zonas; vista desde cualquier butaca con giro de cabeza.
- Mapa 2D por zona para elegir butaca, con colores: libre, apartado, vendido y mía.
- Apartar butaca con nombre (máx. 10 letras) por 2 minutos y confirmarla.
- Límite de 2 butacas por dispositivo, validado por la base de datos.
- Cambios en tiempo real para todos (Supabase Realtime).
- Publicado en https://tubutaca3d.vercel.app

## [0.1.0] — 2026-12-10

### Nuevo
- Estructura del proyecto: página, módulos vacíos documentados, esquema de base de datos y guías.
- Licencia Apache 2.0.
