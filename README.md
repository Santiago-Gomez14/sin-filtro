# Sin Filtro — PWA de Cartas Conversacionales

**Sin Filtro** es una Progressive Web App (PWA) mobile-first, 100% offline-first y construida con **HTML5, CSS3 modular y JavaScript ES Modules nativos** (sin frameworks ni dependencias pesadas).

Reúne **300 cartas balanceadas en español rioplatense** organizadas en 3 modos (100 por modo) con estética nocturna, glows ambientales dinámicos, gestor de jugadores con Escudos Paso, Modo Previa/Tragos, temporizador con audio sintetizado, Wake Lock, háptica, importador seguro de mazos `.json` y generador de Historias 9:16 listas para compartir.

---

## Contenido del mazo (`data/cartas.json`)

| Modo | Nivel 1 | Nivel 2 | Nivel 3 | Giros / Dinámicas | Total |
| :--- | :---: | :---: | :---: | :---: | :---: |
| 🔥 **Parejas** | 22 | 21 | 22 | 35 | **100** |
| ⚡ **Amigos** | 22 | 21 | 22 | 35 | **100** |
| ✨ **Recién Conociéndose** | 22 | 21 | 22 | 35 | **100** |
| **Total** | **66** | **63** | **66** | **105** | **300** |

---

## Funcionalidades principales

- **Progresivo, filtros y "Subir la temperatura"**: avanza de Nivel 1 → 2 → 3 intercalando Giros cada 3-4 cartas con mezcla **Fisher-Yates**, incluye botón discreto **⚡ Subir la temperatura** para saltar directo a una Nivel 3 o Giro sin romper *Deshacer*, además de favoritas, cartas propias e **importador seguro de mazos `.json`** (máx. 500 KB y 200 cartas).
- **Gestos swipe, Wake Lock y háptica**: deslizá a la izquierda para **Paso** o a la derecha para **Siguiente** con vibración háptica suave (`navigator.vibrate`, configurable en Ajustes), pantalla despierta (`Screen Wake Lock API` con reactivación en `visibilitychange`) y soporte `env(safe-area-inset-*)`.
- **Gestor de Jugadores + Escudos Paso**: alta/baja persistente en `localStorage`, sorteo en bolsa aleatoria **sin repetición inmediata**, modo secuencial, emparejamiento automático **VS** para duelos y **2 Escudos Paso gratis por jugador** en *Amigos + Previa* (al agotarse se dispara la penalidad, con botón de reinicio de escudos).
- **Modo Previa / Tragos**: toggle rápido en el header con 3 intensidades (*Suave · 1 trago*, *Picante · 2 tragos* y *Sin alcohol · prenda editable*), reglas contextuales en cada carta y alertas animadas cuando alguien usa *Paso* o se acaba el tiempo.
- **Temporizador + Web Audio API**: cuenta regresiva precisa con barra de progreso, vibración háptica y sonido sintetizado con desbloqueo seguro para iOS Safari y Android Chrome.
- **Generador de Historias 9:16**: renderiza la carta actual en `<canvas>` de `1080×1920 px` con la paleta del modo activo, etiqueta del nivel, regla de Previa (si está activa) y branding discreto, listo para **Web Share API** o descarga directa en PNG.
- **Seguridad y privacidad (OWASP)**:
  - **CSP estricta** (`default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none';`) y `referrer: no-referrer`.
  - **Prevención estricta de XSS y Prototype Pollution**: cero `innerHTML`/handlers inline, renderizado 100% con `textContent`/`createElement`, límites estrictos en inputs, sanitización de `localStorage` y validación de `cartas.json`.
  - **Control de datos locales**: botón **"Borrar todos mis datos"** en el menú de opciones con confirmación para limpiar únicamente las claves de esta app en `localStorage`.
