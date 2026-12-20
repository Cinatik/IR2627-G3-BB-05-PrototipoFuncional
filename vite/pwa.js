/**
 * Plugin de Vite que convierte las dos páginas en una PWA instalable (RQNF-011):
 *
 * - añade a cada página su manifest, sus iconos y las etiquetas para móvil;
 * - genera los manifests (planta y gerencia) con el nombre de src/config.js;
 * - genera el service worker (sw.js) con la lista exacta de archivos de la
 *   build, para que la aplicación abra y funcione sin conexión (RQNF-001).
 *
 * En desarrollo sirve los manifests pero no registra el service worker.
 */
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COOPERATIVA } from '../src/config.js';

const COLOR_TEMA = '#141414';

/** Una aplicación instalable por página. */
const APLICACIONES = {
  'index.html': {
    manifest: 'planta.webmanifest',
    id: './',
    inicio: './',
    nombre: `${COOPERATIVA.nombre} · Planta`,
    nombreCorto: 'Almazara',
    descripcion: 'Registro de la producción, incidencias y trazabilidad en la planta de la almazara',
    fondo: '#FFFFFF',
  },
  'gerencia.html': {
    manifest: 'gerencia.webmanifest',
    id: './gerencia.html',
    inicio: './gerencia.html',
    nombre: `${COOPERATIVA.nombre} · Gerencia`,
    nombreCorto: 'Gerencia',
    descripcion: 'Panel de oficina del gerente: bodega, expediciones, incidencias y trazabilidad',
    fondo: '#F3F4F6',
  },
};

