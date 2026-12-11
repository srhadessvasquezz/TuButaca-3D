# Historial de cambios

Formato: cada versión dice qué se agregó, mejoró o arregló, en lenguaje simple.
Numeración `MAYOR.MENOR.ARREGLO`: `0.x` = en construcción, `1.0.0` = entrega del reto.

## Cómo se trabaja

- Rama principal: `main` (lo que está publicado en Vercel).
- Cambios grandes en una rama `tipo/descripcion` (por ejemplo `nuevo/estadio-3d`) y se unen con un Pull Request.
- Cada Pull Request lleva: qué cambia, cómo probarlo y la línea que se suma a este archivo.

## [1.1.0] — 2026-12-10 · Mejoras durante el evento

### Nuevo
- Antes de entrar se escribe el nombre (se guarda con una Edge Function de Supabase).
- Portada nueva: mini estadio animado y un boleto que se completa con tu nombre mientras lo escribís.
- Los colores de las butacas se explican antes de entrar al estadio.
- Estadio dividido en secciones, con un mapa ovalado para elegir zona y sección.
- Banderas de El Salvador y de Supabase alrededor del estadio y un cartel en el cielo.
- Contexto del Estadio Cuscatlán en la portada (aproximación, no plano oficial).
- Imagen y descripción al compartir el link en redes y mensajería.

### Mejorado
- En celular el estadio va arriba y el menú abajo, siempre visible, también desde la vista del asiento.
- Aviso de butaca ocupada en el centro de la pantalla.
- Más butacas libres (cerca de 1 de cada 4).
- La primera sección aparece de inmediato, sin esperar a que cargue todo el estadio.

### Arreglado
- El mapa de butacas ya no parpadea ni tiembla.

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
