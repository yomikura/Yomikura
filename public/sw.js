// The production build replaces these markers with its complete asset list.
const BUILD_ID = "__YOMIKURA_BUILD_ID__";
const SCOPE = new URL(self.registration.scope).pathname;
const CACHE_PREFIX = SCOPE === "/" ? "yomikura-shell-" : `yomikura-subpath-${encodeURIComponent(SCOPE)}-`;
const CACHE_NAME = CACHE_PREFIX + BUILD_ID;
const PRECACHE_ASSETS = Object.entries(/*__YOMIKURA_PRECACHE__*/{}).flatMap(
  ([directory, files]) => files.map((file) => SCOPE + directory + file),
);
const INDEX_URL = SCOPE + "index.html";
const SHARE_PATH = SCOPE + "open-title";
const sharedTitles = new Map();

async function readSharedTitle(request) {
  const type = request.headers.get("content-type")?.split(";", 1)[0];
  if (type !== "application/x-www-form-urlencoded" || !request.body) return undefined;
  const reader = request.body.getReader();
  let length = 0;
  const decoder = new TextDecoder();
  let form = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 16 * 1024) {
        await reader.cancel();
        return undefined;
      }
      form += decoder.decode(value, { stream: true });
    }
    const params = new URLSearchParams(form + decoder.decode());
    return [params.get("text"), params.get("title")]
      .map((value) => value?.replace(/[\s\p{Cc}]+/gu, " ").trim())
      .find((value) => value && value.length <= 500 && !/^https?:\/\/\S+$/i.test(value));
  } finally {
    reader.releaseLock();
  }
}

async function openSharedTitle(request) {
  const title = await readSharedTitle(request).catch(() => undefined);
  const url = new URL(SHARE_PATH, self.location.origin);
  if (title) {
    const now = Date.now();
    for (const [token, item] of sharedTitles) if (item.expires <= now) sharedTitles.delete(token);
    if (sharedTitles.size >= 8) sharedTitles.delete(sharedTitles.keys().next().value);
    const token = crypto.randomUUID();
    sharedTitles.set(token, { title, expires: now + 60_000 });
    url.hash = token;
  }
  return Response.redirect(url, 303);
}

self.addEventListener("message", (event) => {
  if (event.origin !== self.location.origin) return;
  const { type, token } = event.data ?? {};
  if (type === "yomikura-away" && event.ports[0]) {
    // A first visit may not yet be controlled. Ignore other apps on this origin.
    event.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then(windows =>
      event.ports[0].postMessage({id:event.source?.id,away:!windows.some(w => w.url.startsWith(self.registration.scope) &&
        w.focused && w.visibilityState === "visible")})));
    return;
  }
  if (type !== "take-shared-title" || typeof token !== "string" || !event.ports[0] || !event.source?.url) return;
  const sender = new URL(event.source.url);
  if (sender.origin !== self.location.origin || sender.pathname !== SHARE_PATH) return;
  const item = sharedTitles.get(token);
  sharedTitles.delete(token);
  event.ports[0].postMessage(item && item.expires > Date.now() ? item.title : null);
});

self.addEventListener("install", (event) => {
  // A worker waits until its entire generation is available. Existing tabs keep
  // their previous worker until they close; no reading session is force-reloaded.
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_ASSETS.map((url) => new Request(url, { cache: "reload" })))));
});
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      // A nested scope such as /reader/-archive/ shares the parent prefix.
      // Only remove complete generation names from this registration.
      const owned = name.startsWith(CACHE_PREFIX) && /^[a-f0-9]{20}(?:-[a-z0-9]+)?$/.test(name.slice(CACHE_PREFIX.length));
      if (name !== CACHE_NAME && (owned || SCOPE === "/" && /^yomikura-v\d+$/.test(name))) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", (event) => {
  const request = event.request, url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE)) return;
  if (request.method === "POST" && request.mode === "navigate" && url.pathname === SHARE_PATH) {
    event.respondWith(openSharedTitle(request));
    return;
  }
  if (request.method !== "GET") return;
  const relativePath = url.pathname.slice(SCOPE.length);
  if (relativePath.startsWith("api/") || relativePath === "sw.js" ||
      relativePath === "login.html" || relativePath === "tracker-return.html") return;
  if (request.mode === "navigate") {
    event.respondWith((async () => {
      // Keep index and lazy chunks in the same generation, including a never
      // visited deep link opened with both the app server and backend offline.
      const cached = await (await caches.open(CACHE_NAME)).match(INDEX_URL);
      return cached || fetch(request);
    })());
    return;
  }
  if (!PRECACHE_ASSETS.includes(url.pathname)) return;
  event.respondWith((async () => (await (await caches.open(CACHE_NAME)).match(url.pathname)) || fetch(request))());
});

// Fixed destinations only. Never use a notification's supplied URL or navigate
// away from an open chapter or an unfinished edit.
self.addEventListener("notificationclick", event => {
  const slot = event.notification.data?.slot;
  const routes = new Map([
    ["chapters","updates"], ["library","updates"], ["device","downloads"],
    ["server","downloads#server"], ["sync","library"], ["backup","settings/backup"],
    ["test","settings/library#system-notifications"],
  ]);
  if (!routes.has(slot) || event.notification.tag !== "yomikura." + slot) return;
  event.notification.close();
  event.waitUntil((async () => {
    const url = new URL(routes.get(slot),self.registration.scope);
    const clients = await self.clients.matchAll({type:"window"});
    const {token,clientId}=event.notification.data;
    if(token && ["pause","read","seen"].includes(event.action)){
      const owner=clients.find(c=>c.id===clientId && c.url.startsWith(self.registration.scope));
      if(owner){
        await owner.focus();
        owner.postMessage({type:"yomikura-action",token,action:event.action});
        return;
      }
    }
    const match = clients.find(client => client.url === url.href);
    if (match) return match.focus();
    return self.clients.openWindow(url.href);
  })());
});
