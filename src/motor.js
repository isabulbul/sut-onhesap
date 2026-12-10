/* SUT İlave Ücret Kural Motoru (v2)
 * Tarayıcıda window.SutMotor, Node'da module.exports.
 * - Her kalem kendi işlem tarihiyle değerlendirilir; liste (EK-2/A, 2/B, 2/C) o tarihte
 *   yürürlükte olan liste sürümünden seçilir.
 * - Her karar SUT madde atfı ve gerekçesiyle döner; rapor metni tek ve net sonuç verir.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SutMotor = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ETIKET = {
    YB: { ad: 'Yoğun bakım hizmeti', bent: 'b' },
    YANIK: { ad: 'Yanık tedavisi', bent: 'c' },
    KANSER: { ad: 'Kanser tedavisi (radyoterapi, kemoterapi, radyoizotop)', bent: 'ç' },
    YENIDOGAN: { ad: 'Yenidoğana verilen hizmet', bent: 'd' },
    NAKIL: { ad: 'Organ, doku ve kök hücre nakli', bent: 'e' },
    DOGUMSAL: { ad: 'Doğumsal anomali için cerrahi işlem', bent: 'f' },
    HEMODIYALIZ: { ad: 'Hemodiyaliz tedavisi', bent: 'g' },
    KVC: { ad: 'Kardiyovasküler cerrahi işlem', bent: 'ğ' },
    ISITSEL_IMPLANT: { ad: 'İşitsel implant işlemi', bent: 'h' },
    EK2G: { ad: 'EK-2/G Listesindeki işlem', bent: 'j' },
  };
  const MUAF_ETIKETLER = Object.keys(ETIKET);
  const TANI_KURAL = { DOGUMSAL: { re: /^Q\d{2}/i, aralik: 'Q00–Q99', ornek: 'Q21.0' }, YANIK: { re: /^T(2\d|3[0-2])(\b|\.|\d|$)/i, aralik: 'T20–T32', ornek: 'T22.2' } };

  const SUNUCULAR = {
    OZEL2: { ad: 'İkinci basamak özel hastane', sinif: 'ÖH2', ilave: 'GENEL', katilim: 'ozel', tahsil: 'SUNUCU' },
    OZEL3: { ad: 'Üçüncü basamak özel hastane', sinif: 'ÖH3', ilave: 'GENEL', katilim: 'ozel', tahsil: 'SUNUCU' },
    AFILASYON: { ad: 'Vakıf üniversitesi afilasyonlu özel hastane', sinif: 'ÖH2', ilave: 'GENEL', katilim: 'ozel', tahsil: 'SUNUCU' },
    OTM: { ad: 'Özel tıp merkezi', sinif: 'ÖTM', ilave: 'GENEL', katilim: 'ozel', tahsil: 'SUNUCU' },
    ODM: { ad: 'Özel dal merkezi', sinif: 'ÖDM', ilave: 'GENEL', katilim: 'ozel', tahsil: 'SUNUCU' },
    VAKIF_UNIV: { ad: 'Vakıf üniversitesi hastanesi (tıp fakültesi)', sinif: 'U2', ilave: 'GENEL', katilim: 'vakif_univ', egitim: true, tahsil: 'ECZANE' }, // U2 üçüncü basamak resmi (1.4.3.A(3)); katılım payı eczanede (1.8.1(2))
    DEVLET_UNIV: { ad: 'Devlet üniversitesi hastanesi', sinif: 'U1', ilave: 'OGRETIM_UYESI', katilim: 'devlet_univ', egitim: true, tahsil: 'ECZANE' },
    EAH: { ad: 'Eğitim ve araştırma hastanesi', sinif: 'A1', ilave: 'YOK', katilim: 'eah', egitim: true, tahsil: 'ECZANE' },
    BAKANLIK3: { ad: 'Sağlık Bakanlığı üçüncü basamak hastane', sinif: 'A2', ilave: 'YOK', katilim: 'bakanlik3', tahsil: 'ECZANE' },
    RESMI2: { ad: 'İkinci basamak resmi hastane', sinif: 'B', ilave: 'YOK', katilim: 'resmi2', tahsil: 'ECZANE' },
    ADSM: { ad: 'Ağız ve diş sağlığı merkezi / hastanesi', sinif: 'B', ilave: 'YOK', katilim: 'resmi2', tahsil: 'ECZANE' },
  };
  const SINIF3 = ['U1', 'U2', 'A1', 'A1 Dal', 'A2', 'A2 Dal'];
  const GOZ_BRANS = '2900'; // EK-2/A Göz Hastalıkları
  const IVF_KOD = ['P621043', 'P621044', 'P621045', 'P621046']; // yardımcı üreme yöntemi (2.4.4.İ)
  const trKucuk = (x) => String(x || '').toLocaleLowerCase('tr').replace(/[^a-zçğıöşü0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const DURAK3B = new Set(['ve', 'veya', 'her', 'türlü', 'çeşitleri', 'disposable', 'ile', 'olan', 'ürünler', 'ürünleri', 'için', 'gibi', 'tek', 'çift', 'taraflı', 'yatarak', 'tedavilerde', 'cc', 'likler', 'sut', 'eki', 'listelerde', 'belirtilenler', 'hariç', 'vb', 'v', 'b']);
  function ek3bEslesme(veri, ad) {
    const L = veri && veri.ek3b; if (!L || !ad) return null;
    const metin = ' ' + trKucuk(ad) + ' ', kel = metin.trim().split(' ');
    const var_ = (k) => (k.length >= 5 ? kel.some((w) => w.startsWith(k)) : kel.includes(k));
    for (const [tur, liste] of [['B1', L.b1 || []], ['B2', L.b2 || []]]) {
      for (const e of liste) {
        const ana = trKucuk(String(e.a).replace(/\(.*?\)/g, ' ')), har = /\(([^)]*)hariç\)/i.exec(e.a);
        const k = ana.split(' ').filter((w) => w.length >= 3 && !DURAK3B.has(w) && !/^\d+$/.test(w)).slice(0, 2);
        if (!k.length || !k.every(var_)) continue;
        if (har && trKucuk(har[1]).split(' ').filter((w) => w.length >= 4).every(var_)) continue; // "(cerrahi steril eldiven hariç)"
        return { tur, a: e.a, g: e.g };
      }
    }
    return null;
  }

  const KISILER = {
    NORMAL: { ad: 'Genel sağlık sigortalısı / bakmakla yükümlü olunan kişi' },
    GELIR_AYLIK: { ad: 'Kurumdan gelir/aylık alan veya bakmakla yükümlüsü', gelirAylik: true },
    SEREF_1005: { ad: '1005 s. Kanun şeref aylığı alan / eşi', ilaveMuaf: 'a', katilimMuaf: ['1.8.1', '1.8.2', '1.8.3', '1.8.4'] },
    SEREF_1005_BY: { ad: '1005 s. Kanun şeref aylığı alanın bakmakla yükümlüsü (eşi dışında)', ilaveMuaf: 'a' }, // katılım payı muafiyeti yalnız kendisi ve eşi (1.8.5(11))
    NAKDI_2330: { ad: '2330 s. Kanun aylık alan / bakmakla yükümlüsü', ilaveMuaf: 'b', katilimMuaf: ['1.8.1', '1.8.2', '1.8.3', '1.8.4'] },
    HARP_3713: { ad: 'Harp malullüğü / 3713 s. Kanun aylığı alan / bakmakla yükümlüsü', ilaveMuaf: 'c', katilimMuaf: ['1.8.1', '1.8.2', '1.8.3', '1.8.4'] },
    YARALI_3713_21: { ad: '3713/21 olaylarında yaralanan (tedavi sonuçlanıncaya kadar)', ilaveMuaf: 'ç', katilimMuaf: ['1.8.1', '1.8.2', '1.8.3', '1.8.4'] },
    MADDE_60_12: { ad: '5510/60-12 kapsamında GSS', ilaveMuaf: 'd', katilimMuaf: ['1.8.1', '1.8.2', '1.8.3'] },
    MADDE_60_13_14: { ad: '5510/60-13 ve 14 kapsamında GSS / bakmakla yükümlüsü', ilaveMuaf: 'e', katilimMuaf: ['1.8.1', '1.8.2', '1.8.3', '1.8.4'] },
    VAZIFE_MALULU: { ad: 'Vazife malulü', katilimMuaf: ['1.8.1', '1.8.2', '1.8.3', '1.8.4'] },
    VATANI_3292: { ad: '3292 s. Kanun vatani hizmet tertibi aylığı alan', katilimMuaf: ['1.8.1', '1.8.2', '1.8.3'] },
    KORUNMA_2828: { ad: '2828 s. Kanun kapsamında korunan', katilimMuaf: ['1.8.1', '1.8.2', '1.8.3'] },
  };

  const UCRETSIZ_NEDEN = {
    PAKET: { ad: 'Tanıya dayalı işleme dahil', madde: '2.2.2.B-1(1)', metin: 'Tanıya dayalı işlemin kapsamındadır (yatak, muayene, operasyon ve girişimler, sarf malzemesi, anestezi, tetkikler, tıbbi zorunluluk halinde refakat); ayrıca ücretlendirilemez.' },
    YENIDOGAN: { ad: 'Yenidoğana verilen hizmet', madde: '1.9.3(1)-d', metin: 'Yenidoğana verilen sağlık hizmetleri için hiçbir ilave ücret alınamaz.' },
    HEDIYE: { ad: 'Ücretsiz (hediye) nitelendirilmiş', madde: '-', metin: 'Sağlık hizmeti sunucusunca ücretsiz (hediye) olarak nitelendirilmiş; bedelden pay ayrılmamıştır.' },
    DOGRULANAMADI: { ad: 'Belgelerle doğrulanamadı', madde: '1.9.1(5)', metin: 'Nitelik, miktar ve birim fiyat yönünden dosya kapsamındaki belgelerle doğrulanamadığından hesaplamaya dahil edilmemiştir.' },
    DIGER: { ad: 'Diğer', madde: '-', metin: 'Ayrıca ücretlendirilemez.' },
  };

  const trunc2 = (x) => Math.floor(x * 100 + 1e-6) / 100;
  const r2 = (x) => Math.round(x * 100 + (x >= 0 ? 1e-9 : -1e-9)) / 100;
  const normKod = (k) => String(k || '').toUpperCase().replace(/[\s.]/g, '');
  const duz = (k) => (k.startsWith('P') ? k.slice(1) : k);
  const gecerli = (e, t) => !e.m && (!e.f || e.f <= t) && (!e.t || t <= e.t);
  const tl = (x) => (x == null ? '-' : (+x).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' TL');
  const sayi = (x, d) => (+x).toLocaleString('tr-TR', { minimumFractionDigits: d ?? 2, maximumFractionDigits: d ?? 2 });
  const kat = (c) => String(c).replace('.', ',');
  const tarihTR = (iso) => (iso ? iso.split('-').reverse().join('.') : '');
  const madde = (no, metin) => ({ no, metin });
  const bos = (x) => x == null || x === '';
  /** Tarihteki sağlık hizmeti KDV oranı (kesir, ör. 0.10). */
  function kdvOrani(parametreler, t) { const k = donemBul((parametreler || {}).kdv_saglik_hizmeti, t || new Date().toISOString().slice(0, 10)); return k ? k.oran / 100 : null; }
  function donemBul(liste, t) { return (liste || []).find((x) => (!x.f || x.f <= t) && (!x.t || t <= x.t)) || null; }

  /** Liste türü ve tarih için sürüm: yürürlük tarihi işlem tarihinden önce/aynı olan en yeni liste;
   *  aynı listeyi taşıyan sürümlerden en güncel olanı (satır bazındaki değişiklik izlerini en çok içeren). */
  function surumKimligi(indeks, t, liste) {
    const s = [...indeks].sort((a, b) => a.tarih.localeCompare(b.tarih));
    const ly = (v) => (v.liste_yururluk && v.liste_yururluk[liste]) || v.tarih;
    let aday = s.filter((v) => ly(v) <= t);
    if (!aday.length) return { id: s[0].id, uyari: true };
    const enYeni = aday.reduce((m, v) => (ly(v) > m ? ly(v) : m), '');
    aday = aday.filter((v) => ly(v) === enYeni);
    return { id: aday[aday.length - 1].id, uyari: false };
  }
  /** Metin hükümleri ve parametreler için: tarihi işlem tarihinden önce olan en yeni sürüm. */
  function metinSurumu(indeks, t) {
    const s = [...indeks].sort((a, b) => a.tarih.localeCompare(b.tarih));
    const a = s.filter((v) => v.tarih <= t);
    return (a.length ? a[a.length - 1] : s[0]).id;
  }
  const gunFarkiG = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
  function gerekliSurumler(vaka, indeks) {
    const ids = new Set();
    const tarihler = new Set([vaka.tarih, ...(vaka.kalemler || []).flatMap((k) => [k.tarih, ...(Array.isArray(k.gunler) ? k.gunler : [])])].filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x || '')));
    for (const t of tarihler) { ['2A', '2B', '2C', '2Ç'].forEach((l) => ids.add(surumKimligi(indeks, t, l).id)); ids.add(metinSurumu(indeks, t)); }
    return [...ids];
  }
  const indeksYap = (surumler) => surumler.map((v) => ({ id: v.surum.id, tarih: v.surum.tarih, liste_yururluk: v.surum.liste_yururluk, katsayi: v.parametreler.katsayi }));

  function indeksle(veri) {
    if (veri._idx) return veri._idx;
    const harita = (arr) => { const m = new Map(); (arr || []).forEach((e) => { if (!m.has(e.k)) m.set(e.k, []); m.get(e.k).push(e); }); return m; };
    Object.defineProperty(veri, '_idx', { enumerable: false, value: {
      b: harita(veri.ek2b), c: harita(veri.ek2c), dis: harita(veri.ek2cc), istisnai: harita(veri.ek1c), g: harita(veri.ek2g),
      a2: harita(veri.ek2a2), c1: harita(veri.ek2c1), ek3: harita(veri.ek3),
      brans: new Map((veri.ek2a && veri.ek2a.branslar || []).map((b) => [b.k, b])),
    } });
    return veri._idx;
  }
  function bul(m, kod, t) { const l = m.get(kod); return l ? (l.find((e) => gecerli(e, t)) || null) : null; }
  function etiketleri(veri, kod) { const et = veri.etiketler || {}; return [...new Set([...(et[kod] || []), ...(et[duz(kod)] || []), ...(et['P' + duz(kod)] || [])])]; }
  /** EK-2/A sınıf sütunu: eski listelerde özel hastaneler tek "ÖH" sütunundadır. */
  function sinifSutunu(veri, sinif) {
    const k = (veri.ek2a && veri.ek2a.kolonlar) || [];
    if (k.includes(sinif)) return sinif;
    if ((sinif === 'ÖH2' || sinif === 'ÖH3') && k.includes('ÖH')) return 'ÖH';
    if (sinif === 'ÖH' && k.includes('ÖH2')) return 'ÖH2';
    return sinif;
  }
  const sade = (x) => String(x || '').toLocaleLowerCase('tr-TR').replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u').replace(/â/g, 'a').replace(/î/g, 'i').replace(/û/g, 'u').replace(/[^a-z0-9]+/g, ' ').trim();
  const DURAK = new Set(['ameliyat', 'ameliyati', 'ameliyatim', 'operasyon', 'operasyonu', 'olacak', 'olacagim', 'olmak', 'islem', 'islemi', 'tedavi', 'tedavisi', 've', 'ile', 'icin', 'bir', 'yapilacak', 'cerrahi', 'cerrahisi', 'girisim', 'tamiri']);
  const ES = [
    [['kapakcik', 'kapakcigi', 'kapagi', 'kapak'], ['kapak', 'valv']], [['bypass', 'baypas'], ['by pass', 'koroner']], [['anjiyo', 'anjio'], ['anjiyografi', 'anjiografi']],
    [['bademcik'], ['tonsillektomi']], [['genizeti', 'geniz'], ['adenoidektomi']], [['apandisit', 'apandis'], ['apendektomi']], [['safra'], ['kolesistektomi', 'safra']], [['kese', 'kesesi'], ['kolesistektomi', 'kese']],
    [['fitik', 'fitigi'], ['herni', 'disk', 'diskektomi']], [['kasik'], ['inguinal']], [['rahim'], ['histerektomi', 'uterus']], [['katarakt'], ['katarakt', 'fakoemulsifikasyon']],
    [['protez', 'protezi'], ['protez', 'artroplasti']], [['kalca'], ['kalca']], [['diz'], ['diz']], [['burun'], ['septoplasti', 'rinoplasti', 'nazal']],
    [['mide'], ['gastrektomi', 'mide']], [['kucultme'], ['sleeve', 'bariatrik', 'gastrektomi']], [['tup', 'tupbebek'], ['embriyo', 'oosit', 'yardimci ureme']],
    [['normal'], ['vajinal']], [['dogum'], ['dogum', 'sezaryen']], [['varis'], ['varis', 'safen']], [['tiroid', 'guatr'], ['tiroidektomi', 'tiroid']], [['prostat'], ['prostat']],
    [['bobrek'], ['bobrek', 'nefr']], [['tas', 'tasi'], ['litotripsi', 'litotomi', 'tas']], [['menisku', 'meniskus', 'menisk'], ['menisk']], [['basur', 'hemoroid'], ['hemoroid']],
    [['mr', 'emar'], ['mr', 'manyetik rezonans']], [['tomografi'], ['bt', 'tomografi']], [['ultrason'], ['usg', 'ultrasonografi']], [['kalp'], ['kalp', 'kardiyak', 'kardiyovaskuler', 'koroner']],
    [['rontgen', 'rontgeni', 'filmi', 'grafi', 'grafisi'], ['grafi']], [['ekg'], ['ekg', 'elektrokardiyografi']], [['seker', 'diyabet'], ['glukoz ', 'glike hemoglobin']],
    [['tahlil', 'tahlili', 'tahlilleri', 'tetkik', 'tetkiki'], ['hemogram', 'kan sayimi', 'tam idrar', 'glukoz ', 'kolesterol ', 'tsh', 'sedimantasyon', 'crp']],
    [['dis'], ['dis', 'agiz']], [['dolgu', 'dolgusu'], ['dolgu']], [['kanal'], ['kanal tedavi']], [['cekim', 'cekimi', 'cektirme', 'cekilmesi'], ['cekim', 'cekimi']],
    [['kaplama', 'kuron', 'kron'], ['kuron', 'kron']], [['implant'], ['implant']], [['tel', 'braket', 'ortodonti'], ['ortodont']], [['temizlik', 'tartar', 'detartraj'], ['detartraj', 'dis tasi']],
    [['yirmilik', 'gomulu'], ['gomulu']], [['dis eti', 'diseti'], ['gingiv', 'periodont', 'dis eti']], [['beyin'], ['kraniotomi', 'beyin', 'intrakranial']], [['omurga', 'bel'], ['vertebra', 'lomber', 'disk']], [['sunnet'], ['sunnet', 'sirkumsizyon']], [['meme'], ['mastektomi', 'meme']],
  ];
  const SIK_TAHLIL = new Map(['L107020', 'L107010', 'L102890', 'L102820', 'L104520', 'L107380', 'L101850', 'L106650'].map((k, i) => [k, 1.6 - i * 0.02]));
  const kok = (w) => { let x = w; for (const e of ['lerinin', 'larinin', 'cigi', 'cugu', 'leri', 'lari', 'sini', 'sinin', 'nin', 'nun', 'cik', 'cuk', 'si', 'su', 'in', 'un']) if (x.length - e.length >= 4 && x.endsWith(e)) { x = x.slice(0, -e.length); break; } return x; };
  const kokRe = (w) => {
    if (w.length <= 3) return new RegExp('(^|\\s)' + w + '(i|in|e|te|ten|ler|leri|lerin|eti|si|ini)?(\\s|$)'); const k = kok(w); const s = k.slice(0, -1), son = k.slice(-1); const alt = { k: '[kg]', g: '[kg]', p: '[pb]', b: '[pb]', t: '[td]', d: '[td]', c: '[cc]' }[son] || son; return new RegExp('(^|\\s)' + s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + alt); };
  const HAY = new WeakMap();
  function samanlik(veri) {
    if (HAY.has(veri)) return HAY.get(veri);
    const out = [];
    for (const [liste, arr, bol, on] of [['2C', veri.ek2c, veri.ek2c_bolumler, ''], ['2B', veri.ek2b, veri.ek2b_bolumler, ''], ['2Ç', veri.ek2cc, veri.ek2cc_bolumler, 'dis tedavileri agiz dis ']]) {
      for (const e of arr || []) { const b = (bol || [])[e.s]; out.push({ liste, e, ad: sade(e.a), yol: on + sade(b ? (b.p || [b.n]).join(' ') : '') }); }
    }
    HAY.set(veri, out); return out;
  }
  /** Ön hesap aramasında kalemin hangi bölüme ait olduğu: 'TETKIK' (tahlil, görüntüleme, tanı testleri), 'TEDAVI' (ameliyat, girişim, tedavi) ya da 'IKISI'.
   *  EK-2/C ve EK-2/Ç her zaman tedavidir; EK-2/B'de SUT bölüm başlığına bakılır. */
  function aramaTuru(x) {
    if (!x || x.liste !== '2B') return 'TEDAVI';
    const y = ' ' + (x.bolum || '') + ' ', ust = ((x.bolum || '').match(/^(\d+)/) || [])[1];
    if (['3', '4', '5', '6'].includes(ust)) return 'TEDAVI';
    if (['2', '9', '10'].includes(ust)) return 'TETKIK';
    if (ust === '1') return 'YOK';
    if (/ 7 (5|6|10|12) | 8 1 /.test(y)) return 'TEDAVI'; // fizik tedavi, hiperbarik, diyaliz, kemoterapi-nakil, radyoterapi
    if (/kalp pili|tedavi amacli|ablasyon|radyonuklid tedavi|girisimsel radyolojik tedavi|kilavuzlugunda girisimsel/.test(y)) return 'TEDAVI';
    if (/ 7 (1|3|4|8|9|11) /.test(y)) return 'IKISI'; // deri, solunum, sindirim, göz, işitme, kadın doğum: tanı da tedavi de
    return 'TETKIK';
  }
  /** Bir kodun ön hesaptaki türü (aynı kod birden çok listedeyse tedavi baskındır). */
  function kodTuru(veri, kod) {
    const k = String(kod || '').toUpperCase(), d = k.replace(/^P(?=\d{6}$)/, ''); let t = null;
    for (const h of samanlik(veri)) if (h.e.k === k || h.e.k === d || h.e.k === 'P' + d) { const r = aramaTuru({ liste: h.liste, bolum: h.yol }); if (r === 'TEDAVI') return r; t = t === 'TETKIK' && r === 'IKISI' ? 'IKISI' : t || r; }
    return t || 'IKISI';
  }
  /** Ad, kod ya da halk diliyle arama. Her sözcük için ad (2 puan) veya bölüm başlığı (1 puan) eşleşmesi aranır. */
  function araGenis(veri, sorgu, t, limit) {
    const q = sade(sorgu); if (!q) return [];
    const qk = normKod(sorgu); const kodMu = /^[PL]?\d{4,6}$/i.test(String(sorgu).trim());
    const kelimeler = q.split(' ').filter((w) => w.length >= 2 && !DURAK.has(w));
    const lab = kelimeler.some((w) => /^(tahlil|tetkik|seker|kan)/.test(w)) && kelimeler.some((w) => /^(tahlil|tetkik|seker|sayim|testi?$)/.test(w));
    const gruplar = kelimeler.map((w) => { const es = ES.find(([a]) => a.some((x) => x === w || kok(x) === kok(w))); return [w, ...(es ? es[1] : [])].map((x) => (x.includes(' ') ? new RegExp('(^|\\s)' + x) : kokRe(x))); });
    const out = [];
    for (const h of samanlik(veri)) {
      const e = h.e; if (t && !gecerli(e, t)) continue;
      let puan = 0;
      if (kodMu) { if (e.k === qk || duz(e.k) === duz(qk)) puan = 100; else if (e.k.startsWith(qk) || duz(e.k).startsWith(duz(qk))) puan = 50; }
      else for (const g of gruplar) { const ad = g.some((r) => r.test(h.ad)), yol = g.some((r) => r.test(h.yol)); puan += ad ? (yol ? 2.5 : 2) : yol ? 1 : 0; }
      if (!puan) continue;
      if (!kodMu && gruplar.length > 1 && puan < 2) continue;
      if (!kodMu && q.length > 4 && h.ad.includes(q)) puan += 2;
      if (lab && /^9 laboratuvar/.test(h.yol)) puan += 1 + (SIK_TAHLIL.get(e.k) || 0); // "kan tahlili": kan bankası değil laboratuvar kalemleri, önce en sık istenenler
      if (lab && /^7 kan /.test(h.yol)) puan -= 1;
      out.push({ puan, liste: h.liste, k: e.k, a: e.a, p: e.p, d: e.d, bolum: h.yol, etiket: (veri.etiketler || {})[e.k] || [] });
    }
    out.sort((a, b) => b.puan - a.puan || (a.liste === b.liste ? 0 : a.liste === '2C' ? -1 : 1) || a.a.length - b.a.length);
    return out.slice(0, limit || 40);
  }

  function ara(veri, sorgu, t, limit) {
    const q = String(sorgu || '').toLocaleLowerCase('tr-TR').trim(); const qk = normKod(sorgu);
    if (!q) return [];
    const out = [];
    for (const [liste, arr] of [['2C', veri.ek2c], ['2B', veri.ek2b], ['2Ç', veri.ek2cc || []], ['EK-3', veri.ek3]]) {
      for (const e of arr) {
        if (t && !gecerli(e, t)) continue;
        if (e.k === qk || duz(e.k) === qk || e.k.startsWith(qk) || (e.a && e.a.toLocaleLowerCase('tr-TR').includes(q))) out.push({ liste, k: e.k, a: e.a, p: e.p, fiyat: e.fiyat, l: e.l, d: e.d, g: e.g, y: e.y });
        if (out.length >= (limit || 60)) return out;
      }
    }
    return out;
  }

  function hesapla(vaka, surumler, parametreler, indeks) {
    surumler = Array.isArray(surumler) ? surumler : [surumler];
    indeks = indeks || indeksYap(surumler);
    const harita = new Map(surumler.map((v) => [v.surum.id, v]));
    const yuklu = (id) => harita.get(id) || null;
    const t0 = vaka.tarih;
    const sunucu = SUNUCULAR[vaka.sunucu] || SUNUCULAR.OZEL2;
    const sinif = vaka.sinif || sunucu.sinif;
    const kisi = KISILER[(vaka.kisi && vaka.kisi.statu) || 'NORMAL'] || KISILER.NORMAL;
    const uyarilar = []; const uyar = (m) => { if (!uyarilar.includes(m)) uyarilar.push(m); };
    const kullanilan = new Map();

    const vakaEngel = [];
    if (kisi.ilaveMuaf) vakaEngel.push(madde('1.9.2(1)-' + kisi.ilaveMuaf, `${kisi.ad}: bu kişilerden hiçbir ilave ücret alınamaz.`));
    const onay = !vaka.belgeler || vaka.belgeler.yaziliOnay !== false;
    if (!onay) vakaEngel.push(madde('1.9.1(5)', 'İşlem öncesinde hastanın/yakınının ilave ücrete ilişkin yazılı onayı alınmamıştır; işlem sonrasında ilave ücret talep edilemez.'));
    let sunucuEngel = null;
    if (sunucu.ilave === 'YOK') sunucuEngel = madde('1.9.1(1)-a', `${sunucu.ad} ilave ücret alabilecek sağlık hizmeti sunucuları arasında değildir.`);
    if (sunucu.ilave === 'OGRETIM_UYESI') {
      if (!vaka.ogretimUyesiMesaiDisi) sunucuEngel = madde('1.9.1(1)-b', 'Devlet üniversitesi hastanelerinde ilave ücret yalnızca öğretim üyesinin mesai saatleri dışında bizzat verdiği hizmetler için alınabilir.');
      else if (vaka.birlikteKullanim) sunucuEngel = madde('1.9.1(1)-b', 'Sağlık Bakanlığı ile birlikte kullanım protokolü bulunan sağlık hizmeti sunucularında öğretim üyeleri ilave ücret alamaz.');
    }
    const ogretimUyesi = sunucu.ilave === 'OGRETIM_UYESI' && vaka.ogretimUyesiMesaiDisi && !vaka.birlikteKullanim;
    const ouK = (g) => sunucu.ilave === 'OGRETIM_UYESI' && !vaka.birlikteKullanim && (g && g.ogretimUyesi != null ? !!g.ogretimUyesi : !!vaka.ogretimUyesiMesaiDisi);
    const sunucuEngelOf = (g) => (sunucu.ilave === 'OGRETIM_UYESI' && g && g.ogretimUyesi != null
      ? (vaka.birlikteKullanim ? madde('1.9.1(1)-b', 'Sağlık Bakanlığı ile birlikte kullanım protokolü bulunan sağlık hizmeti sunucularında öğretim üyeleri ilave ücret alamaz.') : g.ogretimUyesi ? null : madde('1.9.1(1)-b', 'Devlet üniversitesi hastanelerinde ilave ücret yalnızca öğretim üyesinin mesai saatleri dışında bizzat verdiği hizmetler için alınabilir.'))
      : sunucuEngel);
    const yasGun = vaka.kisi && !bos(vaka.kisi.yasGun) ? +vaka.kisi.yasGun : null;
    const yas = vaka.kisi && !bos(vaka.kisi.yas) ? +vaka.kisi.yas : (yasGun != null ? yasGun / 365 : null);
    const dogum = vaka.kisi && /^\d{4}-\d{2}-\d{2}$/.test(vaka.kisi.dogumTarihi || '') ? vaka.kisi.dogumTarihi : null;
    const gunYasi = (t) => (dogum && t ? gunFarkiG(dogum, t) : yasGun);
    const yilYasi = (t) => { if (!dogum || !t) return yas; let y = +t.slice(0, 4) - +dogum.slice(0, 4); if (t.slice(5) < dogum.slice(5)) y--; return y; };
    const ek2aPaket = vaka.ek2aPaket !== false;

    const girdiKalemler = [...(vaka.kalemler || [])];
    const vMuayene = vaka.muayene || 'EK2A';
    if (vaka.basvuru === 'AYAKTAN' && vaka.brans && !['YOK', 'KONTROL'].includes(vMuayene) && !girdiKalemler.some((k) => k.tur === 'MUAYENE')) {
      girdiKalemler.unshift({ tur: 'MUAYENE', brans: vaka.brans, muayene: vMuayene, adet: 1, sevk: vaka.sevkEdildi, tahsil: vaka.muayeneTahsil });
    }
    if (vaka.otelcilik && vaka.otelcilik.oda && vaka.otelcilik.oda !== 'YOK' && +vaka.otelcilik.gun > 0) {
      girdiKalemler.push({ tur: 'OTELCILIK', oda: vaka.otelcilik.oda, gun: vaka.otelcilik.gun, tahsil: vaka.otelcilik.tahsil, banyo: vaka.otelcilik.banyoTvTelefon, dayanak: vaka.otelcilik.dayanak, tarih: vaka.otelcilik.tarih });
    }

    const baglamlar = new Map();
    function baglam(t, liste) {
      const anahtar = t + '|' + liste;
      if (baglamlar.has(anahtar)) return baglamlar.get(anahtar);
      const sk = surumKimligi(indeks, t, liste);
      const veri = yuklu(sk.id);
      const mv = yuklu(metinSurumu(indeks, t)) || veri;
      const g = { t, veri, mv, katsayi: vaka.katsayi || (veri && veri.parametreler.katsayi) || (mv && mv.parametreler.katsayi), oranK: donemBul(parametreler.ilave_ucret_orani, t) };
      if (!veri) uyar(`${tarihTR(t)} tarihli işlemler için gereken SUT sürümü (${sk.id}) yüklenemedi.`);
      else {
        const ly = veri.surum.liste_yururluk[liste];
        if (!kullanilan.has(sk.id)) kullanilan.set(sk.id, new Set());
        kullanilan.get(sk.id).add(`EK-${liste[0]}/${liste.slice(1)} (yürürlük ${tarihTR(ly)})`);
        if (sk.uyari) uyar(`${tarihTR(t)} tarihinde yürürlükte olan EK-${liste[0]}/${liste.slice(1)} listesi yüklü sürümlerde yok; en eski liste (${tarihTR(ly)}) kullanıldı. Puanı farklıysa kalemde elle girin veya o döneme ait SUT'u ekleyin.`);
      }
      if (!g.oranK) uyar(`${tarihTR(t)} için ilave ücret oranı tanımlı değil.`);
      baglamlar.set(anahtar, g);
      return g;
    }
    const kdvDahil = vaka.kdvDahil !== false;
    const kdvElle = !bos(vaka.kdvOrani);
    const kdvOraniFn = (t) => {
      if (!kdvDahil) return 0;
      if (kdvElle) return +vaka.kdvOrani / 100;
      const k = donemBul(parametreler.kdv_saglik_hizmeti, t);
      if (!k) { uyar(`${tarihTR(t)} için sağlık hizmeti KDV oranı tanımlı değil; karşılaştırma KDV hariç yapıldı.`); return 0; }
      return k.oran / 100;
    };

    const kontrol = new Map(); // kalem sırası → { kontrol: [günler], bilinmeyen: n, gunler: [...] }
    const gunEkle = (t, n) => { const d = new Date(t + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const bransGun = new Map();
    const OZEL_SUN = ['OZEL2', 'OZEL3', 'AFILASYON', 'OTM', 'ODM'];
    const kontrolGun = (brans) => (OZEL_SUN.includes(vaka.sunucu) && String(brans) === GOZ_BRANS ? 15 : 10);
    const kontrolMadde = (brans) => (kontrolGun(brans) === 15 ? '2.4.4.I(3)' : '2.2.1.B-1(2)');
    girdiKalemler.forEach((g, i) => {
      if ((g.tur || 'ISLEM') !== 'MUAYENE' || (g.basvuru || vaka.basvuru) === 'ACIL') return;
      const ek2a = (g.muayene || 'EK2A') === 'EK2A'; // normal poliklinik (520030) olarak faturalanan başvuru da süreyi başlatır; süre içindeyse o da kontroldür
      const adet = Math.max(1, +g.adet || 1);
      const gunler = (Array.isArray(g.gunler) ? g.gunler.filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)) : []).sort().slice(0, adet);
      if (!gunler.length && !g.tarihTahmini) gunler.push(g.tarih || t0); // belgede günü olmayan (tahmini tarihli) muayene kurala girmez
      const k = { kontrol: [], ilk: [], bilinmeyen: ek2a ? adet - gunler.length : 0, gunler, brans: String(g.brans), adet: ek2a ? adet : 0 }; kontrol.set(i, k);
      const L = bransGun.get(String(g.brans)) || []; gunler.forEach((t) => L.push({ t, i, ek2a })); bransGun.set(String(g.brans), L);
    });
    const bransAdet = new Map(); for (const k of kontrol.values()) bransAdet.set(k.brans, (bransAdet.get(k.brans) || 0) + k.adet);
    for (const k of kontrol.values()) if (bransAdet.get(k.brans) <= 1) k.bilinmeyen = 0;
    for (const [brans, L] of bransGun) {
      L.sort((a, b) => a.t.localeCompare(b.t) || a.i - b.i);
      let pencereSon = null, pencereBas = null;
      for (const o of L) {
        if (pencereSon && o.t <= pencereSon) { const k = kontrol.get(o.i); k.kontrol.push(o.t); k.ilk.push(pencereBas); }
        else { pencereBas = o.t; pencereSon = gunEkle(o.t, kontrolGun(brans) - 1); }
      }
    }

    const kontrolAcikla = (kt) => kt.kontrol.map((t, j) => `${tarihTR(t)} (${tarihTR(kt.ilk[j])} tarihli ücretli muayeneden ${gunFarkiG(kt.ilk[j], t)} gün sonra)`);
    const satirlar = [];
    let bransYildiz = false;
    girdiKalemler.forEach((g, i) => {
      const t = g.tarih || t0;
      const basvuru = g.basvuru || vaka.basvuru || 'YATARAK';
      const adet = Math.max(1, +g.adet || 1);
      const s = { sira: i, girdi: g, tarih: t, basvuru, adet, notlar: [], etiketler: [], gerekceler: [], engel: [], tur: g.tur || 'ISLEM', kdv: kdvOraniFn(t) };

      if (s.tur === 'MUAYENE') {
        const fiyat = (gun, sevk = false) => {
          const b = baglam(gun, '2A');
          const br = b.veri ? indeksle(b.veri).brans.get(String(g.brans)) : null;
          const kol = b.veri ? sinifSutunu(b.veri, g.sinif || sinif) : sinif;
          const v = br ? br.v[kol] : null; const not = [];
          let birim = 0, ad, liste = 'EK-2/A', kod = br ? br.k : String(g.brans || '-'), ly = null;
          if ((g.muayene || 'EK2A') === 'EK2A' && typeof v === 'number') {
            birim = v; ad = `${br.a} muayenesi`; ly = b.veri.surum.liste_yururluk['2A'];
            if (!s.sutunlar) s.sutunlar = []; if (!s.sutunlar.includes(kol)) s.sutunlar.push(kol); // fiilen kullanılan EK-2/A sütunu
            not.push(`EK-2/A (${kol} sınıfı, liste yürürlüğü ${tarihTR(ly)})`);
            if (sevk) birim = r2(birim * 0.75); // sevk eden sunucuya bu muayene için EK-2/A tutarının %75'i (2.2.1.B-1(9))
          } else {
            const b2 = baglam(gun, '2B'); const e = b2.veri ? bul(indeksle(b2.veri).b, '520030', gun) : null;
            birim = e ? trunc2(e.p * b2.katsayi) : 0; ad = `Normal poliklinik muayenesi${br ? ' (' + br.a + ')' : ''}`; liste = 'EK-2/B'; kod = '520030';
            if (typeof v === 'string') { bransYildiz = true; not.push(`${br.a} branşı EK-2/A'da "${v}" ile işaretli; ayaktan başvurular hizmet başı faturalandırılır.`); }
          }
          return { b, br, birim, ad, liste, kod, ly, not, kdv: kdvOraniFn(gun) };
        };
        const kt = kontrol.get(i);
        const bilinenGunler = kt ? kt.gunler : [];
        const gunler = [...bilinenGunler.map((d) => ({ t: d, kontrol: !!(kt && kt.kontrol.includes(d)) }))];
        while (gunler.length < adet) gunler.push({ t, kontrol: false, bilinmeyen: true });
        const ilk = fiyat(bilinenGunler[0] || t); s.baglam = ilk.b; s.tarih = bilinenGunler[0] || t; s.kdv = ilk.kdv;
        ilk.not.forEach((n) => s.notlar.push(n));
        if (!ilk.br) s.hata = g.brans ? `Branş kodu ${g.brans} EK-2/A listesinde bulunamadı.` : 'Branş seçilmedi.';
        let sevkI = -1;
        if (g.sevkGun) sevkI = gunler.findIndex((d) => d.t === g.sevkGun && !d.bilinmeyen);
        if (sevkI < 0 && (g.sevk || g.sevkGun)) sevkI = gunler.length - 1;
        if (sevkI >= 0) { s.sevkGun = gunler[sevkI].bilinmeyen ? null : gunler[sevkI].t; s.notlar.push(`Başka sağlık hizmeti sunucusuna sevk${s.sevkGun ? ` (${tarihTR(s.sevkGun)} muayenesi)` : gunler.length > 1 ? ' (son muayene)' : ''}: bu muayene için EK-2/A tutarının %75'i (2.2.1.B-1(9))`); }
        const gruplar = new Map();
        for (const [di, d] of gunler.entries()) {
          const sv = di === sevkI; const f = fiyat(d.t, sv); const anahtar = `${f.birim}|${f.kdv}|${f.liste}|${sv ? 's' : ''}`;
          const o = gruplar.get(anahtar) || { birim: f.birim, kdv: f.kdv, liste: f.liste, ly: f.ly, tarih: d.t, adet: 0, fatura: 0, gunler: [], sevk: sv };
          o.adet++; if (!d.kontrol) o.fatura++; if (!d.bilinmeyen) o.gunler.push(d.t); gruplar.set(anahtar, o);
        }
        s.gunGruplari = [...gruplar.values()].sort((a, b) => a.tarih.localeCompare(b.tarih));
        if (s.gunGruplari.length > 1) s.notlar.push(`Muayeneler farklı fiyat dönemlerine düşüyor: ${s.gunGruplari.map((o) => `${o.adet} adet × ${tl(o.birim)}${o.ly ? ` (liste yürürlüğü ${tarihTR(o.ly)})` : ''}`).join(', ')}.`);
        if (kt) {
          s.gunler = kt.gunler; s.bilinmeyenGun = kt.bilinmeyen; s.kontrolGunler = kt.kontrol; s.kontrolIlk = kt.ilk; s.kontrolAciklama = kontrolAcikla(kt); s.kontrolSure = kontrolGun(g.brans); s.kontrolMadde = kontrolMadde(g.brans);
          if (kt.kontrol.length) s.gerekceler.push(madde(s.kontrolMadde, `${kt.kontrol.length} muayene: ${s.kontrolAciklama.join(', ')}. Aynı uzmanlık dalına ücretli başvurudan itibaren ${s.kontrolSure} gün içindeki başvuru (kontrol muayenesi) olduğundan ${ilk.kod === '520030' ? 'normal poliklinik muayenesi (520030)' : 'EK-2/A tutarı'} faturalandırılamaz; bu muayeneler için ilave ücret hesaplanmamıştır.`));
          if (kt.bilinmeyen > 0) s.notlar.push(`${kt.bilinmeyen} muayenenin günü belli değil; fiyatı kalemin tarihinden alındı ve ${s.kontrolSure} gün kuralı (${s.kontrolMadde}) bunlara uygulanamadı.`);
        }
        s.faturaAdet = s.gunGruplari.reduce((a, o) => a + o.fatura, 0);
        s.katilimGunleri = gunler.filter((d) => !d.kontrol).map((d) => d.t); // katılım payı yalnız faturalanan muayenelerden, her biri kendi tarihindeki tutarla
        Object.assign(s, { kod: ilk.kod, ad: ilk.ad, liste: ilk.liste, birim: ilk.birim, bedel: r2(s.gunGruplari.reduce((a, o) => a + o.birim * o.fatura, 0)) });
        s.matrah = s.bedel; satirlar.push(s); return;
      }
      if (s.tur === 'OTELCILIK') {
        const b = baglam(t, '2B'); s.baglam = b;
        const kod = g.oda === 'GUNUBIRLIK' ? '510120' : '510010';
        const e = b.veri ? bul(indeksle(b.veri).b, kod, t) : null;
        const birim = e ? trunc2(e.p * b.katsayi) : 0;
        const gun = Math.max(0, +g.gun || +g.adet || 0);
        Object.assign(s, { kod, ad: g.oda === 'TEK' ? 'Tek yataklı oda' : g.oda === 'IKI' ? 'İki yataklı oda' : 'Günübirlik tedavide standart üstü otelcilik', adet: gun, birim, bedel: r2(birim * gun), carpanOtel: g.oda === 'IKI' ? 1.5 : 3, liste: 'EK-2/B', yatakAd: e ? e.a : kod });
        s.matrah = s.bedel; satirlar.push(s); return;
      }
      if (s.tur === 'SGK_DISI' || s.tur === 'UCRETSIZ') {
        s.ad = g.ad || (s.tur === 'SGK_DISI' ? 'Kurumca finansmanı sağlanmayan hizmet' : 'Ayrıca ücretlendirilemeyen hizmet');
        s.kod = ''; s.birim = +g.tutar || 0; s.bedel = r2(s.birim * adet); s.matrah = 0; satirlar.push(s); return;
      }
      const kod = normKod(g.kod);
      if (!kod && g.tur === 'MALZEME' && g.ad) { // kodsuz malzeme: yalnız adla (EK-3/B-1, EK-3/B-2 eşleştirmesi için)
        s.tur = 'MALZEME'; s.kod = ''; s.ad = g.ad; s.liste = 'MALZEME'; s.birim = +g.fiyat || 0; s.bedel = r2(s.birim * adet); s.matrah = s.bedel;
        const vb = baglam(t, '2B').veri; s.ek3b = ek3bEslesme(vb, g.ad); satirlar.push(s); return;
      }
      if (!kod) return;
      s.kod = kod;
      const b3 = baglam(t, '2B');
      const m3 = b3.veri ? bul(indeksle(b3.veri).ek3, kod, t) : null;
      if (m3 || ['MALZEME', 'ILAC', 'KAN'].includes(g.tur)) {
        s.tur = g.tur === 'ILAC' ? 'ILAC' : g.tur === 'KAN' ? 'KAN' : 'MALZEME';
        s.ad = (m3 && m3.a) || g.ad || kod; s.liste = m3 ? m3.l : s.tur;
        s.birim = !bos(g.fiyat) ? +g.fiyat : (m3 ? m3.fiyat : 0);
        s.bedel = r2((s.birim || 0) * adet); s.matrah = s.bedel; s.ek3 = m3;
        if (!m3 && s.tur === 'MALZEME') s.ek3b = ek3bEslesme(b3.veri, g.ad || '');
        satirlar.push(s); return;
      }
      const cK = kod.startsWith('P') ? kod : 'P' + kod, bK = duz(kod);
      const bc = baglam(t, '2C'), bb = baglam(t, '2B');
      const ic = bc.veri ? indeksle(bc.veri) : null, ib = bb.veri ? indeksle(bb.veri) : null;
      const eC = ic ? bul(ic.c, cK, t) : null, eB = ib ? bul(ib.b, bK, t) : null;
      const a2 = ib ? !!bul(ib.a2, bK, t) : false;
      if (!eC && !eB && g.liste !== '2B' && g.liste !== '2C') {
        const bz = baglam(t, '2Ç'); const iz = bz.veri ? indeksle(bz.veri) : null; const eZ = iz ? (bul(iz.dis, kod, t) || bul(iz.dis, bK, t) || bul(iz.dis, 'P' + bK, t)) : null;
        if (eZ || g.liste === '2Ç') {
          s.baglam = bz; s.listeKod = '2Ç'; s.liste = 'EK-2/Ç'; s.surumId = bz.veri && bz.veri.surum.id; s.listeYururluk = bz.veri && bz.veri.surum.liste_yururluk['2Ç'];
          if (eZ) { s.kod = eZ.k; s.ad = eZ.a; s.puan = eZ.p; s.aciklama = eZ.d; s.bolum = (bz.veri.ek2cc_bolumler || [])[eZ.s]; } else { s.kod = bK; s.ad = g.ad || 'Elle girilen diş tedavisi'; }
          if (!bos(g.puan)) { if (!eZ || +g.puan !== eZ.p) s.notlar.push(`Puan elle girildi${eZ ? ' (yüklü listedeki puan ' + eZ.p + ')' : ''}`); s.puan = +g.puan; }
          s.ilavePuanOrani = 0; s.seans = null; s.kesi = 'AYNI'; s.etiketler = []; s.otoEtiketler = []; s.istisnai = false;
          s.ortodonti = !!(s.bolum && /ORTODONT/i.test((s.bolum.p || [s.bolum.n]).join(' ')));
          if (sunucu.ilave === 'GENEL' && !vaka.disEngelli) s.kapsamDisi = true;
          satirlar.push(s); return;
        }
      }
      let liste;
      if (g.liste === '2B' && (eB || !bos(g.puan))) liste = '2B';
      else if (g.liste === '2C' && (eC || !bos(g.puan))) liste = '2C';
      else if (kod.startsWith('P')) liste = eC ? '2C' : (eB ? '2B' : null);
      else if (basvuru === 'AYAKTAN') liste = (eC && a2) ? '2C' : (eB ? '2B' : (eC ? '2C' : null));
      else liste = eC ? '2C' : (eB ? '2B' : null);
      if (!liste && !bos(g.puan)) liste = kod.startsWith('P') ? '2C' : '2B';
      if (!liste) { s.ad = g.ad || 'Bulunamadı'; s.hata = `${kod} kodu ${tarihTR(t)} tarihinde EK-2/B veya EK-2/C listesinde bulunamadı. Puanı elle girebilirsiniz.`; s.bedel = 0; s.matrah = 0; satirlar.push(s); return; }
      const e = liste === '2C' ? eC : eB, b = liste === '2C' ? bc : bb;
      s.baglam = b; s.listeKod = liste; s.liste = 'EK-2/' + liste[1];
      s.surumId = b.veri && b.veri.surum.id; s.listeYururluk = b.veri && b.veri.surum.liste_yururluk[liste];
      if (e) { s.kod = e.k; s.ad = e.a; s.puan = e.p; s.aciklama = e.d; s.grup = e.g; s.yildiz = !!e.y; s.bolum = (liste === '2C' ? b.veri.ek2c_bolumler : b.veri.ek2b_bolumler)[e.s]; }
      else { s.kod = liste === '2C' ? cK : bK; s.ad = g.ad || 'Elle girilen işlem'; }
      if (!bos(g.puan)) { if (!e || +g.puan !== e.p) s.notlar.push(`Puan elle girildi${e ? ' (yüklü listedeki puan ' + e.p + ')' : ''}`); s.puan = +g.puan; }
      s.ikizB = eB; s.ikizC = eC; s.ek2a2 = a2;
      let ilave = 0;
      const c1 = ic ? bul(ic.c1, liste === '2C' ? s.kod : 'P' + s.kod, t) : null;
      if (liste === '2C' && SINIF3.includes(sinif) && c1) { ilave = c1.o / 100; s.notlar.push(`EK-2/C-1: Sınıf-3 sunucu için puana %${c1.o} ilave (2.2(20))`); }
      else if (liste === '2C' && sunucu.egitim && s.yildiz) { ilave = 0.3; s.notlar.push('(*) işaretli EK-2/C işlemi: puana %30 ilave (2.2.2.B(5))'); }
      else if (liste === '2B' && sunucu.egitim && basvuru === 'AYAKTAN' && a2) { ilave = 0.1; s.notlar.push('EK-2/A-2 işlemi: puana %10 ilave (2.2.1.B-1(10)-c)'); }
      else if (liste === '2B' && sunucu.egitim && s.bolum && /^(8|9)\./.test(s.bolum.p[0])) { ilave = 0.1; s.notlar.push('Radyoloji/laboratuvar işlemi: puana %10 ilave (2.2.2.A(6))'); }
      s.ilavePuanOrani = ilave;
      if (basvuru === 'AYAKTAN' && ek2aPaket && !a2 && !g.paketDisi) s.paketIciAday = true;
      const cerrahi = liste === '2C' || (s.bolum && /^6\./.test(s.bolum.p[0]));
      s.seans = bos(g.seans) ? (cerrahi && basvuru !== 'AYAKTAN' ? 1 : null) : (+g.seans === 0 ? null : +g.seans);
      s.kesi = g.kesi || 'AYNI'; s.farkliBrans = !!g.farkliBrans;
      let et = g.etiketler ? [...g.etiketler] : etiketleri(b.veri || {}, s.kod);
      s.otoEtiketler = etiketleri(b.veri || {}, s.kod);
      const dogumsalTani = vaka.dogumsalAnomali && (vaka.dogumsalTani == null || /^Q\d{2}/i.test(String(vaka.dogumsalTani).trim()));
      if (et.includes('DOGUMSAL_OLASI')) { et = et.filter((x) => x !== 'DOGUMSAL_OLASI'); if (dogumsalTani && !g.etiketler) et.push('DOGUMSAL'); }
      s.tani = null; s.taniEksik = null;
      Object.entries(TANI_KURAL).forEach(([x, kural]) => {
        if (!et.includes(x)) return;
        const elle = g.muafDuzelt === x && !s.otoEtiketler.includes(x);
        const ham = elle ? (g.taniKodu != null ? g.taniKodu : g.dogumsalTani) : x === 'DOGUMSAL' && !g.muafDuzelt ? vaka.dogumsalTani : null;
        if (ham == null) return;
        const tk = String(ham).trim();
        if (!kural.re.test(tk)) { et = et.filter((y) => y !== x); s.taniEksik = x; s.gerekceler.push(madde('1.9.3(1)-' + ETIKET[x].bent, `${ETIKET[x].ad} muafiyeti için işleme ait, ICD-10 ${kural.aralik} aralığında bir tanı kodu girilmediğinden muafiyet uygulanmadı.`)); }
        else s.tani = { x, kod: tk.toUpperCase(), belge: String((elle ? g.muafBelge : vaka.dogumsalBelge) || '').trim() };
      });
      if (g.muafDuzelt) {
        const oto = s.otoEtiketler.filter((x) => MUAF_ETIKETLER.includes(x));
        s.duzeltme = { tur: g.muafDuzelt, oto, gerekce: (g.muafGerekce || '').trim(), belge: (g.muafBelge || '').trim() };
        if (g.muafDuzelt === 'YOK' && oto.length) s.gerekceler.push(madde('1.9.3(1)', `Bilirkişi değerlendirmesi: SUT listesine göre ${oto.map((x) => ETIKET[x].ad.toLocaleLowerCase('tr-TR')).join(', ')} kapsamında görünen işlem muaf sayılmamıştır.${s.duzeltme.gerekce ? ' Gerekçe: ' + s.duzeltme.gerekce.replace(/\.?$/, '.') : ''}${s.duzeltme.belge ? ' Dayanak: ' + s.duzeltme.belge.replace(/\.?$/, '.') : ''}`));
      }
      const ii = b.veri ? indeksle(b.veri).istisnai : null;
      s.istisnai = !!(ii && (bul(ii, s.kod, t) || bul(ii, duz(s.kod), t) || bul(ii, 'P' + duz(s.kod), t))) || et.includes('EK1C');
      s.etiketler = et.filter((x) => x !== 'EK1C');
      satirlar.push(s);
    });
    const muayeneVar = satirlar.some((x) => x.tur === 'MUAYENE' && !x.hata && x.liste === 'EK-2/A');
    satirlar.forEach((s) => {
      if (!s.paketIciAday || bransYildiz) return;
      if (muayeneVar) s.paketIci = true;
      else s.notlar.push('Dosyada EK-2/A muayenesi bulunmadığından muayene ücretine dahil sayılmadı; hizmet başı hesaplandı.');
    });

    satirlar.forEach((s) => { if (s.tur === 'MALZEME' && s.ek3b && s.ek3b.tur === 'B2') { s.kapsamDisi = true; s.kapsamNeden = 'EK3B2'; } });
    if (vaka.provizyon === 'YOK') {
      satirlar.forEach((s) => { if (['SGK_DISI', 'UCRETSIZ'].includes(s.tur) || s.kapsamDisi || s.basvuru === 'ACIL') return; s.kapsamDisi = true; s.kapsamNeden = 'PROVIZYON'; });
      uyar('SGK provizyonu (hasta takip numarası) alınamamış ve SUT 1.7(2)-b\'deki istisnai hallerden biri yok: hizmetler SGK kapsamında faturalanamaz, ücret hastanenin kendi fiyatıdır. Acil servis başvuruları ayrıca SGK kapsamındadır (1.7(2)-ç).');
    } else if (vaka.provizyon === 'ISTISNA') uyar('Prim borcu ya da gün yetersizliği nedeniyle provizyon verilmemiş olsa da SUT 1.7(2)-b\'deki istisnai hal (acil, iş kazası, trafik kazası, analık, 18 yaş altı, başkasının bakımına muhtaçlık vb.) bulunduğundan hizmetler SGK kapsamındadır; SUT sınırları geçerlidir.');

    const islemler = satirlar.filter((s) => s.tur === 'ISLEM' && !s.hata);
    islemler.forEach((s) => {
      const d = s.girdi && s.girdi.durum;
      if (d !== 'YARIM' && d !== 'KOMPLIKASYON') return;
      s.durum = d;
      if (s.listeKod === '2C') {
        if (s.ikizB) { Object.assign(s, { listeKod: '2B', liste: 'EK-2/B', kod: s.ikizB.k, puan: s.ikizB.p, ad: s.ikizB.a, ilavePuanOrani: 0 }); s.notlar = s.notlar.filter((n) => !/^\(\*\)|^EK-2\/C-1/.test(n)); s.notlar.push(d === 'YARIM' ? 'Tamamlanamayan işlem: tanıya dayalı işlem yerine hizmet başı (EK-2/B) faturalandırıldı' : 'Komplikasyon hizmeti: hizmet başı (EK-2/B) faturalandırıldı'); }
        else s.notlar.push('Bu işlemin EK-2/B karşılığı yok; o zamana kadar verilen hizmetleri EK-2/B kodlarıyla ayrı ayrı girin (hizmet başı faturalandırılır).');
      }
      const risk = d === 'KOMPLIKASYON' && s.girdi.riskFaktoru;
      s.durumIndirim = s.listeKod === '2B' && !risk ? 0.9 : 1;
      const ivf = IVF_KOD.includes('P' + duz(s.kod || ''));
      s.durumMadde = d === 'YARIM' ? (ivf ? '2.4.4.İ-1-3(3)' : '2.2.2.B-2(1)') : '2.2.2.C(1)';
    });
    islemler.forEach((s) => { s.birimPuan = s.puan * (1 + s.ilavePuanOrani) * (s.durumIndirim || 1); s.carpanlar = Array(s.adet).fill(1); });
    const seanslar = new Map();
    islemler.forEach((s) => { if (s.seans != null && !s.paketIci) { const a = `${s.tarih || ''}|${s.seans}`; if (!seanslar.has(a)) seanslar.set(a, []); seanslar.get(a).push(s); } });
    for (const [, grup] of seanslar) {
      const no = grup[0].seans;
      const birimler = []; grup.forEach((s) => { for (let u = 0; u < s.adet; u++) birimler.push({ s, u }); });
      if (birimler.length < 2) continue;
      const C = grup.filter((s) => s.listeKod === '2C'), B = grup.filter((s) => s.listeKod === '2B');
      const maxC = Math.max(0, ...C.map((s) => s.puan)), maxB = Math.max(0, ...B.map((s) => s.puan));
      if (C.length && B.length && maxB > maxC) {
        C.forEach((s) => {
          if (!s.ikizB) return;
          s.notlar = s.notlar.filter((n) => !/^\(\*\)|^EK-2\/C-1/.test(n));
          s.notlar.push('Aynı seansta EK-2/B işleminin puanı daha yüksek olduğundan EK-2/B üzerinden hizmet başı faturalandırıldı (2.2.2.B(3)-c/ç)');
          Object.assign(s, { listeKod: '2B', liste: 'EK-2/B', kod: s.ikizB.k, puan: s.ikizB.p, ad: s.ikizB.a, ilavePuanOrani: 0, birimPuan: s.ikizB.p });
        });
      }
      const hepsiB = grup.every((s) => s.listeKod === '2B');
      birimler.sort((a, b) => hepsiB ? b.s.puan - a.s.puan : ((b.s.listeKod === '2C') - (a.s.listeKod === '2C') || b.s.puan - a.s.puan));
      birimler.forEach((bi, j) => {
        if (j === 0) return;
        const s = bi.s, ayni = s.kesi !== 'AYRI'; let oran, ref;
        if (hepsiB) { oran = ayni ? 0.30 : 0.50; ref = '2.2.2.A(5)'; }
        else if (s.listeKod === '2C') { oran = ayni ? 0.25 : 0.50; ref = '2.2.2.B(3)-' + (ayni ? 'a' : 'b'); }
        else { oran = ayni ? 0.30 : 0.50; ref = '2.2.2.B(3)-' + (ayni ? 'c' : 'ç'); }
        if (s.farkliBrans) oran += 0.25;
        s.carpanlar[bi.u] = oran; s._ref = ref;
      });
      grup.forEach((s) => { const ind = s.carpanlar.filter((c) => c < 1); if (ind.length) s.notlar.push(`Seans ${no}: ${ind.length} birim için puanın %${Math.round(ind[0] * 100)}'i alındı (${s._ref}${s.farkliBrans ? ', farklı uzmanlık dalı +25 puan' : ''})`); });
    }
    islemler.forEach((s) => {
      const k = s.baglam.katsayi;
      if (s.durum) s.notlar.push(s.durumIndirim < 1 ? `EK-2/B bedeli %10 indirimli (${s.durumMadde})` : `Önceden bilinen risk faktörü/eşlik eden hastalık: %10 indirim uygulanmaz (${s.durumMadde})`);
      s.birim = trunc2(s.birimPuan * k);
      s.bedel = r2(s.carpanlar.reduce((a, c) => a + (c === 1 ? s.birim : trunc2(s.birimPuan * c * k)), 0));
      if (s.paketIci) { s.notlar.push('Ayaktan başvuruda EK-2/A tutarına dahildir; ayrıca faturalandırılamaz (2.2.1.B-1(1))'); s.matrah = 0; }
      else s.matrah = s.bedel;
    });

    const anestOf = (s) => s.listeKod === '2B' && /^550\d{3}$/.test(duz(s.kod || '')) && s.bolum && /ANESTEZİ VE REANİMASYON/.test(s.bolum.p[0]) && !/TANI, TEDAVİ|ALGOLOJİ|Enjeksiyon|Blok|Radyofrekans|Nöro|Diğer/i.test(s.bolum.p[1] || '');
    const cerrahiB = (s) => s.listeKod === '2B' && s.bolum && /^(4|6)\./.test(s.bolum.p[0]) && !anestOf(s);
    const ozelAnest = (x) => { const gy = gunYasi(x.tarih); return (gy != null && gy >= 0 && gy <= 28) || ((yilYasi(x.tarih) ?? -1) >= 75 && !!(vaka.kisi && vaka.kisi.asa34)); };
    const artirilmis = (b, ozel) => ((b && b.veri && b.veri.ek2b) || []).filter((y) => !y.t && /^550\d{3}$/.test(y.k) && /Toplam cerrahi puan/i.test(y.a) && (ozel ? y.k >= '550339' : y.k < '550270'))
      .map((y) => { const m = /Toplam cerrahi puan\s*(\d+)\s*(?:-\s*(\d+)|ve üzeri)/i.exec(y.a); return m ? { k: y.k, a: +m[1], b: m[2] ? +m[2] : Infinity, p: y.p } : null; }).filter(Boolean);
    for (const [, grup] of seanslar) {
      const C = grup.filter(cerrahiB); if (C.reduce((a, x) => a + x.adet, 0) < 2 || grup.some((x) => x.listeKod === '2C')) continue;
      const top = Math.round(C.reduce((a, x) => a + x.carpanlar.reduce((b, c) => b + x.birimPuan * c, 0), 0));
      const ozel = ozelAnest(grup[0]), b0 = grup[0].baglam;
      const e = artirilmis(b0, ozel).find((r) => top >= r.a && top <= r.b);
      if (!e) continue;
      const not = `Aynı seansta birden çok ameliyat: indirimli cerrahi puan toplamı ${top}; ${ozel ? 'yenidoğan/geriatrik (75 yaş üstü, ASA 3–4) ' : ''}tek artırılmış anestezi puanı ${e.k} (${tl(trunc2(e.p * b0.katsayi))}) alınır (EK-2/B 5. bölüm).`;
      const A = satirlar.filter((x) => anestOf(x) && (x.tarih || '') === (grup[0].tarih || ''));
      if (!A.length) { grup[0].notlar.push(not + ' Anestezi kalemi girilmemiş; faturada varsa ekleyin.'); continue; }
      A.forEach((x, j) => {
        if (j > 0) x.notlar.push(`Aynı seansta ikinci anestezi kalemi: tek anestezi puanı alınır, bu kalem ayrıca faturalandırılamaz. ${not}`);
        else if (duz(x.kod) !== e.k) x.notlar.push(`${not} Faturadaki ${x.kod} yerine bu kod kullanılmalıdır.`);
      });
    }
    satirlar.filter((x) => anestOf(x) && ozelAnest(x) && !/^55027\d|^55028\d|^55029\d|^55030\d|^55031\d|^55032\d|^55033\d|^55034\d/.test(duz(x.kod))).forEach((x) => x.notlar.push('Yenidoğan ya da 75 yaş üstü ASA 3–4 hasta: anestezi, ameliyatın grubuna göre 550270–550330 (birden çok ameliyatta 550339–550346) kodlarından faturalandırılır (EK-2/B 5. bölüm).'));

    satirlar.filter((x) => x.kod && duz(x.kod) === '520032' && !x.hata).forEach((x) => {
      const yakin = satirlar.filter((m) => m.tur === 'MUAYENE' && (m.girdi.muayene || 'EK2A') === 'EK2A' && m.tarih && x.tarih && Math.abs(gunFarkiG(m.tarih, x.tarih)) <= 9);
      if (yakin.length) x.notlar.push(`Uzaktan değerlendirme ile ${yakin.map((m) => `${tarihTR(m.tarih)} tarihli ${m.ad}`).join(', ')} 10 gün içinde: aynı uzmanlık dalındaysa ilk başvurudan sonraki 520032 ya da EK-2/A tutarı faturalandırılamaz (2.2.1.B-4(4)–(5)).`);
    });

    satirlar.filter((x) => x.tur === 'ISLEM' && !x.hata).forEach((x) => {
      const k = 'P' + duz(x.kod || ''), yol = (x.bolum && x.bolum.p ? x.bolum.p.join(' ') : '') + ' ' + (x.ad || '');
      let m = null;
      if (IVF_KOD.includes(k)) m = 'Yardımcı üreme yöntemi: SGK; evli, mevcut evliliğinde çocuğu olmayan, 23 yaşından büyük, 40 yaşından küçük kadına, sağlık kurulu raporuyla ve en fazla üç deneme için öder (2.4.4.İ-1).';
      else if (/FİZİK TEDAVİ VE REHABİLİTASYON/i.test(yol) && x.listeKod === '2C') m = 'Fizik tedavi: SGK; rapordan sonra 15 gün içinde başlanması, 5 iş gününden fazla ara verilmemesi ve son bir yılda aynı bölge için 30, iki bölge için 60 seans sınırı (EK-2/D-2 (*) ve G80 tanıları hariç) şartıyla öder (2.4.4.F).';
      else if (/hiperbarik/i.test(yol)) m = 'Hiperbarik oksijen: SGK yalnız EK-2/D-3 listesindeki endikasyonlarda ve sağlık raporuyla öder (2.4.4.B).';
      else if (/GENETİK/i.test(yol) || /^G\d/.test(x.kod || '')) m = 'Genetik tetkik: SGK, SUT 2.4.4.G\'deki rapor ve hekim şartları sağlanırsa öder.';
      if (m) x.notlar.push(m + ' Şart sağlanmamışsa SGK ödemez; bu durumda SUT ilave ücret sınırı uygulanmaz.');
    });

    const muafVar = [];
    satirlar.forEach((s) => {
      if (s.hata) { s.engel.push(madde('-', s.hata)); return; }
      if (s.kapsamDisi) return;
      if (s.tur === 'MALZEME' && s.ek3b && s.ek3b.tur === 'B1') { s.engel.push(madde('3.1(13), EK-3/B-1', `"${s.ek3b.a}" EK-3/B-1 Listesinde işlem puanına dahil basit sıhhi sarf malzemesidir; işlem bedeline dahil olduğundan ayrıca faturalandırılamaz ve hastadan ayrıca ücret alınamaz.`)); return; }
      if (['MALZEME', 'ILAC', 'KAN'].includes(s.tur)) { s.engel.push(madde('1.9.1(1)-c', 'Ayrıca faturalandırılabilen tıbbi malzeme, ilaç ve kan bileşenleri için ilave ücret alınamaz.')); return; }
      if (['SGK_DISI', 'UCRETSIZ', 'OTELCILIK'].includes(s.tur)) return;
      if (s.paketIci) { s.engel.push(madde('1.9.1(1)-c', 'EK-2/A Listesindeki tutarlara dahil olan işlemler için ayrıca ilave ücret alınamaz.')); return; }
      const acilHal = s.basvuru === 'ACIL' && (vaka.acilDurum || 'ACIL_HAL') === 'ACIL_HAL';
      const acilKapsam = s.girdi.acil != null ? !!s.girdi.acil : acilHal;
      if (acilKapsam && duz(s.kod || '') !== '520021') s.engel.push(madde('1.9.3(1)-a, 1.9.1(6)', 'Acil hal nedeniyle sunulan sağlık hizmetleri için ilave ücret alınamaz (yeşil alan muayenesi hariç).'));
      if (s.basvuru === 'ACIL' && vaka.acilDurum === 'SONA_ERDI' && !(vaka.belgeler && vaka.belgeler.ek1d)) s.engel.push(madde('1.9.1(6)', 'Acil halin sona erdiğine ilişkin EK-1/D formu imza karşılığı verilmemiştir.'));
      const ouAyaktan = ouK(s.girdi) && s.basvuru === 'AYAKTAN';
      const et = [...(s.etiketler || [])];
      const gy = gunYasi(s.tarih), yenidogan = gy != null && gy >= 0 && gy <= 28;
      if (yenidogan && !et.includes('YENIDOGAN')) et.push('YENIDOGAN');
      const bolumYol = s.bolum ? s.bolum.p.join(' / ') : '';
      if (/(^| \/ )7\.2\./.test(bolumYol) && !et.some((x) => MUAF_ETIKETLER.includes(x))) {
        s.gerekceler.push(madde('1.9.3(1)-ğ', `İşlem ${s.liste} Listesinin "7.2 Tıbbi Uygulamalar – Kardiyovasküler Sistem" bölümünde yer aldığından cerrahi işlem niteliğinde değildir; kardiyovasküler cerrahi ve doğumsal anomali cerrahisi muafiyetleri uygulanmamıştır.`));
      }
      et.filter((x) => MUAF_ETIKETLER.includes(x)).forEach((x) => {
        if (x === 'KVC' && s.istisnai) return;
        if (ouAyaktan) { s.gerekceler.push(madde('1.9.3(1)', `${ETIKET[x].ad}: öğretim üyesinin 2.1.1 kapsamındaki ayakta tedavi hizmetleri için 1.9.3 istisnası uygulanmadı.`)); return; }
        if (ouK(s.girdi) && x === 'KVC') { s.gerekceler.push(madde('1.9.3(1)', 'Kardiyovasküler cerrahi: öğretim üyesi tarafından yapıldığından ilave ücret alınabilir.')); return; }
        if (ouK(s.girdi) && x === 'ISITSEL_IMPLANT' && yilYasi(s.tarih) != null && yilYasi(s.tarih) >= 18) { s.gerekceler.push(madde('1.9.3(1)', 'İşitsel implant: 18 yaşını doldurmuş hastaya öğretim üyesi tarafından yapıldığından ilave ücret alınabilir.')); return; }
        let metin = dayanakMetni(x, s, yenidogan, dogum ? { gun: gy, dogum } : null);
        const dt = s.tani && s.tani.x === x && s.tani;
        if (dt) metin += ` Tanı: ${dt.kod}${dt.belge ? ' (' + dt.belge + ')' : ''}.`;
        if (s.duzeltme && s.duzeltme.tur === x && !s.duzeltme.oto.includes(x)) metin += ` Bu nitelendirme bilirkişi değerlendirmesidir${s.duzeltme.gerekce ? ': ' + s.duzeltme.gerekce.replace(/\.?$/, '.') : '.'}${s.duzeltme.belge && !(dt && dt.belge) ? ' Dayanak: ' + s.duzeltme.belge.replace(/\.?$/, '.') : ''}`;
        s.engel.push(madde('1.9.3(1)-' + ETIKET[x].bent, metin));
        muafVar.push({ s, x });
      });
    });
    if (muafVar.length && vaka.iliskiliMuafiyet !== false) {
      const yatis = muafVar.filter((m) => m.s.basvuru !== 'AYAKTAN');
      if (yatis.length) {
        const ana = [...new Set(yatis.map((m) => `${m.s.kod} (${ETIKET[m.x].ad})`))].join(', ');
        satirlar.forEach((s) => {
          if (s.engel.length || !['ISLEM', 'MUAYENE', 'OTELCILIK'].includes(s.tur) || s.basvuru === 'AYAKTAN') return;
          if (s.girdi.iliskisiz) { s.gerekceler.push(madde('1.9.3(1)', `Bilirkişi değerlendirmesi: muaf işlemle ilişkisiz.${s.girdi.iliskisizGerekce ? ' Gerekçe: ' + String(s.girdi.iliskisizGerekce).trim().replace(/\.?$/, '.') : ''}`)); return; }
          s.engel.push(madde('1.9.3(1)', s.tur === 'OTELCILIK'
            ? 'Başvuru 1.9.3 kapsamındaki bir işleme ilişkin olduğundan otelcilik dahil hiçbir ilave ücret alınamaz. Madde otelcilik için istisna öngörmemektedir; nitekim 1.9.2 maddesindeki "otelcilik hizmetleri ve istisnai sağlık hizmetleri hariç" istisnası da 01.04.2018 tarihinde kaldırılarak "hiçbir ilave ücret alınamaz" ifadesine dönüştürülmüştür.'
            : `Aynı başvuruda yer alan ${ana} işlemine ilişkin sunulan sağlık hizmeti kabul edilmiştir. 1.9.3(1) fıkrasının sonundaki "ile bu işlemlere ilişkin sunulan sağlık hizmetlerinden" ibaresi 09.04.2020 değişikliğinden bu yana bentlerin tamamını kapsamaktadır; işlemle tıbbi bağı bulunmadığı belgelenmeyen hizmetler ilişkili sayılmıştır.`));
        });
      }
      const ayaktan = muafVar.filter((m) => m.s.basvuru === 'AYAKTAN' && m.s.tarih && !m.s.girdi.tarihTahmini);
      if (ayaktan.length) {
        const gunler = new Map();
        ayaktan.forEach((m) => { const L = gunler.get(m.s.tarih) || []; L.push(`${m.s.kod} (${ETIKET[m.x].ad})`); gunler.set(m.s.tarih, L); });
        satirlar.forEach((s) => {
          if (s.engel.length || !['ISLEM', 'MUAYENE'].includes(s.tur) || s.basvuru !== 'AYAKTAN') return;
          const gunS = s.tur === 'MUAYENE' ? (s.gunler && s.gunler.length ? s.gunler : (s.girdi.tarihTahmini ? [] : [s.tarih])) : [s.tarih];
          if (!gunS.length || (s.tur === 'MUAYENE' && (s.bilinmeyenGun || 0) > 0) || !gunS.every((t) => gunler.has(t))) return;
          if (s.girdi.iliskisiz) { s.gerekceler.push(madde('1.9.3(1)', `Bilirkişi değerlendirmesi: muaf işlemle ilişkisiz.${s.girdi.iliskisizGerekce ? ' Gerekçe: ' + String(s.girdi.iliskisizGerekce).trim().replace(/\.?$/, '.') : ''}`)); return; }
          const ana = [...new Set(gunS.flatMap((t) => gunler.get(t)))].join(', ');
          s.engel.push(madde('1.9.3(1)', `Aynı gün (${gunS.map(tarihTR).join(', ')}) ayaktan başvuruda yapılan ${ana} işlemine ilişkin sunulan sağlık hizmeti kabul edilmiştir. 1.9.3(1) fıkrasının sonundaki "ile bu işlemlere ilişkin sunulan sağlık hizmetlerinden" ibaresi ayaktan ve yatarak tedavi ayrımı yapmamaktadır; ayaktan tedavide başvuru aynı gün yapılan başvuru olduğundan yalnız o gün sunulan hizmetler ilişkili sayılmıştır.`));
        });
      }
    }

    satirlar.forEach((s) => {
      s.ilaveMax = 0; s.ilaveMaxKdv = 0; s.carpan = 0;
      const kdvli = (tutar) => r2(tutar * (1 + s.kdv));
      s.kdvliBedel = kdvli(s.matrah || 0);
      if (s.hata || ['MALZEME', 'ILAC', 'KAN'].includes(s.tur)) return;
      if (s.tur === 'UCRETSIZ') { const n = UCRETSIZ_NEDEN[s.girdi.neden || 'PAKET'] || UCRETSIZ_NEDEN.DIGER; s.engel.push(madde(n.madde, s.girdi.aciklama ? `${n.metin} ${s.girdi.aciklama}` : n.metin)); return; }
      if (s.tur === 'SGK_DISI') {
        s.kdvliBedel = s.bedel;
        if (s.girdi.dayanak === 'DOGRULANAMADI') { s.engel.push(madde(UCRETSIZ_NEDEN.DOGRULANAMADI.madde, UCRETSIZ_NEDEN.DOGRULANAMADI.metin)); return; }
        s.ilaveMax = s.bedel; s.ilaveMaxKdv = s.bedel;
        s.gerekceler.push(madde('1.9.1(4)', `Kurumca finansmanı sağlanmayan hizmet; ilave ücret olarak değerlendirilmez. ${s.girdi.dayanak === 'ONAM' ? 'Onamdaki birim fiyat' : 'Piyasa (rayiç) bedeli'} esas alınmıştır${s.girdi.aciklama ? ' (' + s.girdi.aciklama + ')' : ''}.`));
        return;
      }
      if (s.kapsamDisi) {
        const tah = bos(s.girdi.tahsil) ? 0 : +s.girdi.tahsil; s.ilaveMax = tah; s.ilaveMaxKdv = tah; s.carpan = 0;
        if (s.kapsamNeden === 'EK3B2') { s.gerekceler.push(madde('3.1(7), EK-3/B-2', `"${s.ek3b.a}" EK-3/B-2 Listesinde Kurumca bedeli karşılanmayan tıbbi malzemedir; SGK ödemediğinden SUT ilave ücret sınırı uygulanmaz.`)); return; }
        if (s.kapsamNeden === 'PROVIZYON') { s.gerekceler.push(madde('1.7(2)', 'Kişi için SGK provizyonu (hasta takip numarası) alınamamış ve SUT 1.7(2)-b\'deki istisnai hallerden biri bulunmamaktadır; hizmet SGK kapsamında faturalandırılamaz, SUT ilave ücret sınırı uygulanmaz.')); return; }
        s.gerekceler.push(s.ortodonti
          ? madde('2.4.1(4), 2.4.1.B-2(2)', 'Özel sağlık hizmeti sunucusundaki ortodontik tedavi; Kurum yalnız 18 yaşından önce başlamış ve sağlık kurulu raporu bulunan tedavilerde öder. Aksi halde Kurumca ödenmez ve SUT ilave ücret sınırı uygulanmaz.')
          : madde('2.4.1.B-1(1)', 'Özel sağlık hizmeti sunucularında yapılan ağız ve diş sağlığı tedavileri (%40 ve üzeri engelli kişiler ile özel gereksinimli çocuklar hariç) Kurumca ödenmez; SUT ilave ücret sınırı uygulanmaz, ücret sunucunun kendi fiyatıdır.'));
        return;
      }
      if (s.tur === 'OTELCILIK') {
        if (s.girdi.dayanak === 'DOGRULANAMADI') s.engel.push(madde(UCRETSIZ_NEDEN.DOGRULANAMADI.madde, UCRETSIZ_NEDEN.DOGRULANAMADI.metin));
        if (satirlar.some((x) => x.istisnai)) s.engel.push(madde('1.9.4', 'EK-1/C istisnai sağlık hizmetlerinde otelcilik hizmetleri için ayrıca ilave ücret uygulanmaz.'));
        if (['IKI', 'TEK'].includes(s.girdi.oda) && s.girdi.banyo === false) s.engel.push(madde('1.9.4', `${s.girdi.oda === 'TEK' ? 'Tek' : 'İki'} yataklı odada asgari banyo, TV ve telefon bulunmadığından otelcilik ilave ücreti alınamaz; bu şart iki ve tek yataklı odaların ikisi için de aranır.`));
        if (s.girdi.dayanak === 'TALEPSIZ') s.engel.push(madde('5510 s. K. m. 73(2), SUT 1.9.4', 'Standart üstü oda hastanın talebi üzerine değil sağlık hizmeti sunucusunun tercihiyle verildiğinden otelcilik ilave ücreti alınamaz. Kanun, otelcilik ilave ücretini Kurumca belirlenmiş standartların üstündeki talepleri karşılayan hizmetlerle sınırlar.'));
        if (s.basvuru === 'ACIL' && (vaka.acilDurum || 'ACIL_HAL') === 'ACIL_HAL') s.engel.push(madde('1.9.3(1)-a', 'Acil hal sürecinde sunulan hizmetler için ilave ücret alınamaz.'));
        s.engel.unshift(...vakaEngel);
        if (s.engel.length) return;
        s.carpan = s.carpanOtel;
        s.gerekceler.push(madde('1.9.4', `${s.yatakAd} bedelinin (${tl(s.birim)}) en fazla ${kat(s.carpan)} katı × ${s.adet} gün.`));
        s.gerekceler.push(madde('5510 s. K. m. 73(2)', `Otelcilik ilave ücreti, Kurumca belirlenmiş standartların üstündeki hasta talebini karşılayan hizmet için ve hastanın önceden yazılı onayıyla (SUT 1.9.1(5)) alınabilir.${['YOK', 'OGRETIM_UYESI'].includes(sunucu.ilave) ? ' Kamu idaresi sağlık hizmeti sunucuları da otelcilik hizmeti için ilave ücret alabilir (diğer hizmetlerde alamaz).' : ''}`));
        s.ilaveMax = r2(s.bedel * s.carpan); s.ilaveMaxKdv = r2(s.kdvliBedel * s.carpan);
        return;
      }
      if (s.istisnai) {
        const eng = [...vakaEngel, ...s.engel]; if (eng.length) { s.engel = eng; return; }
        s.carpan = 3; s.ilaveMax = r2(s.matrah * 3); s.ilaveMaxKdv = r2(s.kdvliBedel * 3);
        s.gerekceler.push(madde('1.9.5', `EK-1/C istisnai sağlık hizmeti: ${s.liste} işlem bedelinin en fazla 3 katı.`));
        return;
      }
      { const se = sunucuEngelOf(s.girdi); if (se) s.engel.unshift(se); }
      s.engel.unshift(...vakaEngel);
      if (s.engel.length) return;
      if (ouK(s.girdi)) {
        s.carpan = s.tur === 'MUAYENE' ? 2 : 1;
        s.gerekceler.push(madde('1.9.1(1)-b', s.tur === 'MUAYENE' ? 'Öğretim üyesi, mesai dışı poliklinik muayenesi: Kurum bedelinin en fazla 2 katı.' : 'Öğretim üyesi, mesai dışı hizmet: Kurum bedelinin en fazla 1 katı.'));
      } else {
        const o = s.baglam && s.baglam.oranK; s.carpan = o ? o.oran : 0;
        s.gerekceler.push(madde('1.9.1(1)-a', `Kuruma fatura edilebilen tutarın en fazla %${Math.round(s.carpan * 100)}'ü.`));
      }
      s.ilaveMax = r2(s.matrah * s.carpan);
      s.ilaveMaxKdv = s.tur === 'MUAYENE' ? r2((s.gunGruplari || [{ birim: s.birim, kdv: s.kdv, fatura: s.faturaAdet ?? s.adet }]).reduce((a, o) => a + r2(o.birim * (1 + o.kdv)) * s.carpan * o.fatura, 0)) : r2(s.kdvliBedel * s.carpan);
    });

    let tavan = null;
    if (satirlar.some((s) => ouK(s.girdi) && s.ilaveMax)) {
      const ak = donemBul(parametreler.asgari_ucret_brut, t0);
      if (ak) {
        const limit = r2(ak.tutar * 2);
        const top = satirlar.filter((s) => !s.istisnai && s.tur !== 'SGK_DISI' && ouK(s.girdi)).reduce((a, s) => a + (s.ilaveMax || 0), 0);
        tavan = { limit, toplam: r2(top), asgari: ak.tutar };
        if (top > limit) {
          const k = limit / top;
          satirlar.forEach((s) => { if (!s.istisnai && s.tur !== 'SGK_DISI' && ouK(s.girdi) && s.ilaveMax) { s.ilaveMax = r2(s.ilaveMax * k); s.ilaveMaxKdv = r2(s.ilaveMax * (1 + s.kdv)); s.notlar.push(`Bir defada asgari ücretin iki katı (${tl(limit)}) tavanı nedeniyle orantılı indirildi (1.9.1(1)-b)`); } });
        }
      } else uyar('İşlem tarihi için brüt asgari ücret tanımlı değil; öğretim üyesi tavanı uygulanamadı.');
    }

    const gruplar = [];
    satirlar.forEach((s) => {
      const a = (s.tur === 'ISLEM' && s.listeKod === '2B' && s.ilaveMax > 0 && !s.istisnai && !tavan) ? `2B|${s.carpan}|${s.kdv}|${s.baglam.katsayi}` : `tek|${s.sira}`;
      let g = gruplar.find((x) => x.anahtar === a);
      if (!g) { g = { anahtar: a, satirlar: [], hizmetBasi: a.startsWith('2B') }; gruplar.push(g); }
      g.satirlar.push(s);
    });
    gruplar.forEach((g) => {
      const ilk = g.satirlar[0]; g.kdv = ilk.kdv; g.carpan = ilk.carpan;
      if (g.hizmetBasi && g.satirlar.length > 1) {
        g.bedel = r2(g.satirlar.reduce((a, s) => a + s.matrah, 0));
        g.kdvliBedel = r2(g.bedel * (1 + g.kdv));
        g.azami = r2(g.kdvliBedel * g.carpan); g.azamiKdvHaric = r2(g.bedel * g.carpan);
      } else {
        g.bedel = r2(g.satirlar.reduce((a, s) => a + (s.matrah || 0), 0));
        g.kdvliBedel = r2(g.satirlar.reduce((a, s) => a + (s.kdvliBedel || 0), 0));
        g.azami = r2(g.satirlar.reduce((a, s) => a + (s.ilaveMaxKdv || 0), 0));
        g.azamiKdvHaric = r2(g.satirlar.reduce((a, s) => a + (s.ilaveMax || 0), 0));
      }
    });

    satirlar.forEach((x) => { x.muayeneUyari = []; });
    const muaySat = satirlar.filter((x) => x.tur === 'MUAYENE' && !x.hata && x.liste === 'EK-2/A' && x.basvuru !== 'ACIL');
    const gunBrans = new Map();
    muaySat.forEach((x) => (x.gunler || (x.girdi.tarihTahmini ? [] : [x.tarih])).filter((t) => !(x.kontrolGunler || []).includes(t)).forEach((t) => { const L = gunBrans.get(t) || []; if (!L.some((y) => y.girdi.brans === x.girdi.brans)) L.push(x); gunBrans.set(t, L); }));
    for (const [t, L] of gunBrans) if (L.length > 1) {
      const m = `${tarihTR(t)} tarihinde ${L.map((x) => x.ad).join(' ve ')} aynı gün yapılmış. SUT 2.2.1.B-1(6) uyarınca aynı gün ilk muayeneden sonraki branşlar EK-2/A'dan değil, EK-2/B'deki normal poliklinik muayenesi (520030) bedelinden faturalanır; hangisinin önce yapıldığını kontrol edip sonrakinin muayene türünü "Normal poliklinik" yapın.`;
      uyar(m); L.forEach((x) => x.muayeneUyari.push(`${tarihTR(t)}: aynı gün başka branş muayenesi var (2.2.1.B-1(6))`));
    }
    const ameliyat = satirlar.filter((x) => x.listeKod === '2C' && !x.hata && x.tarih);
    ameliyat.forEach((a) => muaySat.forEach((x) => {
      const sonra = (x.gunler || (x.girdi.tarihTahmini ? [] : [x.tarih])).filter((t) => t > a.tarih && t <= gunEkle(a.tarih, 10) && !(x.kontrolGunler || []).includes(t));
      if (!sonra.length) return;
      uyar(`${x.ad} (${sonra.map(tarihTR).join(', ')}), ${tarihTR(a.tarih)} tarihli ${a.kod} ${a.ad} işleminden sonraki 10 gün içinde. Aynı hastanede aynı branşta taburcudan sonraki 10 gün içindeki muayeneler ameliyatın paket fiyatına dahildir ve ayrıca faturalanamaz (SUT 2.2.2.B-3); taburcu tarihini ve branşı kontrol edin.`);
      x.muayeneUyari.push(`${sonra.map(tarihTR).join(', ')}: ${a.kod} sonrası 10 gün içinde olabilir (2.2.2.B-3)`);
    }));

    const KOD_RE = /\b[A-Z]{0,2}\d{6}\b/g;
    const ciftler = new Set();
    satirlar.forEach((x) => { x.birlikte = []; });
    satirlar.forEach((a) => {
      if (!a.kod || !a.aciklama || a.hata) return;
      String(a.aciklama).split(/(?<=\.)\s+/).forEach((cumle) => {
        if (!/faturaland[ıi]r[ıi]lmaz|faturaland[ıi]r[ıi]lamaz|faturalanmaz/i.test(cumle)) return;
        const kodlar = new Set((cumle.match(KOD_RE) || []).map(duz));
        if (!kodlar.size) return;
        const gun = /ayn[ıi] g[üu]n/i.test(cumle);
        satirlar.forEach((b) => {
          if (b === a || !b.kod || b.hata || duz(b.kod) === duz(a.kod) || !kodlar.has(duz(b.kod))) return;
          if (gun && a.tarih && b.tarih && a.tarih !== b.tarih) return;
          const anahtar = [a.sira, b.sira].sort((m, n) => m - n).join('-');
          if (ciftler.has(anahtar)) return; ciftler.add(anahtar);
          const kayit = { kaynak: a.kod, liste: a.liste, cumle: cumle.trim() };
          a.birlikte.push({ ...kayit, sira: b.sira, kod: b.kod, ad: b.ad });
          b.birlikte.push({ ...kayit, sira: a.sira, kod: a.kod, ad: a.ad });
          uyar(`${a.kod} ${a.ad} ile ${b.kod} ${b.ad} birlikte faturalandırılamaz. ${a.liste || 'SUT'} açıklaması (${a.kod}): "${cumle.trim()}"`);
        });
      });
    });

    satirlar.forEach((s) => {
      s.tahsil = bos(s.girdi.tahsil) ? null : +s.girdi.tahsil;
      s.fazla = s.tahsil != null ? r2(Math.max(0, s.tahsil - (kdvDahil ? s.ilaveMaxKdv : s.ilaveMax))) : null;
    });
    const top = (f) => r2(satirlar.reduce((a, s) => a + (+f(s) || 0), 0));
    const toplam = {
      kurumBedeli: top((s) => (['OTELCILIK', 'SGK_DISI', 'UCRETSIZ'].includes(s.tur) || s.kapsamDisi ? 0 : s.matrah)),
      ilaveMax: r2(gruplar.reduce((a, g) => a + g.azamiKdvHaric, 0)),
      ilaveMaxKdv: r2(gruplar.reduce((a, g) => a + g.azami, 0)),
      sgkDisi: top((s) => (s.tur === 'SGK_DISI' ? s.ilaveMax : 0)),
      kdvDahil,
    };
    toplam.azami = kdvDahil ? toplam.ilaveMaxKdv : toplam.ilaveMax;
    if (!bos(vaka.tahsilToplam)) { toplam.tahsil = +vaka.tahsilToplam; toplam.tahsilKaynak = 'TOPLAM'; }
    else if (satirlar.some((s) => s.tahsil != null)) { toplam.tahsil = top((s) => s.tahsil); toplam.tahsilKaynak = 'KALEM'; }
    else toplam.tahsil = null;
    toplam.fazla = toplam.tahsil == null ? null : toplam.tahsilKaynak === 'KALEM' ? top((s) => s.fazla) : r2(Math.max(0, toplam.tahsil - toplam.azami));

    const belgeler = [{ ad: 'İlave ücrete ilişkin yazılı onay (işlem öncesi)', madde: '1.9.1(5)', durum: onay ? 'VAR' : 'YOK', zorunlu: true }];
    if (satirlar.some((s) => s.basvuru === 'ACIL')) belgeler.push({ ad: 'Acil Halin Sona Ermesine İlişkin Bilgilendirme Formu (EK-1/D)', madde: '1.9.1(6)', durum: vaka.belgeler && vaka.belgeler.ek1d ? 'VAR' : 'YOK', zorunlu: vaka.acilDurum === 'SONA_ERDI' });
    if (satirlar.some((s) => s.basvuru !== 'AYAKTAN') && toplam.kurumBedeli > 100 && ['OZEL2', 'OZEL3', 'AFILASYON', 'VAKIF_UNIV'].includes(vaka.sunucu)) {
      belgeler.push({ ad: 'Hastaya Sunulmuş Olan Hizmetleri ve İlave Ücreti Gösterir Belge (EK-1/B), taburcu tarihinde', madde: '1.9.1(7)', durum: vaka.belgeler && vaka.belgeler.ek1b ? 'VAR' : (vaka.belgeler && vaka.belgeler.ek1b === false ? 'YOK' : 'BİLİNMİYOR'), zorunlu: true });
    }

    const katilim = katilimHesapla(vaka, sunucu, kisi, satirlar, parametreler, (t) => yuklu(metinSurumu(indeks, t)));
    const sonuc = {
      tarih: t0, sunucu, sinif, kisi, basvuru: vaka.basvuru, satirlar, gruplar, toplam, tavan, belgeler, katilim, uyarilar,
      surumler: [...kullanilan.entries()].map(([id, s]) => ({ id, listeler: [...s] })),
      parametre: { oran: donemBul(parametreler.ilave_ucret_orani, t0), kdv: kdvDahil ? (kdvElle ? { oran: +vaka.kdvOrani, kaynak: 'Elle girilen oran', elle: true } : donemBul(parametreler.kdv_saglik_hizmeti, t0)) : null },
    };
    const mv0 = yuklu(metinSurumu(indeks, t0)) || surumler[surumler.length - 1];
    sonuc.maddeler = mv0 && mv0.maddeler; sonuc.dosya = vaka.dosya || {}; sonuc.sunucuKod = vaka.sunucu;
    
    return sonuc;
  }

  function dayanakMetni(x, s, yenidogan, yasBilgi) {
    const yol = s.bolum ? s.bolum.p.join(' / ') : '';
    const liste = s.liste || 'SUT eki liste';
    if (x === 'KVC') return `Kardiyovasküler cerrahi işlem: işlem ${liste} Listesinin "${yol}" bölümünde, yani "Cerrahi Uygulamalar" kısmında yer almaktadır. 1.9.3(1)-ğ bendindeki "cerrahi branşında yapılan" ibaresi 25.07.2016 tarihinde yürürlükten kaldırıldığından, işlemi yapan hekimin branşına bakılmaksızın ilave ücret alınamaz.`;
    if (x === 'EK2G') return 'İşlem SUT eki EK-2/G "İlave Ücret Alınmayacak İşlemler Listesi"nde yer aldığından hiçbir ilave ücret alınamaz.';
    if (x === 'YENIDOGAN' && yenidogan && !(s.etiketler || []).includes('YENIDOGAN')) return yasBilgi ? `Hasta (doğum tarihi ${tarihTR(yasBilgi.dogum)}) işlem tarihinde ${yasBilgi.gun} günlük olduğundan yenidoğana verilen sağlık hizmeti kapsamındadır; hiçbir ilave ücret alınamaz.` : 'Hasta 28 günlük veya daha küçük olduğundan yenidoğana verilen sağlık hizmeti kapsamındadır; hiçbir ilave ücret alınamaz.';
    return `${ETIKET[x].ad} (${liste}${yol ? ', ' + yol : ''}): hiçbir ilave ücret alınamaz.`;
  }

  function katilimHesapla(vaka, sunucu, kisi, satirlar, parametreler, mvBul) {
    const out = { kalemler: [], toplam: 0 };
    const muaf = (no) => kisi.katilimMuaf && kisi.katilimMuaf.includes(no);
    satirlar.filter((s) => !s.hata && !s.kapsamDisi && (s.tur === 'MUAYENE' || (s.kod && duz(s.kod) === '520021') || (s.listeKod === '2Ç' && s.kod === '401010'))).forEach((s) => {
      const yesil = s.kod && duz(s.kod) === '520021';
      const gunler = s.tur === 'MUAYENE' && s.katilimGunleri ? s.katilimGunleri : Array(s.faturaAdet ?? s.adet).fill(s.tarih);
      const tutarOf = (t) => { const mv = mvBul(t); return ((mv && mv.parametreler && mv.parametreler.muayene_katilim) || {})[sunucu.katilim] || 0; };
      const P = ((mvBul(s.tarih) || {}).parametreler) || {};
      const notlar = []; let engel = null;
      if (muaf('1.8.1')) engel = `${kisi.ad}: muayene katılım payı alınmaz (1.8.5)`;
      else if (vaka.isKazasi) engel = 'İş kazası/meslek hastalığı nedeniyle sağlanan hizmet: katılım payı alınmaz (1.8.5(1))';
      else if (vaka.kronikMuaf || (s.girdi && s.girdi.kronik)) engel = 'EK-1/A kronik hastalık kapsamında muayene: katılım payı alınmaz (1.8.5(7))';
      else if (s.basvuru === 'ACIL' && !yesil) engel = 'Acil serviste verilen hizmetler: muayene katılım payı alınmaz (1.8.5(5))';
      const sevk = s.girdi && s.girdi.aileHekimiSevki != null ? !!s.girdi.aileHekimiSevki : !!vaka.aileHekimiSevki; // kalem düzeyi (ön hesap) önceliklidir
      const sevkOran = !engel && sevk ? 0.5 : 1;
      if (sevkOran < 1) notlar.push('Aile hekimi sevki: %50 azaltılarak (1.8.1(1))');
      if (!engel && vaka.onGunFarkliSunucu && P.on_gun_artis) notlar.push(`10 gün içinde aynı branşta farklı sunucu: +${P.on_gun_artis} TL (eczanede veya aylıktan tahsil edilir, 1.8.1(6))`);
      const grup = new Map(); gunler.forEach((t) => { const b = r2(tutarOf(t) * sevkOran); const o = grup.get(b) || { b, n: 0, t }; o.n++; grup.set(b, o); });
      const tutar = r2([...grup.values()].reduce((a, o) => a + o.b * o.n, 0));
      notlar.push([...grup.values()].map((o) => `${o.n} muayene × ${tl(o.b)} (${tarihTR(o.t)} tarihindeki tutar)`).join('; '));
      const kontrolSay = (s.kontrolGunler || []).length; if (kontrolSay) notlar.push(`${kontrolSay} kontrol muayenesi faturalanmadığından katılım payı alınmaz (${s.kontrolMadde || '2.2.1.B-1(2)'})`);
      const tahsilEden = kisi.gelirAylik ? 'Kurumca gelir/aylıktan mahsup' : yesil ? 'Eczane (yeşil alan muayenesi)' : sunucu.tahsil === 'SUNUCU' ? 'Sağlık hizmeti sunucusu' : 'Eczane';
      out.kalemler.push({ ad: `Hekim muayenesi katılım payı (${s.ad})`, madde: '1.8.1(1)', tutar: engel ? 0 : tutar, ek: !engel && vaka.onGunFarkliSunucu ? (P.on_gun_artis || 0) : 0, tahsilEden, notlar, engel });
    });
    satirlar.filter((s) => s.tur === 'MALZEME' && s.ek3 && /^EK-3C-[23]$|^EK-3D$/.test(s.ek3.l)).forEach((s) => {
      let engel = null;
      if (muaf('1.8.3')) engel = `${kisi.ad}: tıbbi malzeme katılım payı alınmaz`;
      else if (vaka.isKazasi) engel = 'İş kazası/meslek hastalığı: katılım payı alınmaz (1.8.5(1))';
      else if (s.girdi.hayati) engel = 'Sağlık raporunda hayati öneme haiz belirtilen protez/ortez';
      const o = kisi.gelirAylik ? 0.1 : 0.2; let tutar = r2(s.bedel * o); const notlar = [`Bedelin %${o * 100}'i (1.8.3(2))`];
      const ak = donemBul(parametreler.asgari_ucret_brut, s.tarih);
      if (ak && /^EK-3C/.test(s.ek3.l)) { const ust = r2(ak.tutar * 0.75); if (tutar > ust) { tutar = ust; notlar.push(`Brüt asgari ücretin %75'i (${tl(ust)}) ile sınırlandı`); } }
      out.kalemler.push({ ad: `Tıbbi malzeme katılım payı: ${s.ad}`, madde: '1.8.3', tutar: engel ? 0 : tutar, engel, notlar, tahsilEden: 'Malzemeyi temin eden' });
    });
    satirlar.filter((s) => s.girdi && s.girdi.yuyDeneme && !s.hata && !s.kapsamDisi && s.durum !== 'YARIM').forEach((s) => {
      const z = s.girdi.yuyDeneme === 'Z', d = z ? 0 : +s.girdi.yuyDeneme, o = d === 1 ? 0.3 : d === 2 ? 0.25 : 0.2;
      const engel = muaf('1.8.4') ? `${kisi.ad}: YÜY katılım payı alınmaz` : z ? 'Bir hastalığın tedavisinin başka tıbbi yöntemle mümkün olmaması nedeniyle yapılan yardımcı üreme yöntemi: katılım payı alınmaz (1.8.4(1))' : null;
      out.kalemler.push({ ad: `Yardımcı üreme yöntemi (${z ? 'tıbbi zorunluluk' : d + '. deneme'}): ${s.ad}`, madde: '1.8.4(1)', tutar: engel ? 0 : r2(s.bedel * o), engel, notlar: z ? [] : [`Bedelin %${o * 100}'i`], tahsilEden: 'Sağlık hizmeti sunucusu' });
    });
    out.toplam = r2(out.kalemler.reduce((a, k) => a + k.tutar + (k.ek || 0), 0));
    if (out.kalemler.length && !bos(vaka.katilimTahsil)) { out.tahsil = +vaka.katilimTahsil; out.fazla = r2(Math.max(0, out.tahsil - out.toplam)); }
    return out;
  }

  
  return { hesapla, araGenis, aramaTuru, kodTuru, kdvOrani, ara, surumKimligi, metinSurumu, gerekliSurumler, indeksle, indeksYap, SUNUCULAR, KISILER, ETIKET, MUAF_ETIKETLER, TANI_KURAL, UCRETSIZ_NEDEN, trunc2, r2, tl, tarihTR, normKod };
});
