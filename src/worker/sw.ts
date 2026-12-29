/**
 * Service worker: precaches the app shell so that it starts offline. API
 * requests go to other origins and are never touched. The build replaces
 * `PRECACHE` and `VERSION`.
 */
declare const PRECACHE: string[];
declare const VERSION: string;

const worker = globalThis as unknown as ServiceWorkerGlobalScope;

const CACHE = `hakito-${VERSION}`;

worker.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)));
});

worker.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const outdated = (await caches.keys()).filter(
        (key) => key.startsWith("hakito-") && key !== CACHE,
      );
      await Promise.all(outdated.map((key) => caches.delete(key)));
      await worker.clients.claim();
    })(),
  );
});

worker.addEventListener("message", (event) => {
  if (event.data === "activate") void worker.skipWaiting();
});

worker.addEventListener("fetch", (event) => {
  const { request } = event;
  if (
    request.method !== "GET" ||
    new URL(request.url).origin !== worker.location.origin
  )
    return;
  const cached =
    request.mode === "navigate"
      ? caches.match("/index.html")
      : caches.match(request);
  event.respondWith(cached.then((response) => response ?? fetch(request)));
});

worker.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const [client] = await worker.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      await (client ? client.focus() : worker.clients.openWindow("/"));
    })(),
  );
});
