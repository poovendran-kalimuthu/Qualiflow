import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { clientsClaim } from 'workbox-core';
import { ExpirationPlugin } from 'workbox-expiration';
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, StaleWhileRevalidate } from 'workbox-strategies';

const LEGACY_REDIRECT_HOST = 'qualiflow-iota.vercel.app';
const RUNTIME_FONT_STYLE_CACHE = 'qms-google-fonts-styles';
const RUNTIME_FONT_ASSET_CACHE = 'qms-google-fonts-webfonts';
const SAFE_RUNTIME_CACHES = new Set([RUNTIME_FONT_STYLE_CACHE, RUNTIME_FONT_ASSET_CACHE]);

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST || []);

function isSensitiveOrBypassUrl(url, request) {
  if (!request || request.method !== 'GET') return true;
  if (url.hostname.toLowerCase() === LEGACY_REDIRECT_HOST) return true;
  if (request.headers.has('authorization')) return true;

  const accept = request.headers.get('accept') || '';
  if (accept.includes('text/event-stream')) return true;

  const pathname = url.pathname.toLowerCase();
  if (
    pathname.startsWith('/api/') ||
    pathname === '/api' ||
    pathname.startsWith('/mcp/') ||
    pathname === '/mcp' ||
    pathname.startsWith('/oauth/') ||
    pathname.startsWith('/auth/') ||
    pathname.startsWith('/media/')
  ) {
    return true;
  }

  // Never intercept cross-origin API/auth calls (e.g., Render backend, Google OAuth)
  if (url.origin !== self.location.origin) {
    const isGoogleFonts =
      url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
    return !isGoogleFonts;
  }

  return false;
}

// Public Google Fonts stylesheets
registerRoute(
  ({ url, request }) =>
    !isSensitiveOrBypassUrl(url, request) && url.origin === 'https://fonts.googleapis.com',
  new StaleWhileRevalidate({
    cacheName: RUNTIME_FONT_STYLE_CACHE,
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 12, maxAgeSeconds: 7 * 24 * 60 * 60 }),
    ],
  })
);

// Public Google Fonts woff2 font files
registerRoute(
  ({ url, request }) =>
    !isSensitiveOrBypassUrl(url, request) && url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: RUNTIME_FONT_ASSET_CACHE,
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 20, maxAgeSeconds: 365 * 24 * 60 * 60 }),
    ],
  })
);

// Application Navigation: Network-First, falling back safely to precached offline.html.
// Never serves cached API or user-specific pages as live data.
const navigationHandler = async ({ request, url }) => {
  if (isSensitiveOrBypassUrl(url, request)) {
    return fetch(request);
  }
  try {
    const networkResponse = await fetch(request);
    if (networkResponse && networkResponse.ok) {
      return networkResponse;
    }
    const fallback = await matchPrecache('/offline.html');
    return fallback || networkResponse;
  } catch {
    const offlineFallback = await matchPrecache('/offline.html');
    if (offlineFallback) {
      return offlineFallback;
    }
    return new Response(
      '<!doctype html><title>Offline — IKIN QMS</title><h1>You are offline</h1><p>Reconnect to access IKIN QMS.</p>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }
};

registerRoute(
  new NavigationRoute(navigationHandler, {
    denylist: [/^\/api(?:\/|$)/, /^\/mcp(?:\/|$)/, /^\/oauth(?:\/|$)/, /^\/media(?:\/|$)/],
  })
);

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => !key.startsWith('workbox-precache') && !SAFE_RUNTIME_CACHES.has(key))
          .map((key) => caches.delete(key))
      );
      await clientsClaim();
    })()
  );
});

self.addEventListener('message', (event) => {
  const payload = event?.data;
  if (!payload) return;

  if (payload.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  // Defense-in-depth reset on logout or account switch on shared devices
  if (payload.type === 'QMS_AUTH_RESET') {
    event.waitUntil(
      (async () => {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((key) => !key.startsWith('workbox-precache') && !SAFE_RUNTIME_CACHES.has(key))
            .map((key) => caches.delete(key))
        );
      })()
    );
  }
});
