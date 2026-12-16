# Balans Pro — Operatör Akışı

**Polat Makina balans prosedürü** (T. Wanke, 03.2024), **ISO 21940** ve Schenck
CAB920 ekranları esas alınarak hazırlanmış, tarayıcıda çalışan iki düzlemli dinamik
balans aracı. Türkçe arayüz; kurulum, sunucu ve internet bağlantısı gerektirmez.
Arayüz **RAL 5004 (siyah mavi) + RAL 1003 (sinyal sarısı)** renkleriyle tasarlanmıştır.

**Yayın:** https://mehmetbilir1515-pixel.github.io/balans-pro/  
**Depo:** https://github.com/mehmetbilir1515-pixel/balans-pro

> **İki düzeltme ağırlığı:** Dinamik balansta her zaman **iki ağırlık** takılır —
> biri **A yatağı** düzlemine, biri **B yatağı** düzlemine. Uygulama ağırlıkları
> **gram (g)**, açıları **derece (°)** olarak verir. Bu iki kart, CAB920 ekranındaki
> **Correction Plane 1 / 2** ile aynıdır.

## Açma

- `Baslat.bat` dosyasına çift tıklayın **veya**
- `index.html` dosyasını Chrome / Edge / Firefox ile açın.

Her şey yerel dosyalardan yüklenir (`css/op.css`, `js/core.js`, `js/op.js`).
Çevrimdışı çalışır.

### Telefona kurma (PWA)

Uygulama bir **PWA**’dır. GitHub Pages gibi bir adresten açıldığında:

- **Android / Chrome:** Menü → *Uygulamayı yükle* / *Ana ekrana ekle*.
- **iPhone / Safari:** Paylaş → *Ana Ekrana Ekle*.

Kurulduktan sonra tam ekran açılır ve internet olmadan çalışır (uygulama kabuğu
service worker ile önbelleğe alınır). `file://` ile açılışta service worker devre
dışıdır; bu durumda da dosyalar yerel olduğu için uygulama çalışır.

## Nasıl kullanılır

Ekranda her seferinde **tek bir iş** vardır. Büyük karttaki adımları izleyin,
değerleri girin ve **Devam** düğmesine basın. Sağdaki panel A/B hedeflerini ve o ana
kadar takılan ağırlıkları gösterir. Başlangıç ekranındaki **tambur örneği** ve
**helezon örneği** bağlantıları akışı hazır verilerle gösterir.

### Tambur (rijit gövde) — 10 adım

| Adım | Yapılan iş |
|------|------------|
| 1 | Parça tipi: **Tambur** |
| 2 | **Hazırlık:** tool milleri, montaj/TRC seviyesi, cıvatalar, CAB ayarı, ölçüm ayarı, emniyet |
| 3 | **Parça bilgileri:** kütle, **işletme devri** (tolerans), **900 1/dk balans devri**, G kalitesi (varsayılan **G2.5**), isteğe bağlı çizim toleransı, tek/iki düzlem |
| 4 | **Geometri:** yataklar arası `L`, A–CG ve B–CG, **A yarıçapı r1**, **B yarıçapı r2**. Tolerans bu geometriye göre A/B’ye paylaştırılır |
| 5 | **Boş ölçüm:** ağırlık yokken genlik ve faz (A; iki düzlemde A + B) |
| 6 | **A denemesi:** A yatağına deneme ağırlığını (g) takın, ölçün |
| 7 | **B denemesi:** A deneme ağırlığını sökün, B yatağında tekrarlayın |
| 8 | **Düzeltme:** iki büyük kart — **Düzeltme düzlemi 1 (A)** ve **2 (B)**; gram, açı, yarıçap ve varsa delik numarası |
| 9 | **Doğrulama:** yeni ölçümü girin; kalan dengesizlik toleransın altındaysa biter |
| 10 | **Sonuç:** takma sırası, kalan dengesizlik, **Yazdır / PDF** |

Toleransın üzerinde kalırsa uygulama **ek ağırlık** önerir; ekleyip yeniden ölçün.
Bu döngü, istenen değere ulaşılana kadar kademe kademe devam eder.

### Helezon (esnek gövde) — 16 adım

Önce tamburdaki rijit akış (A + B düzleminde düşük hız, **900 1/dk**) tamamlanır.
Prosedür gereği düzeltme ağırlıkları **makine dışında kaynaklanır**; kaynak sonrası
**10 dk ~100 1/dk sıcaklık dengelemesi** yapılır. Ardından:

