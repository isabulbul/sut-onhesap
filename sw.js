/* SUT Ön Hesap — çevrimdışı çalışma.
   Uygulama dosyaları önce ağdan istenir (güncelleme gelsin diye), ağ yoksa önbellekten verilir.
   SUT sürüm dosyaları (data/sut-*.json) adı değişmediği sürece aynı kaldığı için önce önbellekten verilir.
   İlk açılışta en güncel SUT sürümü indirilip saklanır; eski tarihler seçildikçe o sürümler de saklanır. */
const SURUM = '20261203161039';
// SUT veri dosyalarının biçimi değişince artırılır: eski önbellekteki SUT dosyaları taşınmaz, yeniden indirilir
const VERI = 'v2'; // v2: EK-2/A-2 başlık satırları (BT, MRG…) kodlara açıldı
const ONBELLEK = 'sut-onhesap-' + VERI + '-' + SURUM;
const KABUK = ['./', 'index.html', 'src/motor.js', 'data/surumler.json', 'data/parametreler.json', 'manifest.webmanifest', 'simge-180.png', 'simge-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(ONBELLEK);
    await c.addAll(KABUK);
    try {
      const ind = await (await c.match('data/surumler.json')).json();
      const son = ind[ind.length - 1];
      if (son && son.dosya) await c.add(son.dosya);
    } catch (err) { /* ilk SUT dosyası kullanılırken yine saklanır */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const adlar = await caches.keys();
    const eski = adlar.filter((a) => a.startsWith('sut-onhesap-') && a !== ONBELLEK);
    // SUT sürüm dosyalarını yeni önbelleğe taşı: telefonda yeniden indirilmesin
    const yeni = await caches.open(ONBELLEK);
    for (const a of eski) {
      const c = await caches.open(a);
      if (a.startsWith('sut-onhesap-' + VERI + '-')) for (const r of await c.keys()) if (/\/data\/sut-[\d-]+\.json$/.test(new URL(r.url).pathname) && !(await yeni.match(r))) await yeni.put(r, await c.match(r));
      await caches.delete(a);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  const yol = new URL(r.url).pathname;
  if (/\/data\/sut-[\d-]+\.json$/.test(yol)) { e.respondWith(oncedenOnbellek(r)); return; }
  e.respondWith(onceAg(r));
});

async function oncedenOnbellek(r) {
  const c = await caches.open(ONBELLEK);
  const var_ = await c.match(r);
  if (var_) return var_;
  const y = await fetch(r);
  if (y.ok) c.put(r, y.clone());
  return y;
}

async function onceAg(r) {
  const c = await caches.open(ONBELLEK);
  try {
    const y = await fetch(r, { cache: 'no-cache' });
    if (y.ok) c.put(r, y.clone());
    return y;
  } catch (err) {
    const var_ = (await c.match(r, { ignoreSearch: true })) || (r.mode === 'navigate' ? await c.match('index.html') : null);
    if (var_) return var_;
    throw err;
  }
}
