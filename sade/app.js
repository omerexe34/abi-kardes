(() => {
  'use strict';

  /* ------------------------------------------------------------------
     Kopyalama

     Kopyalanabilen her satır (.satir) şu nitelikleri taşır:
       data-kopyala  : panoya yazılacak metin
       data-bildirim : ekran okuyucuya okunacak onay
       data-kaynak   : kopyalama başarısız olursa seçilecek öğenin id'si
     Satırın tamamı dokunma alanıdır; içindeki düğme klavye ve ekran okuyucu içindir.

     Üç hesap (TL, Euro, Dolar) için üç IBAN satırı vardır (.satir--iban, data-para); aynı anda
     yalnızca seçili olanı görünür.
     ------------------------------------------------------------------ */

  const ONAY_SURESI = 4000;
  // Safari, dokunuşun "kullanıcı hareketi" sayılmasını yaklaşık 1 sn sürdürür; bekleme bunun altında kalmalı.
  const PANO_BEKLEME = 800;

  const duyuru = document.getElementById('duyuru');
  const satirlar = Array.from(document.querySelectorAll('.satir[data-kopyala]'));
  const ibanSatirlari = satirlar.filter((satir) => satir.classList.contains('satir--iban'));
  let onayZamanlayicisi = 0;

  // Yalnızca Euro ve Dolar hesabında görünen satırlar (SWIFT kodu).
  const dovizSatirlari = Array.from(document.querySelectorAll('.satir[data-doviz]'));
  const noktaAdi = (satir) => (satir.classList.contains('satir--iban') ? 'iban' : satir.dataset.ad);
  // Üç noktanın izlediği satırlar: ekrandaki IBAN, alıcı ve açıklama. SWIFT ek bilgidir, sayılmaz.
  const gorunenSatirlar = () =>
    satirlar.filter((satir) => !satir.hidden && document.querySelector(`[data-nokta="${noktaAdi(satir)}"]`));

  /* Kopyalanan bilgiler: hangi satırların kopyalandığı bu sekme açık kaldıkça hatırlanır. Banka
     uygulamasından geri dönen kişi nerede kaldığını görür (etiketteki onay işareti ve üç nokta). */
  const ILERLEME_ANAHTARI = 'abi-kardes-kopyalanan';
  const ilerlemeMetni = document.querySelector('[data-ilerleme-metni]');
  const kopyalananlar = new Set();
  // Sekme açık unutulursa eski işaretler bir sonraki bağışta yanıltmasın: yarım saat sonra silinir.
  const ILERLEME_OMRU = 30 * 60 * 1000;
  let sonKopyalama = 0;

  function ilerlemeyiOku() {
    try {
      const kayit = JSON.parse(window.sessionStorage.getItem(ILERLEME_ANAHTARI) || 'null');
      const yas = kayit ? Date.now() - Number(kayit.t) : -1;
      if (kayit && Array.isArray(kayit.k) && yas >= 0 && yas < ILERLEME_OMRU) {
        for (const ad of kayit.k) kopyalananlar.add(String(ad));
        sonKopyalama = Number(kayit.t);
      }
    } catch (hata) {
      /* Depo kapalı ya da bozuk: ilerleme yalnızca bu açılışta tutulur. */
    }
  }

  // Üç nokta her zaman görünen üç satırı izler; ilk nokta hangi hesap seçiliyse onun IBAN'ıdır.
  function ilerlemeyiGoster() {
    for (const satir of satirlar) {
      if (kopyalananlar.has(satir.dataset.ad)) satir.setAttribute('data-kopyalandi', '');
      else satir.removeAttribute('data-kopyalandi');
    }
    const gorunen = gorunenSatirlar();
    let sayi = 0;
    for (const satir of gorunen) {
      const tamam = kopyalananlar.has(satir.dataset.ad);
      if (tamam) sayi += 1;
      const nokta = document.querySelector(`[data-nokta="${noktaAdi(satir)}"]`);
      if (nokta) nokta.classList.toggle('dolu', tamam);
    }
    if (!ilerlemeMetni) return;
    if (sayi === 0) ilerlemeMetni.textContent = 'Henüz hiçbir bilgi kopyalanmadı.';
    else if (sayi === gorunen.length) ilerlemeMetni.textContent = 'Üç bilgi de kopyalandı.';
    else ilerlemeMetni.textContent = sayi === 1 ? 'Üç bilgiden biri kopyalandı.' : 'Üç bilgiden ikisi kopyalandı.';
  }

  function kopyalandiIsaretle(satir) {
    if (!satir.dataset.ad) return;
    kopyalananlar.add(satir.dataset.ad);
    sonKopyalama = Date.now();
    try {
      window.sessionStorage.setItem(ILERLEME_ANAHTARI, JSON.stringify({ t: sonKopyalama, k: Array.from(kopyalananlar) }));
    } catch (hata) {
      /* Depoya yazılamadı: ilerleme yine de ekranda görünür. */
    }
    ilerlemeyiGoster();
  }

  // Sekme arka planda açık kaldıysa (ya da tarayıcı sayfayı hafızadan geri getirdiyse) eski işaretler
  // sayfaya dönüldüğünde silinir.
  function eskiyseSil() {
    const yas = Date.now() - sonKopyalama;
    if (!kopyalananlar.size || (yas >= 0 && yas < ILERLEME_OMRU)) return;
    kopyalananlar.clear();
    try {
      window.sessionStorage.removeItem(ILERLEME_ANAHTARI);
    } catch (hata) {
      /* Depo kapalı. */
    }
    ilerlemeyiGoster();
  }

  ilerlemeyiOku();
  ilerlemeyiGoster();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') eskiyseSil();
  });
  window.addEventListener('pageshow', eskiyseSil);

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
      // Panoda artık bu satırın değeri var: paylaş düğmesindeki "Bilgiler kopyalandı" yazısı kalkar.
      if (paylasMetni && paylasMetni.dataset.ilk) {
        window.clearTimeout(paylasZamanlayicisi);
        paylasMetni.textContent = paylasMetni.dataset.ilk;
      }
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
  // (örneğin bütün kart seçildiyse) metnin içindeki IBAN'lar düzeltilir, gerisine dokunulmaz.
  // Görünen gruplar ve ekran okuyucu metni birlikte seçilince IBAN iki kez gelir; tek kopyası kalır.
  const ibanlar = ibanSatirlari.map((satir) => ({
    satir,
    kutu: satir.querySelector('.iban'),
    duz: satir.dataset.kopyala,
    gruplu: new RegExp(`(?:${satir.dataset.kopyala.match(/.{1,4}/g).join('\\s*')}\\s*)+`, 'g'),
  }));

  document.addEventListener('copy', (olay) => {
    const secim = window.getSelection && window.getSelection();
    if (!secim || secim.isCollapsed || !olay.clipboardData) return;

    // Gizli satırdaki (başka hesabın) IBAN'ı asla panoya yazılmaz.
    for (const { satir, kutu, duz } of ibanlar) {
      if (satir.hidden) continue;
      const icinde = (dugum) => Boolean(kutu && dugum) && kutu.contains(dugum);
      if (icinde(secim.anchorNode) && icinde(secim.focusNode)) {
        olay.clipboardData.setData('text/plain', duz);
        olay.preventDefault();
        return;
      }
    }

    if (typeof secim.containsNode !== 'function') return;
    const metin = secim.toString();
    let duzeltilmis = metin;
    for (const { satir, kutu, duz, gruplu } of ibanlar) {
      if (!satir.hidden && kutu && secim.containsNode(kutu, true)) duzeltilmis = duzeltilmis.replace(gruplu, `${duz}\n`);
    }
    if (duzeltilmis !== metin) {
      olay.clipboardData.setData('text/plain', duzeltilmis);
      olay.preventDefault();
    }
  });

  /* ------------------------------------------------------------------
     Hesap seçimi (TL, Euro, Dolar)

     Seçim bu sekme açık kaldıkça hatırlanır: banka uygulamasından dönen kişi aynı hesabı görür.
     ------------------------------------------------------------------ */

  const paraSecici = document.querySelector('[data-para-secici]');
  const PARA_ANAHTARI = 'abi-kardes-para';

  function hesabiGoster(para) {
    const secilen = ibanSatirlari.find((satir) => satir.dataset.para === para) || ibanSatirlari[0];
    if (!secilen) return;
    // Önceki hesabın onayı ya da hata durumu yeni IBAN'ın üstünde kalmasın.
    durumlariTemizle();
    // Gizlenecek IBAN'da kalan seçim kalkar: Ctrl+C ekranda olmayan hesabı kopyalamasın.
    const secim = window.getSelection && window.getSelection();
    if (secim && secim.rangeCount && ibanSatirlari.some((satir) => satir !== secilen && satir.contains(secim.anchorNode))) {
      secim.removeAllRanges();
    }
    for (const satir of ibanSatirlari) satir.hidden = satir !== secilen;
    for (const satir of dovizSatirlari) satir.hidden = secilen.dataset.para === 'try';
    if (paraSecici) {
      for (const secenek of paraSecici.querySelectorAll('input[name="para"]')) {
        secenek.checked = secenek.value === secilen.dataset.para;
      }
    }
    ilerlemeyiGoster();
  }

  if (paraSecici && ibanSatirlari.length > 1) {
    paraSecici.hidden = false;
    let kayitli = null;
    try {
      kayitli = window.sessionStorage.getItem(PARA_ANAHTARI);
    } catch (hata) {
      /* Depo kapalı: her açılışta TL seçili gelir. */
    }
    // Kayıt yoksa tarayıcının geri gelişte hatırladığı seçenek kullanılır; seçici ile görünen IBAN hep aynıdır.
    const isaretli = paraSecici.querySelector('input[name="para"]:checked');
    hesabiGoster(kayitli || (isaretli && isaretli.value) || 'try');

    paraSecici.addEventListener('change', (olay) => {
      const para = olay.target && olay.target.value;
      if (!para) return;
      hesabiGoster(para);
      try {
        window.sessionStorage.setItem(PARA_ANAHTARI, para);
      } catch (hata) {
        /* Depoya yazılamadı: seçim bu açılışta geçerli. */
      }
    });
  }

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
    ...ibanSatirlari.map((satir) => `${satir.dataset.etiket}: ${satir.dataset.kopyala}`),
    'Alıcı: ABİ KARDEŞ İYİLİK DERNEĞİ',
    'Açıklama: BAĞIŞ',
    'Banka: T.C. Ziraat Bankası',
    'Şube kodu: 2778',
    ...dovizSatirlari.map((satir) => `SWIFT (Euro ve Dolar için): ${satir.dataset.kopyala}`),
  ].join('\n');
  let paylasZamanlayicisi = 0;

  // Yerel deneme adresleri (localhost, 192.168...) başkasında açılmaz; paylaşılan metne eklenmez.
  function sayfaAdresi() {
    const { protocol, hostname, origin, pathname } = window.location;
    if (protocol !== 'https:' || hostname === 'localhost' || /^[\d.]+$/.test(hostname)) return '';
    return origin + pathname.replace(/index\.html$/, '');
  }

  function paylasYazisiniDegistir(metin) {
    if (!paylasMetni) return;
    if (!paylasMetni.dataset.ilk) paylasMetni.dataset.ilk = paylasMetni.textContent;
    window.clearTimeout(paylasZamanlayicisi);
    paylasMetni.textContent = metin;
    paylasZamanlayicisi = window.setTimeout(() => {
      paylasMetni.textContent = paylasMetni.dataset.ilk;
      if (duyuru && /Bağış bilgilerinin|Paylaşılamadı/.test(duyuru.textContent)) duyuru.textContent = '';
    }, ONAY_SURESI);
  }

  if (paylasDugmesi) {
    paylasDugmesi.addEventListener('click', async () => {
      const adres = sayfaAdresi();
      // Adres metnin içine yazılır: bazı uygulamalar ayrı verilen bağlantıyı alıp metni (IBAN'ı) atar.
      const metin = adres ? `${PAYLASIM}\n\n${adres}` : PAYLASIM;
      if (navigator.share) {
        try {
          await navigator.share({ title: PAYLASIM_BASLIGI, text: metin });
          return;
        } catch (hata) {
          // Pencere kapatıldıysa ya da zaten açıksa (çift dokunuş) hiçbir şey yapma.
          if (hata && (hata.name === 'AbortError' || hata.name === 'InvalidStateError')) return;
          /* Paylaşım penceresi açılamadı: bilgileri kopyalamaya geç. */
        }
      }
      const oldu = await kopyala(metin);
      // Panoda artık tüm metin var: satırlardaki "IBAN kopyalandı" onayı yanıltmasın.
      if (oldu) durumlariTemizle();
      paylasYazisiniDegistir(oldu ? 'Bilgiler kopyalandı' : 'Paylaşılamadı');
      duyur(oldu ? 'Bağış bilgilerinin tamamı kopyalandı.' : 'Paylaşılamadı. Bilgileri tek tek kopyalayabilirsiniz.');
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
      try {
        await istek.prompt();
        await istek.userChoice;
      } catch (hata) {
        /* Pencere açılamadı; düğme bir sonraki izinde yeniden görünür. */
      }
      // Pencere kapandıktan sonra gizlenir: çift dokunuş alttaki bağlantıya denk gelmez.
      const odaktaydi = document.activeElement === yukleDugmesi;
      yukleDugmesi.hidden = true;
      if (odaktaydi && sekmeler[0]) sekmeler[0].focus({ preventScroll: true });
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

  // Bir sekmeye dokunulduğunda o sekme, başlattığı kaydırma bitene kadar etkin kalır; kaydırma
  // sırasında aradaki bölümler yanıp sönmez, sayfa sonu kuralı da dokunulan sekmeyi ezmez.
  let sabitSekme = null;
  let sabitZamanlayici = 0;
  function sabitiBirak() {
    sabitSekme = null;
    window.clearTimeout(sabitZamanlayici);
  }
  function sabitiErtele() {
    window.clearTimeout(sabitZamanlayici);
    sabitZamanlayici = window.setTimeout(sabitiBirak, 200);
  }
  for (const tur of ['wheel', 'touchmove', 'keydown']) window.addEventListener(tur, sabitiBirak, { passive: true });

  // Ekranın üstten %40'ındaki çizgiyi geçmiş son bölüm etkindir; sayfanın sonunda son bölüm etkindir.
  function etkinBolumuBul() {
    if (!bolumler.length) return;
    if (sabitSekme) {
      sabitiErtele();
      return;
    }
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

  // Sayfa "#videolar" gibi bir ekle açıldıysa: videolar sonradan geldiği için tarayıcının ilk atlayışı
  // yanlış yere düşer. Liste kurulunca, kullanıcı kendisi kaydırmadıysa, bölüme yeniden gidilir.
  let elleKaydirildi = false;
  for (const tur of ['wheel', 'touchmove', 'keydown', 'pointerdown']) {
    window.addEventListener(tur, () => { elleKaydirildi = true; }, { passive: true, once: true });
  }
  // Yalnızca yeni açılışta: yenilemede ya da geri gelişte tarayıcının hatırladığı yer korunur.
  const gezinme = window.performance && performance.getEntriesByType ? performance.getEntriesByType('navigation')[0] : null;
  const tazeAcilis = !gezinme || gezinme.type === 'navigate';
  const ilkHedef = tazeAcilis && /^#[a-z]+$/.test(window.location.hash) ? document.getElementById(window.location.hash.slice(1)) : null;
  function ilkHedefeGit() {
    if (!ilkHedef || !ilkHedef.dataset.bolum || elleKaydirildi) return;
    ilkHedef.scrollIntoView({ behavior: 'auto', block: 'start' });
    etkinSekmeyiAyarla(ilkHedef.dataset.bolum);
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
        sabitSekme = sekme.dataset.menu;
        elleKaydirildi = true;
        etkinSekmeyiAyarla(sabitSekme);
        sabitiErtele();
        // İlk sekme her zaman sayfanın en başına (logoya) götürür.
        const enBasa = hedef === bolumler[0];
        const yumusak = !(hareketAzalt && hareketAzalt.matches);
        // Klavye ve ekran okuyucu kullanıcıları için odak da bölüme geçer. Kaydırmadan önce: eski
        // Safari odaklanınca kendisi kaydırır, son sözü aşağıdaki kaydırma söylemeli.
        hedef.focus({ preventScroll: true });
        if (enBasa) window.scrollTo({ top: 0, behavior: yumusak ? 'smooth' : 'auto' });
        else hedef.scrollIntoView({ behavior: yumusak ? 'smooth' : 'auto', block: 'start' });
        // Adrese bölüm eki yazılmaz: sayfa yenilenince videolar gelmeden yanlış yere atlamasın,
        // geri tuşu da sekmeler arasında dolaşmasın.
        try {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        } catch (hata) {
          /* Adres çubuğu güncellenemedi; gezinme yine de çalışır. */
        }
      });
    }
  }

  // Üst çubuktaki marka bağlantısı ilk sekmeyle aynı davranır (en başa döner, geçmişe kayıt eklemez).
  const marka = document.querySelector('.menu__marka');
  if (marka && sekmeler.length) {
    marka.addEventListener('click', (olay) => {
      olay.preventDefault();
      sekmeler[0].click();
    });
  }

  /* ------------------------------------------------------------------
     Hakkımızda kartları: yana kaydırırken alttaki noktalar hangi kartta olunduğunu gösterir.
     ------------------------------------------------------------------ */

  const degerler = document.querySelector('[data-degerler]');
  const degerNoktalari = Array.from(document.querySelectorAll('[data-deger-noktalari] i'));

  // Liste yalnızca yana kaydığında klavye durağıdır; kartlar yan yana ya da alt altaysa değildir.
  if (degerler) {
    const odakAyarla = () => {
      if (degerler.scrollWidth > degerler.clientWidth + 1) degerler.tabIndex = 0;
      else degerler.removeAttribute('tabindex');
    };
    odakAyarla();
    if ('ResizeObserver' in window) new ResizeObserver(odakAyarla).observe(degerler);
    else window.addEventListener('resize', odakAyarla);
    window.addEventListener('load', odakAyarla, { once: true });
  }

  if (degerler && degerNoktalari.length) {
    let noktaBekliyor = false;
    const noktalariGuncelle = () => {
      noktaBekliyor = false;
      const kartlar = Array.from(degerler.children);
      const sol = degerler.getBoundingClientRect().left + (parseFloat(window.getComputedStyle(degerler).paddingLeft) || 0);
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

  if (alanListesi && alanDugmesi && !(window.matchMedia && window.matchMedia('(min-width: 1208px)').matches)) {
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
        // Küçük kart, oynatıcı betiği gerçekten geldiğinde büyür; ağ her değiştiğinde sayfa zıplamaz.
        delete oge.dataset.engelli;
        if (window.instgrm && window.instgrm.Embeds) window.instgrm.Embeds.process();
      })
      .catch(() => {
        // Instagram'ın betiği hiç gelmedi (engellenmiş): oynatıcı gelmeyecek, kart küçülür.
        if (oge.dataset.durum === 'yukleniyor') {
          oge.dataset.durum = 'acilamadi';
          oge.dataset.engelli = '';
        }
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
    const adim = window.matchMedia && window.matchMedia('(min-width: 1208px)').matches ? 4 : 3;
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
    ilkHedefeGit();

    if (dahaFazla) {
      dahaFazla.addEventListener('click', () => {
        const yeni = goster(adim);
        if (yeni[0]) gecicOdakla(yeni[0]);
      });
    }

    window.addEventListener('online', () => {
      // Bağlantı koptuğu sırada yüklenmekte olan video da yeniden denenir.
      for (const satir of liste.querySelectorAll('.video[data-durum="cevrimdisi"], .video[data-durum="acilamadi"], .video[data-durum="yukleniyor"]')) {
        if (satir.dataset.durum === 'yukleniyor' && oynaticiGeldiMi(satir)) continue;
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