- **PWA 100% instalable y Offline Real (cero CDNs)**:
  - Fuentes `Inter` y `Plus Jakarta Sans` autoalojadas en `assets/fonts/*.woff2` (cero peticiones a dominios externos).
  - `manifest.json` en `es-AR` con íconos reales (`192`, `512`, `maskable`, `apple-touch-icon`, `svg`) y accesos directos (*shortcuts*) a los 3 modos (`?modo=parejas`, `?modo=amigos`, `?modo=conociendo`).
  - `sw.js` endurecido (solo `GET` del mismo origen y validación `response.ok`) con estrategia **Cache-First** para App Shell, `data/cartas.json`, íconos y fuentes locales, limpieza de cachés obsoletas en `activate`, banner discreto de instalación (`beforeinstallprompt`) y aviso de actualización.
  - Rutas 100% relativas (`./`), compatible sin cambios tanto en dominio raíz (Vercel) como en subruta (GitHub Pages).

---

## Arquitectura del proyecto

```text
sin-filtro/
├── index.html               # HTML semántico + meta tags PWA/iOS + safe-areas
├── manifest.json            # Manifest standalone, íconos y shortcuts por modo
├── sw.js                    # Service Worker versionado (Cache-First offline)
├── data/
│   └── cartas.json          # Base intacta de 226 cartas en formato JSON
├── css/
│   ├── tokens.css           # Variables por modo, tipografía, radios y safe-areas
│   ├── base.css             # Reset, layout 100dvh, glows ambientales y keyframes
│   └── components.css       # Tarjetas, stack, pills, controles, timer y modales
├── js/
│   ├── app.js               # Entry point, carga de cartas.json, estado global, localStorage y SW
│   ├── deck.js              # Filtros, progresivo, shuffle, undo, favoritas, swipe y cartas propias
│   ├── players.js           # Gestor de jugadores, sorteo sin repetición inmediata y duelos VS
│   ├── previa.js            # Modo Previa / Tragos, intensidades y banners de penalidad
│   ├── timer.js             # Temporizador con barra de progreso y Web Audio API
│   └── story.js             # Exportador 1080×1920 (9:16) en Canvas API + Web Share / descarga
├── assets/
│   ├── fonts/               # Fuentes variables .woff2 locales (Inter y Plus Jakarta Sans, 100% offline)
│   └── icons/               # icon.svg, icon-192.png, icon-512.png, maskable-512.png, apple-touch-icon.png
├── .gitignore
└── README.md
```

---

## Ejecución local

Al usar **ES Modules** y `fetch('./data/cartas.json')`, necesitás servir la carpeta desde un servidor HTTP estático (no abrir `index.html` con `file://`):

```bash
# Opción 1: Python 3
python -m http.server 8080

# Opción 2: Node.js
npx serve . -l 8080
```

Luego abrí `http://localhost:8080` en tu navegador (ideal en vista móvil `390×844`).

---

## Guía paso a paso para publicar en GitHub Pages

1. **Inicializá el repositorio y hacé el primer commit**:
   ```bash
   git init
   git add .
   git commit -m "feat: arquitectura PWA modular de Sin Filtro"
   ```
2. **Creá un repositorio en GitHub** (por ejemplo, `sin-filtro`) y conectalo como `origin`:
   ```bash
   git branch -M main
   git remote add origin https://github.com/<TU_USUARIO>/sin-filtro.git
   git push -u origin main
   ```
3. **Activá GitHub Pages**:
   - Entrá a tu repositorio en GitHub → **Settings** → **Pages**.
   - En **Build and deployment → Source**, elegí **Deploy from a branch**.
   - Seleccioná la rama `main` y la carpeta `/ (root)`, y tocá **Save**.
4. **Esperá 1-2 minutos** y abrí `https://<TU_USUARIO>.github.io/sin-filtro/`.
   - GitHub Pages sirve HTTPS automáticamente, por lo que el **Service Worker** y el botón de **Instalar app** (Android / Chrome / Edge) y **Agregar a pantalla de inicio** (iOS Safari) funcionan de inmediato.
5. **Publicar actualizaciones futuras**:
   - Cuando actualices archivos del App Shell o `data/cartas.json`, incrementá `CACHE_VERSION` en `sw.js` (por ejemplo, de `sin-filtro-v1.0.0` a `sin-filtro-v1.1.0`) para que la app muestre el aviso de nueva versión disponible y limpie la caché anterior automáticamente.

### Deploy alternativo en Vercel

También podés importar el repositorio directamente en [vercel.com](https://vercel.com) sin paso de build (**Framework Preset: Other**, **Output Directory: `.`**). Al usar exclusivamente rutas relativas `./`, funciona igual en dominio raíz y subruta.
