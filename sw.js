/* Peso Calc: keeps a copy of the page on the device so it opens without a signal.
   It always asks the network first, so a new version shows as soon as there is one;
   the saved copy is only used when the network fails or takes too long. */
var CACHE = 'pesocalc-v1';
var FILES = ['./', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
var WAIT_MS = 3000;

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) { return cache.addAll(FILES); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (names) {
        return Promise.all(names
          .filter(function (name) { return name.indexOf('pesocalc-') === 0 && name !== CACHE; })
          .map(function (name) { return caches.delete(name); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

function saved(request) {
  return caches.open(CACHE).then(function (cache) {
    return cache.match(request, { ignoreSearch: true }).then(function (hit) {
      if (hit || request.mode !== 'navigate') return hit;
      return cache.match('./');
    });
  });
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;
  // Only this page's own files. The exchange-rate requests go straight to the network.
  if (new URL(request.url).origin !== self.location.origin) return;

  var fresh = fetch(request).then(function (response) {
    if (response && response.ok) {
      var copy = response.clone();
      caches.open(CACHE).then(function (cache) { return cache.put(request, copy); }).catch(function () {});
    }
    return response;
  });

  var inTime = new Promise(function (resolve, reject) {
    var timer = setTimeout(function () { reject(new Error('slow')); }, WAIT_MS);
    fresh.then(
      function (response) { clearTimeout(timer); resolve(response); },
      function (error) { clearTimeout(timer); reject(error); }
    );
  });

  event.respondWith(
    inTime.catch(function () {
      // No answer in time: the saved copy if there is one, else keep waiting for the network.
      return saved(request).then(function (hit) { return hit || fresh; });
    })
  );
});
