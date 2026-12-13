/* global self, caches, fetch, Request, Response */
/*
 * Lets phones offer the academy as an app, and shows a plain page instead of the
 * browser's error when there is no internet. It keeps that one page only: no
 * lesson, account or other academy page is ever stored on the device.
 */
const CACHE = "offline-v1";
const OFFLINE_PAGE = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(new Request(OFFLINE_PAGE, { cache: "reload" })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name)));
      // The browser asks for the page while this script starts, so pages open no slower.
      await self.registration.navigationPreload?.enable();
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  // Whole pages only, not frames (lessons, documents), files or data.
  if (request.mode !== "navigate" || request.destination !== "document") return;
  if (request.method !== "GET") return;

  event.respondWith(
    (async () => {
      try {
        return (await event.preloadResponse) ?? (await fetch(request));
      } catch {
        return (await caches.match(OFFLINE_PAGE)) ?? Response.error();
      }
    })(),
  );
});