| Adım | Yapılan iş |
|------|------------|
| 10 | **Yüksek hız hazırlığı:** `n_cr1`, esnek balans devri 1, modal ağırlık yarıçapı; run-up kuralı, Bode–Nyquist kontrolü |
| 11 | **1. yüksek hız ölçümü (A1):** modal set takmadan, esnek balans devri 1’de |
| 12 | **3 ağırlık seti:** merkez `+U`, uçlar `−U/2` @ 180°. Merkez ağırlık, başlangıç statik dengesizliğinin **1/3–1/2’si** kadar önerilir. Kaynak + 900 1/dk uç ince ayarı + 10–15 dk sıcaklık koşusu, sonra **A2** ölçümü |
| 13 | **Modal düzeltme:** merkez ağırlık ve iki uç ağırlık; kaynak makine dışında; 900 1/dk uç ince ayarı |
| 14 | **Hız 1 kontrolü:** kalan modal dengesizlik modal toleransın altında mı? Altındaysa hız bir kademe daha artırılır |
| 15 | **3. ölçüm / hız 2:** A3 ölçümü. Gerekirse 2. etki katsayısı için yeni 3 ağırlık seti (A4), 2. modal düzeltme ve A5 doğrulaması; sonra final run-up devri ve genliği kaydedilir |
| 16 | **Sonuç ve protokol** |

3 ağırlık seti yalnızca 1. eğilme modunu uyarır; statik ve moment bileşenleri
birbirini götürür. Böylece düşük hızda yapılan rijit balans bozulmaz.

## Tolerans ve geometri

Schenck *Calculation* ekranındaki gibi:

- **İşletme devri** (service speed, örn. 3650 1/dk) tolerans hesabında kullanılır.
- **Düşük hız balans devri** (örn. 900 1/dk) ölçümlerde kullanılır; bu iki alan ayrıdır.
- **Toplam izin verilen:** `U_per = e_per · m`, `e_per = 9549,2958 · G / n_service`.
- **A/B paylaşımı (geometri ile):**

  ```
  U_A = U_per · (B–CG) / L
  U_B = U_per · (A–CG) / L
  ```

- **Gram karşılığı:** `m_A = U_A / r1`, `m_B = U_B / r2`. Her düzlem kendi yarıçapını
  kullanır; tek bir ortak çap yoktur.
- Çizimde izin verilen değer varsa G sınıfı yerine o kullanılır; aynı geometri
  oranıyla A/B’ye paylaştırılır.
- **Modal tolerans** (helezon): varsayılan olarak toplam izin verilenin %50’sidir
  (kılavuz değer).

Örnek (Schenck ekranı): 380 kg, G2.5, 3650 1/dk → toplam ≈ **2485 g·mm**;
`L = 2070`, A–CG = 1100, B–CG = 970 → **A ≈ 1165 g·mm**, **B ≈ 1321 g·mm**.
`r1 = 117 mm` → A ≈ 10,0 g; `r2 = 228 mm` → B ≈ 5,8 g.

## Prosedürdeki kritik kurallar

- Tool milleri **boşluksuz (press fit)**, tam dik ve rotorun yan yüzeylerine tam oturmalı.
- Vals taşıyıcıları çalışma konumuna yakın; merkez TRC skalasından; seviye **< 0,2 mm/m**.
- CAB: `a` ve `c` düzlemleri yatak içinden **~%22**; yarıçap düzeltme ağırlıklarının CG’sine;
  tolerans çizimden veya **G2.5**; düşük hız **900 1/dk**.
- Ölçüm: **Run-up + Vibration**, Standard, **Manual readout retention**, bekleme **3 s**.
- **Makine üzerinde kaynak yapılmaz**; rotor sökülür, kaynak dışarıda yapılır.
- Kaynak sonrası sıcak kontrol, **10 dk ~100 1/dk** sıcaklık dengelemesi, tekrar balans devri.
- Yüksek hızda hız, şu koşullardan **ilki** olunca kesilir: rotor sıçraması, makinenin izin
  verilen kuvveti, işletme devri. Sıçrama/kuvvet limitinde hız ~100 1/dk düşürülür.

## Çıktıların anlamı

- **Düzlem:** ağırlığın takılacağı düzlem. Dinamik balansta **A ve B** olmak üzere iki ağırlık.
- **Ağırlık (g):** belirtilen yarıçapta takılacak kütle.
- **Açı (°):** 0° referansından, dönüş yönünde okunur.
- **Yarıçap (r mm):** ağırlığın takıldığı yarıçap; A için `r1`, B için `r2`.
- **Delik:** delik sayısı girilmişse ağırlığın bölüneceği iki delik ve gramajları.
  İki deliğin gramları, aynı açıya denk gelen **vektör bileşenleridir**; doğrudan
  toplanmaz.
