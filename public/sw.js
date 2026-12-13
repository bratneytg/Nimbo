// Service worker mínimo: permite instalar Nimbo como app (PWA). Siempre red primero.
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => self.clients.claim());
self.addEventListener('fetch', () => {});
