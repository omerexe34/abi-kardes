(() => {
  'use strict';

  /* ------------------------------------------------------------------
     Kopyalama

     Kopyalanabilen her satır (.satir) şu nitelikleri taşır:
       data-kopyala  : panoya yazılacak metin
       data-bildirim : ekran okuyucuya okunacak onay
       data-kaynak   : kopyalama başarısız olursa seçilecek öğenin id'si
     Satırın tamamı dokunma alanıdır; içindeki düğme klavye ve ekran okuyucu içindir.
     ------------------------------------------------------------------ */

  const IBAN = 'TR540001002778984942345001';
  const ONAY_SURESI = 4000;
  // Safari, dokunuşun "kullanıcı hareketi" sayılmasını yaklaşık 1 sn sürdürür; bekleme bunun altında kalmalı.
  const PANO_BEKLEME = 800;

  const duyuru = document.getElementById('duyuru');
  const satirlar = Array.from(document.querySelectorAll('.satir[data-kopyala]'));
  let onayZamanlayicisi = 0;

  /* Kopyalanan bilgiler: hangi satırların kopyalandığı bu sekme açık kaldıkça hatırlanır. Banka
     uygulamasından geri dönen kişi nerede kaldığını görür (etiketteki onay işareti ve üç nokta). */
  const ILERLEME_ANAHTARI = 'abi-kardes-kopyalanan';
  const ilerlemeMetni = document.querySelector('[data-ilerleme-metni]');
  const kopyalananlar = new Set();

  function ilerlemeyiOku() {
    try {
      const kayit = JSON.parse(window.sessionStorage.getItem(ILERLEME_ANAHTARI) || '[]');
      if (Array.isArray(kayit)) for (const ad of kayit) kopyalananlar.add(String(ad));
    } catch (hata) {
      /* Depo kapalı ya da bozuk: ilerleme yalnızca bu açılışta tutulur. */
    }
  }

  function ilerlemeyiGoster() {
    let sayi = 0;
    for (const satir of satirlar) {
      const tamam = kopyalananlar.has(satir.dataset.ad);
      if (tamam) {
        satir.setAttribute('data-kopyalandi', '');
        sayi += 1;
      } else {
        satir.removeAttribute('data-kopyalandi');
      }
      const nokta = document.querySelector(`[data-nokta="${satir.dataset.ad}"]`);
      if (nokta) nokta.classList.toggle('dolu', tamam);
    }
    if (!ilerlemeMetni) return;
    if (sayi === 0) ilerlemeMetni.textContent = 'Henüz bir bilgi kopyalanmadı.';
    else if (sayi === satirlar.length) ilerlemeMetni.textContent = 'Üç bilgi de kopyalandı.';
    else ilerlemeMetni.textContent = `Üç bilgiden ${sayi} tanesi kopyalandı.`;
  }

  function kopyalandiIsaretle(satir) {
    if (!satir.dataset.ad) return;
    kopyalananlar.add(satir.dataset.ad);
    try {
      window.sessionStorage.setItem(ILERLEME_ANAHTARI, JSON.stringify(Array.from(kopyalananlar)));
    } catch (hata) {
      /* Depoya yazılamadı: ilerleme yine de ekranda görünür. */
    }
    ilerlemeyiGoster();
  }

  ilerlemeyiOku();
  ilerlemeyiGoster();

  // Önce tarayıcının pano API'si denenir. Reddederse ya da hiç yanıt vermezse (bazı uygulama içi
  // tarayıcılar izin sorusunda takılı kalır) eski yönteme geçilir; kullanıcı yanıtsız kalmaz.
  async function kopyala(metin) {
    if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) {
      try {
        const sonuc = await Promise.race([
          navigator.clipboard.writeText(metin).then(() => 'tamam'),
          new Promise((bitti) => window.setTimeout(() => bitti('sure-doldu'), PANO_BEKLEME)),
        ]);
        if (sonuc === 'tamam') return true;
      } catch (hata) {
        /* Reddedildi: eski yönteme geç. */
      }
    }
    return eskiYontemleKopyala(metin);
  }

  function eskiYontemleKopyala(metin) {
    const oncekiOdak = document.activeElement;
    const alan = document.createElement('textarea');
    alan.value = metin;
    alan.setAttribute('readonly', '');
    alan.setAttribute('aria-hidden', 'true');
    // 16px: iOS odaklanınca sayfayı yakınlaştırmasın.
    alan.style.cssText =
      'position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;opacity:0;font-size:16px;';
    document.body.appendChild(alan);
    let oldu = false;
    try {
      alan.focus({ preventScroll: true });
      alan.select();
      alan.setSelectionRange(0, metin.length);
      oldu = document.execCommand('copy');
    } catch (hata) {
      oldu = false;
    }
    alan.remove();
    if (oncekiOdak && typeof oncekiOdak.focus === 'function') oncekiOdak.focus({ preventScroll: true });
    return oldu;
  }

  function duyur(metin) {
    if (!duyuru) return;
    // Önce boşalt: aynı metin art arda gelse de yeniden okunur.
    duyuru.textContent = '';
    window.setTimeout(() => {
      duyuru.textContent = metin;
    }, 60);
  }

  function metniSec(id) {
    const hedef = id && document.getElementById(id);
    if (!hedef || !window.getSelection) return;
    const aralik = document.createRange();
    aralik.selectNodeContents(hedef);
    const secim = window.getSelection();
    secim.removeAllRanges();
    secim.addRange(aralik);
  }

  // Satırın durumu: yok (hazır), 'tamam' ya da 'hata'. Renkleri CSS, görünen yazıyı "hidden" belirler.
  function durumuAyarla(satir, durum) {
    if (durum) satir.dataset.durum = durum;
    else satir.removeAttribute('data-durum');
    for (const yazi of satir.querySelectorAll('.durum')) {
      yazi.hidden = !yazi.classList.contains(`durum--${durum || 'hazir'}`);
    }
    const duz = satir.querySelector('.iban__duz');
    if (duz) duz.hidden = durum !== 'hata';
  }

  function durumlariTemizle() {
    window.clearTimeout(onayZamanlayicisi);
    for (const satir of satirlar) durumuAyarla(satir, null);
    // Onay ekrandan kalkınca ekran okuyucunun okuma sırasında da kalmasın.
    if (duyuru) duyuru.textContent = '';
  }

  async function satiriKopyala(satir) {
    const oldu = await kopyala(satir.dataset.kopyala);
    durumlariTemizle();

    if (oldu) {
      const secim = window.getSelection && window.getSelection();
      if (secim) secim.removeAllRanges();
      durumuAyarla(satir, 'tamam');
      kopyalandiIsaretle(satir);
      onayZamanlayicisi = window.setTimeout(durumlariTemizle, ONAY_SURESI);
      duyur(satir.dataset.bildirim || 'Kopyalandı.');
      // Android'de kısa bir titreşim: dokunuşun işe yaradığı ekrana bakmadan da anlaşılır.
      if (navigator.vibrate) {
        try {
          navigator.vibrate(12);
        } catch (hata) {
          /* Titreşim kapalı. */
        }
      }
      return;
    }

    // Kopyalanamadı: değer seçili bırakılır, uyarı bir sonraki dokunuşa kadar kalır.
    durumuAyarla(satir, 'hata');
    metniSec(satir.dataset.kaynak);
    duyur('Kopyalanamadı. Metin seçildi; üzerine basılı tutup kopyalayın.');
  }

  for (const satir of satirlar) {
    satir.addEventListener('click', (olay) => {
      // Değeri eliyle seçmekte olan kişiyi bölme. (IBAN'a dokunmak onu kendiliğinden seçer;
      // o seçim kullanıcının değil sayfanındır, kopyalamaya engel olmaz.)
      const secim = window.getSelection && window.getSelection();
      const dogrudan = olay.target.closest('button, .iban');
      if (!dogrudan && secim && !secim.isCollapsed && satir.dataset.durum !== 'hata') return;
      satiriKopyala(satir);
    });
  }

  // IBAN elle seçilip kopyalanırsa panoya boşluksuz, tek parça yazılır. Seçim IBAN'dan taşıyorsa
  // (örneğin bütün kart seçildiyse) metnin içindeki IBAN düzeltilir, gerisine dokunulmaz.
  const GRUPLU_IBAN = /(?:TR54\s*0001\s*0027\s*7898\s*4942\s*3450\s*01\s*)+/g;
  document.addEventListener('copy', (olay) => {
    const secim = window.getSelection && window.getSelection();
    if (!secim || secim.isCollapsed || !olay.clipboardData) return;
    const iban = document.querySelector('.iban');
    if (!iban) return;
    const icinde = (dugum) => Boolean(dugum) && iban.contains(dugum);

    if (icinde(secim.anchorNode) && icinde(secim.focusNode)) {
      olay.clipboardData.setData('text/plain', IBAN);
      olay.preventDefault();
      return;
    }

    if (typeof secim.containsNode === 'function' && secim.containsNode(iban, true)) {
      const metin = secim.toString();
      const duzeltilmis = metin.replace(GRUPLU_IBAN, `${IBAN}\n`);
      if (duzeltilmis !== metin) {
        olay.clipboardData.setData('text/plain', duzeltilmis);
        olay.preventDefault();
      }
    }
  });

  /* ------------------------------------------------------------------
     Paylaş

     Telefonun kendi paylaşım penceresi açılır (WhatsApp, mesaj...). Paylaşım penceresi olmayan
     tarayıcılarda bilgilerin tamamı panoya kopyalanır.
     ------------------------------------------------------------------ */

  const paylasDugmesi = document.querySelector('[data-paylas]');
  const paylasMetni = paylasDugmesi && paylasDugmesi.querySelector('[data-paylas-metni]');
  const PAYLASIM_BASLIGI = 'Abi Kardeş İyilik Derneği';
  const PAYLASIM = [
    'Abi Kardeş İyilik Derneği bağış bilgileri',
    '',
    `IBAN: ${IBAN}`,
    'Alıcı: ABİ KARDEŞ İYİLİK DERNEĞİ',
    'Açıklama: BAĞIŞ',
    'Banka: T.C. Ziraat Bankası',
  ].join('\n');
  let paylasZamanlayicisi = 0;

  // Yerel deneme adresleri (localhost, 192.168...) başkasında açılmaz; paylaşılan metne eklenmez.
  function sayfaAdresi() {
    const { protocol, hostname, origin, pathname } = window.location;
    if (protocol !== 'https:' || hostname === 'localhost' || /^[\d.]+$/.test(hostname)) return '';
    return origin + pathname;
  }

  function paylasYazisiniDegistir(metin) {
    if (!paylasMetni) return;
    if (!paylasMetni.dataset.ilk) paylasMetni.dataset.ilk = paylasMetni.textContent;
    window.clearTimeout(paylasZamanlayicisi);
    paylasMetni.textContent = metin;
    paylasZamanlayicisi = window.setTimeout(() => {
      paylasMetni.textContent = paylasMetni.dataset.ilk;
    }, ONAY_SURESI);
  }

  if (paylasDugmesi) {
    paylasDugmesi.addEventListener('click', async () => {
      const adres = sayfaAdresi();
      if (navigator.share) {
        try {
          const veri = { title: PAYLASIM_BASLIGI, text: PAYLASIM };
          if (adres) veri.url = adres;
          await navigator.share(veri);
          return;
        } catch (hata) {
          // Kullanıcı pencereyi kapattıysa hiçbir şey yapma.
          if (hata && hata.name === 'AbortError') return;
          /* Paylaşım penceresi açılamadı: bilgileri kopyalamaya geç. */
        }
      }
      const oldu = await kopyala(adres ? `${PAYLASIM}\n\n${adres}` : PAYLASIM);
      paylasYazisiniDegistir(oldu ? 'Bilgiler kopyalandı' : 'Paylaşılamadı');
      if (oldu) duyur('Bağış bilgilerinin tamamı kopyalandı.');
    });
  }

  /* ------------------------------------------------------------------
     Ana ekrana ekle

     Düğme yalnızca tarayıcı buna izin verdiğinde görünür (Android'de Chrome gibi). iPhone'da
     ekleme Safari'nin kendi "Paylaş > Ana Ekrana Ekle" menüsünden yapılır.
     ------------------------------------------------------------------ */

  const yukleDugmesi = document.querySelector('[data-yukle]');
  let yuklemeIstegi = null;

  window.addEventListener('beforeinstallprompt', (olay) => {
    olay.preventDefault();
    yuklemeIstegi = olay;
    if (yukleDugmesi) yukleDugmesi.hidden = false;
  });

  window.addEventListener('appinstalled', () => {
    yuklemeIstegi = null;
    if (yukleDugmesi) yukleDugmesi.hidden = true;
  });

  if (yukleDugmesi) {
    yukleDugmesi.addEventListener('click', async () => {
      if (!yuklemeIstegi) return;
      const istek = yuklemeIstegi;
      yuklemeIstegi = null;
      yukleDugmesi.hidden = true;
      try {
        await istek.prompt();
      } catch (hata) {
        /* Pencere açılamadı; düğme bir sonraki izinde yeniden görünür. */
      }
    });
  }

  /* ------------------------------------------------------------------
     Menü

     Sekmeler sayfadaki bölümlere götürür. Hangi bölümdeyseniz o sekme etkin görünür.
     Betik çalışmasa da sekmeler sıradan sayfa içi bağlantı olarak çalışır.
     ------------------------------------------------------------------ */

  const sekmeler = Array.from(document.querySelectorAll('.menu__oge[data-menu]'));
  const bolumler = sekmeler
    .map((sekme) => document.querySelector(`[data-bolum="${sekme.dataset.menu}"]`))
    .filter(Boolean);
  const hareketAzalt = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');

  function etkinSekmeyiAyarla(ad) {
    for (const sekme of sekmeler) {
      if (sekme.dataset.menu === ad) sekme.setAttribute('aria-current', 'location');
      else sekme.removeAttribute('aria-current');
    }
  }

  // Ekranın üstten %40'ındaki çizgiyi geçmiş son bölüm etkindir; sayfanın sonunda son bölüm etkindir.
  function etkinBolumuBul() {
    if (!bolumler.length) return;
    const kok = document.documentElement;
    let etkin = bolumler[0];
    if (window.scrollY > 8) {
      const cizgi = window.innerHeight * 0.4;
      for (const bolum of bolumler) {
        if (bolum.getBoundingClientRect().top <= cizgi) etkin = bolum;
      }
      if (window.innerHeight + window.scrollY >= kok.scrollHeight - 4) etkin = bolumler[bolumler.length - 1];
    }
    etkinSekmeyiAyarla(etkin.dataset.bolum);
  }

  let kaydirmaBekliyor = false;
  function kaydirildi() {
    if (kaydirmaBekliyor) return;
    kaydirmaBekliyor = true;
    window.requestAnimationFrame(() => {
      kaydirmaBekliyor = false;
      etkinBolumuBul();
    });
  }

  if (sekmeler.length && bolumler.length) {
    window.addEventListener('scroll', kaydirildi, { passive: true });
    window.addEventListener('resize', kaydirildi);
    etkinBolumuBul();

    for (const sekme of sekmeler) {
      sekme.addEventListener('click', (olay) => {
        const hedef = document.querySelector(`[data-bolum="${sekme.dataset.menu}"]`);
        if (!hedef) return;
        olay.preventDefault();
        // İlk sekme her zaman sayfanın en başına (logoya) götürür.
        const enBasa = hedef === bolumler[0];
        const yumusak = !(hareketAzalt && hareketAzalt.matches);
        if (enBasa) window.scrollTo({ top: 0, behavior: yumusak ? 'smooth' : 'auto' });
        else hedef.scrollIntoView({ behavior: yumusak ? 'smooth' : 'auto', block: 'start' });
        // Klavye ve ekran okuyucu kullanıcıları için odak da bölüme geçer.
        hedef.focus({ preventScroll: true });
        // Geri tuşu sekmeler arasında dolaştırmasın diye geçmişe yeni kayıt eklenmez.
        try {
          window.history.replaceState(null, '', enBasa ? window.location.pathname + window.location.search : sekme.getAttribute('href'));
        } catch (hata) {
          /* Adres çubuğu güncellenemedi; gezinme yine de çalışır. */
        }
      });
    }
  }

  /* ------------------------------------------------------------------
     Hakkımızda kartları: yana kaydırırken alttaki noktalar hangi kartta olunduğunu gösterir.
     ------------------------------------------------------------------ */

  const degerler = document.querySelector('[data-degerler]');
  const degerNoktalari = Array.from(document.querySelectorAll('[data-deger-noktalari] i'));

  if (degerler && degerNoktalari.length) {
    let noktaBekliyor = false;
    const noktalariGuncelle = () => {
      noktaBekliyor = false;
      const kartlar = Array.from(degerler.children);
      const sol = degerler.getBoundingClientRect().left;
      let etkin = 0;
      let enYakin = Infinity;
      kartlar.forEach((kart, i) => {
        const uzaklik = Math.abs(kart.getBoundingClientRect().left - sol);
        if (uzaklik < enYakin) {
          enYakin = uzaklik;
          etkin = i;
        }
      });
      // Sona kadar kaydırıldıysa son kart etkindir (son kart sola tam yaslanamayabilir).
      if (degerler.scrollLeft + degerler.clientWidth >= degerler.scrollWidth - 4) etkin = kartlar.length - 1;
      degerNoktalari.forEach((nokta, i) => nokta.classList.toggle('dolu', i === etkin));
    };
    degerler.addEventListener(
      'scroll',
      () => {
        if (noktaBekliyor) return;
        noktaBekliyor = true;
        window.requestAnimationFrame(noktalariGuncelle);
      },
      { passive: true }
    );
  }

  /* ------------------------------------------------------------------
     Çalışma alanları: tek sütunlu düzende ilk beşi görünür, kalanı düğmeyle açılır.
     Betik çalışmazsa hepsi görünür.
     ------------------------------------------------------------------ */

  const alanListesi = document.querySelector('[data-alanlar]');
  const alanDugmesi = document.querySelector('[data-alanlar-dugme]');
  const ILK_ALAN_SAYISI = 5;

  if (alanListesi && alanDugmesi && !(window.matchMedia && window.matchMedia('(min-width: 1000px)').matches)) {
    const gizlenenler = Array.from(alanListesi.children).slice(ILK_ALAN_SAYISI);
    if (gizlenenler.length) {
      for (const alan of gizlenenler) alan.hidden = true;
      alanDugmesi.hidden = false;
      alanDugmesi.addEventListener('click', () => {
        for (const alan of gizlenenler) alan.hidden = false;
        alanDugmesi.hidden = true;
        const ilk = gizlenenler[0].querySelector('summary');
        if (ilk) ilk.focus({ preventScroll: true });
      });
    }
  }

  /* ------------------------------------------------------------------
     Videolar

     Liste videolar.txt dosyasından okunur (her satırda bir Instagram bağlantısı).
     İlk birkaç video gösterilir; her biri ekrana yaklaşınca Instagram'ın resmi
     oynatıcısıyla yüklenir. Oynatıcı gelmezse yer tutucu, videonun bağlantısı olarak kalır.
     ------------------------------------------------------------------ */

  const bolum = document.querySelector('[data-videolar]');
  const liste = bolum && bolum.querySelector('[data-video-listesi]');
  const dahaFazla = bolum && bolum.querySelector('[data-daha-fazla]');
  const bosMesaj = bolum && bolum.querySelector('[data-video-yok]');

  const BEKLEME_SURESI = 12000;
  const EMBED_ADRESI = 'https://www.instagram.com/embed.js';
  const beklemeZamanlayicilari = new WeakMap();

  function baglantilariAyikla(metin) {
    const gorulen = new Set();
    const videolar = [];
    // "share" ile başlayan paylaşım bağlantıları ve ses sayfaları gerçek video adresi değildir; atlanır.
    const kalip = /instagram\.com\/(?:(?!share\/)[^/?#\s]+\/)?(reels?(?!\/audio\/)|p|tv)\/([A-Za-z0-9_-]+?)(?=https?:|[^A-Za-z0-9_-]|$)/gi;
    for (const hamSatir of metin.split(/\r\n?|\n/)) {
      const satir = hamSatir.trim();
      if (!satir || satir.startsWith('#')) continue;
      // Bir satıra yanlışlıkla iki bağlantı yapıştırılmışsa ikisi de sayılır.
      const eslesmeler = Array.from(satir.matchAll(kalip));
      if (!eslesmeler.length) {
        console.warn('videolar.txt: tanınmayan satır atlandı:', satir);
        continue;
      }
      for (const eslesme of eslesmeler) {
        const kod = eslesme[2];
        if (gorulen.has(kod)) continue;
        gorulen.add(kod);
        const tur = eslesme[1].toLowerCase() === 'p' ? 'p' : 'reel';
        videolar.push({ kod, adres: `https://www.instagram.com/${tur}/${kod}/` });
      }
    }
    return videolar;
  }

  let betikSozu = null;
  function oynaticiBetiginiYukle() {
    if (window.instgrm && window.instgrm.Embeds) return Promise.resolve();
    if (!betikSozu) {
      betikSozu = new Promise((tamam, hata) => {
        const betik = document.createElement('script');
        betik.src = EMBED_ADRESI;
        betik.async = true;
        betik.onload = () => tamam();
        betik.onerror = () => {
          betik.remove();
          betikSozu = null;
          hata(new Error('Instagram oynatıcısı yüklenemedi'));
        };
        document.head.appendChild(betik);
      });
    }
    return betikSozu;
  }

  // Instagram çerçeveyi kendi ölçtüğü yüksekliğe getirdiyse oynatıcı görünür demektir.
  function oynaticiGeldiMi(oge) {
    const cerceve = oge.querySelector('iframe');
    return Boolean(cerceve && cerceve.offsetHeight > 150);
  }

  // Ayrılan yer, Instagram'ın bildirdiği gerçek yüksekliğe eşitlenir: 4:5 olmayan gönderilerde
  // kartın altında boş bant kalmaz.
  function boyuEsitle(oge) {
    const cerceve = oge.querySelector('iframe');
    const boy = cerceve ? parseInt(cerceve.getAttribute('height'), 10) : NaN;
    if (boy > 150) oge.style.setProperty('--boy', `${boy + 2}px`);
  }

  function hazirIsaretle(oge) {
    const cerceve = oge.querySelector('iframe');
    if (cerceve && !cerceve.title) cerceve.title = `Instagram videosu ${oge.dataset.sira}`;
    // Odak yer tutucudaki bağlantıdaysa o gizlenince kaybolmasın: videonun kendisine geçer.
    const odakIcinde = oge.contains(document.activeElement);
    oge.dataset.durum = 'hazir';
    boyuEsitle(oge);
    if (odakIcinde) gecicOdakla(oge);
  }

  // Liste öğesi yalnızca odak ona taşınırken odaklanabilir olur; sonra sıradan öğeye döner.
  function gecicOdakla(oge) {
    oge.tabIndex = -1;
    oge.addEventListener('blur', () => oge.removeAttribute('tabindex'), { once: true });
    oge.focus({ preventScroll: true });
  }

  function videoyuYukle(oge) {
    if (oge.dataset.durum === 'hazir' || oge.dataset.durum === 'yukleniyor') return;

    if (navigator.onLine === false) {
      oge.dataset.durum = 'cevrimdisi';
      return;
    }

    oge.dataset.durum = 'yukleniyor';
    window.clearTimeout(beklemeZamanlayicilari.get(oge));
    for (const eski of oge.querySelectorAll('blockquote, iframe')) eski.remove();
    oge.style.removeProperty('--boy');

    const alinti = document.createElement('blockquote');
    alinti.className = 'instagram-media';
    alinti.setAttribute('data-instgrm-permalink', oge.dataset.adres);
    alinti.setAttribute('data-instgrm-version', '14');
    oge.appendChild(alinti);

    // Gözcü açık kalır: oynatıcı geç de gelse görünür olur, yüksekliği değişirse ayrılan yer de değişir.
    if (!oge.gozcu) {
      oge.gozcu = new MutationObserver(() => {
        if (oge.dataset.durum === 'hazir') boyuEsitle(oge);
        else if (oynaticiGeldiMi(oge)) hazirIsaretle(oge);
      });
      oge.gozcu.observe(oge, { childList: true, subtree: true, attributes: true, attributeFilter: ['height', 'style', 'class'] });
    }

    // Süre dolunca yer tutucu "açılamadı" der; oynatıcı sonradan gelirse yine de yerini alır.
    beklemeZamanlayicilari.set(
      oge,
      window.setTimeout(() => {
        if (oge.dataset.durum !== 'yukleniyor') return;
        if (oynaticiGeldiMi(oge)) hazirIsaretle(oge);
        else oge.dataset.durum = 'acilamadi';
      }, BEKLEME_SURESI)
    );

    oynaticiBetiginiYukle()
      .then(() => {
        if (window.instgrm && window.instgrm.Embeds) window.instgrm.Embeds.process();
      })
      .catch(() => {
        if (oge.dataset.durum === 'yukleniyor') oge.dataset.durum = 'acilamadi';
      });
  }

  const yaklasmaGozcusu =
    'IntersectionObserver' in window
      ? new IntersectionObserver(
          (kayitlar) => {
            for (const kayit of kayitlar) {
              if (!kayit.isIntersecting) continue;
              yaklasmaGozcusu.unobserve(kayit.target);
              videoyuYukle(kayit.target);
            }
          },
          { rootMargin: '600px 0px' }
        )
      : null;

  function oge(etiket, sinif, metin) {
    const yeni = document.createElement(etiket);
    if (sinif) yeni.className = sinif;
    if (metin) yeni.textContent = metin;
    return yeni;
  }

  function videoOgesi(video, sira) {
    const satir = oge('li', 'video');
    satir.dataset.adres = video.adres;
    satir.dataset.sira = String(sira);
    satir.dataset.durum = 'bekliyor';

    const yer = oge('div', 'video__yer');
    const alt = oge('div', 'video__alt');

    const baglanti = oge('a', 'video__baglanti', 'Videoyu Instagram’da izle');
    baglanti.href = video.adres;
    baglanti.target = '_blank';
    baglanti.rel = 'noopener';
    baglanti.setAttribute('aria-label', `${sira}. videoyu Instagram’da izle`);

    alt.append(
      oge('p', 'video__not video__not--yukleniyor', 'Video yükleniyor…'),
      oge('p', 'video__not video__not--acilamadi', 'Video burada açılamadı.'),
      oge('p', 'video__not video__not--cevrimdisi', 'İnternet bağlantısı yok.'),
      baglanti
    );
    yer.append(oge('div', 'video__ust'), oge('div', 'video__orta'), alt);
    satir.append(yer);
    return satir;
  }

  let videolarKuruldu = false;

  function videolariKur(videolar) {
    videolarKuruldu = true;
    if (bosMesaj) bosMesaj.hidden = videolar.length > 0;
    if (!videolar.length) return;

    // İki sütunlu geniş ekranda satırlar tam dolsun diye dört, diğerlerinde üç video.
    const adim = window.matchMedia && window.matchMedia('(min-width: 1232px)').matches ? 4 : 3;
    const ogeler = videolar.map((video, i) => videoOgesi(video, i + 1));
    let gosterilen = 0;

    function goster(adet) {
      const yeni = ogeler.slice(gosterilen, gosterilen + adet);
      for (const satir of yeni) {
        liste.appendChild(satir);
        if (yaklasmaGozcusu) yaklasmaGozcusu.observe(satir);
        else videoyuYukle(satir);
      }
      gosterilen += yeni.length;
      if (dahaFazla) dahaFazla.hidden = gosterilen >= ogeler.length;
      return yeni;
    }

    liste.hidden = false;
    goster(adim);

    if (dahaFazla) {
      dahaFazla.addEventListener('click', () => {
        const yeni = goster(adim);
        if (yeni[0]) gecicOdakla(yeni[0]);
      });
    }

    window.addEventListener('online', () => {
      for (const satir of liste.querySelectorAll('.video[data-durum="cevrimdisi"], .video[data-durum="acilamadi"]')) {
        satir.dataset.durum = 'bekliyor';
        videoyuYukle(satir);
      }
    });
  }

  // Liste okunamazsa kısa aralıklarla birkaç kez daha denenir; bağlantı geri gelince de yeniden okunur.
  const YENIDEN_DENEME = [2000, 6000];
  let listeDenemesi = 0;
  let listeOkunuyor = false;

  function listeyiOku() {
    if (videolarKuruldu || listeOkunuyor) return;
    listeOkunuyor = true;
    fetch('videolar.txt', { cache: 'no-cache' })
      .then((yanit) => {
        if (!yanit.ok) throw new Error(`videolar.txt ${yanit.status}`);
        return yanit.text();
      })
      .then((metin) => {
        listeOkunuyor = false;
        videolariKur(baglantilariAyikla(metin));
      })
      .catch((hata) => {
        listeOkunuyor = false;
        console.warn('Video listesi okunamadı:', hata);
        if (bosMesaj) bosMesaj.hidden = false;
        const bekleme = YENIDEN_DENEME[listeDenemesi];
        listeDenemesi += 1;
        if (bekleme) window.setTimeout(listeyiOku, bekleme);
      });
  }

  if (bolum && liste) {
    listeyiOku();
    window.addEventListener('online', listeyiOku);
  }

  /* ------------------------------------------------------------------
     Çevrimdışı çalışma
     ------------------------------------------------------------------ */

  if ('serviceWorker' in navigator && /^https?:$/.test(window.location.protocol)) {
    // Sayfa tamamen yüklenince kaydedilir; Instagram geç yanıt verirse en çok 5 sn beklenir.
    let kaydedildi = false;
    const kaydet = () => {
      if (kaydedildi) return;
      kaydedildi = true;
      navigator.serviceWorker.register('sw.js').catch(() => {});
    };
    window.addEventListener('load', kaydet);
    window.setTimeout(kaydet, 5000);
  }
})();
