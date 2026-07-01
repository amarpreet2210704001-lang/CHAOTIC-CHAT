// Minimal service worker (mostly to satisfy PWA installability requirements).
self.addEventListener('install', (e) => self.skipWaiting());
self.addEventListener('activate', (e) => self.clients.claim());
self.addEventListener('fetch', () => {}); // network-only, no offline caching for a live chat app
