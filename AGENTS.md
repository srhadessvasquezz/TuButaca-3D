# Guía para agentes

Leé esto antes de tocar el repo. Tiempo total del reto: 60 minutos.

## Reglas

1. **Todo el código se escribe desde cero.** Si usás algo ya hecho (librería, fragmento copiado), avisalo y anotalo en `README.md`. Librerías permitidas: `three` y `@supabase/supabase-js` desde esm.sh (ver `index.html`).
2. **Cada agente toca solo sus archivos** (tabla abajo). Si necesitás algo de otro archivo, pedilo; no lo edites.
3. **Respetá el contrato** de `docs/CONTRATO.md`. Si hay que cambiarlo, lo cambia el agente principal.
4. **Sin build ni npm:** HTML + módulos ES + CSS.
5. **Celular primero:** todo debe funcionar con el dedo y en pantallas de 375 px.
6. **Colores solo desde las variables de `:root` en `src/styles.css`.**
7. **Comentarios** al inicio de cada archivo (qué hace) y en cada función pública (qué recibe y qué devuelve), en español.

## Quién hace qué

| Agente | Archivos |
|---|---|
| Principal | `index.html`, `src/main.js`, `src/api.js`, `src/config.js`, `db/`, `docs/`, `*.md` |
| 3D | `src/stadium3d.js` |
| Front | `src/ui.js`, `src/styles.css` |

## Commits

- En español, en presente, entendibles para alguien no técnico.
- Formato: `Tipo: qué cambia y para qué`
  - `Nuevo:` algo que antes no existía
  - `Mejora:` algo que ya existía funciona o se ve mejor
  - `Arreglo:` se corrige un error
  - `Docs:` solo documentación
- Ejemplo: `Nuevo: el estadio se ve en 3D y se puede girar con el dedo`
- Sin líneas de coautoría.
- No hacer push sin indicación del responsable.

## Versiones

Cada entrega se anota en `CHANGELOG.md` (ver formato ahí).
