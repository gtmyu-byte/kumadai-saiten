/* 熊大医数学 写真採点 — オフライン用の保存と，新しい版への入れ替え
   新しい版を出すときは VERSION を変える。アプリは新しい版を裏で保存し，「更新する」が押されたら入れ替わる。 */
var APP = "kumadai-saiten";
var VERSION = "1.0.0";
var NOTES = ["GitHub 版の最初の版"];
var FILES = ["index.html", "manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png", "pdf.min.js", "pdf.worker.min.js", "kai1.pdf", "kai2.pdf", "kai3.pdf", "kai4.pdf", "sheets.pdf"];
var CACHE = APP + "-" + VERSION;
var FONTS = APP + "-fonts";
var filling = null;

/* 足りないファイルだけを，ブラウザの一時保存を通さずに取りに行く */
function fill() {
  if (filling) return filling;
  filling = caches.open(CACHE).then(function (c) {
    return Promise.all(FILES.map(function (f) {
      return c.match(f).then(function (hit) {
        if (hit) return null;
        return fetch(new Request(f, { cache: "reload" })).then(function (res) {
          if (!res.ok) throw new Error(f + " " + res.status);
          return c.put(f, res);
        });
      });
    }));
  }).then(function () { filling = null; }, function (e) { filling = null; throw e; });
  return filling;
}
function count() {
  return caches.open(CACHE).then(function (c) {
    return Promise.all(FILES.map(function (f) { return c.match(f); }));
  }).then(function (list) { return list.filter(Boolean).length; });
}

self.addEventListener("install", function (e) {
  e.waitUntil(fill());
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    /* 消すのは，このアプリの古い版だけ（同じ github.io のほかのアプリの保存には触らない） */
    return Promise.all(keys.filter(function (k) { return k.indexOf(APP + "-") === 0 && k !== CACHE && k !== FONTS; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener("message", function (e) {
  var d = e.data || {}, port = e.ports && e.ports[0];
  function reply(v) { if (port) port.postMessage(v); }
  if (d.type === "SKIP_WAITING") { self.skipWaiting(); return; }
  if (d.type === "VERSION") { reply({ version: VERSION, notes: NOTES }); return; }
  if (d.type === "STATUS") {
    e.waitUntil(count().then(function (have) {
      reply({ version: VERSION, have: have, total: FILES.length, filling: !!filling });
      /* ほかのアプリなどに保存を消されていたら，ここで取り直す */
      if (have < FILES.length && d.repair && !filling) return fill().catch(function () {});
      return null;
    }, function () { reply({ version: VERSION, have: 0, total: FILES.length, filling: false }); }));
  }
});

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin === self.location.origin) {
    var base = new URL(self.registration.scope).pathname;
    if (url.pathname.indexOf(base) !== 0) return;
    var rel = url.pathname.slice(base.length);
    if (rel === "" || (req.mode === "navigate" && FILES.indexOf(rel) < 0)) rel = "index.html";
    if (FILES.indexOf(rel) < 0) return;
    e.respondWith(caches.open(CACHE).then(function (c) {
      return c.match(rel).then(function (hit) {
        if (hit) return hit;
        return fetch(req).then(function (res) {
          if (res && res.ok && req.headers.get("range") === null) { var copy = res.clone(); c.put(rel, copy).catch(function () {}); }
          return res;
        });
      });
    }));
    return;
  }
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    /* 文字の形（Web フォント）は，一度使ったものを残しておく。なければ端末の文字で表示される */
    e.respondWith(caches.open(FONTS).then(function (c) {
      return c.match(req).then(function (hit) {
        if (hit && url.hostname === "fonts.gstatic.com") return hit;
        var net = fetch(req).then(function (res) {
          if (res && (res.ok || res.type === "opaque")) c.put(req, res.clone()).catch(function () {});
          return res;
        });
        if (hit) { net.catch(function () {}); return hit; }
        return net;
      });
    }));
  }
});
