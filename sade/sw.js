/*
  Çevrimdışı çalışma.

  Sayfa, stil, betik ve video listesi her açılışta önce internetten sorulur (tarayıcının kendi
  önbelleği atlanarak); böylece yapılan değişiklikler, örneğin yeni eklenen bir video, hemen
  görünür. İnternet yoksa ya da 4 saniyede yanıt gelmezse son kaydedilen kopya gösterilir ve
  yenisi arka planda kaydedilir; bağış bilgileri bağlantı olmadan da okunabilir.

  Görseller ve yazı tipleri kayıtlı kopyadan hemen verilir, yenisi arka planda alınır: değişen bir
  logo bir sonraki açılışta görünür.

  Instagram'dan gelen her şey bu dosyanın dışındadır.
*/

// Her klasörün (ana sayfa, /sade/) kendi kaydı vardır; birinin güncellemesi ötekini silmez.
const KAPSAM = new URL(self.registration.scope).pathname.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'kok';
const ON_EK = 'abi-kardes-' + KAPSAM + '-';
const CACHE = ON_EK + 'v4';

// Kurulumda kaydedilenler. Liste eksik kalsa bile ziyaret edilen her dosya ayrıca kaydedilir.
const SHELL = [
  './',
  'styles.css',
  'app.js',
  'videolar.txt',
  'manifest.webmanifest',
  'fonts/public-sans-latin-wght-normal.woff2',
  'fonts/public-sans-latin-ext-wght-normal.woff2',
  'img/logo.png',
  'img/icon-192.png',
];

const NETWORK_TIMEOUT_MS = 4000;
const STATIC_FILE = /\.(?:png|jpe?g|webp|svg|ico|woff2)$/i;

// Ağ az önce yavaş kaldıysa aynı açılıştaki diğer dosyalar ayrı ayrı 4'er saniye bekletilmez.
const SLOW_MEMORY_MS = 30000;
let slowUntil = 0;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        // Tek bir dosya eksik diye kurulumun tamamı başarısız olmasın.
        Promise.all(SHELL.map((url) => cache.add(new Request(url, { cache: 'no-cache' })).catch(() => {})))
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      // Yalnızca bu sitenin eski kayıtları silinir; aynı adresi paylaşan başka sitelere dokunulmaz.
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE && (key.startsWith(ON_EK) || /^abi-kardes-v\d+$/.test(key))).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(STATIC_FILE.test(url.pathname) ? cachedThenRefresh(event) : networkFirst(event));
});

// Kayıt anahtarı: adresin soru işaretinden sonrası atılır. Instagram ve benzeri uygulamalar
// bağlantıya her seferinde farklı izleme ekleri koyar; bunlar ayrı kopyalar biriktirmesin.
// Ana sayfa ("./" ve "index.html") tek anahtarda tutulur; diğer her dosya kendi adresinde.
function cacheKey(request) {
  const url = new URL(request.url);
  const root = new URL('./', self.registration.scope);
  const isHome = url.pathname === root.pathname || url.pathname === root.pathname + 'index.html';
  if (request.mode === 'navigate' && isHome) return root.href;
  return url.origin + url.pathname;
}

function fromCache(key) {
  return caches.open(CACHE).then((cache) => cache.match(key));
}

function save(key, response) {
  if (!response || !response.ok || response.type !== 'basic') return undefined;
  const copy = response.clone();
  return caches.open(CACHE).then((cache) => cache.put(key, copy));
}

// Ağdan ister ve yanıtı kaydeder. Kaydın yarıda kesilmemesi için event.waitUntil, olay işlenirken
// (eşzamanlı olarak) çağrılır.
function fetchAndSave(event, key, init) {
  const network = fetch(event.request, init);
  event.waitUntil(network.then((response) => save(key, response)).catch(() => {}));
  return network;
}

async function networkFirst(event) {
  const key = cacheKey(event.request);
  const isNavigation = event.request.mode === 'navigate';
  const network = fetchAndSave(event, key, { cache: 'no-cache' });
  // Yanıt beklenmese bile reddedilen söz konsola hata düşürmesin.
  network.catch(() => {});

  const cached = await fromCache(key);
  if (!cached) return network;

  // Ağ az önce yavaştı: sayfanın kendisi dışındaki dosyalar kayıttan hemen verilir, yenisi arka planda gelir.
  if (!isNavigation && Date.now() < slowUntil) return cached;

  try {
    const response = await Promise.race([
      network,
      new Promise((resolve, reject) => setTimeout(() => reject(new Error('timeout')), NETWORK_TIMEOUT_MS)),
    ]);
    // Sunucu geçici olarak hata veriyorsa kayıtlı kopya daha iyidir.
    return response.status >= 500 ? cached : response;
  } catch (error) {
    slowUntil = Date.now() + SLOW_MEMORY_MS;
    return cached;
  }
}

async function cachedThenRefresh(event) {
  const key = cacheKey(event.request);
  // Tarayıcının kendi önbelleği atlanır; yoksa değişen bir logo günlerce eski kalabilir.
  const network = fetchAndSave(event, key, { cache: 'no-cache' });
  network.catch(() => {});
  const cached = await fromCache(key);
  return cached || network;
}