/** Recursos de otros dominios que usa la interfaz: el service worker los guarda al usarlos. */
const DOMINIOS_EXTERNOS = ['cdn.tailwindcss.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const EXTERNOS_PRECARGA = ['https://cdn.tailwindcss.com'];

const carpetaIconos = fileURLToPath(new URL('../public/iconos', import.meta.url));

function manifest(app) {
  return JSON.stringify({
    id: app.id,
    name: app.nombre,
    short_name: app.nombreCorto,
    description: app.descripcion,
    lang: 'es',
    dir: 'ltr',
    start_url: app.inicio,
    scope: './',
    display: 'standalone',
    orientation: 'any',
    background_color: app.fondo,
    theme_color: COLOR_TEMA,
    icons: [
      { src: 'iconos/icono-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: 'iconos/icono-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: 'iconos/icono-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: 'iconos/icono.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
  }, null, 2);
}

function serviceWorker(version, precarga, fuentes) {
  return `// Service worker de la PWA (RQNF-011). Lo genera vite/pwa.js al construir: no editar.
const VERSION = ${JSON.stringify(version)};
const CACHE = 'almazara-' + VERSION;
const PRECARGA = ${JSON.stringify(precarga, null, 2)};
const EXTERNOS_PRECARGA = ${JSON.stringify(EXTERNOS_PRECARGA)};
const FUENTES = ${JSON.stringify(fuentes)};
// Los archivos propios no cambian (llevan un hash): se ignoran Vary y la consulta al buscarlos
const BUSQUEDA = { ignoreSearch: true, ignoreVary: true };
const DOMINIOS_EXTERNOS = ${JSON.stringify(DOMINIOS_EXTERNOS)};

self.addEventListener('install', (evento) => {
  evento.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(PRECARGA);
    // El CDN de Tailwind y las fuentes: si no se pueden descargar ahora, se guardarán al usarlos
    await Promise.all(EXTERNOS_PRECARGA.map(async (url) => {
      try {
        await cache.put(url, await fetch(url, { mode: 'no-cors' }));
      } catch {
        // sin red durante la instalación
      }
    }));
    await Promise.all(FUENTES.map(async (url) => {
      try {
        const hoja = await fetch(url);
        await cache.put(url, hoja.clone());
        const archivos = [...(await hoja.text()).matchAll(/url\\((https:\\/\\/fonts\\.gstatic\\.com\\/[^)]+)\\)/g)].map((m) => m[1]);
        await Promise.all(archivos.map(async (archivo) => cache.put(archivo, await fetch(archivo))));
      } catch {
        // sin red durante la instalación
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil((async () => {
    for (const clave of await caches.keys()) {
      if (clave.startsWith('almazara-') && clave !== CACHE) await caches.delete(clave);
    }
    await self.clients.claim();
  })());
});

// Páginas: primero la red, para recibir las versiones nuevas; sin red, la copia guardada
async function redPrimero(peticion) {
  const cache = await caches.open(CACHE);
  try {
    const respuesta = await fetch(peticion);
    if (respuesta.ok) await cache.put(peticion, respuesta.clone());
    return respuesta;
  } catch {
    return (await cache.match(peticion, BUSQUEDA)) || (await cache.match('./', BUSQUEDA)) || Response.error();
  }
}

// Archivos propios (llevan un hash en el nombre): primero la copia guardada
async function guardadaPrimero(peticion) {
  const guardada = await caches.match(peticion, BUSQUEDA);
  if (guardada) return guardada;
  const respuesta = await fetch(peticion);
  if (respuesta.ok) await (await caches.open(CACHE)).put(peticion, respuesta.clone());
  return respuesta;
}

// CDN y fuentes: la copia guardada al momento y se actualiza en segundo plano
async function guardadaYActualizar(evento) {
  const cache = await caches.open(CACHE);
  const guardada = await cache.match(evento.request, { ignoreVary: true });
  const red = fetch(evento.request)
    .then(async (respuesta) => {
      if (respuesta.ok || respuesta.type === 'opaque') await cache.put(evento.request, respuesta.clone());
      return respuesta;
    })
    .catch(() => guardada || Response.error());
  if (guardada) {
    evento.waitUntil(red);
    return guardada;
  }
  return red;
}

self.addEventListener('fetch', (evento) => {
  const { request } = evento;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (request.mode === 'navigate') evento.respondWith(redPrimero(request));
  else if (url.origin === self.location.origin) evento.respondWith(guardadaPrimero(request));
  else if (DOMINIOS_EXTERNOS.includes(url.hostname)) evento.respondWith(guardadaYActualizar(evento));
});
`;
}

export function pwa() {
  let base = '/';
  return {
    name: 'almazara-pwa',
    enforce: 'post',

    configResolved(config) {
      base = config.base;
    },

    // En desarrollo, los manifests se sirven al vuelo
    configureServer(server) {
      server.middlewares.use((peticion, respuesta, siguiente) => {
        const app = Object.values(APLICACIONES).find((a) => peticion.url.split('?')[0].endsWith(`/${a.manifest}`));
        if (!app) return siguiente();
        respuesta.setHeader('Content-Type', 'application/manifest+json');
        respuesta.end(manifest(app));
      });
    },

    transformIndexHtml: {
      order: 'post',
      handler(html, { filename }) {
        const app = APLICACIONES[basename(filename)];
        if (!app) return html;
        const etiqueta = (tag, attrs) => ({ tag, attrs, injectTo: 'head' });
        return {
          html,
          tags: [
            etiqueta('link', { rel: 'manifest', href: `${base}${app.manifest}` }),
            etiqueta('meta', { name: 'theme-color', content: COLOR_TEMA }),
            etiqueta('meta', { name: 'description', content: app.descripcion }),
            etiqueta('link', { rel: 'icon', type: 'image/svg+xml', href: `${base}iconos/icono.svg` }),
            etiqueta('link', { rel: 'icon', type: 'image/png', sizes: '32x32', href: `${base}iconos/favicon-32.png` }),
            etiqueta('link', { rel: 'apple-touch-icon', href: `${base}iconos/apple-touch-icon.png` }),
            etiqueta('meta', { name: 'mobile-web-app-capable', content: 'yes' }),
            etiqueta('meta', { name: 'apple-mobile-web-app-capable', content: 'yes' }),
            etiqueta('meta', { name: 'apple-mobile-web-app-title', content: app.nombreCorto }),
          ],
        };
      },
    },

    generateBundle: {
      order: 'post',
      handler(_opciones, bundle) {
        for (const app of Object.values(APLICACIONES)) {
          this.emitFile({ type: 'asset', fileName: app.manifest, source: manifest(app) });
        }
        const iconos = readdirSync(carpetaIconos).map((f) => `iconos/${f}`);
        const archivos = Object.keys(bundle).filter((f) => !f.endsWith('.map')).sort();
        const huella = createHash('sha256');
        for (const nombre of archivos) {
          const item = bundle[nombre];
          huella.update(nombre).update(item.type === 'chunk' ? item.code : item.source);
        }
        const version = huella.digest('hex').slice(0, 12);
        const manifests = Object.values(APLICACIONES).map((app) => `./${app.manifest}`);
        const precarga = ['./', ...archivos.map((f) => `./${f}`), ...manifests, ...iconos.map((f) => `./${f}`)];
        // Hojas de estilo de Google Fonts que enlazan las páginas
        const fuentes = new Set();
        for (const nombre of archivos.filter((f) => f.endsWith('.html'))) {
          for (const m of String(bundle[nombre].source).matchAll(/href="(https:\/\/fonts\.googleapis\.com\/[^"]+)"/g)) {
            fuentes.add(m[1].replace(/&amp;/g, '&'));
          }
        }
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: serviceWorker(version, precarga, [...fuentes]) });
      },
    },
  };
}
