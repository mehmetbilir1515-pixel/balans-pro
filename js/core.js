/* ============================================================
   BALANS PRO — çekirdek hesaplama kütüphanesi
   Karmaşık (kompleks) vektör matematiği + balans formülleri
   ============================================================ */
(function (global) {
  'use strict';

  var RAD = Math.PI / 180;
  var DEG = 180 / Math.PI;

  /* ---------- kompleks vektör ---------- */
  var C = {
    of: function (mag, angDeg) {
      return { re: mag * Math.cos(angDeg * RAD), im: mag * Math.sin(angDeg * RAD) };
    },
    add: function (a, b) { return { re: a.re + b.re, im: a.im + b.im }; },
    sub: function (a, b) { return { re: a.re - b.re, im: a.im - b.im }; },
    mul: function (a, b) {
      return { re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re };
    },
    div: function (a, b) {
      var d = b.re * b.re + b.im * b.im;
      if (Math.abs(d) < 1e-14) throw new Error('Sıfıra bölme (vektör)');
      return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
    },
    scale: function (a, k) { return { re: a.re * k, im: a.im * k }; },
    neg: function (a) { return { re: -a.re, im: -a.im }; },
    mag: function (a) { return Math.hypot(a.re, a.im); },
    ang: function (a) {
      var x = Math.atan2(a.im, a.re) * DEG;
      return ((x % 360) + 360) % 360;
    }
  };

  /* ---------- sayı biçimlendirme (tr-TR) ---------- */
  function fmt(x, d) {
    if (d === undefined) d = 2;
    if (!Number.isFinite(x)) return '—';
    try {
      return new Intl.NumberFormat('tr-TR', {
        minimumFractionDigits: d, maximumFractionDigits: d
      }).format(x);
    } catch (e) { return x.toFixed(d); }
  }
  function fmtSmart(x) {
    if (!Number.isFinite(x)) return '—';
    var a = Math.abs(x);
    if (a === 0) return '0';
    if (a >= 10000) return fmt(x, 0);
    if (a >= 1000) return fmt(x, 0);
    if (a >= 100) return fmt(x, 1);
    if (a >= 1) return fmt(x, 2);
    if (a >= 0.01) return fmt(x, 3);
    if (a >= 0.0001) return fmt(x, 5);
    if (a < 0.001) return fmt(0, 3);
    return x.toExponential(2).replace('.', ',');
  }
  function angFmt(a) {
    if (!Number.isFinite(a)) return '—';
    return fmt(((a % 360) + 360) % 360, 1) + '°';
  }

  /* ---------- izin verilen kalan dengesizlik (ISO 21940-11) ---------- */
  function tolerance(o) {
    var mass = Math.max(0, o.mass || 0);
    var speed = Math.max(0, o.speed || 0);
    var grade = Math.max(0, o.grade || 0);
    var a = Math.max(0, o.a || 0);
    var b = Math.max(0, o.b || 0);
    var share = Number.isFinite(o.share) ? o.share : 50;

    var eper = speed > 0 ? (9549.2958 * grade) / speed : NaN;   // g·mm/kg = µm
    var Uper = Number.isFinite(eper) ? eper * mass : NaN;        // g·mm
    var L = a + b;
    var UperA = Number.isFinite(Uper) ? (L > 0 ? Uper * b / L : Uper / 2) : NaN;
    var UperB = Number.isFinite(Uper) ? (L > 0 ? Uper * a / L : Uper / 2) : NaN;
    var modal = Number.isFinite(Uper) ? Uper * share / 100 : NaN;
    var omega = speed * 2 * Math.PI / 60;
    var force = Number.isFinite(Uper) ? Uper * 1e-6 * omega * omega : NaN;

    return {
      eper: eper, eperUm: eper, Uper: Uper, UperA: UperA, UperB: UperB,
      modal: modal, share: share, force: force, omega: omega,
      modeCount: o.modes || 0
    };
  }

  /* ---------- kütle <-> dengesizlik ---------- */
  function massForU(U, r) { return (r > 0) ? U / r : NaN; }
  function uForMass(m, r) { return m * r; }

  /* ---------- tek düzlem etki katsayısı ---------- */
  function single(v0, v1, uTrial) {
    var du = C.sub(v1, v0);
    var alpha = C.div(du, uTrial);          // tepki / (g·mm)
    var corr = C.div(C.neg(v0), alpha);     // g·mm
    return { alpha: alpha, corr: corr, delta: du };
  }

  /* ---------- 2x2 kompleks matris ---------- */
  function matInv2(A) {
    var det = C.sub(C.mul(A[0][0], A[1][1]), C.mul(A[0][1], A[1][0]));
    if (C.mag(det) < 1e-14) throw new Error('Etki katsayısı matrisi tekil (ölçümler yetersiz).');
    return [
      [C.div(A[1][1], det), C.div(C.neg(A[0][1]), det)],
      [C.div(C.neg(A[1][0]), det), C.div(A[0][0], det)]
    ];
  }
  function matVec2(A, v) {
    return [
      C.add(C.mul(A[0][0], v[0]), C.mul(A[0][1], v[1])),
      C.add(C.mul(A[1][0], v[0]), C.mul(A[1][1], v[1]))
    ];
  }
  function frob(A) {
    var s = 0;
    for (var i = 0; i < A.length; i++) for (var j = 0; j < A[i].length; j++) {
      s += A[i][j].re * A[i][j].re + A[i][j].im * A[i][j].im;
    }
    return Math.sqrt(s);
  }

  /* ---------- 2 düzlem etki katsayısı yöntemi ---------- */
  function twoPlane(o) {
    var v0 = o.v0, vA = o.vA, vB = o.vB, uA = o.uA, uB = o.uB;
    if (C.mag(uA) < 1e-12 || C.mag(uB) < 1e-12) {
      throw new Error('Deneme kütlesi / yarıçapı sıfır olamaz.');
    }
    var A = [
      [C.div(C.sub(vA[0], v0[0]), uA), C.div(C.sub(vB[0], v0[0]), uB)],
      [C.div(C.sub(vA[1], v0[1]), uA), C.div(C.sub(vB[1], v0[1]), uB)]
    ];
    var invA = matInv2(A);
    var corr = matVec2(invA, [C.neg(v0[0]), C.neg(v0[1])]);
    var cond = frob(A) * frob(invA);
    return { alpha: A, inv: invA, corr: corr, cond: cond };
  }

  function residual2(alpha, v) {
    var inv = matInv2(alpha);
    return matVec2(inv, v);
  }

  /* ---------- 3 ağırlık seti (1. eğilme modu) ---------- */
  function threeWeight(o) {
    var U = Math.max(0, o.U || 0);
    var rc = o.rc, ro = o.ro, theta = o.theta || 0;
    var xc = o.xc || 0, x1 = o.x1 || 0, x2 = o.x2 || 0;
    if (!(rc > 0) || !(ro > 0)) throw new Error('Yarıçaplar sıfırdan büyük olmalı.');

    var items = [
      { label: 'Merkez ağırlık', m: U / rc, ang: theta, r: rc, x: xc, sign: '+' },
      { label: 'Uç ağırlık 1', m: U / (2 * ro), ang: theta + 180, r: ro, x: x1, sign: '−' },
      { label: 'Uç ağırlık 2', m: U / (2 * ro), ang: theta + 180, r: ro, x: x2, sign: '−' }
    ];

    var stat = { re: 0, im: 0 }, coup = { re: 0, im: 0 };
    items.forEach(function (it) {
      var u = C.scale(C.of(1, it.ang), it.m * it.r);
      stat = C.add(stat, u);
      coup = C.add(coup, C.scale(u, it.x - xc));
    });

    var dmax = Math.max(Math.abs(x1 - xc), Math.abs(x2 - xc), 1);
    return {
      items: items, U: U,
      static: stat, couple: coup,
      staticRatio: U > 0 ? C.mag(stat) / U : NaN,
      coupleRatio: U > 0 ? C.mag(coup) / (U * dmax) : NaN,
      symmetric: Math.abs((x1 + x2) / 2 - xc) < 1e-6 * Math.max(1, Math.abs(xc))
    };
  }

  /* ---------- deliklere bölme (eşit açılı) ---------- */
  function splitHoles(o) {
    var mass = o.mass, angle = ((o.angle % 360) + 360) % 360;
    var n = Math.max(1, Math.round(o.n || 0));
    var offset = o.offset || 0;
    var res = o.resolution || 0;
    var step = 360 / n;

    var rel = ((angle - offset) % 360 + 360) % 360;
    var i = Math.floor(rel / step);
    var th1 = offset + i * step;
    var th2 = th1 + step;
    var frac = rel - i * step;

    var sinStep = Math.sin(step * RAD);
    var m1 = Math.abs(sinStep) < 1e-12 ? mass : mass * Math.sin((step - frac) * RAD) / sinStep;
    var m2 = Math.abs(sinStep) < 1e-12 ? 0 : mass * Math.sin(frac * RAD) / sinStep;
    if (step > 180) { m1 = mass; m2 = 0; }

    var m1r = res > 0 ? Math.round(m1 / res) * res : m1;
    var m2r = res > 0 ? Math.round(m2 / res) * res : m2;

    var target = C.of(mass, angle);
    var actual = C.add(C.of(m1r, th1), C.of(m2r, th2));
    var err = C.sub(target, actual);

    return {
      n: n, step: step, offset: offset,
      th1: ((th1 % 360) + 360) % 360,
      th2: ((th2 % 360) + 360) % 360,
      m1: m1, m2: m2, m1r: m1r, m2r: m2r,
      residual: err, residualMag: C.mag(err),
      targetMass: mass, targetAngle: angle
    };
  }

  /* ---------- statik + moment (düzeltme planı) ---------- */
  function planTotals(rows) {
    var stat = { re: 0, im: 0 }, coup = { re: 0, im: 0 }, totalMass = 0;
    rows.forEach(function (r) {
      var m = (r.type === 'remove' ? -1 : 1) * (r.mass || 0);
      var u = C.scale(C.of(1, r.angle || 0), m * (r.r || 0));
      stat = C.add(stat, u);
      coup = C.add(coup, C.scale(u, r.x || 0));
      totalMass += Math.abs(m);
    });
    return { static: stat, couple: coup, mass: totalMass };
  }

  /* ---------- esneklik testi yorumu ---------- */
  function flexibility(ratio) {
    if (!Number.isFinite(ratio) || ratio <= 0) {
      return { cls: 'idle', title: 'Veri bekleniyor', text: 'İki ölçüm genliğini girin.', rec: [] };
    }
    if (ratio >= 0.8 && ratio <= 1.25) {
      return {
        cls: 'ok', title: 'Rijit davranış (rotor tepki vermiyor)',
        text: 'Aynı deneme kütlesine sistem aynı cevabı veriyor. Rezonans makine/yatak kaynaklı olabilir; rotor 2 düzlemde (uç düzlemler) dengelenebilir.',
        rec: ['Düşük hızda 2 düzlem balansı uygula.', 'Toleransı ISO 21940-11 ile doğrula.', 'Şüphe varsa 2f ölçümü ile kritik devri kontrol et.']
      };
    }
    if (ratio > 1.25) {
      return {
        cls: 'warn', title: 'Esnek (modal) tepki — rotor eğiliyor',
        text: 'Deneme kütlesinin konumuna göre cevap değişiyor; modal dengesizlik etkisi var. 2 düzlem yetersiz kalabilir.',
        rec: ['Önce düşük hızda rijit gövde balansını tamamla.', 'Yüksek hız prosedürü: 3 ağırlık seti + etki katsayısı.', 'Gerekirse 2+N düzlem (N = etkin kritik devir sayısı).']
      };
    }
    return {
      cls: 'bad', title: 'Belirgin mod etkisi / rezonansa yakın olabilir',
      text: 'Cevap oranı 0,8’in altında: ölçüm noktası rezonans bölgesine yakın olabilir. Bu bölgede balans yapmak önerilmez.',
      rec: ['Rezonans bölgesinden uzak bir devirde ölç.', '2f (2×) ölçüm modu ile kritik devri önceden tespit et.', 'Termal denge ve sarkma etkilerini gider.']
    };
  }

  global.BAL = {
    C: C, RAD: RAD, DEG: DEG,
    fmt: fmt, fmtSmart: fmtSmart, angFmt: angFmt,
    tolerance: tolerance, massForU: massForU, uForMass: uForMass,
    single: single, twoPlane: twoPlane, residual2: residual2,
    matInv2: matInv2, matVec2: matVec2,
    threeWeight: threeWeight, splitHoles: splitHoles,
    planTotals: planTotals, flexibility: flexibility
  };
})(window);
