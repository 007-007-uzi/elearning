// Service worker: offline app shell + safe caching.
// - Pages: network first, fall back to cache, then to offline.html
// - Own static files and CDN libraries: stale-while-revalidate
// - Firebase / Cloudinary / Streamlit traffic is never intercepted
const CACHE_NAME = "elearning-v10";

const APP_SHELL = [
  "offline.html",
  "index.html",
  "student.html",
  "teacher.html",
  "admin.html",
  "style.css",
  "ui.js",
  "common.js",
  "firebase-config.js",
  "login.js",
  "student.js",
  "teacher.js",
  "admin.js",
  "manifest.json",
  "icons/icon-192.png",
  "icons/icon-512.png"
];

const CDN_HOSTS = ["cdn.jsdelivr.net", "www.gstatic.com"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(APP_SHELL.map((url) =>
        cache.add(url).catch(() => console.warn("Could not precache", url)))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(request, fallbackOffline = false) {
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) return cached;
    return fallbackOffline ? caches.match("offline.html") : Response.error();
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const refresh = fetch(request)
    .then((response) => {
      if (response && (response.ok || response.type === "opaque")) cache.put(request, response.clone());
      return response;
    })
    .catch(() => undefined);
  return cached || (await refresh) || Response.error();
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  if (request.mode === "navigate" && url.origin === self.location.origin) {
    event.respondWith(networkFirst(request, true));
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(request, false));
    return;
  }

  if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(staleWhileRevalidate(request));
  }
  // anything else (Firestore, Auth, Cloudinary, Streamlit...) goes straight to the network
});
