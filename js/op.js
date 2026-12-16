/* ============================================================
   BALANS PRO — operatör akışı
   Polat Makina balans prosedürü (T. Wanke, 03.2024) esas alınır:
   hazırlık → düşük hız rijit balans → kaynak + sıcaklık koşusu
   → (helezon) yüksek hız 1. mod: A1 → 3 ağırlık seti → A2
   → modal düzeltme → doğrulama → final run-up
   ============================================================ */
(function () {
  'use strict';

  var C = BAL.C;
  var fmt = BAL.fmt, smart = BAL.fmtSmart, angFmt = BAL.angFmt;
  var LS = 'balanspro.op.v2';
  var stage = document.getElementById('stage');
  var side = document.getElementById('side');

  var PREP = [
    { k: 'shafts', t: 'Tool milleri takıldı', d: 'Boşluksuz (press fit), tam diklik. Miller rotorun yan yüzeylerine tam oturuyor.' },
    { k: 'mount', t: 'Rotor makineye alındı', d: 'Vals taşıyıcıları çalışma konumuna yakın; merkez TRC skalasından ayarlandı; seviye < 0,2 mm/m.' },
    { k: 'drive', t: 'Tahrik ve cıvatalar', d: 'Tahrik mili bağlı, TÜM cıvatalar tam sıkılı.' },
    { k: 'cab', t: 'CAB geometri ayarı', d: 'a/c düzlemleri yatak içinden ~%22; yarıçap düzeltme ağırlıklarının CG’sine; tolerans çizimden veya G2.5; hız 900 1/dk.' },
    { k: 'meas', t: 'Ölçüm ayarı', d: 'Run-up + Vibration; Standard; Manual readout retention; bekleme 3 s.' },
    { k: 'safe', t: 'Emniyet', d: 'Muhafaza kapalı. Kaynak makine ÜZERİNDE yapılmayacak; rotor önce sökülecek.' }
  ];

  /* ---------------- durum ---------------- */
  function fresh() {
    return {
      step: 0,
      part: null,          // 'tambur' | 'helezon'
      planes: 2,
      unit: 'µm',
      phase: 1,
      prep: { shafts: false, mount: false, drive: false, cab: false, meas: false, safe: false },
      rotor: {
        mass: '', service: '', speed: '', grade: '2.5',
        rA: '', rB: '', rModal: '',
        L: '', cgA: '',
        a: '', b: '', c: '',
        holes: '', off: '0', uallow: '', dia: ''
      },
      trial: { mA: '', aA: '0', mB: '', aB: '0' },
      runs: {
        v0: [{ a: '', p: '' }, { a: '', p: '' }],
        vA: [{ a: '', p: '' }, { a: '', p: '' }],
        vB: [{ a: '', p: '' }, { a: '', p: '' }],
        verify: [{ a: '', p: '' }, { a: '', p: '' }]
      },
      tempDone: false,
      hs: {
        ncr: '', nbal: '', mc: '', span: '1200',
        v0: { a: '', p: '' }, v1: { a: '', p: '' }, ver: { a: '', p: '' },
        s2: {
          n: '', base: { a: '', p: '' }, checked: false, baseOk: false, basePct: NaN, baseRem: null,
          trialM: '', trial: { a: '', p: '' }, alpha: null, corr: null,
          applied: false, ver: { a: '', p: '' }, check: null
        },
        fin: { n: '', a: '' }
      },
      rigid: null,
      high: null,
      ledger: [],
      err: '',
      date: ''
    };
  }

  var S = fresh();

  /* ---------------- yardımcı ---------------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function num(x) {
    if (typeof x === 'number') return x;
    var v = parseFloat(String(x == null ? '' : x).replace(',', '.'));
    return isFinite(v) ? v : 0;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function getPath(p) {
    return p.split('.').reduce(function (o, k) { return o == null ? o : o[k]; }, S);
  }
  function setPath(p, v) {
    var keys = p.split('.'), o = S;
    for (var i = 0; i < keys.length - 1; i++) o = o[keys[i]];
    o[keys[keys.length - 1]] = v;
  }
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function dateTR() {
    if (!S.date) return new Date().toLocaleDateString('tr-TR');
    var p = S.date.split('-');
    return p.length === 3 ? p[2] + '.' + p[1] + '.' + p[0] : S.date;
  }

  function radiusA() {
    var r = num(S.rotor.rA);
    if (r > 0) return r;
    var d = num(S.rotor.dia);
    return d > 0 ? d / 2 : NaN;
  }
  function radiusB() {
    var r = num(S.rotor.rB);
    if (r > 0) return r;
    return radiusA();
  }
  function radiusModal() {
    var r = num(S.rotor.rModal);
    if (r > 0) return r;
    var a = radiusA(), b = radiusB();
    return Math.max(a > 0 ? a : 0, b > 0 ? b : 0) || NaN;
  }
  function radius() { return radiusModal(); }
  function planeRadius(plane) { return plane === 'B' ? radiusB() : radiusA(); }
  function planeDia(plane) { return planeRadius(plane) * 2; }
  function entryDia(e) {
    var d = num(e && e.dia);
    if (d > 0) return d;
    if (e && e.modal) return radiusModal() * 2;
    return planeDia(e && e.plane === 'B' ? 'B' : 'A');
  }
  function entryHole(e) { return (e && e.hole) || holeHint(e.mass != null ? e.mass : (e.center && e.center.m), e.angle != null ? e.angle : (e.center && e.center.ang)); }

  function geom() {
    var L = num(S.rotor.L), cgA = num(S.rotor.cgA);
    var cgB = L > 0 && cgA > 0 ? L - cgA : NaN;
    return { L: L, cgA: cgA, cgB: cgB };
  }

  function tol() {
    var g = geom();
    var service = num(S.rotor.service) || num(S.rotor.speed);
    var t = BAL.tolerance({
      mass: num(S.rotor.mass), speed: service, grade: parseFloat(S.rotor.grade),
      a: g.cgA > 0 ? g.cgA : 0, b: g.cgB > 0 ? g.cgB : 0,
      share: 50, modes: S.part === 'helezon' ? 1 : 0
    });
    var ua = num(S.rotor.uallow);
    if (ua > 0) {
      t.Uper = ua;
      if (g.L > 0 && g.cgA > 0 && g.cgB > 0) {
        t.UperA = ua * g.cgB / g.L;
        t.UperB = ua * g.cgA / g.L;
      } else {
        t.UperA = S.planes === 2 ? ua / 2 : ua;
        t.UperB = t.UperA;
      }
      t.modal = ua * 0.5;
    }
    t.service = service;
    return t;
  }
  function tolPlane(plane) {
    var t = tol();
    if (!isFinite(t.Uper)) return NaN;
    if (S.planes === 1) return t.Uper;
    return plane === 'B' ? t.UperB : t.UperA;
  }
  function allowedMass(plane) {
    var u = tolPlane(plane), r = planeRadius(plane === 'B' ? 'B' : 'A');
    return (isFinite(u) && r > 0) ? u / r : NaN;
  }

  function meas(o) { return C.of(num(o.a), S.phase * num(o.p)); }
  function trialU(plane) {
    var r = planeRadius(plane);
    var m = plane === 'B' ? num(S.trial.mB) : num(S.trial.mA);
    var a = plane === 'B' ? num(S.trial.aB) : num(S.trial.aA);
    return C.of(m * r, a);
  }

  function holeHint(mass, angle) {
    var n = Math.round(num(S.rotor.holes));
    var off = num(S.rotor.off) || 0;
    if (!(n >= 2) || !(mass > 0)) return '';
    try {
      var h = BAL.splitHoles({ mass: mass, angle: angle, n: n, offset: off, resolution: 0.1 });
      var step = 360 / n;
      var rel = function (a) { return ((a - off) % 360 + 360) % 360; };
      var i1 = Math.round(rel(h.th1) / step) + 1;
      var i2 = Math.round(rel(h.th2) / step) + 1;
      if (Math.abs(h.m2r) < 0.05) return 'delik ' + i1 + ' · ' + fmt(h.m1r, 1) + ' g (' + angFmt(h.th1) + ')';
      return 'delik ' + i1 + ' → ' + fmt(h.m1r, 1) + ' g (' + angFmt(h.th1) + ') · delik ' +
        i2 + ' → ' + fmt(h.m2r, 1) + ' g (' + angFmt(h.th2) + ')';
    } catch (e) { return ''; }
  }

  /* ---------------- adımlar ---------------- */
  function steps() {
    if (!S.part) return ['type'];
    var s = ['type', 'prep', 'rotor', 'geometry', 'v0', 'trialA'];
    if (S.planes === 2) s.push('trialB');
    s.push('correct', 'verify');
    if (S.part === 'helezon') s.push('hsSetup', 'hsA1', 'hsTrial', 'hsCorrect', 'hsVerify', 'hsStage2');
    s.push('result');
    return s;
  }
  function curKey() { return steps()[S.step]; }

  /* ---------------- kalıcılık ---------------- */
  function save() {
    try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) { /* yok say */ }
  }
  function load() {
    try {
      var raw = localStorage.getItem(LS);
      if (!raw) return false;
      var d = JSON.parse(raw);
      if (!d || typeof d !== 'object') return false;
      S = Object.assign(fresh(), d);
      S.prep = Object.assign(fresh().prep, d.prep || {});
      S.rotor = Object.assign(fresh().rotor, d.rotor || {});
      if (!(num(S.rotor.service) > 0)) S.rotor.service = S.rotor.speed || '';
      if (!(num(S.rotor.rA) > 0) && num(S.rotor.dia) > 0) S.rotor.rA = fmt(num(S.rotor.dia) / 2, 1);
      if (!(num(S.rotor.rB) > 0)) S.rotor.rB = S.rotor.rA || '';
      if (!(num(S.rotor.rModal) > 0) && num(S.rotor.dia) > 0) S.rotor.rModal = fmt(num(S.rotor.dia) / 2, 1);
      S.trial = Object.assign(fresh().trial, d.trial || {});
      S.runs = Object.assign(fresh().runs, d.runs || {});
      S.hs = Object.assign(fresh().hs, d.hs || {});
      S.hs.s2 = Object.assign(fresh().hs.s2, (d.hs && d.hs.s2) || {});
      S.hs.fin = Object.assign(fresh().hs.fin, (d.hs && d.hs.fin) || {});
      S.ledger = Array.isArray(d.ledger) ? d.ledger : [];
      S.planes = S.planes === 1 ? 1 : 2;
      S.phase = Number(S.phase) === -1 ? -1 : 1;
      S.tempDone = !!S.tempDone;
      function pair(p) {
        return { a: p && p.a != null ? String(p.a) : '', p: p && p.p != null ? String(p.p) : '' };
      }
      ['v0', 'vA', 'vB', 'verify'].forEach(function (k) {
        var arr = Array.isArray(S.runs[k]) ? S.runs[k] : [];
        S.runs[k] = [pair(arr[0]), pair(arr[1])];
      });
      S.hs.v0 = pair(S.hs.v0);
      S.hs.v1 = pair(S.hs.v1);
      S.hs.ver = pair(S.hs.ver);
      S.hs.s2.base = pair(S.hs.s2.base);
      S.hs.s2.trial = pair(S.hs.s2.trial);
      S.hs.s2.ver = pair(S.hs.s2.ver);
      if (!S.hs.mc && d.hs && d.hs.U && radius() > 0) {
        S.hs.mc = fmt(num(d.hs.U) / radius(), 1);
      }
      S.hs.mc = S.hs.mc == null ? '' : String(S.hs.mc);
      delete S.hs.U;
      if (!Array.isArray(steps()) || S.step >= steps().length) S.step = 0;
      return true;
    } catch (e) { console.error('load failed', e); return false; }
  }

  /* ============================================================
     görünümler
     ============================================================ */
  function field(name, label, value, unit, opts) {
    opts = opts || {};
    return '<label class="f">' +
      '<span>' + label + '</span>' +
      '<div class="in"><input name="' + name + '" type="text" inputmode="decimal" autocomplete="off" ' +
      'value="' + esc(value) + '"' + (opts.ph ? ' placeholder="' + esc(opts.ph) + '"' : '') + '>' +
      (unit ? '<i>' + unit + '</i>' : '') + '</div>' +
      (opts.hint ? '<small>' + opts.hint + '</small>' : '') +
      '</label>';
  }

  function navBtns(label, disabled) {
    return '<div class="actions">' +
      (S.step > 0 ? '<button type="button" class="btn ghost" data-act="back">Geri</button>' : '') +
      '<button type="button" class="btn primary" data-act="next"' + (disabled ? ' disabled' : '') + '>' +
      (label || 'Devam') + '</button></div>';
  }

  function planeInputs(base, count) {
    var h = '<div class="meas">';
    for (var i = 0; i < count; i++) {
      var v = getPath(base + '.' + i) || { a: '', p: '' };
      h += '<div class="meas-row">' +
        '<div class="plane-badge">' + 'AB'[i] + '</div>' +
        field(base + '.' + i + '.a', 'Genlik (' + S.unit + ')', v.a, '', { ph: '0,0' }) +
        field(base + '.' + i + '.p', 'Faz (°)', v.p, '', { ph: '0' }) +
        '</div>';
    }
    return h + '</div>';
  }

  function dialHtml(angle, color) {
    return '<canvas class="dial" data-angle="' + angle + '" data-color="' + (color || '#F9A800') + '"></canvas>';
  }

  function corrCard(plane, mass, angle, extra, radius) {
    var r = radius > 0 ? radius : planeRadius(plane);
    var dia = r * 2;
    return '<div class="corr">' +
      '<div>' +
      '<div class="pl">' + plane + '</div>' +
      '<div class="big">' + fmt(mass, 1) + ' <small>g</small></div>' +
      '<div class="ang">' + angFmt(angle) + '</div>' +
      '<div class="sub">r = ' + fmt(r, 0) + ' mm (Ø' + fmt(dia, 0) + ')' + (extra ? ' · ' + extra : '') + '</div>' +
      '</div>' + dialHtml(angle) + '</div>';
  }

  function corrGrid(items) {
    return '<div class="corr-grid' + (items.length === 1 ? ' one' : '') + '">' + items.join('') + '</div>';
  }

  function updatePrepCount() {
    var n = PREP.filter(function (p) { return S.prep[p.k]; }).length;
    var el = document.getElementById('prepCount');
    if (el) el.textContent = n + ' / ' + PREP.length + ' tamam';
  }

  /* ---------------- 1) parça tipi ---------------- */
  function viewType() {
    return '<p class="eyebrow">Başlangıç</p>' +
      '<h2>Hangi parçayı dengeliyoruz?</h2>' +
      '<p class="lede">Parçayı seçin. Sonrasında her adımda tek bir iş yapacaksınız: bir değer girin, bir ağırlık takın, ölçün.</p>' +
      '<div class="choices">' +
      '<button type="button" class="choice" data-act="part" data-part="tambur">' +
      '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">' +
      '<rect x="12" y="16" width="40" height="32" rx="6"/><ellipse cx="12" cy="32" rx="5" ry="16"/><ellipse cx="52" cy="32" rx="5" ry="16"/>' +
      '<path d="M32 16v32" stroke-dasharray="3 4" opacity=".55"/></svg>' +
      '<b>Tambur</b><small>Rijit gövde. İki uç düzlemde, düşük hızda balans.</small><em>10 adım</em>' +
      '</button>' +
      '<button type="button" class="choice" data-act="part" data-part="helezon">' +
      '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">' +
      '<path d="M14 50c0-8 36-8 36-16S14 26 14 18"/><path d="M14 18c0-6 36-6 36-12" opacity=".35"/>' +
      '<circle cx="14" cy="50" r="3" fill="currentColor" stroke="none"/><circle cx="50" cy="18" r="3" fill="#F9A800" stroke="none"/></svg>' +
      '<b>Helezon</b><small>Esnek gövde. Önce rijit, sonra yüksek hızda 1. mod.</small><em>16 adım</em>' +
      '</button>' +
      '</div>' +
      '<p class="demo-row">Denemek için: <button type="button" class="link" data-act="demo" data-part="tambur">tambur örneği</button> · ' +
      '<button type="button" class="link" data-act="demo" data-part="helezon">helezon örneği</button></p>';
  }

  /* ---------------- 2) hazırlık ---------------- */
  function viewPrep() {
    var n = PREP.filter(function (p) { return S.prep[p.k]; }).length;
    var items = PREP.map(function (p) {
      return '<label class="check">' +
        '<input type="checkbox" data-prep="' + p.k + '"' + (S.prep[p.k] ? ' checked' : '') + '>' +
        '<span class="ctext"><b>' + esc(p.t) + '</b><small>' + esc(p.d) + '</small></span>' +
        '</label>';
    }).join('');
    return '<p class="eyebrow">Hazırlık</p>' +
      '<h2>Makineyi ve rotoru hazırla</h2>' +
      '<p class="lede">Prosedürün ilk şartı doğru kurulum. Maddelerin hepsi tamamsa işaretleyin; yanlış kurulum en iyi hesabı bile bozar.</p>' +
      '<div class="check-head"><span id="prepCount">' + n + ' / ' + PREP.length + ' tamam</span>' +
      '<button type="button" class="link" data-act="prepall">Tümünü işaretle</button></div>' +
      '<div class="checklist">' + items + '</div>' +
      errBox() + navBtns('Hepsi tamam — devam');
  }

  /* ---------------- 3) rotor ---------------- */
  function viewRotor() {
    var t = tol();
    var isHelezon = S.part === 'helezon';

    var gradeOpts = [0.4, 1, 2.5, 6.3, 16, 40].map(function (g) {
      return '<option value="' + g + '"' + (String(g) === String(parseFloat(S.rotor.grade)) ? ' selected' : '') + '>G ' +
        fmt(g, 1).replace(',0', '') + '</option>';
    }).join('');

    return '<p class="eyebrow">Parça bilgileri</p>' +
      '<h2>Rotoru ve hızları tanıyalım</h2>' +
      '<p class="lede">Tolerans <b>işletme devrine</b> göre hesaplanır; balans ise <b>900 1/dk</b> gibi düşük hızda yapılır. İkisini karıştırmayın.</p>' +
      '<div class="grid2">' +
      field('rotor.mass', 'Rotor kütlesi', S.rotor.mass, 'kg', { ph: 'örn. 380' }) +
      field('rotor.service', 'İşletme devri (tolerans için)', S.rotor.service, '1/dk', { ph: 'örn. 3650', hint: 'ISO 21940-11 hesabında kullanılır.' }) +
      field('rotor.speed', 'Düşük hız balans devri', S.rotor.speed, '1/dk', { ph: '900', hint: 'Prosedür: 900 1/dk.' }) +
      '<label class="f"><span>Kalite sınıfı (G)</span><select name="rotor.grade">' + gradeOpts + '</select>' +
      '<small>Çizimde tolerans yoksa G2.5 kullanın.</small></label>' +
      '</div>' +
      '<div class="grid2" style="margin-top:14px">' +
      field('rotor.uallow', 'Çizimdeki izin verilen (toplam)', S.rotor.uallow, 'g·mm', { ph: 'boş = G sınıfı', hint: 'Çizimde değer varsa G sınıfı yerine bu kullanılır.' }) +
      (isHelezon
        ? '<div class="note" style="margin:0"><b>Helezon:</b> iki düzlemde rijit balans + yüksek hızda 1. eğilme modu.</div>'
        : '<div style="display:flex;align-items:end"><div style="width:100%"><div class="f"><span>Düzeltme düzlemi</span></div>' +
          '<div class="seg" style="margin-top:5px;width:100%">' +
          '<button type="button" data-act="planes" data-v="2" class="' + (S.planes === 2 ? 'on' : '') + '">İki düzlem (A / B)</button>' +
          '<button type="button" data-act="planes" data-v="1" class="' + (S.planes === 1 ? 'on' : '') + '">Tek düzlem</button>' +
          '</div></div></div>') +
      '</div>' +
      '<div class="target">' +
      '<div><small>İşletme devri</small><b>' + (num(S.rotor.service) > 0 ? fmt(num(S.rotor.service), 0) + ' 1/dk' : '—') + '</b></div>' +
      '<div><small>Toplam izin verilen</small><b>' + (isFinite(t.Uper) ? smart(t.Uper) + ' g·mm' : '—') + '</b></div>' +
      '</div>' +
      '<p class="muted" style="margin:12px 0 0">A ve B, iki yatak tarafındaki düzeltme düzlemleridir. Dinamik balansta <b>iki ağırlık</b> takılır: bir A, bir B. Hangi tarafın A olduğunu rotor üzerinde işaretleyin.</p>' +
      '<details style="margin-top:14px"><summary>Cihaz ayarları</summary>' +
      '<div class="grid2" style="margin-top:10px">' +
      '<label class="f"><span>Ölçüm birimi</span><select name="unit">' +
      ['µm', 'mm/s', 'g·mm'].map(function (u) { return '<option' + (S.unit === u ? ' selected' : '') + '>' + u + '</option>'; }).join('') +
      '</select></label>' +
      '<label class="f"><span>Cihaz faz yönü</span><select name="phase">' +
      '<option value="1"' + (String(S.phase) === '1' ? ' selected' : '') + '>Kütle açısıyla aynı yönde</option>' +
      '<option value="-1"' + (String(S.phase) === '-1' ? ' selected' : '') + '>Ters yönde</option>' +
      '</select></label>' +
      '</div>' +
      '<p class="muted" style="margin:8px 0 0">Emin değilseniz varsayılanı bırakın. Doğrulamada kalan dengesizlik büyük çıkarsa bu seçeneği ters çevirip ölçümleri yeniden hesaplayın.</p>' +
      '</details>' +
      errBox() + navBtns('Devam');
  }

  /* ---------------- 4) geometri ---------------- */
  function viewGeometry() {
    var g = geom(), t = tol();
    var rA = radiusA(), rB = radiusB();
    var uA = tolPlane('A'), uB = tolPlane('B');
    var mA = allowedMass('A'), mB = allowedMass('B');
    var cgB = g.L > 0 && g.cgA > 0 ? g.L - g.cgA : NaN;
    var showB = S.planes === 2;

    return '<p class="eyebrow">Rotor geometrisi</p>' +
      '<h2>Ölçüleri Schenck ekranından alın</h2>' +
      '<p class="lede">Yataklar arası mesafe ve kütle merkezi, toleransın A/B düzlemlerine nasıl paylaştırılacağını belirler.</p>' +
      '<svg class="sketch" viewBox="0 0 640 232" role="img" aria-label="Rotor, A ve B düzeltme düzlemleri, kütle merkezi">' +
      '<line x1="30" y1="112" x2="610" y2="112" stroke="#5A5A76" stroke-width="5" stroke-linecap="round"/>' +
      '<rect x="150" y="58" width="340" height="108" rx="16" fill="#26263A" stroke="#4A4A66"/>' +
      '<rect x="86" y="90" width="64" height="44" rx="6" fill="#1B1B29" stroke="#6E6C86"/>' +
      '<rect x="490" y="90" width="64" height="44" rx="6" fill="#1B1B29" stroke="#6E6C86"/>' +
      '<rect x="143" y="44" width="14" height="26" rx="3" fill="#F9A800"/>' +
      '<rect x="483" y="44" width="14" height="26" rx="3" fill="#F9A800"/>' +
      '<text x="150" y="34" fill="#F9A800" font-size="13" font-weight="800" text-anchor="middle">A (1)</text>' +
      '<text x="490" y="34" fill="#F9A800" font-size="13" font-weight="800" text-anchor="middle">B (2)</text>' +
      '<text x="118" y="118" fill="#9492A6" font-size="11" text-anchor="middle">A yatağı</text>' +
      '<text x="522" y="118" fill="#9492A6" font-size="11" text-anchor="middle">B yatağı</text>' +
      '<circle cx="331" cy="112" r="8" fill="#14141F" stroke="#F9A800" stroke-width="2"/>' +
      '<path d="M331 100v24M319 112h24" stroke="#F9A800" stroke-width="1.4"/>' +
      '<text x="331" y="88" fill="#C9C7D4" font-size="12" text-anchor="middle">CG</text>' +
      '<path d="M150 196h340" stroke="#6E6C86" stroke-width="1.2"/>' +
      '<path d="M150 189v14M331 189v14M490 189v14" stroke="#6E6C86" stroke-width="1.2"/>' +
      '<text x="240" y="184" fill="#C9C7D4" font-size="12" text-anchor="middle">A–CG</text>' +
      '<text x="410" y="184" fill="#C9C7D4" font-size="12" text-anchor="middle">B–CG</text>' +
      '<text x="320" y="222" fill="#9492A6" font-size="12" text-anchor="middle">A ← L → B</text>' +
      '</svg>' +
      '<div class="grid2">' +
      field('rotor.L', 'Yataklar arası L', S.rotor.L, 'mm', { ph: 'örn. 2070' }) +
      field('rotor.cgA', 'A yatağı – kütle merkezi', S.rotor.cgA, 'mm', { ph: 'örn. 1100', hint: 'CG, A yatağından ölçülür.' }) +
      '</div>' +
      '<div class="target">' +
      '<div><small>B yatağı – kütle merkezi (otomatik)</small><b id="cgBOut">' + (isFinite(cgB) ? fmt(cgB, 0) + ' mm' : '—') + '</b></div>' +
      '<div><small>Kontrol</small><b id="cgCheck">' + (g.L > 0 && g.cgA > 0 && cgB > 0 ? 'L = A + B ✓' : 'L ve A’yı girin') + '</b></div>' +
      '</div>' +
      '<div class="grid2" style="margin-top:14px">' +
      field('rotor.rA', 'A düzlemi yarıçapı r1', S.rotor.rA, 'mm', { ph: 'örn. 117', hint: 'Ağırlık A yatağında bu yarıçapa takılır.' }) +
      field('rotor.rB', 'B düzlemi yarıçapı r2', S.rotor.rB, 'mm', { ph: 'örn. 228', hint: 'Ağırlık B yatağında bu yarıçapa takılır.' }) +
      '</div>' +
      '<div class="target">' +
      '<div><small>A hedefi</small><b id="tolA">' + (isFinite(uA) ? smart(uA) + ' g·mm' : '—') + '</b>' +
      '<span class="target-sub" id="massA">' + (isFinite(mA) ? fmt(mA, 1) + ' g' : '—') + ' · r1 ' + (rA > 0 ? fmt(rA, 0) + ' mm' : '—') + '</span></div>' +
      (showB
        ? '<div><small>B hedefi</small><b id="tolB">' + (isFinite(uB) ? smart(uB) + ' g·mm' : '—') + '</b>' +
          '<span class="target-sub" id="massB">' + (isFinite(mB) ? fmt(mB, 1) + ' g' : '—') + ' · r2 ' + (rB > 0 ? fmt(rB, 0) + ' mm' : '—') + '</span></div>'
        : '<div><small>Tek düzlem</small><b id="tolB">' + (isFinite(t.Uper) ? smart(t.Uper) + ' g·mm' : '—') + '</b></div>') +
      '</div>' +
      '<p class="muted" style="margin:8px 0 0">Buradaki <b>gram</b> değerleri, izin verilen dengesizliğin o yarıçapta kaç gram ağırlığa karşılık geldiğini gösterir. Operatör ağırlığı her zaman gram olarak takar.</p>' +
      '<details style="margin-top:14px"><summary>Schenck rotor dosyası ve delikler</summary>' +
      '<div class="grid3" style="margin-top:10px">' +
      field('rotor.a', 'Sol uç – A (a)', S.rotor.a, 'mm', { ph: '240' }) +
      field('rotor.b', 'A – B (b)', S.rotor.b, 'mm', { ph: '1600' }) +
      field('rotor.c', 'B – sağ uç (c)', S.rotor.c, 'mm', { ph: '230' }) +
      '</div>' +
      '<div class="grid3" style="margin-top:10px">' +
      field('rotor.holes', 'Delik sayısı', S.rotor.holes, 'adet', { ph: '12' }) +
      field('rotor.off', '0° delik ofseti', S.rotor.off, '°', { ph: '0' }) +
      field('rotor.rModal', 'Modal yarıçap (yüksek hız)', S.rotor.rModal, 'mm', { ph: 'boş = en büyük r' }) +
      '</div>' +
      '<p class="muted" style="margin:8px 0 0">a/b/c yalnızca kayıt amaçlıdır; tolerans hesabını L ve kütle merkezi belirler. Delik numaraları 0°’den dönüş yönünde 1, 2, 3… sayılır.</p>' +
      '</details>' +
      errBox() + navBtns('Geometri tamam — devam');
  }

  /* ---------------- 4) ilk ölçüm ---------------- */
  function viewV0() {
    return '<p class="eyebrow">Düşük hız · 1. ölçüm</p>' +
      '<h2>Boş rotayı ölç</h2>' +
      '<p class="lede">Rotor boşken (ağırlık takmadan) düşük hız balans devrinde ölçün. Cihazın gösterdiği genlik ve fazı girin.</p>' +
      '<div class="do"><div class="do-num">1</div><div><b>Hızı yavaşça ' + fmt(num(S.rotor.speed) || 900, 0) + ' 1/dk’ya çıkarın.</b>' +
      '<p>Genlikler kararlı olana kadar bekleyin (CAB bekleme süresi 3 s), sonra HOLD’a basın.</p></div></div>' +
      planeInputs('runs.v0', S.planes) +
      '<div class="note">Faz, ağırlık takacağınız açı referansına göre okunur. Rotor sıcaklığı kararlı olmalı.</div>' +
      errBox() + navBtns('Devam');
  }

  /* ---------------- 5) A denemesi ---------------- */
  function viewTrialA() {
    var r = radiusA(), sug = allowedMass('A') * 2;
    if (!S.trial.mA && isFinite(sug) && r > 0) S.trial.mA = fmt(Math.round(sug * 10) / 10, 1).replace(',0', '');
    return '<p class="eyebrow">Düşük hız · 2. ölçüm</p>' +
      '<h2>A yatağına deneme ağırlığı tak</h2>' +
      '<p class="lede">Amaç, rotorun bu ağırlığa nasıl tepki verdiğini görmek. Ağırlığı her zaman <b>gram</b> olarak girin.</p>' +
      '<div class="grid2">' +
      field('trial.mA', 'A deneme ağırlığı', S.trial.mA, 'g', { hint: isFinite(sug) ? 'Öneri: ' + fmt(sug, 1) + ' g' : '' }) +
      field('trial.aA', 'Ağırlık açısı', S.trial.aA, '°', { hint: '0° referansına göre' }) +
      '</div>' +
      '<div class="do"><div class="do-num">1</div><div><b>' + esc(S.trial.mA || '—') + ' g ağırlığı ' + angFmt(num(S.trial.aA)) + ' konumuna takın.</b>' +
      '<p>A yatağı düzlemine, r = ' + fmt(r, 0) + ' mm (Ø' + fmt(r * 2, 0) + ' mm) üzerine. B yatağına dokunmayın.</p></div></div>' +
      '<div class="do"><div class="do-num">2</div><div><b>Aynı devirde ölçün.</b>' +
      '<p>Değerler değişmiş olmalı. Yeni genlik ve fazı aşağıya girin.</p></div></div>' +
      planeInputs('runs.vA', S.planes) +
      errBox() + navBtns('Devam');
  }

  /* ---------------- 6) B denemesi ---------------- */
  function viewTrialB() {
    var r = radiusB(), sug = allowedMass('B') * 2;
    if (!S.trial.mB && isFinite(sug)) S.trial.mB = fmt(Math.round(sug * 10) / 10, 1).replace(',0', '');
    return '<p class="eyebrow">Düşük hız · 3. ölçüm</p>' +
      '<h2>Şimdi B yatağına</h2>' +
      '<p class="lede">Bu adım iki düzlemli hesabın ikinci yarısıdır. Yine <b>gram</b> ile çalışın.</p>' +
      '<div class="do"><div class="do-num">1</div><div><b>A yatağındaki deneme ağırlığını sökün.</b>' +
      '<p>Rotoru eski hâline getirin; B yatağında ağırlık kalmasın.</p></div></div>' +
      '<div class="grid2" style="margin-top:14px">' +
      field('trial.mB', 'B deneme ağırlığı', S.trial.mB, 'g', { hint: isFinite(sug) ? 'Öneri: ' + fmt(sug, 1) + ' g' : '' }) +
      field('trial.aB', 'Ağırlık açısı', S.trial.aB, '°', { hint: '0° referansına göre' }) +
      '</div>' +
      '<div class="do"><div class="do-num">2</div><div><b>' + esc(S.trial.mB || '—') + ' g ağırlığı ' + angFmt(num(S.trial.aB)) + ' konumuna takın.</b>' +
      '<p>B yatağı düzlemine, r = ' + fmt(r, 0) + ' mm (Ø' + fmt(r * 2, 0) + ' mm) üzerine. Ölçün ve değerleri girin.</p></div></div>' +
      planeInputs('runs.vB', S.planes) +
      errBox() + navBtns('Devam');
  }

  /* ---------------- 7) düzeltme ---------------- */
  function viewCorrect() {
    var R = S.rigid;
    if (!R) return '<p class="eyebrow">Hata</p><h2>Hesap yapılamadı</h2>' +
      '<div class="note">Geri dönüp ölçümleri kontrol edin.</div>' +
      errBox() + navBtns('Devam', true);
    if (R.error) {
      return '<p class="eyebrow">Hesaplanamadı</p><h2>Ölçümler yetersiz</h2>' +
        '<div class="verdict bad"><b>Etki katsayısı çıkarılamadı</b><span>' + esc(R.error) + '</span></div>' +
        '<div class="note">Deneme ağırlığını büyütün veya ölçümleri tekrarlayın. A ve B deneme ölçümleri birbirinden yeterince farklı olmalı.</div>' +
        navBtns('Devam', true);
    }

    var items = [];
    for (var i = 0; i < R.corr.length; i++) {
      var pr = planeRadius('AB'[i]);
      var m = C.mag(R.corr[i]) / pr;
      var a = C.ang(R.corr[i]);
      items.push(corrCard('Düzeltme düzlemi ' + (i + 1) + ' · ' + 'AB'[i], m, a, holeHint(m, a), pr));
    }
    var isH = S.part === 'helezon';
    return '<p class="eyebrow">Düşük hız · düzeltme</p>' +
      '<h2>İki ağırlık: A ve B</h2>' +
      '<p class="lede">Deneme ağırlıklarını sökün. Aşağıdaki <b>iki ağırlığı</b> gösterilen açılara takın: biri A yatağına, biri B yatağına. Bu iki kart, CAB920 ekranındaki <b>Correction Plane 1</b> ve <b>2</b> ile aynıdır.' +
      (isH ? ' Kaynak, rotor makineden söküldükten sonra yapılır.' : '') + '</p>' +
      corrGrid(items) +
      '<table class="tbl"><thead><tr><th>Düzlem</th><th>Ağırlık</th><th>Açı</th><th>Yarıçap</th><th>Delik</th></tr></thead><tbody>' +
      R.corr.map(function (u, k) {
        var pr = planeRadius('AB'[k]);
        var m = C.mag(u) / pr, a = C.ang(u);
        return '<tr><td><b>' + 'AB'[k] + ' yatağı</b></td><td><b>' + fmt(m, 1) + ' g</b></td><td>' + angFmt(a) + '</td><td>r ' + fmt(pr, 0) + ' mm</td><td>' + esc(holeHint(m, a) || '—') + '</td></tr>';
      }).join('') +
      '</tbody></table>' +
      (isH
        ? '<div class="warnbar"><b>Makine üzerinde kaynak YAPMAYIN.</b> Kaynak akımı rulmanlara ve makineye zarar verir. Rotoru sökün, dışarıda kaynaklayın, sonra geri takın.</div>' +
          '<div class="do"><div class="do-num">1</div><div><b>Açıları kalemle işaretleyin.</b><p>Pozisyonlama yardımıyla rotorı çevirip düzeltme konumlarını rotor üzerine işaretleyin.</p></div></div>' +
          '<div class="do"><div class="do-num">2</div><div><b>Rotoru makineden çıkarın, ağırlıkları kaynaklayın.</b><p>Kaynak sonrası ağırlıkların simetrisini ve oturuşunu kontrol edin.</p></div></div>' +
          '<div class="do"><div class="do-num">3</div><div><b>Rotoru geri takın.</b><p>Tahrik milini bağlayın, TÜM cıvataları tam sıkın.</p></div></div>'
        : '<div class="do"><div class="do-num">1</div><div><b>Ağırlıkları sabitleyin.</b><p>Cıvata/vida veya uygun yöntemle; gevşemeyeceğinden emin olun.</p></div></div>') +
      '<div class="note">Açılar 0° referansından, dönüş yönünde okunur. Delik varsa hangi deliğe kaç gram geleceği kartta yazar.</div>' +
      errBox() +
      '<div class="actions"><button type="button" class="btn ghost" data-act="back">Geri</button>' +
      '<button type="button" class="btn primary" data-act="applycorrect">' +
      (isH ? 'Kaynakladım — doğrulama' : 'Sabitledim — doğrulama') + '</button></div>';
  }

  /* ---------------- 8) doğrulama ---------------- */
  function viewVerify() {
    var chk = S.rigid && S.rigid.check;
    var isH = S.part === 'helezon';
    var h = '<p class="eyebrow">Düşük hız · doğrulama</p>' +
      '<h2>Ağırlıklar takılı — ölç</h2>' +
      '<p class="lede">Rotoru aynı devirde çalıştırın. Kalan dengesizliği görmek için yeni ölçümü girin.</p>' +
      (isH
        ? '<div class="warnbar"><b>Kaynak sonrası rotor sıcaktır.</b> Önce ' + fmt(num(S.rotor.speed) || 900, 0) +
          ' 1/dk’da kontrol edin, sonra <b>10 dk ~100 1/dk</b> sıcaklık dengelemesi yapın, ardından tekrar ' +
          fmt(num(S.rotor.speed) || 900, 0) + ' 1/dk’da ölçün.</div>' +
          '<label class="check slim"><input type="checkbox" data-temp' + (S.tempDone ? ' checked' : '') + '>' +
          '<span class="ctext"><b>Sıcaklık dengelemesi tamamlandı</b><small>10 dk ~100 1/dk, ardından balans devrinde son ölçüm.</small></span></label>'
        : '<div class="note">Ağırlıklar güvenli şekilde sabitlenmiş olmalı. Son ölçümü aynı devirde yapın.</div>') +
      planeInputs('runs.verify', S.planes) +
      '<div class="actions"><button type="button" class="btn ghost" data-act="back">Geri</button>' +
      '<button type="button" class="btn primary" data-act="evaluate">Ölçümü değerlendir</button></div>';

    if (!chk) return h + errBox();

    var pl = [];
    for (var i = 0; i < chk.rem.length; i++) {
      pl.push('AB'[i] + ' ' + smart(C.mag(chk.rem[i])) + ' g·mm (%' + fmt(chk.pct[i], 0) + ')');
    }

    if (chk.ok) {
      return h + '<div class="verdict ok"><b>Hedefin altında ✓</b><span>Kalan dengesizlik: ' + pl.join(' · ') +
        ' · izin verilen A ' + smart(tolPlane('A')) + ' / B ' + smart(tolPlane('B')) + ' g·mm.</span></div>' +
        '<div class="actions"><button type="button" class="btn ghost" data-act="back">Geri</button>' +
        '<button type="button" class="btn primary" data-act="next">' +
        (isH ? 'Yüksek hıza geç' : 'Sonucu gör') + '</button></div>' + errBox();
    }

    var items = [];
    for (var j = 0; j < chk.add.length; j++) {
      var pr = planeRadius('AB'[j]);
      var m = C.mag(chk.add[j]) / pr;
      var a = C.ang(chk.add[j]);
      items.push(corrCard('Düzeltme düzlemi ' + (j + 1) + ' · ' + 'AB'[j], m, a, holeHint(m, a), pr));
    }
    return h + '<div class="verdict warn"><b>Hedefe az kaldı</b><span>Kalan: ' + pl.join(' · ') +
      '. Aşağıdaki ek ağırlıkları takıp yeniden ölçün.</span></div>' +
      (chk.max > 90 ? '<div class="note">Kalan dengesizlik hâlâ başlangıç mertebesinde. Faz yönü ters seçilmiş olabilir; Parça bilgileri → Cihaz ayarları’nı kontrol edin.</div>' : '') +
      corrGrid(items) +
      '<div class="actions"><button type="button" class="btn ghost" data-act="back">Geri</button>' +
      '<button type="button" class="btn primary" data-act="applyextra">Ekledim — yeniden ölç</button></div>' + errBox();
  }

  /* ---------------- 9) yüksek hız kurulumu ---------------- */
  function viewHsSetup() {
    var ncr = num(S.hs.ncr), nb = num(S.hs.nbal);
    var q = ncr > 0 ? nb / ncr : NaN;
    var info = '';
    if (isFinite(q) && q > 0) {
      var cls = q <= 0.85 ? 'ok' : q < 0.98 ? 'warn' : 'bad';
      info = '<div class="verdict ' + cls + '" style="padding:10px 14px"><b>n<sub>bal</sub> = %' + fmt(q * 100, 0) + ' n<sub>cr1</sub></b>' +
        '<span>' + (cls === 'ok' ? 'Uygun aralık. Modal etki ölçülebilir, faz kararlı.' :
          cls === 'warn' ? 'Rezonansa yaklaşıyorsunuz; ölçümü dikkatli yapın.' :
            'Rezonans bölgesi. Bu devirde balans önerilmez.') + '</span></div>';
    }
    return '<p class="eyebrow">Yüksek hız · hazırlık</p>' +
      '<h2>1. esnek balans devrini seç</h2>' +
      '<p class="lede">Rijit gövde balansı bitti. Şimdi rotorun eğilme modunu dengeleyeceğiz. Önce doğru devri ve run-up kuralını belirleyin.</p>' +
      '<div class="grid2">' +
      field('hs.ncr', '1. kritik devir n<sub>cr1</sub>', S.hs.ncr, '1/dk', { ph: 'örn. 1800' }) +
      field('hs.nbal', 'Esnek balans devri 1 (n<sub>bal</sub>)', S.hs.nbal, '1/dk', { ph: 'örn. 1250' }) +
      field('rotor.rModal', 'Modal ağırlık yarıçapı', S.rotor.rModal, 'mm', { ph: 'boş = en büyük r', hint: '3 ağırlık setinin takıldığı yarıçap.' }) +
      '</div>' + info +
      '<div class="warnbar"><b>Run-up kuralı:</b> Hızı dikkatle artırın ve şunlardan <b>ilki</b> olunca durun: ' +
      '(a) rotor sıçrıyor, (b) makine izin verilen kuvvet sınırına ulaştı, (c) işletme devri. ' +
      '(a) veya (b) ise hızı ~100 1/dk düşürün; okumalar kararlı olunca HOLD’a basın.</div>' +
      '<div class="note">CAB’de <b>run-up record</b> açık olsun. Bode ve Nyquist eğrileriyle rotor davranışını kontrol edin. ' +
      'Mil esnek davranıyorsa devri ve okumayı polar sheet’e işaretleyin. İlk devri “flexible balancing speed 1” olarak not edin.</div>' +
      '<div class="note">n<sub>bal</sub>, kritik devrin <b>%60–85</b>’i ve düşük hız balans devrinden büyük olmalı. Rezonans tepesinde ölçüm yapılmaz.</div>' +
      errBox() + navBtns('Devam');
  }

  /* ---------------- 10) A1 ölçümü ---------------- */
  function viewHsA1() {
    return '<p class="eyebrow">Yüksek hız · 1. ölçüm (A1)</p>' +
      '<h2>Set takmadan ölç</h2>' +
      '<p class="lede">Rijit balans tamam, modal set henüz takılı değil. Rotoru esnek balans devri 1’e çıkarıp genlik ve fazı girin.</p>' +
      '<div class="do"><div class="do-num">1</div><div><b>Hızı kademeli artırın.</b>' +
      '<p>Run-up kuralına uyun; sıçrama veya kuvvet limiti olursa ~100 1/dk düşürün.</p></div></div>' +
      '<div class="do"><div class="do-num">2</div><div><b>Kararlı olunca HOLD’a basın.</b>' +
      '<p>A1 değerini <b>etki katsayısı</b> için kaydedin.</p></div></div>' +
      '<div class="grid2">' +
      field('hs.v0.a', 'A1 genlik (' + S.unit + ')', S.hs.v0.a, '', { ph: '0,0' }) +
      field('hs.v0.p', 'A1 faz (°)', S.hs.v0.p, '', { ph: '0' }) +
      '</div>' +
      '<div class="note">Devir: ' + (num(S.hs.nbal) > 0 ? fmt(num(S.hs.nbal), 0) + ' 1/dk' : 'esnek balans devri 1') + '.</div>' +
      errBox() + navBtns('Devam');
  }

  /* ---------------- 11) 3 ağırlık seti ---------------- */
  function centerSuggestion() {
    var Ust = staticUnbalance(), r = radius();
    if (!(r > 0) || !(Ust > 0)) return null;
    var lo = Ust / 3 / r;
    var hi = Ust / 2 / r;
    if (!(hi > 0)) return null;
    return { lo: lo, hi: hi, mid: (lo + hi) / 2, Ust: Ust };
  }

  function viewHsTrial() {
    var r = radius();
    var sug = centerSuggestion();
    if (!S.hs.mc && sug) S.hs.mc = fmt(sug.mid, 1);
    var mc = num(S.hs.mc), span = num(S.hs.span);
    var me = mc / 2;
    var tbl = '<table class="tbl"><thead><tr><th>Konum</th><th>Ağırlık</th><th>Açı</th><th>Yer</th></tr></thead><tbody>' +
      '<tr><td>Merkez</td><td data-hs="mc"><b>' + (isFinite(mc) ? fmt(mc, 1) + ' g' : '—') + '</b></td><td>0°</td><td>orta</td></tr>' +
      '<tr><td>Uç 1</td><td data-hs="me1"><b>' + (isFinite(me) ? fmt(me, 1) + ' g' : '—') + '</b></td><td>180°</td><td data-hs="x1">−' + fmt(span / 2, 0) + ' mm</td></tr>' +
      '<tr><td>Uç 2</td><td data-hs="me2"><b>' + (isFinite(me) ? fmt(me, 1) + ' g' : '—') + '</b></td><td>180°</td><td data-hs="x2">+' + fmt(span / 2, 0) + ' mm</td></tr>' +
      '</tbody></table>';
    var hint = sug
      ? 'Statik dengesizliğin 1/3–1/2’si: <b>' +
        fmt(sug.lo, 1) + '–' + fmt(sug.hi, 1) + ' g</b> (öneri ' + fmt(sug.mid, 1) + ' g).'
      : 'Statik dengesizliğin 1/3–1/2’si kadar seçin.';

    return '<p class="eyebrow">Yüksek hız · 3 ağırlık seti</p>' +
      '<h2>Modal deneme setini tak</h2>' +
      '<p class="lede">Merkez ağırlık +U, iki uç ağırlık −U/2. Bu set net statik dengesizlik yaratmaz; yalnızca eğilme modunu uyarır.</p>' +
      '<div class="grid2">' +
      field('hs.mc', 'Merkez deneme ağırlığı', S.hs.mc, 'g', { hint: hint }) +
      field('hs.span', 'Uç ağırlıklar arası mesafe', S.hs.span, 'mm') +
      '</div>' +
      tbl +
      (sug && sug.Ust > 0 ? '<p class="muted" style="margin:8px 0 0">Başlangıç statik dengesizliği ≈ ' + smart(sug.Ust) + ' g·mm. Uç ağırlıklar merkezin yarısı, 180° karşısında. A2, A1’den ayırt edilemeyecek kadar yakınsa deneme ağırlığını artırıp ölçümü yineleyin.</p>' : '') +
      '<p class="muted" style="margin:8px 0 0">Tüm modal ağırlıklar r = ' + fmt(radius(), 0) + ' mm (Ø' + fmt(radius() * 2, 0) + ' mm) üzerine takılır. Seti değiştirirseniz A2 ölçümünü yenileyin.</p>' +
      '<div class="do"><div class="do-num">1</div><div><b>Seti kaynaklayın, sonra 900 1/dk’da uçlarda ince ayar yapın.</b>' +
      '<p>Merkez ağırlık kaynaklanır; düşük hızda kalan statik bileşen uç düzlemlerde (yataklara yakın) alınır. Ardından <b>10–15 dk ~100 1/dk</b> sıcaklık koşusu yapın ve rotorun kararlı olduğunu kontrol edin.</p></div></div>' +
      '<div class="do"><div class="do-num">2</div><div><b>Esnek balans devri 1’de A2’yi ölçün.</b>' +
      '<p>Set takılıyken, aynı devirde genlik ve fazı girin.</p></div></div>' +
      '<div class="grid2">' +
      field('hs.v1.a', 'A2 genlik (' + S.unit + ')', S.hs.v1.a, '', { ph: '0,0' }) +
      field('hs.v1.p', 'A2 faz (°)', S.hs.v1.p, '', { ph: '0' }) +
      '</div>' +
      errBox() + navBtns('Etki katsayısını hesapla');
  }

  /* ---------------- 12) modal düzeltme ---------------- */
  function viewHsCorrect() {
    var H = S.high;
    if (!H) return '<p class="eyebrow">Hesaplanamadı</p><h2>Önce A1 / A2 ölçümleri</h2>' +
      '<div class="note">Geri dönüp yüksek hız ölçümlerini tamamlayın.</div>' + errBox() + navBtns('Devam', true);
    if (H.error) {
      return '<p class="eyebrow">Hesaplanamadı</p><h2>Ölçümler yetersiz</h2>' +
        '<div class="verdict bad"><b>Etki katsayısı çıkarılamadı</b><span>' + esc(H.error) + '</span></div>' +
        '<div class="note">A1 ve A2 birbirinden yeterince farklı olmalı. Merkez deneme ağırlığını büyütün veya ölçümü tekrarlayın.</div>' +
        navBtns('Devam', true);
    }
    var r = radius();
    var Uc = C.mag(H.Uc), a = C.ang(H.Uc);
    var mc = Uc / r, me = Uc / (2 * r);

    return '<p class="eyebrow">Yüksek hız · modal düzeltme</p>' +
      '<h2>Modal düzeltme seti</h2>' +
      '<p class="lede">Deneme setini sökün. Aşağıdaki seti takın; merkez ağırlık düzeltme yönünde, iki uç ağırlık ters yönde.</p>' +
      '<div class="corr-grid one"><div class="corr">' +
      '<div><div class="pl">Merkez ağırlık</div><div class="big">' + fmt(mc, 1) + ' <small>g</small></div>' +
      '<div class="ang">' + angFmt(a) + '</div>' +
      '<div class="sub">r ' + fmt(radius(), 0) + ' mm · ' + holeHint(mc, a) + '</div>' +
      '<div class="sub">Uç ağırlıklar: <b>' + fmt(me, 1) + ' g</b> @ ' + angFmt(a + 180) + ' (iki taraf, ±' + fmt(num(S.hs.span) / 2, 0) + ' mm)</div>' +
      '</div>' + dialHtml(a) + '</div></div>' +
      '<div class="warnbar"><b>Kaynak yine makine dışında.</b> Merkez ağırlığı kaynaklayın; uç ağırlıkları simetrik tutun.</div>' +
      '<div class="note">Etki katsayısı α = ' + smart(C.mag(H.alpha)) + ' ' + esc(S.unit) + '/(g·mm) ∠ ' + angFmt(C.ang(H.alpha)) +
      '. Polar sheet’te grafik kontrol aynı sonucu verir.</div>' +
      '<div class="note">Set takıldıktan sonra <b>900 1/dk’da uç düzlemlerde ince ayar</b> yapın ve <b>10–15 dk ~100 1/dk</b> sıcaklık koşusu ile kararlılığı doğrulayın. Düzeltmeler arasında sıcaklık koşusu yapın.</div>' +
      errBox() +
      '<div class="actions"><button type="button" class="btn ghost" data-act="back">Geri</button>' +
      '<button type="button" class="btn primary" data-act="hsapply">Taktım — doğrulama ölçümü</button></div>';
  }

  /* ---------------- 13) hız 1 kontrolü ---------------- */
  function viewHsVerify() {
    var H = S.high;
    var chk = H && H.check;
    var h = '<p class="eyebrow">Yüksek hız · hız 1 kontrolü</p>' +
      '<h2>Düzeltme sonrası hız 1’de ölç</h2>' +
      '<p class="lede">Düzeltme seti takılı. Hız 1’de ölçüp genlik ve fazı girin.</p>' +
      '<div class="grid2">' +
      field('hs.ver.a', 'Genlik (' + S.unit + ')', S.hs.ver.a, '', { ph: '0,0' }) +
      field('hs.ver.p', 'Faz (°)', S.hs.ver.p, '', { ph: '0' }) +
      '</div>' +
      '<div class="actions"><button type="button" class="btn ghost" data-act="back">Geri</button>' +
      '<button type="button" class="btn primary" data-act="hsevaluate">Ölçümü değerlendir</button></div>';

    if (!chk) return h + errBox();

    var tolU = tol().modal;
    if (chk.ok) {
      return h + '<div class="verdict ok"><b>Hız 1 temiz ✓</b><span>Kalan modal dengesizlik ' +
        smart(C.mag(chk.rem)) + ' g·mm · izin verilen ' + smart(tolU) + ' g·mm (%' + fmt(chk.pct, 0) + ').</span></div>' +
        '<div class="note">Prosedür gereği şimdi hızı bir kademe daha artırıp <b>3. ölçümü (A3)</b> yapın. Sıçrama veya kuvvet limitinde hızı ~100 1/dk düşürün.</div>' +
        '<div class="actions"><button type="button" class="btn ghost" data-act="back">Geri</button>' +
        '<button type="button" class="btn primary" data-act="next">Hız 2 ölçümüne geç</button></div>' + errBox();
    }

    var r = radius();
    var mc = C.mag(chk.add) / r, a = C.ang(chk.add);
    return h + '<div class="verdict warn"><b>Modal hedefe az kaldı</b><span>Kalan ' + smart(C.mag(chk.rem)) +
      ' g·mm · izin verilen ' + smart(tolU) + ' g·mm (%' + fmt(chk.pct, 0) + ').</span></div>' +
      (chk.pct > 90 ? '<div class="note">Kalan dengesizlik başlangıç mertebesinde. Faz yönü ters seçilmiş olabilir; Parça bilgileri → Cihaz ayarları’nı kontrol edin.</div>' : '') +
      '<div class="corr-grid one"><div class="corr">' +
      '<div><div class="pl">Ek modal ağırlık</div><div class="big">' + fmt(mc, 1) + ' <small>g</small></div>' +
      '<div class="ang">' + angFmt(a) + '</div>' +
      '<div class="sub">Uçlar: ' + fmt(mc / 2, 1) + ' g @ ' + angFmt(a + 180) + ' (iki taraf, ±' + fmt(num(S.hs.span) / 2, 0) + ' mm)</div></div>' +
      dialHtml(a) + '</div></div>' +
      '<div class="note">İyileşme yetersizse aynı 3 ağırlık / etki katsayısı prosedürünü daha yüksek devirde (flexible balancing speed 2) tekrarlayın.</div>' +
      '<div class="actions"><button type="button" class="btn ghost" data-act="back">Geri</button>' +
      '<button type="button" class="btn primary" data-act="hsextra">Ekledim — yeniden ölç</button></div>' + errBox();
  }

  /* ---------------- 14) 3. ölçüm: hız 2 ---------------- */
  function finalRunupBlock() {
    return '<div class="final"><h3>Final run-up kaydı</h3>' +
      '<p class="muted">Hızı kademeli artırın; sıçrama veya kuvvet limiti yoksa işletme devrine kadar çıkın. Son kararlı değeri kaydedin.</p>' +
      '<div class="grid2">' +
      field('hs.fin.n', 'Final devir', S.hs.fin.n, '1/dk', { ph: 'örn. 1580' }) +
      field('hs.fin.a', 'Final genlik (' + S.unit + ')', S.hs.fin.a, '', { ph: '0,0' }) +
      '</div></div>';
  }

  function viewHsStage2() {
    var s2 = S.hs.s2;
    var t = tol().modal;
    var r = radius();
    var h = '<p class="eyebrow">Yüksek hız · 3. ölçüm (A3)</p>' +
      '<h2>Esnek balans devri 2</h2>' +
      '<p class="lede">Hız 1 temiz. Şimdi hızı bir kademe daha artırın; sıçrama veya kuvvet limitinde ~100 1/dk düşürüp HOLD’a basın. A3 değerini girin.</p>' +
      '<div class="grid2">' +
      field('hs.s2.n', 'Esnek balans devri 2', s2.n, '1/dk', { ph: 'örn. 1580', hint: 'Hız 1: ' + (num(S.hs.nbal) > 0 ? fmt(num(S.hs.nbal), 0) + ' 1/dk' : '—') }) +
      '</div>' +
      '<div class="meas"><div class="meas-row"><div class="plane-badge">A3</div>' +
      field('hs.s2.base.a', 'A3 genlik (' + S.unit + ')', s2.base.a, '', { ph: '0,0' }) +
      field('hs.s2.base.p', 'A3 faz (°)', s2.base.p, '', { ph: '0' }) +
      '</div></div>' +
      '<div class="actions"><button type="button" class="btn ghost" data-act="back">Geri</button>' +
      '<button type="button" class="btn primary" data-act="s2eval">A3’ü değerlendir</button></div>';

    if (!s2.checked) return h + errBox();

    var verdict = s2.baseOk
      ? '<div class="verdict ok"><b>Hız 2 temiz ✓</b><span>A3’ten kestirilen kalan modal dengesizlik ' +
        smart(C.mag(s2.baseRem)) + ' g·mm · izin verilen ' + smart(t) + ' g·mm (%' + fmt(s2.basePct, 0) + ').</span></div>'
      : '<div class="verdict warn"><b>Hız 2’de modal dengesizlik yüksek</b><span>A3’ten kestirilen kalan ' +
        smart(C.mag(s2.baseRem)) + ' g·mm · izin verilen ' + smart(t) + ' g·mm (%' + fmt(s2.basePct, 0) +
        '). 2. etki katsayısı gerekli.</span></div>';

    if (s2.baseOk) {
      return h + verdict + finalRunupBlock() +
        '<div class="actions"><button type="button" class="btn ghost" data-act="back">Geri</button>' +
        '<button type="button" class="btn primary" data-act="next">Sonucu gör</button></div>' + errBox();
    }

    if (!s2.alpha) {
      if (!s2.trialM) s2.trialM = S.hs.mc || '';
      var tm = num(s2.trialM);
      return h + verdict +
        '<div class="warnbar"><b>2. etki katsayısı:</b> Hız 2’de yeni bir 3 ağırlık seti deneyin. Merkez ağırlık <b>' +
        (tm > 0 ? fmt(tm, 1) + ' g' : '—') + '</b> @ 0°, uçlar <b>' + (tm > 0 ? fmt(tm / 2, 1) + ' g' : '—') +
        '</b> @ 180°. Seti kaynaklayın (makine dışında), 900 1/dk’da uçları ince ayarlayın ve 10–15 dk ~100 1/dk sıcaklık koşusu yapın.</div>' +
        '<div class="grid2">' +
        field('hs.s2.trialM', '2. deneme ağırlığı (merkez)', s2.trialM, 'g', { hint: num(S.hs.mc) > 0 ? 'Öneri: 1. deneme ağırlığı ' + fmt(num(S.hs.mc), 1) + ' g' : '' }) +
        '</div>' +
        '<div class="meas"><div class="meas-row"><div class="plane-badge">A4</div>' +
        field('hs.s2.trial.a', 'A4 genlik (' + S.unit + ')', s2.trial.a, '', { ph: '0,0' }) +
        field('hs.s2.trial.p', 'A4 faz (°)', s2.trial.p, '', { ph: '0' }) +
        '</div></div>' +
        '<div class="actions"><button type="button" class="btn ghost" data-act="back">Geri</button>' +
        '<button type="button" class="btn primary" data-act="s2calc">2. katsayıyı hesapla</button></div>' + errBox();
    }

    var Uc = C.mag(s2.corr), a = C.ang(s2.corr), mc = Uc / r;
    if (!s2.applied) {
      return h + verdict +
        '<div class="corr-grid one"><div class="corr">' +
        '<div><div class="pl">2. modal düzeltme</div><div class="big">' + fmt(mc, 1) + ' <small>g</small></div>' +
        '<div class="ang">' + angFmt(a) + '</div>' +
        '<div class="sub">r ' + fmt(radius(), 0) + ' mm · ' + holeHint(mc, a) + '</div>' +
        '<div class="sub">Uç ağırlıklar: <b>' + fmt(mc / 2, 1) + ' g</b> @ ' + angFmt(a + 180) +
        ' (iki taraf, ±' + fmt(num(S.hs.span) / 2, 0) + ' mm)</div></div>' + dialHtml(a) + '</div></div>' +
        '<div class="warnbar"><b>Deneme setini sökün, düzeltmeyi kaynaklayın.</b> Kaynak makine dışında yapılır. Sonra 900 1/dk’da uç ince ayarı ve 10–15 dk ~100 1/dk sıcaklık koşusu.</div>' +
        '<div class="note">2. etki katsayısı α = ' + smart(C.mag(s2.alpha)) + ' ' + esc(S.unit) + '/(g·mm) ∠ ' +
        angFmt(C.ang(s2.alpha)) + '.</div>' +
        '<div class="actions"><button type="button" class="btn ghost" data-act="back">Geri</button>' +
        '<button type="button" class="btn primary" data-act="s2apply">Düzelttim — hız 2 doğrulaması</button></div>' + errBox();
    }

    var vf = '<div class="meas"><div class="meas-row"><div class="plane-badge">A5</div>' +
      field('hs.s2.ver.a', 'Doğrulama genlik (' + S.unit + ')', s2.ver.a, '', { ph: '0,0' }) +
      field('hs.s2.ver.p', 'Doğrulama faz (°)', s2.ver.p, '', { ph: '0' }) +
      '</div></div>';

    if (!s2.check) {
      return h + verdict +
        '<div class="note">2. düzeltme takılı. Hız 2’de ölçüp A5 değerini girin.</div>' + vf +
        '<div class="actions"><button type="button" class="btn ghost" data-act="back">Geri</button>' +
        '<button type="button" class="btn primary" data-act="s2verify">Doğrulamayı değerlendir</button></div>' + errBox();
    }

    if (s2.check.ok) {
      return h + verdict +
        '<div class="verdict ok"><b>Hız 2 doğrulaması temiz ✓</b><span>Kalan modal dengesizlik ' +
        smart(C.mag(s2.check.rem)) + ' g·mm · izin verilen ' + smart(t) + ' g·mm (%' + fmt(s2.check.pct, 0) + ').</span></div>' +
        finalRunupBlock() +
        '<div class="actions"><button type="button" class="btn ghost" data-act="back">Geri</button>' +
        '<button type="button" class="btn primary" data-act="next">Sonucu gör</button></div>' + errBox();
    }

    var xm = C.mag(s2.check.add) / r, xa = C.ang(s2.check.add);
    return h + verdict +
      '<div class="verdict warn"><b>Hız 2 doğrulaması yetersiz</b><span>Kalan ' + smart(C.mag(s2.check.rem)) +
      ' g·mm · izin verilen ' + smart(t) + ' g·mm (%' + fmt(s2.check.pct, 0) + ').</span></div>' +
      '<div class="corr-grid one"><div class="corr">' +
      '<div><div class="pl">Ek 2. modal ağırlık</div><div class="big">' + fmt(xm, 1) + ' <small>g</small></div>' +
      '<div class="ang">' + angFmt(xa) + '</div>' +
      '<div class="sub">r ' + fmt(radius(), 0) + ' mm · ' + holeHint(xm, xa) + '</div>' +
      '<div class="sub">Uçlar: ' + fmt(xm / 2, 1) + ' g @ ' + angFmt(xa + 180) +
      ' (iki taraf, ±' + fmt(num(S.hs.span) / 2, 0) + ' mm)</div></div>' + dialHtml(xa) + '</div></div>' +
      '<div class="note">Kaynak makine dışında; sonra 900 1/dk uç ince ayarı ve sıcaklık koşusu.</div>' +
      '<div class="actions"><button type="button" class="btn ghost" data-act="back">Geri</button>' +
      '<button type="button" class="btn primary" data-act="s2extra">Ekledim — yeniden ölç</button></div>' + errBox();
  }

  /* ---------------- 15) sonuç ---------------- */
  function viewResult() {
    var chk = S.rigid && S.rigid.check;
    var hchk = S.high && S.high.check;
    var rows = S.ledger.map(function (e, i) {
      if (e.modal) {
        var hint = entryHole(e);
        return '<tr><td>' + (i + 1) + '</td><td>' + (e.stage === 2 ? 'Modal 2' : 'Modal') + '</td><td>' + fmt(e.center.m, 1) + ' g</td><td>' +
          angFmt(e.center.ang) + '</td><td>r ' + fmt(entryDia(e) / 2, 0) + ' mm' + (hint ? ' · ' + esc(hint) : '') + ' · uçlar ' +
          fmt(e.ends.m, 1) + ' g @ ' + angFmt(e.ends.ang) +
          (isFinite(e.ends.x) ? ' (±' + fmt(e.ends.x, 0) + ' mm)' : '') + '</td></tr>';
      }
      var h = entryHole(e);
      return '<tr><td>' + (i + 1) + '</td><td>' + e.plane + '</td><td>' + fmt(e.mass, 1) + ' g</td><td>' +
        angFmt(e.angle) + '</td><td>r ' + fmt(entryDia(e) / 2, 0) + ' mm' + (h ? ' · ' + esc(h) : '') + '</td></tr>';
    }).join('');

    var res = [];
    if (chk) res.push((S.planes === 2 ? 'A/B kalan dengesizlik: ' : 'Kalan dengesizlik: ') + chk.rem.map(function (u, i) {
      return 'AB'[i] + ' ' + smart(C.mag(u)) + ' g·mm (%' + fmt(chk.pct[i], 0) + ')';
    }).join(' · '));
    if (hchk) res.push('Modal kalan (hız 1): ' + smart(C.mag(hchk.rem)) + ' g·mm (%' + fmt(hchk.pct, 0) + ')');
    var s2chk = S.hs.s2 && S.hs.s2.check;
    if (s2chk) res.push('Modal kalan (hız 2): ' + smart(C.mag(s2chk.rem)) + ' g·mm (%' + fmt(s2chk.pct, 0) + ')');

    var fin = (num(S.hs.fin.n) > 0 || num(S.hs.fin.a) > 0)
      ? '<div class="note">Final run-up: ' +
        (num(S.hs.fin.n) > 0 ? fmt(num(S.hs.fin.n), 0) + ' 1/dk' : '—') +
        (num(S.hs.fin.a) > 0 ? ' · ' + fmt(num(S.hs.fin.a), 2) + ' ' + esc(S.unit) : '') + '</div>'
      : '';

    var hsInfo = (S.part === 'helezon' && num(S.hs.nbal) > 0)
      ? '<div class="note">Yüksek hız: n<sub>cr1</sub> ' + fmt(num(S.hs.ncr), 0) + ' 1/dk · hız 1 ' +
        fmt(num(S.hs.nbal), 0) + ' 1/dk · A1 ' + fmt(num(S.hs.v0.a), 2) + ' ' + esc(S.unit) +
        ' · A2 ' + fmt(num(S.hs.v1.a), 2) + ' ' + esc(S.unit) +
        (num(S.hs.s2.n) > 0 ? ' · hız 2 ' + fmt(num(S.hs.s2.n), 0) + ' 1/dk · A3 ' +
          fmt(num(S.hs.s2.base.a), 2) + ' ' + esc(S.unit) : '') + '</div>'
      : '';

    return '<p class="eyebrow">Bitti</p>' +
      '<h2>Balans tamamlandı</h2>' +
      '<p class="lede">' + (S.part === 'helezon' ? 'Helezon' : 'Tambur') + ' · ' + dateTR() + '. Aşağıdaki ağırlıklar takılı kalmalı.</p>' +
      '<p class="muted" style="margin:-6px 0 2px">Numaralar takma sırasıdır. Aynı düzlemde birden fazla satır varsa ağırlıklar toplanır.</p>' +
      '<table class="tbl"><thead><tr><th>#</th><th>Düzlem</th><th>Ağırlık</th><th>Açı</th><th>Yarıçap / delik / not</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="5">Kayıt yok</td></tr>') + '</tbody></table>' +
      '<div class="verdict ok"><b>Sonuç</b><span>' + (res.join(' · ') || '—') + '</span></div>' + fin + hsInfo +
      '<div class="note">' + (S.part === 'helezon' ? 'Modal setten sonra düşük hızda da son bir kontrol ölçümü yapın. ' : '') +
      'Ağırlıkları güvenli şekilde sabitleyin, son ölçümü yapın ve rotorı makineden alın. Kayıt için “Yazdır / PDF” kullanın.</div>' +
      '<div class="actions"><button type="button" class="btn ghost" data-act="back">Geri</button>' +
      '<button type="button" class="btn primary" data-act="print">Yazdır / PDF</button>' +
      '<button type="button" class="btn ghost" data-act="new">Yeni parça</button></div>';
  }

  function errBox() {
    return S.err ? '<div class="err">' + esc(S.err) + '</div>' : '';
  }

  /* ---------------- yan panel ---------------- */
  function updateTargets() {
    function set(id, html) {
      var el = document.getElementById(id);
      if (el) el.innerHTML = html;
    }
    var g = geom();
    var cgB = (g.L > 0 && g.cgA > 0) ? g.L - g.cgA : NaN;
    set('cgBOut', isFinite(cgB) ? fmt(cgB, 0) + ' mm' : '—');
    set('cgCheck', (g.L > 0 && g.cgA > 0 && cgB > 0) ? 'L = A + B ✓' : 'L ve A’yı girin');

    var uA = tolPlane('A'), uB = tolPlane('B');
    var mA = allowedMass('A'), mB = allowedMass('B');
    set('tolA', isFinite(uA) ? smart(uA) + ' g·mm' : '—');
    set('massA', (isFinite(mA) ? fmt(mA, 1) + ' g' : '—') + ' · r1 ' + (radiusA() > 0 ? fmt(radiusA(), 0) + ' mm' : '—'));
    set('tolB', isFinite(uB) ? smart(uB) + ' g·mm' : '—');
    set('massB', (isFinite(mB) ? fmt(mB, 1) + ' g' : '—') + ' · r2 ' + (radiusB() > 0 ? fmt(radiusB(), 0) + ' mm' : '—'));
    set('tolU', isFinite(uA) ? smart(uA) + ' g·mm' : '—');
    set('tolM', isFinite(mA) ? fmt(mA, 1) + ' g' : '—');
  }

  function renderSide() {
    if (!S.part) { side.innerHTML = ''; return; }
    var t = tol();
    var ready = num(S.rotor.mass) > 0 && (num(S.rotor.service) > 0 || num(S.rotor.speed) > 0);
    var h = '';
    if (ready) {
      var rows = '';
      if (S.planes === 2) {
        var uA = tolPlane('A'), uB = tolPlane('B');
        var mA = allowedMass('A'), mB = allowedMass('B');
        rows += '<div><span>A hedefi</span><b class="hl">' + (isFinite(uA) ? smart(uA) + ' g·mm' : '—') + '</b></div>' +
          '<div><span>A · r' + fmt(radiusA(), 0) + '</span><b>' + (isFinite(mA) ? fmt(mA, 1) + ' g' : '—') + '</b></div>' +
          '<div><span>B hedefi</span><b class="hl">' + (isFinite(uB) ? smart(uB) + ' g·mm' : '—') + '</b></div>' +
          '<div><span>B · r' + fmt(radiusB(), 0) + '</span><b>' + (isFinite(mB) ? fmt(mB, 1) + ' g' : '—') + '</b></div>';
      } else {
        var u = tolPlane(), am = allowedMass('A');
        rows += '<div><span>Toplam hedef</span><b class="hl">' + (isFinite(u) ? smart(u) + ' g·mm' : '—') + '</b></div>' +
          '<div><span>Bu yarıçapta</span><b>' + (isFinite(am) ? fmt(am, 1) + ' g' : '—') + '</b></div>';
      }
      rows += '<div><span>İşletme devri</span><b>' + (num(S.rotor.service) > 0 ? fmt(num(S.rotor.service), 0) + ' 1/dk' : '—') + '</b></div>' +
        '<div><span>Balans devri</span><b>' + (num(S.rotor.speed) > 0 ? fmt(num(S.rotor.speed), 0) + ' 1/dk' : '—') + '</b></div>';
      if (S.part === 'helezon' && isFinite(t.modal)) {
        rows += '<div><span>Modal tolerans</span><b>' + smart(t.modal) + ' g·mm</b></div>';
      }
      h += '<div class="sidecard"><h3>Hedef</h3><div class="kv">' + rows + '</div></div>';
    } else {
      h += '<div class="sidecard"><h3>Hedef</h3>' +
        '<p class="muted" style="margin:0">Kütle ve devir girilince izin verilen dengesizlik burada görünür.</p></div>';
    }

    h += '<div class="sidecard"><h3>Ağırlık defteri</h3>';
    if (!S.ledger.length) {
      h += '<p class="muted" style="margin:0">Henüz ağırlık eklenmedi.</p>';
    } else {
      h += '<ul class="led">';
      S.ledger.forEach(function (e, i) {
        if (e.modal) {
          var mh = entryHole(e);
          h += '<li class="modal"><span class="n">' + (i + 1) + '</span>' +
            '<span class="m">' + (e.stage === 2 ? 'Hız 2 merkez ' : 'Merkez ') + fmt(e.center.m, 1) + ' g</span>' +
            '<span class="a">' + angFmt(e.center.ang) + '</span>' +
            '<span class="sub">r ' + fmt(entryDia(e) / 2, 0) + ' mm' + (mh ? ' · ' + mh : '') +
            ' · Uçlar ' + fmt(e.ends.m, 1) + ' g @ ' + angFmt(e.ends.ang) +
            (isFinite(e.ends.x) ? ' (±' + fmt(e.ends.x, 0) + ' mm)' : '') + '</span></li>';
        } else {
          var eh = entryHole(e);
          h += '<li><span class="n">' + (i + 1) + '</span>' +
            '<span class="m">' + e.plane + ' · ' + fmt(e.mass, 1) + ' g</span>' +
            '<span class="a">' + angFmt(e.angle) + '</span>' +
            '<span class="sub">r ' + fmt(entryDia(e) / 2, 0) + ' mm' + (eh ? ' · ' + eh : '') + '</span></li>';
        }
      });
      h += '</ul>';
    }
    h += '</div>';
    side.innerHTML = h;
  }

  /* ---------------- çizim: açı kadranı ---------------- */
  function updateHsTable() {
    var mc = num(S.hs.mc), span = num(S.hs.span);
    var me = mc / 2;
    var set = function (k, v) {
      var el = document.querySelector('[data-hs="' + k + '"]');
      if (el) el.innerHTML = v;
    };
    set('mc', isFinite(mc) ? '<b>' + fmt(mc, 1) + ' g</b>' : '—');
    set('me1', isFinite(me) ? '<b>' + fmt(me, 1) + ' g</b>' : '—');
    set('me2', isFinite(me) ? '<b>' + fmt(me, 1) + ' g</b>' : '—');
    set('x1', '−' + fmt(span / 2, 0) + ' mm');
    set('x2', '+' + fmt(span / 2, 0) + ' mm');
  }

  function drawDials() {
    $$('canvas.dial').forEach(function (cv) {
      var angle = num(cv.getAttribute('data-angle'));
      var color = cv.getAttribute('data-color') || '#F9A800';
      var dpr = window.devicePixelRatio || 1;
      var w = cv.clientWidth || 118, h = cv.clientHeight || 118;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      var ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      var cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2 - 14;

      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.strokeStyle = '#4A4A66'; ctx.lineWidth = 1.4; ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.55, 0, Math.PI * 2);
      ctx.strokeStyle = '#35354C'; ctx.lineWidth = 1; ctx.stroke();

      for (var a = 0; a < 360; a += 30) {
        var rad = a * Math.PI / 180;
        var x1 = cx + (R - (a % 90 === 0 ? 7 : 4)) * Math.cos(rad);
        var y1 = cy - (R - (a % 90 === 0 ? 7 : 4)) * Math.sin(rad);
        ctx.beginPath(); ctx.moveTo(cx + R * Math.cos(rad), cy - R * Math.sin(rad));
        ctx.lineTo(x1, y1); ctx.strokeStyle = a % 90 === 0 ? '#6E6C86' : '#3D3D56'; ctx.stroke();
        if (a % 90 === 0) {
          ctx.fillStyle = '#9896A8'; ctx.font = '9.5px system-ui, sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(a + '°', cx + (R + 9) * Math.cos(rad), cy - (R + 9) * Math.sin(rad));
        }
      }

      var ar = angle * Math.PI / 180;
      var ex = cx + (R - 10) * Math.cos(ar), ey = cy - (R - 10) * Math.sin(ar);
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(ex, ey);
      ctx.strokeStyle = color; ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.stroke();
      ctx.beginPath(); ctx.arc(ex, ey, 4.4, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
      ctx.beginPath(); ctx.arc(cx, cy, 2.4, 0, Math.PI * 2); ctx.fillStyle = '#C9C7D4'; ctx.fill();
    });
  }

  /* ============================================================
     hesaplama
     ============================================================ */
  function ensureRigid() {
    var rA = radiusA(), rB = radiusB();
    try {
      if (S.planes === 2) {
        var res = BAL.twoPlane({
          v0: [meas(S.runs.v0[0]), meas(S.runs.v0[1])],
          vA: [meas(S.runs.vA[0]), meas(S.runs.vA[1])],
          vB: [meas(S.runs.vB[0]), meas(S.runs.vB[1])],
          uA: trialU('A'),
          uB: trialU('B')
        });
        var u0 = BAL.residual2(res.alpha, [meas(S.runs.v0[0]), meas(S.runs.v0[1])]);
        S.rigid = { mode: 2, rA: rA, rB: rB, alpha: res.alpha, corr: res.corr, u0: u0, cond: res.cond, check: null };
      } else {
        var one = BAL.single(meas(S.runs.v0[0]), meas(S.runs.vA[0]), trialU('A'));
        S.rigid = {
          mode: 1, rA: rA, rB: rB, alpha1: one.alpha, corr: [one.corr],
          u0: [C.div(meas(S.runs.v0[0]), one.alpha)], check: null
        };
      }
    } catch (e) {
      S.rigid = { error: e.message, rA: rA, rB: rB, check: null };
    }
  }

  function staticUnbalance() {
    var R = S.rigid;
    if (!R || R.error || !R.u0) return NaN;
    if (S.planes === 2) return C.mag(C.add(R.u0[0], R.u0[1]));
    return C.mag(R.u0[0]);
  }

  function evaluateRigid() {
    var R = S.rigid;
    if (!R || R.error) { S.err = 'Önce deneme ölçümlerini tamamlayın.'; return; }
    var v = S.planes === 2
      ? [meas(S.runs.verify[0]), meas(S.runs.verify[1])]
      : [meas(S.runs.verify[0])];
    for (var k = 0; k < S.planes; k++) {
      if (!(num(S.runs.verify[k].a) > 0)) {
        S.err = 'Doğrulama ölçümü: ' + 'AB'[k] + ' genliğini girin.';
        return;
      }
    }
    if (S.part === 'helezon' && !S.tempDone) {
      S.err = 'Önce 10 dk ~100 1/dk sıcaklık dengelemesini yapıp kutuyu işaretleyin.';
      return;
    }
    var rem, add;
    try {
      if (R.mode === 2) {
        rem = BAL.residual2(R.alpha, v);
        add = rem.map(function (u) { return C.neg(u); });
      } else {
        rem = [C.div(v[0], R.alpha1)];
        add = [C.neg(rem[0])];
      }
    } catch (e) {
      S.err = e.message; return;
    }
    var pct = rem.map(function (u, i) {
      var tp = S.planes === 2 ? tolPlane('AB'[i]) : tolPlane();
      return tp > 0 ? C.mag(u) / tp * 100 : NaN;
    });
    var max = Math.max.apply(null, pct.filter(isFinite));
    R.check = {
      rem: rem, add: add, pct: pct,
      max: max, ok: isFinite(max) && max <= 100
    };
    S.err = '';
  }

  function logMain() {
    var R = S.rigid;
    if (!R || R.error) return;
    S.ledger = S.ledger.filter(function (e) { return e.kind !== 'main'; });
    for (var i = 0; i < R.corr.length; i++) {
      var pr = planeRadius('AB'[i]);
      var m = C.mag(R.corr[i]) / pr;
      if (m > 0.001) {
        var ang = C.ang(R.corr[i]);
        S.ledger.push({
          kind: 'main', plane: 'AB'[i], mass: m, angle: ang,
          dia: pr * 2, hole: holeHint(m, ang), note: 'ana düzeltme'
        });
      }
    }
  }

  function logExtra() {
    var R = S.rigid;
    if (!R || !R.check) return;
    for (var i = 0; i < R.check.add.length; i++) {
      var pr = planeRadius('AB'[i]);
      var m = C.mag(R.check.add[i]) / pr;
      if (m > 0.005) {
        var ang = C.ang(R.check.add[i]);
        S.ledger.push({
          kind: 'extra', plane: 'AB'[i], mass: m, angle: ang,
          dia: pr * 2, hole: holeHint(m, ang), note: 'ek ağırlık'
        });
      }
    }
  }

  function ensureHigh() {
    try {
      var U = num(S.hs.mc) * radius();
      var res = BAL.single(
        C.of(num(S.hs.v0.a), S.phase * num(S.hs.v0.p)),
        C.of(num(S.hs.v1.a), S.phase * num(S.hs.v1.p)),
        C.of(U, 0)
      );
      S.high = { alpha: res.alpha, Uc: res.corr, U: U, check: null };
    } catch (e) {
      S.high = { error: e.message, check: null };
    }
  }

  function evaluateHigh() {
    var H = S.high;
    if (!H || H.error) { S.err = 'Önce A1 / A2 ölçümlerini tamamlayın.'; return; }
    if (!(num(S.hs.ver.a) > 0)) { S.err = 'Doğrulama genliğini girin.'; return; }
    var v = C.of(num(S.hs.ver.a), S.phase * num(S.hs.ver.p));
    var rem, add;
    try {
      rem = C.div(v, H.alpha);
      add = C.neg(rem);
    } catch (e) {
      S.err = e.message; return;
    }
    var t = tol().modal;
    var pct = t > 0 ? C.mag(rem) / t * 100 : NaN;
    H.check = { rem: rem, add: add, pct: pct, ok: isFinite(pct) && pct <= 100 };
    S.err = '';
  }

  function logModal(kind) {
    var H = S.high;
    if (!H || (!H.check && kind !== 'base')) return;
    var U = kind === 'base' ? C.mag(H.Uc) : C.mag(H.check.add);
    var a = kind === 'base' ? C.ang(H.Uc) : C.ang(H.check.add);
    var r = radius();
    if (kind === 'base') S.ledger = S.ledger.filter(function (e) { return e.kind !== kind; });
    if (U / r > 0.001) {
      S.ledger.push({
        kind: kind, modal: true,
        center: { m: U / r, ang: a },
        ends: { m: U / (2 * r), ang: a + 180, x: num(S.hs.span) / 2 },
        dia: r * 2, hole: holeHint(U / r, a),
        note: kind === 'base' ? 'modal düzeltme' : 'ek modal'
      });
    }
  }

  /* ---------------- 2. modal kademe (hız 2) ---------------- */
  function s2Eval() {
    var s2 = S.hs.s2;
    var H = S.high;
    if (!H || H.error || !H.alpha) { S.err = 'Önce hız 1 modal düzeltmesini tamamlayın.'; return; }
    if (!(num(s2.n) > 0)) { S.err = 'Esnek balans devri 2’yi girin.'; return; }
    if (!(num(s2.n) > num(S.hs.nbal))) { S.err = 'Hız 2, hız 1’den büyük olmalı.'; return; }
    if (!(num(s2.base.a) > 0)) { S.err = 'A3 genliğini girin.'; return; }
    var t = tol().modal;
    var rem = C.div(C.of(num(s2.base.a), S.phase * num(s2.base.p)), H.alpha);
    var pct = t > 0 ? C.mag(rem) / t * 100 : NaN;
    s2.checked = true;
    s2.baseRem = rem;
    s2.basePct = pct;
    s2.baseOk = isFinite(pct) && pct <= 100;
    S.err = '';
  }

  function s2Calc() {
    var s2 = S.hs.s2;
    if (!(num(s2.base.a) > 0)) { S.err = 'Önce A3 genliğini girin.'; return; }
    if (!(num(s2.trialM) > 0)) { S.err = '2. deneme ağırlığını girin (g).'; return; }
    if (!(num(s2.trial.a) > 0)) { S.err = 'A4 genliğini girin.'; return; }
    try {
      var U2 = num(s2.trialM) * radius();
      var res = BAL.single(
        C.of(num(s2.base.a), S.phase * num(s2.base.p)),
        C.of(num(s2.trial.a), S.phase * num(s2.trial.p)),
        C.of(U2, 0)
      );
      s2.alpha = res.alpha;
      s2.corr = res.corr;
      s2.applied = false;
      s2.ver = { a: '', p: '' };
      s2.check = null;
      S.err = '';
    } catch (e) {
      s2.alpha = null;
      s2.corr = null;
      S.err = e.message;
    }
  }

  function s2Verify() {
    var s2 = S.hs.s2;
    if (!s2.alpha) { S.err = 'Önce 2. etki katsayısını hesaplayın.'; return; }
    if (!(num(s2.ver.a) > 0)) { S.err = 'Hız 2 doğrulama genliğini girin.'; return; }
    var v = C.of(num(s2.ver.a), S.phase * num(s2.ver.p));
    var rem, add;
    try {
      rem = C.div(v, s2.alpha);
      add = C.neg(rem);
    } catch (e) { S.err = e.message; return; }
    var t = tol().modal;
    var pct = t > 0 ? C.mag(rem) / t * 100 : NaN;
    s2.check = { rem: rem, add: add, pct: pct, ok: isFinite(pct) && pct <= 100 };
    S.err = '';
  }

  function logModal2(kind) {
    var s2 = S.hs.s2;
    if (!s2 || !s2.alpha) return;
    var U, a;
    if (kind === 'base') {
      U = C.mag(s2.corr); a = C.ang(s2.corr);
    } else {
      if (!s2.check) return;
      U = C.mag(s2.check.add); a = C.ang(s2.check.add);
    }
    var r = radius();
    var key = kind === 'base' ? 'modal2base' : 'modal2extra';
    if (kind === 'base') S.ledger = S.ledger.filter(function (e) { return e.kind !== key; });
    if (U / r > 0.001) {
      S.ledger.push({
        kind: key, modal: true, stage: 2,
        center: { m: U / r, ang: a },
        ends: { m: U / (2 * r), ang: a + 180, x: num(S.hs.span) / 2 },
        dia: r * 2, hole: holeHint(U / r, a),
        note: kind === 'base' ? '2. modal düzeltme' : '2. ek modal'
      });
    }
  }

  function clearFin() {
    S.hs.fin = { n: '', a: '' };
  }

  function resetStage2() {
    var keep = { n: S.hs.s2.n, trialM: S.hs.s2.trialM };
    S.hs.s2 = fresh().hs.s2;
    S.hs.s2.n = keep.n;
    S.hs.s2.trialM = keep.trialM;
  }

  /* ============================================================
     gezinme + olaylar
     ============================================================ */
  function validate(k) {
    if (k === 'prep') {
      var n = PREP.filter(function (p) { return S.prep[p.k]; }).length;
      if (n < PREP.length) return 'Hazırlık maddelerinin hepsi işaretlenmeli (' + n + ' / ' + PREP.length + ').';
    }
    if (k === 'rotor') {
      if (!(num(S.rotor.mass) > 0)) return 'Rotor kütlesini girin (kg).';
      if (!(num(S.rotor.service) > 0)) return 'İşletme devrini girin (1/dk, tolerans hesabı).';
      if (!(num(S.rotor.speed) > 0)) return 'Düşük hız balans devrini girin (1/dk).';
      if (num(S.rotor.service) <= num(S.rotor.speed)) return 'İşletme devri, düşük hız balans devrinden büyük olmalı.';
      if (S.rotor.uallow !== '' && !(num(S.rotor.uallow) > 0)) return 'Çizimdeki izin verilen değer 0’dan büyük olmalı (boş bırakabilirsiniz).';
    }
    if (k === 'geometry') {
      var L = num(S.rotor.L), cA = num(S.rotor.cgA);
      if (!(L > 0)) return 'Yataklar arası L mesafesini girin (mm).';
      if (!(cA > 0)) return 'A yatağı – kütle merkezi mesafesini girin (mm).';
      if (cA >= L) return 'Kütle merkezi A yatağı ile B yatağı arasında olmalı (A < L).';
      if (!(radiusA() > 0)) return 'A düzlemi yarıçapını girin (r1, mm).';
      if (S.planes === 2 && !(radiusB() > 0)) return 'B düzlemi yarıçapını girin (r2, mm).';
      var hn = num(S.rotor.holes);
      if (S.rotor.holes !== '' && !(hn >= 2)) return 'Delik sayısı boş veya en az 2 olmalı.';
    }
    if (k === 'v0') {
      for (var i = 0; i < S.planes; i++) {
        if (!(num(S.runs.v0[i].a) > 0)) return 'Boş ölçüm: ' + 'AB'[i] + ' genliğini girin.';
      }
    }
    if (k === 'trialA') {
      if (!(num(S.trial.mA) > 0)) return 'A düzlemine takacağınız deneme ağırlığını girin.';
      for (var j = 0; j < S.planes; j++) {
        if (!(num(S.runs.vA[j].a) > 0)) return 'A denemesi sonrası ' + 'AB'[j] + ' genliğini girin.';
      }
    }
    if (k === 'trialB') {
      if (!(num(S.trial.mB) > 0)) return 'B düzlemine takacağınız deneme ağırlığını girin.';
      for (var m = 0; m < 2; m++) {
        if (!(num(S.runs.vB[m].a) > 0)) return 'B denemesi sonrası ' + 'AB'[m] + ' genliğini girin.';
      }
    }
    if (k === 'hsSetup') {
      if (!(num(S.hs.ncr) > 0)) return '1. kritik devri girin.';
      if (!(num(S.hs.nbal) > 0)) return 'Esnek balans devri 1’i girin.';
      if (num(S.hs.nbal) >= num(S.hs.ncr)) return 'Balans devri kritik devrin altında olmalı.';
      if (num(S.hs.nbal) <= num(S.rotor.speed)) return 'Yüksek hız devri, düşük hız balans devrinden büyük olmalı.';
    }
    if (k === 'hsA1') {
      if (!(num(S.hs.v0.a) > 0)) return 'A1 genliğini girin.';
    }
    if (k === 'hsTrial') {
      if (!(num(S.hs.mc) > 0)) return 'Merkez deneme ağırlığını girin (g).';
      if (!(num(S.hs.span) > 0)) return 'Uç ağırlıklar arası mesafeyi girin.';
      if (!(num(S.hs.v1.a) > 0)) return 'A2 genliğini girin.';
    }
    if (k === 'hsStage2') {
      var s2 = S.hs.s2;
      if (!(num(s2.n) > 0)) return 'Esnek balans devri 2’yi girin (1/dk).';
      if (!(num(s2.n) > num(S.hs.nbal))) return 'Hız 2, hız 1’den büyük olmalı.';
      if (!(s2.baseOk || (s2.check && s2.check.ok))) return 'Önce hız 2 ölçümünü değerlendirin.';
      if (!(num(S.hs.fin.n) > 0)) return 'Final run-up devrini girin (1/dk).';
      if (!(num(S.hs.fin.a) > 0)) return 'Final run-up genliğini girin.';
    }
    return '';
  }

  function go(step) {
    S.step = Math.max(0, Math.min(step, steps().length - 1));
    S.err = '';
    render();
  }

  function nextStep() {
    var k = curKey();
    var msg = validate(k);
    if (msg) { S.err = msg; render(); return; }
    S.err = '';

    if (k === 'trialA' || k === 'trialB') {
      if (S.step + 1 < steps().length && steps()[S.step + 1] === 'correct') {
        ensureRigid();
      }
    }
    if (k === 'hsTrial') ensureHigh();

    if (S.step < steps().length - 1) { S.step++; render(); }
  }

  function resetComputed() {
    S.rigid = null;
    S.high = null;
    S.hs.s2 = fresh().hs.s2;
    S.err = '';
  }

  function resetAll(keepPart) {
    var part = S.part;
    S = fresh();
    S.date = today();
    if (keepPart) S.part = part;
    S.step = S.part ? 1 : 0;
    render();
  }

  function loadDemo(part) {
    S = fresh();
    S.date = today();
    S.part = part;
    S.planes = 2;
    S.prep = { shafts: true, mount: true, drive: true, cab: true, meas: true, safe: true };
    S.rotor = {
      mass: '380', service: '3650', speed: '900', grade: '2.5',
      rA: '117', rB: '228', rModal: '150',
      L: '2070', cgA: '1100',
      a: '240', b: '1600', c: '230',
      holes: '12', off: '0', uallow: '', dia: '300'
    };
    S.trial = { mA: '20', aA: '0', mB: '20', aB: '0' };
    S.runs.v0 = [{ a: '12,4', p: '47' }, { a: '9,8', p: '212' }];
    S.runs.vA = [{ a: '20,35', p: '14,1' }, { a: '9,09', p: '190,4' }];
    S.runs.vB = [{ a: '15,34', p: '49,5' }, { a: '10,47', p: '274,3' }];
    S.runs.verify = [{ a: '1,18', p: '90,4' }, { a: '0,97', p: '253,5' }];
    S.tempDone = true;
    if (part === 'helezon') {
      S.hs = Object.assign(S.hs, {
        ncr: '1800', nbal: '1250', mc: '', span: '1200',
        v0: { a: '40', p: '30' }, v1: { a: '41,8', p: '17,2' }, ver: { a: '1,2', p: '45' },
        fin: { n: '1580', a: '1,05' }
      });
      S.hs.s2.n = '1580';
      S.hs.s2.base = { a: '2,0', p: '60' };
      ensureRigid();
      var sug = centerSuggestion();
      if (sug) S.hs.mc = fmt(sug.mid, 1);
    } else {
      ensureRigid();
    }
    S.step = 2; // rotor adımı
    render();
  }

  /* ---------------- yazdırma ---------------- */
  function printSheet() {
    var t = tol(), g = geom();
    var rows = S.ledger.map(function (e, i) {
      if (e.modal) {
        var ph = entryHole(e);
        return '<tr><td>' + (i + 1) + '</td><td>' + (e.stage === 2 ? 'Modal 2' : 'Modal') + '</td><td>' + fmt(e.center.m, 1) + ' g</td><td>' +
          angFmt(e.center.ang) + '</td><td>r ' + fmt(entryDia(e) / 2, 0) + ' mm' + (ph ? ' · ' + esc(ph) : '') + ' · uçlar ' + fmt(e.ends.m, 1) + ' g @ ' + angFmt(e.ends.ang) +
          (isFinite(e.ends.x) ? ' (±' + fmt(e.ends.x, 0) + ' mm)' : '') + '</td><td>' + esc(e.note || '') + '</td></tr>';
      }
      return '<tr><td>' + (i + 1) + '</td><td>' + e.plane + '</td><td>' + fmt(e.mass, 1) + ' g</td><td>' +
        angFmt(e.angle) + '</td><td>r ' + fmt(entryDia(e) / 2, 0) + ' mm' + (entryHole(e) ? ' · ' + esc(entryHole(e)) : '') + '</td><td>' + esc(e.note || '') + '</td></tr>';
    }).join('');

    var chk = S.rigid && S.rigid.check;
    var hchk = S.high && S.high.check;
    var res = [];
    if (chk) res.push((S.planes === 2 ? 'A/B kalan: ' : 'Kalan: ') + chk.rem.map(function (u, i) {
      return 'AB'[i] + ' ' + smart(C.mag(u)) + ' g·mm (%' + fmt(chk.pct[i], 0) + ')';
    }).join(' · '));
    if (hchk) res.push('Modal kalan (hız 1): ' + smart(C.mag(hchk.rem)) + ' g·mm (%' + fmt(hchk.pct, 0) + ')');
    var s2chk = S.hs.s2 && S.hs.s2.check;
    if (s2chk) res.push('Modal kalan (hız 2): ' + smart(C.mag(s2chk.rem)) + ' g·mm (%' + fmt(s2chk.pct, 0) + ')');

    var fin = '';
    if (num(S.hs.fin.n) > 0 || num(S.hs.fin.a) > 0) {
      fin = '<p class="muted"><b>Final run-up:</b> ' +
        (num(S.hs.fin.n) > 0 ? fmt(num(S.hs.fin.n), 0) + ' 1/dk' : '—') +
        (num(S.hs.fin.a) > 0 ? ' · ' + fmt(num(S.hs.fin.a), 2) + ' ' + esc(S.unit) : '') + '</p>';
    }

    $('#printRoot').innerHTML =
      '<h1>Balans Protokolü</h1>' +
      '<p class="muted">' + dateTR() + (S.part ? ' · ' + (S.part === 'helezon' ? 'Helezon' : 'Tambur') : '') +
      ' · Yöntem: Polat Makina balans prosedürü (03.2024)</p>' +
      '<h2>Parça ve tolerans</h2>' +
      '<div class="kv">' +
      '<div><b>Kütle:</b> ' + fmt(num(S.rotor.mass), 1) + ' kg</div>' +
      '<div><b>İşletme devri:</b> ' + fmt(num(S.rotor.service), 0) + ' 1/dk</div>' +
      '<div><b>Düşük hız balans:</b> ' + fmt(num(S.rotor.speed), 0) + ' 1/dk</div>' +
      '<div><b>Kalite:</b> ' + (num(S.rotor.uallow) > 0 ? 'çizim değeri' : 'G ' + fmt(parseFloat(S.rotor.grade), 1)) + '</div>' +
      '<div><b>L:</b> ' + fmt(g.L, 0) + ' mm</div>' +
      '<div><b>A–CG:</b> ' + fmt(g.cgA, 0) + ' mm</div>' +
      '<div><b>B–CG:</b> ' + fmt(g.cgB, 0) + ' mm</div>' +
      '<div><b>A yarıçapı r1:</b> ' + fmt(radiusA(), 0) + ' mm</div>' +
      '<div><b>B yarıçapı r2:</b> ' + fmt(radiusB(), 0) + ' mm</div>' +
      (S.planes === 2
        ? '<div><b>A izin:</b> ' + smart(tolPlane('A')) + ' g·mm · ' + fmt(allowedMass('A'), 1) + ' g</div>' +
          '<div><b>B izin:</b> ' + smart(tolPlane('B')) + ' g·mm · ' + fmt(allowedMass('B'), 1) + ' g</div>'
        : '<div><b>İzin verilen:</b> ' + smart(tolPlane()) + ' g·mm · ' + fmt(allowedMass('A'), 1) + ' g</div>') +
      (num(S.rotor.a) > 0 && num(S.rotor.b) > 0 && num(S.rotor.c) > 0
        ? '<div><b>a/b/c:</b> ' + fmt(num(S.rotor.a), 0) + ' / ' + fmt(num(S.rotor.b), 0) + ' / ' + fmt(num(S.rotor.c), 0) + ' mm</div>' : '') +
      (S.part === 'helezon' && num(S.hs.ncr) > 0 ? '<div><b>n<sub>cr1</sub>:</b> ' + fmt(num(S.hs.ncr), 0) + ' 1/dk</div>' : '') +
      (S.part === 'helezon' && num(S.hs.nbal) > 0 ? '<div><b>Esnek balans devri 1:</b> ' + fmt(num(S.hs.nbal), 0) + ' 1/dk</div>' : '') +
      (S.part === 'helezon' && num(S.hs.s2.n) > 0 ? '<div><b>Esnek balans devri 2:</b> ' + fmt(num(S.hs.s2.n), 0) + ' 1/dk</div>' : '') +
      (S.part === 'helezon' && isFinite(t.modal) ? '<div><b>Modal tolerans:</b> ' + smart(t.modal) + ' g·mm</div>' : '') +
      '</div>' +
      '<h2>Hazırlık</h2>' +
      '<p class="muted">Tool milleri (press fit, diklik), montaj ve TRC seviyesi (&lt; 0,2 mm/m), cıvatalar, CAB ayarı (a/c yatak içinden ~%22), ölçüm ayarı (run-up, bekleme 3 s) tamamlandı.</p>' +
      '<h2>Takılan ağırlıklar (sıra ile)</h2>' +
      '<p class="muted">Numaralar takma sırasıdır. Aynı düzlemde birden fazla satır varsa ağırlıklar toplanır. ' +
      (S.part === 'helezon' ? 'Kaynak makine dışında yapıldı.' : 'Ağırlıklar güvenli şekilde sabitlendi.') + '</p>' +
      '<table><thead><tr><th>#</th><th>Düzlem</th><th>Ağırlık</th><th>Açı</th><th>Yarıçap / delik</th><th>Not</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="6">Kayıt yok</td></tr>') + '</tbody></table>' +
      '<h2>Sonuç</h2>' +
      '<p class="sum">' + (res.join('<br>') || 'Doğrulama ölçümü yapılmadı.') + '</p>' +
      (S.part === 'helezon' && S.hs.nbal ? '<p class="muted"><b>Yüksek hız:</b> hız 1 ' + fmt(num(S.hs.nbal), 0) +
        ' 1/dk · A1 ' + fmt(num(S.hs.v0.a), 2) + ' ' + esc(S.unit) + ' · A2 ' + fmt(num(S.hs.v1.a), 2) + ' ' + esc(S.unit) +
        (num(S.hs.s2.n) > 0 ? ' · hız 2 ' + fmt(num(S.hs.s2.n), 0) + ' 1/dk · A3 ' + fmt(num(S.hs.s2.base.a), 2) + ' ' + esc(S.unit) : '') + '</p>' : '') +
      fin +
      '<p class="muted">Sıcaklık dengelemesi: ' + (S.tempDone ? 'yapıldı (10 dk ~100 1/dk)' : '—') +
      ' · Faz yönü: ' + (S.phase === 1 ? 'kütle açısıyla aynı yönde' : 'ters yönde') +
      ' · Birim: ' + esc(S.unit) + '.</p>' +
      '<p class="muted">Ağırlıkları güvenli şekilde sabitleyin; yüksek hızda muhafazayı ve devir limitini kontrol edin.</p>' +
      '<div class="sign"><div>Hazırlayan</div><div>Kontrol</div><div>Onay</div></div>';

    setTimeout(function () { window.print(); }, 80);
  }

  /* ---------------- render ---------------- */
  var VIEWS = {
    type: viewType, prep: viewPrep, rotor: viewRotor, geometry: viewGeometry,
    v0: viewV0, trialA: viewTrialA, trialB: viewTrialB,
    correct: viewCorrect, verify: viewVerify,
    hsSetup: viewHsSetup, hsA1: viewHsA1, hsTrial: viewHsTrial, hsCorrect: viewHsCorrect, hsVerify: viewHsVerify,
    hsStage2: viewHsStage2,
    result: viewResult
  };

  function phaseName(key, list) {
    if (!S.part) return '';
    if (key === 'type' || key === 'prep') return 'Hazırlık';
    if (S.part === 'helezon' && list.indexOf(key) >= list.indexOf('hsSetup')) return 'Yüksek hız';
    return 'Düşük hız';
  }

  function render() {
    var list = steps();
    var key = list[S.step];

    document.getElementById('stepLabel').textContent = S.part
      ? 'Adım ' + (S.step + 1) + ' / ' + list.length
      : 'Başlangıç';
    var ph = document.getElementById('phaseLabel');
    if (ph) ph.textContent = phaseName(key, list);
    document.getElementById('barFill').style.width = (S.part && list.length > 1 ? (S.step / (list.length - 1)) * 100 : 0) + '%';

    var badge = document.getElementById('partBadge');
    if (S.part) {
      badge.hidden = false;
      badge.textContent = S.part === 'helezon' ? 'Helezon' : 'Tambur';
    } else badge.hidden = true;
    document.getElementById('btnNew').hidden = !S.part;

    var body = VIEWS[key] ? VIEWS[key]() : '';
    stage.innerHTML = '<div class="step">' + body + '</div>';
    renderSide();
    drawDials();
    save();
  }

  function renderKeepFocus(name) {
    render();
    var el = document.querySelector('[name="' + name + '"]');
    if (el) {
      el.focus();
      try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) { /* yok say */ }
    }
  }

  /* ---------------- olaylar ---------------- */
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (!el || !el.name) return;
    if (S.err) {
      S.err = '';
      var box = document.querySelector('.err');
      if (box) box.remove();
    }
    setPath(el.name, el.name === 'phase' ? Number(el.value) : el.value);

    var redraw = false;
    if (/^runs\.verify\./.test(el.name) && S.rigid && S.rigid.check) { S.rigid.check = null; redraw = true; }
    if ((el.name === 'hs.ver.a' || el.name === 'hs.ver.p') && S.high && S.high.check) { S.high.check = null; redraw = true; }
    if ((/^hs\.s2\.base\./.test(el.name) || el.name === 'hs.s2.n')) {
      var q2 = S.hs.s2;
      if (q2.checked || q2.alpha || q2.check) {
        q2.checked = false; q2.baseOk = false; q2.basePct = NaN; q2.baseRem = null;
        q2.alpha = null; q2.corr = null; q2.applied = false; q2.check = null;
        redraw = true;
      }
    }
    if ((/^hs\.s2\.trial\./.test(el.name) || el.name === 'hs.s2.trialM')) {
      var q3 = S.hs.s2;
      if (q3.alpha || q3.corr || q3.check || q3.applied) {
        q3.alpha = null; q3.corr = null; q3.applied = false; q3.check = null;
        redraw = true;
      }
    }
    if ((el.name === 'hs.s2.ver.a' || el.name === 'hs.s2.ver.p') && S.hs.s2.check) {
      S.hs.s2.check = null; redraw = true;
    }

    if (el.name === 'unit' || el.name === 'phase') { save(); return; }
    if (el.name === 'hs.mc' || el.name === 'hs.span') {
      updateHsTable();
      if (S.hs.v1.a || S.hs.v1.p) {
        S.hs.v1 = { a: '', p: '' };
        var v1a = document.querySelector('[name="hs.v1.a"]');
        var v1p = document.querySelector('[name="hs.v1.p"]');
        if (v1a) v1a.value = '';
        if (v1p) v1p.value = '';
      }
      save();
      return;
    }
    if (/^rotor\./.test(el.name)) {
      updateTargets();
      renderSide();
    }
    if (redraw) { renderKeepFocus(el.name); return; }
    save();
  });

  document.addEventListener('change', function (e) {
    var el = e.target;
    if (!el) return;
    if (el.matches('[data-prep]')) {
      S.prep[el.getAttribute('data-prep')] = !!el.checked;
      updatePrepCount();
      save();
      return;
    }
    if (el.matches('[data-temp]')) {
      S.tempDone = !!el.checked;
      if (!S.tempDone && S.rigid && S.rigid.check) {
        S.rigid.check = null;
        save();
        render();
        return;
      }
      save();
      return;
    }
  });

  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]');
    if (!b) return;
    var act = b.getAttribute('data-act');

    if (act === 'part') {
      S.part = b.getAttribute('data-part');
      S.planes = 2;
      S.date = S.date || today();
      resetComputed();
      S.ledger = [];
      S.step = 1;
      render();
      return;
    }
    if (act === 'planes') {
      S.planes = parseInt(b.getAttribute('data-v'), 10);
      resetComputed();
      S.ledger = [];
      render();
      return;
    }
    if (act === 'prepall') {
      PREP.forEach(function (p) { S.prep[p.k] = true; });
      $$('[data-prep]').forEach(function (cb) { cb.checked = true; });
      updatePrepCount();
      save();
      return;
    }
    if (act === 'back') { go(S.step - 1); return; }
    if (act === 'next') { nextStep(); return; }
    if (act === 'evaluate') { evaluateRigid(); render(); return; }
    if (act === 'applycorrect') { logMain(); S.step = steps().indexOf('verify'); S.err = ''; render(); return; }
    if (act === 'applyextra') {
      logExtra();
      S.runs.verify = [{ a: '', p: '' }, { a: '', p: '' }];
      S.rigid.check = null;
      S.tempDone = false;
      S.err = '';
      render();
      return;
    }
    if (act === 'hsevaluate') { evaluateHigh(); render(); return; }
    if (act === 'hsapply') { logModal('base'); S.step = steps().indexOf('hsVerify'); S.err = ''; render(); return; }
    if (act === 'hsextra') {
      logModal('extra');
      S.hs.ver = { a: '', p: '' };
      S.high.check = null;
      S.err = '';
      render();
      return;
    }
    if (act === 's2eval') { s2Eval(); render(); return; }
    if (act === 's2calc') { s2Calc(); render(); return; }
    if (act === 's2apply') {
      logModal2('base');
      S.hs.s2.applied = true;
      S.err = '';
      render();
      return;
    }
    if (act === 's2verify') { s2Verify(); render(); return; }
    if (act === 's2extra') {
      logModal2('extra');
      S.hs.s2.ver = { a: '', p: '' };
      S.hs.s2.check = null;
      S.err = '';
      render();
      return;
    }
    if (act === 'print') { printSheet(); return; }
    if (act === 'new') {
      if (confirm('Yeni parçaya geçilsin mi? Bu parçanın kaydı silinecek.')) resetAll(false);
      return;
    }
    if (act === 'demo') { loadDemo(b.getAttribute('data-part')); return; }
  });

  document.getElementById('btnNew').addEventListener('click', function () {
    if (confirm('Yeni parçaya geçilsin mi? Bu parçanın kaydı silinecek.')) resetAll(false);
  });

  /* ---------------- başlat ---------------- */
  var restored = load();
  if (!S.date) S.date = today();
  if (restored && S.step > 0 && !S.part) S.step = 0;
  render();
})();