- **Uç konumu (±mm):** modal sette uç ağırlıkların merkezden uzaklığı.
- **Sıra:** sonuç tablosundaki numaralar takma sırasıdır; aynı düzlemde birden
  fazla satır varsa ağırlıklar toplanır.

## Kullanılan yöntemler

- **Tolerans (ISO 21940-11):** `e_per = 9549,2958 · G / n` [g·mm/kg ≡ µm],
  `U_per = e_per · m` [g·mm]. Geometri ile `U_A`, `U_B`; yarıçapla gram.
- **Tek düzlem:** `α = (V₁ − V₀) / U_deneme`, düzeltme `U_c = −V₀ / α`.
- **İki düzlem:** `α = [V_A−V₀  V_B−V₀] · diag(1/U_A, 1/U_B)`,
  düzeltme `U_c = −α⁻¹ · V₀`.
- **Esnek rotor:** 3 ağırlık seti ile `α = (A2 − A1) / U_set` ölçülür,
  modal düzeltme `U_c = −A1 / α`; merkez ve uç kütlelere çevrilir.
- **Deliklere bölme:** kütle vektörü en yakın iki deliğe sinüs/kosinüs kuralıyla
  paylaştırılır, sonuç 0,1 g hassasiyetle yuvarlanır.

## Faz yönü ve birimler

- **Faz yönü** (Parça bilgileri → *Cihaz ayarları*): cihazın gösterdiği faz açısı
  kütle açısıyla aynı yönde mi artıyor, ters yönde mi? Yanlış seçim açıyı 180° − θ’ya
  çevirir.
- **Ölçüm birimi:** µm / mm/s / g·mm yalnızca etiketi değiştirir; hesap vektör
  büyüklükleriyle yapıldığı için sonuç birimden bağımsızdır.
- Ağırlıklar her yerde **gram** olarak girilir ve gösterilir.

## Kaydetme, yazdırma ve çevrimdışı

- Girişler her adımda tarayıcının `localStorage` alanına **otomatik** kaydedilir.
  Sayfayı kapatıp açtığınızda kaldığınız adım geri gelir.
- **Yeni parça** düğmesi kaydı siler ve başlangıca döner.
- **Yazdır / PDF** tek sayfalık protokol oluşturur: parça bilgileri, geometri,
  A/B toleransları, hazırlık, takma sırası, kalan dengesizlik, yüksek hız ve final
  run-up değerleri. Yazdırma penceresinde “PDF olarak kaydet” seçilebilir.
- Service worker yalnızca `http(s)` üzerinden çalışır. `file://` ile açılışta
  `localStorage` bazı tarayıcılarda kısıtlı olabilir; bu durumda sayfayı kapatmadan
  çalışın veya **Yazdır / PDF** ile kaydı çıkarın.

## Yayınlama (GitHub Pages)

Depo kökünde `index.html`, `manifest.webmanifest`, `sw.js`, `css/`, `js/` ve
`icons/` bulunur. GitHub Pages’te **Settings → Pages → Deploy from a branch →
`main` / root** seçildiğinde uygulama şu adreste yayınlanır:

```
https://<kullanici>.github.io/<depo>/
```

`start_url` ve service worker kapsamı göreli (`./`) olduğu için alt dizinde de çalışır.

## Kaynaklar

- Polat Makina, *Draft of procedure to balance a conveyor scroll including high speed
  behavior*, T. Wanke, 11.03.2024 (iç kullanım).
- SCHENCK Academy, *Balancing Conveyor Rotors*, Seminer 209: WM 20901–20906.
- ISO 21940-11 (rijit rotorlar), ISO 21940-12 (esnek rotorlar).

## Sınırlar

- Hesap modeli doğrusal etki katsayısı yöntemine dayanır; ölçüm gürültüsü, sıcaklık
  ve bağlantı (sarkma) etkileri ayrıca değerlendirilmelidir.
- Rezonansa çok yakın devirde ölçüm yapılmamalıdır; `n_bal` kritik devrin %60–85’i
  aralığında seçilmelidir.
- Hız 2 ve 2. etki katsayısı hesabı uygulamada adım adım yürütülür; yine de yeni deneme
  setinin ölçümü operatörün kararına ve makine sınırlarına bağlıdır. İyileşme yetersizse
  prosedür bir üst devirde yinelenmelidir.
- Sonuçlar mühendislik kararını destekler; **uygulama sorumluluğu kullanıcıdadır**.
  Yüksek devirde koruyucu muhafaza, devir limitleri ve ağırlık bağlantı güvenliği
  kontrol edilmelidir.
