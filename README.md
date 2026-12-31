# Sin Filtro — Juego de Cartas Conversacionales (PWA)

> **Demo en producción:** [jugar-sin-filtro.vercel.app](https://jugar-sin-filtro.vercel.app)

**Sin Filtro** es una Progressive Web App (PWA) mobile-first, **100% offline-first** y construida en **Vanilla HTML5, CSS3 modular y JavaScript ES Modules nativos** (cero frameworks y cero CDNs externos).

Incluye **450 cartas únicas en español rioplatense** (**300 cartas base** en 3 modos clásicos + **150 cartas en 3 packs temáticos** cargados bajo demanda), con estética nocturna, glows ambientales dinámicos y diseño adaptado a pantallas con notch (`env(safe-area-inset-*)`).

---

## Catálogo de mazos (450 cartas totales)

### Modos clásicos (300 cartas base · 100% precacheadas offline)

| Modo | Nivel 1 | Nivel 2 | Nivel 3 | Giros / Dinámicas | Total |
| :--- | :---: | :---: | :---: | :---: | :---: |
| ⚡ **Amigos** | 22 | 21 | 22 | 35 | **100** |
| 🔥 **Parejas** | 22 | 21 | 22 | 35 | **100** |
| ✨ **Citas** *(Recién conociéndose)* | 22 | 21 | 22 | 35 | **100** |
| **Subtotal base** | **66** | **63** | **66** | **105** | **300** |

### Packs temáticos escalables (150 cartas · lazy-load con caché automática offline)

| Pack | Nivel 1 | Nivel 2 | Nivel 3 | Giros / Dinámicas | Total |
| :--- | :---: | :---: | :---: | :---: | :---: |
| 🌙 **3 AM / Deep** *(Madrugada y charlas profundas)* | 12 | 11 | 11 | 16 | **50** |
| 🍷 **Sobremesa** *(100% ATP, familia y mesa larga)* | 12 | 11 | 11 | 16 | **50** |
| 🚗 **Viaje en ruta** *(Sin distraer al volante)* | 12 | 11 | 11 | 16 | **50** |
| **Subtotal packs** | **36** | **33** | **33** | **48** | **150** |

---

## Funcionalidades clave

- **PWA instalable y 100% offline**: Service Worker con estrategia *Cache-First* para App Shell, `data/cartas.json`, íconos y fuentes `.woff2` locales, con banner de instalación (`beforeinstallprompt`), aviso de nueva versión y accesos directos (*shortcuts*) a los 3 modos.
- **Gestor de Jugadores**: alta/baja persistente, bolsa aleatoria sin repetición inmediata, modo secuencial, re-sorteo rápido y emparejamiento automático **VS** para cartas de duelo.
- **Modo Previa / Tragos + Sin alcohol + Escudos Paso**: intensidades configurables (*Suave · 1 trago*, *Picante · 2 tragos* y *Sin alcohol · prenda editable*), adaptación centralizada de reglas en tarjeta e Historia 9:16 (cero menciones a alcohol en *Sin alcohol*), **Paso libre sin presión** en modo *Sin alcohol*, y **2 Escudos Paso gratis por jugador** en *Amigos + Previa* (con descuento automático, aviso de consentimiento al llegar a `0` y botón de reinicio de escudos).
- **Temporizador con Web Audio API y vibración háptica**: cuenta regresiva precisa con barra de progreso, sonido sintetizado con desbloqueo seguro en iOS/Android y pulsos hápticos (`navigator.vibrate`) configurables desde Ajustes.
- **Screen Wake Lock**: mantiene la pantalla encendida mientras jugás (`Wake Lock API`) con reactivación automática en `visibilitychange` y toggle opcional en Ajustes.
- **Botón "Subir la temperatura" (`⚡`)**: salta directo a una carta aleatoria no vista de Nivel 3 o Giro del modo activo respetando el historial para **Deshacer**.
- **Resumen compartible de la noche (9:16)** y **Exportador de Historias 9:16**: renderiza cualquier carta o el resumen real de tu partida (cartas jugadas, giros, escudos usados, jugadores y favorita destacada) en `<canvas>` `1080×1920 px` IG-Safe, cargado de forma diferida (`story.js`) y listo para **Web Share API** o descarga PNG.
- **Guía rápida y soporte iOS Safari**: modal **"❓ Cómo jugar"** y aviso contextual de instalación para iPhone/iPad dentro de Opciones (`☰`), sin pantallas invasivas al entrar.
- **Arquitectura escalable de Packs Temáticos (`js/packs.js`)**: packs en `data/packs/*.json` elegibles desde el inicio, cargados bajo demanda (0 KB en primera carga) y cacheados automáticamente offline por el Service Worker tras la primera apertura, con allowlist estática anti-Path Traversal.
- **Importación y exportación segura de mazos `.json`**: permite sumar mazos personalizados (hasta 200 cartas, máx. 500 KB) sin sobrescribir las 300 cartas base, además de copiar/descargar el mazo cargado.

---

## Seguridad aplicada (OWASP)

- **Prevención estricta de XSS**: cero `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `eval` ni handlers/estilos inline; todo texto dinámico se renderiza exclusivamente con `textContent` y `document.createElement()`.
- **Content Security Policy (CSP) estricta**: declarada en `<meta>` y reforzada a nivel HTTP en `vercel.json` (`default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'; upgrade-insecure-requests`).
- **Cabeceras HTTP de seguridad en Vercel** ([vercel.json](vercel.json)): `Strict-Transport-Security` (HSTS 2 años con `preload`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy` restrictiva con `screen-wake-lock=(self)` y `Cache-Control: no-cache, no-store, must-revalidate` en `/sw.js`.
- **Validación estricta de `localStorage` y `.json`**: parseo seguro filtrando `__proto__`, `constructor` y `prototype` (anti-Prototype Pollution), validación de esquema campo por campo, límites estrictos de longitud y manejo seguro de `QuotaExceededError`.
- **Cero dependencias y cero CDNs externos**: fuentes `Inter` y `Plus Jakarta Sans` autoalojadas en `assets/fonts/*.woff2` y Service Worker bloqueado a peticiones `GET` del mismo origen con verificación `response.ok`.
- **Control de privacidad local**: botón **"Borrar todos mis datos"** en el menú de opciones con confirmación para eliminar únicamente la clave de `localStorage` de la app.

---

## Privacidad y Analítica

- **Qué recoge Vercel Web Analytics**: únicamente métricas agregadas y anónimas de tráfico web (visitas, vistas de página, país, dispositivo y navegador), **sin cookies de rastreo** ni identificación personal (PII). La integración se realiza con scripts externos sin código inline (`js/analytics.js` + `/_vercel/insights/script.js`), respetando la CSP estricta `script-src 'self'` y excluyendo `/_vercel/` del Service Worker.
- **Qué nunca sale de tu dispositivo**: nombres de jugadores, respuestas, favoritas, cartas propias, mazos `.json` importados, Escudos Paso y preferencias de Previa se almacenan **100% en `localStorage` local** y jamás se envían a ningún servidor. Podés eliminarlos en cualquier momento desde **Opciones → Borrar todos mis datos**.

---

## Estructura del proyecto

```text
sin-filtro/
├── index.html               # App Shell semántico, meta tags PWA/OG/JSON-LD, preloads y CSP
├── manifest.json            # Manifest standalone (es-AR), íconos y shortcuts por modo
├── robots.txt               # Reglas de rastreo e índice del sitemap
├── sitemap.xml              # Mapa del sitio para buscadores
├── sw.js                    # Service Worker versionado (Cache-First liviano, same-origin)
├── vercel.json              # Cabeceras HTTP de seguridad, no-cache en /sw.js y caché de fuentes
├── data/
│   ├── cartas.json          # 300 cartas base intactas (100 por modo clásico)
│   └── packs/               # Packs temáticos lazy-loaded (50 cartas c/u)
│       ├── deep-3am.json    # 🌙 3 AM / Deep (50 cartas)
│       ├── sobremesa.json   # 🍷 Sobremesa 100% ATP (50 cartas)
│       └── viaje-ruta.json  # 🚗 Viaje en ruta (50 cartas)
├── css/
│   ├── tokens.css           # @font-face locales con fallback métrico, 6 paletas WCAG AA y safe-areas
│   ├── base.css             # Reset, layout 100dvh, glows radiales puros y keyframes
│   └── components.css       # Tarjetas, stack dinámico, pills, controles, timer, guía y modales
├── js/
│   ├── analytics.js         # Cola externa de Vercel Web Analytics (sin inline scripts)
│   ├── app.js               # Entry point, estado global, Wake Lock, loader de packs lazy y SW
│   ├── packs.js             # Registro escalable de modos/packs y allowlist estática anti-Path Traversal
│   ├── deck.js              # Cola progresiva, shuffle, swipe rAF, undo, stats, favoritas y Heat Jump
│   ├── players.js           # Gestor de jugadores, sorteos sin repetición, duelos y Escudos Paso
│   ├── previa.js            # Reglas adaptadas de Previa / Sin alcohol y banners de penalidad
│   ├── timer.js             # Temporizador rAF con barra GPU, háptica y Web Audio API
│   └── story.js             # Generador lazy de Historias 9:16 y Resumen de la Noche (1080×1920 IG-Safe)
├── assets/
│   ├── og-cover.jpg         # Portada Open Graph / Twitter Card (1200×630, ~81 KB JPEG)
│   ├── fonts/               # Fuentes variables .woff2 locales (Inter y Plus Jakarta Sans)
│   └── icons/               # icon.svg, icon-192.png, icon-512.png, maskable-512.png, apple-touch-icon.png
├── .gitignore
└── README.md
```

---

## Ejecución local

Al usar **ES Modules** y `fetch('./data/cartas.json')`, serví la carpeta con un servidor HTTP estático:

```bash
# Python 3
python -m http.server 8080

# o Node.js
npx serve . -l 8080
```

Abrí `http://localhost:8080` en tu navegador (vista móvil recomendada: `390×844`).

---

## Despliegue en producción

### Vercel (recomendado)
1. Importá este repositorio en [vercel.com/new](https://vercel.com/new).
2. Dejá **Framework Preset: Other** y **Output Directory: `.`** (sin comando de build).
3. Hacé clic en **Deploy**: `vercel.json` aplicará automáticamente todas las cabeceras HTTP de seguridad y las reglas de caché de `/sw.js`.

### GitHub Pages (alternativo)
1. En el repositorio de GitHub, entrá a **Settings → Pages**.
2. En **Source**, elegí **Deploy from a branch** → rama `main` → carpeta `/ (root)` y guardá.
3. Todas las rutas del proyecto son relativas (`./`), por lo que funciona sin cambios en subrutas (`/sin-filtro/`).
