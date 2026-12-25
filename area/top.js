/* tools/build-area-pages.mjs が index.html のスクリプトから作成。直接編集しない */
(function () {
  "use strict";

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }

  /* ---- ヘッダー：オシスマ ドロップダウン ---- */
  var oshiBtn = $('#hdr-oshi-btn');
  var oshiMenu = $('#hdr-oshi-menu');
  function setOshi(open) {
    if (!oshiMenu) return;
    oshiMenu.hidden = !open;
    if (oshiBtn) oshiBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  window.oshisumaOpenOshi = function () { setOshi(true); };
  window.oshisumaCloseOshi = function () { setOshi(false); };
  window.oshisumaToggleOshi = function () { setOshi(oshiMenu && oshiMenu.hidden); };

  /* ---- ヘッダー：スマホ用ハンバーガーメニュー ---- */
  var spMenuBtn = $('#sp-menu-btn');
  var spMenu = $('#sp-menu');
  var spIconOpen = $('#sp-menu-icon-open');
  var spIconClose = $('#sp-menu-icon-close');
  function setSpMenu(open) {
    if (spMenu) spMenu.hidden = !open;
    if (spIconOpen) spIconOpen.hidden = open;
    if (spIconClose) spIconClose.hidden = !open;
    if (spMenuBtn) spMenuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  window.oshisumaToggleSpMenu = function () { setSpMenu(spMenu && spMenu.hidden); };
  window.oshisumaCloseSpMenu = function () { setSpMenu(false); };

  /* ---- 電話＋LINEのQRコードモーダル（PC） ---- */
  var lineOverlay = $('#line-modal-overlay');
  window.oshisumaOpenLineModal = function (btn) {
    // スマホ・タブレットは QR を表示せず、公式 LINE をそのまま開く（PC は QR 表示）
    if (window.matchMedia && window.matchMedia('(max-width: 1023.98px)').matches) { window.location.href = 'https://lin.ee/5w0kuAG'; return; }
    if (lineOverlay) lineOverlay.hidden = false;
    if (btn) btn.setAttribute('aria-expanded', 'true');
  };
  window.oshisumaCloseLineModal = function () {
    if (lineOverlay) lineOverlay.hidden = true;
    $all('button.hv-line-btn[aria-expanded]').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
  };

  /* ---- LINEを開いた後の使い方（スマホ） ---- */
  var spGuideOverlay = $('#sp-guide-overlay');
  window.oshisumaOpenSpGuide = function () { if (spGuideOverlay) spGuideOverlay.hidden = false; };
  window.oshisumaCloseSpGuide = function () { if (spGuideOverlay) spGuideOverlay.hidden = true; };

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      window.oshisumaCloseLineModal();
      window.oshisumaCloseSpGuide();
    }
  });

  /* ---- よくある質問をもっと見る ---- */
  var faqMore = $('#faq-more');
  var faqMoreBtn = $('#faq-more-btn');
  window.oshisumaToggleFaqMore = function () {
    if (!faqMore) return;
    var open = !faqMore.classList.contains('open');
    faqMore.classList.toggle('open', open);
    faqMore.setAttribute('aria-hidden', open ? 'false' : 'true');
    if (open) faqMore.removeAttribute('inert'); else faqMore.setAttribute('inert', '');
    if (faqMoreBtn) {
      faqMoreBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      faqMoreBtn.textContent = open ? '閉じる ↑' : 'よくある質問をもっと見る →';
    }
  };

  /* ---- 口コミ：続きを読む（スマホ・個別カード） ---- */
  window.oshisumaExpandReview = function (btn) {
    var card = btn.closest('div');
    if (!card) return;
    var shortEl = card.querySelector('.rv-short');
    var fullEl = card.querySelector('.rv-full');
    if (shortEl) shortEl.hidden = true;
    if (fullEl) fullEl.hidden = false;
    btn.hidden = true;
  };

  /* ---- 口コミをもっと見る／閉じる（スマホ・全体） ---- */
  var revBtn = $('#reviews-more');
  var revExtras = $all('.review-extra');
  var revAllOpen = false;
  window.oshisumaToggleRevAll = function () {
    revAllOpen = !revAllOpen;
    revExtras.forEach(function (el) { el.classList.toggle('rv-open', revAllOpen); });
    if (revBtn) revBtn.textContent = revAllOpen ? '口コミを閉じる ↑' : '口コミをもっと見る ↓';
    if (!revAllOpen) {
      requestAnimationFrame(function () {
        if (!revBtn) return;
        var top = revBtn.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.45;
        window.scrollTo({ top: top, behavior: 'smooth' });
      });
    }
  };

  /* ---- Google口コミの評価・件数（フォールバック表示済み／取得できれば更新） ----
     毎日の自動更新は reviews-data ブランチだけに書き込む（main は承認制のため）。そこを先に読み、
     取れない・値がおかしいときはサイト内の data/google-reviews.json、それも駄目なら HTML の数字のまま。 */
  (function () {
    var SOURCES = ['https://raw.githubusercontent.com/oshisuma/oshisuma-site/reviews-data/data/google-reviews.json', '/data/google-reviews.json'];
    function apply(d) {
      if (!d) return false;
      var rating = Number(d.googleRating), count = Number(d.googleReviewCount);
      if (!(rating > 0 && rating <= 5 && Number.isInteger(count) && count > 0)) return false;
      var ratingEl = $('#google-rating'), countEl = $('#google-review-count');
      if (ratingEl) { ratingEl.textContent = rating.toFixed(1); ratingEl.setAttribute('data-value', rating.toFixed(1)); }
      if (countEl) countEl.textContent = String(count);
      return true;
    }
    (function next(i) {
      if (i >= SOURCES.length) return;
      fetch(SOURCES[i], { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) { if (!apply(d)) next(i + 1); }, function () { next(i + 1); });
    })(0);
  })();

  /* ---- GA4 クリック計測（主要 CTA）：document へのイベント委譲で 1 クリック 1 イベント ----
     phone_click＝href が tel: / line_click＝href に lin.ee（PC の QR を開く LINE ボタンも line_method:qr_modal で同じイベント）
     map_click＝Google マップ / review_click＝Google 口コミ。リンク先・動作・見た目には一切触れない（送信のみ）。
     gtag が無い・失敗しても、例外は握りつぶしてクリック動作を妨げない。 */
  (function () {
    var LINE_URL = (function () { var a = $('a[href*="lin.ee"]'); return a ? a.href : ''; })();
    function where(el) {
      if (el.closest('#line-modal-overlay')) return 'line_modal';
      for (var x = el; x && x !== document.body; x = x.parentElement) {
        if (x.id === 'site-header' || x.tagName === 'HEADER' || x.id === 'sp-menu') return 'header';
        if (getComputedStyle(x).position === 'fixed') return 'mobile_fixed';
      }
      if (el.closest('footer')) return 'footer';
      if (el.closest('#top')) return 'hero';
      if (el.closest('section, #anshin5, [id$="-cta-wrap"]')) return 'section';
      return 'unknown';
    }
    function kind(el) {
      var h = (el.getAttribute('href') || '').trim(), t = el.textContent || '';
      if (el.tagName === 'A') {
        if (/^tel:/i.test(h)) return 'phone_click';
        if (/lin\.ee/i.test(h)) return 'line_click';
        if (/share\.google|g\.page\/r|search\.google\.com\/local\/(reviews|writereview)/i.test(h) || (/口コミ/.test(t) && /google/i.test(h))) return 'review_click';
        if (/maps\.app\.goo\.gl|goo\.gl\/maps|maps\.google\.|google\.[a-z.]+\/maps/i.test(h)) return 'map_click';
        return '';
      }
      if (/oshisumaOpenLineModal/.test(el.getAttribute('onclick') || '')) return 'line_click';
      return '';
    }
    document.addEventListener('click', function (e) {
      try {
        var el = e.target && e.target.closest && e.target.closest('a[href], button[onclick*="oshisumaOpenLineModal"]');
        if (!el) return;
        var name = kind(el);
        if (!name || typeof window.gtag !== 'function') return;
        var sec = el.closest('section[id], [id$="-cta-wrap"], #anshin5');
        var p = {
          link_url: el.tagName === 'A' ? el.href : LINE_URL,
          link_text: (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 100),
          page_location: location.href,
          cta_location: where(el),
          cta_section: sec ? sec.id : ''
        };
        if (el.tagName !== 'A') p.line_method = 'qr_modal';
        window.gtag('event', name, p);
      } catch (err) {}
    }, true);
  })();

  /* ---- ページ内の移動（丸型ナビ・ヘッダー・本文の #… リンクで共通） ----
     行き先の位置を移動中も毎回測り直すので、途中で文字や画像の読み込みにより高さが変わっても、見出しの位置に止まる。
     着いたあとも少しの間だけ位置を見直す。お客様が画面に触れたら、すぐに止めて操作を優先する */
  var travel = null; // 移動中の行き先 { id }
  var showChip = null; // 丸型ナビで、行き先のボタンを中央に出す処理（下のセクションナビで設定）
  function stopTravel() {
    if (!travel) return;
    travel = null;
    document.documentElement.style.scrollBehavior = '';
  }
  ['touchstart', 'pointerdown', 'wheel', 'keydown'].forEach(function (t) { window.addEventListener(t, stopTravel, { passive: true, capture: true }); });
  function travelTo(target, id) {
    stopTravel();
    var root = document.documentElement, me = travel = { id: id };
    if (showChip) showChip(id);
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function goal() {
      if (!target) return 0;
      var y = 0, hdr = $('#site-header'), bar = $('#sec-nav');
      for (var el = target; el; el = el.offsetParent) y += el.offsetTop; // 表示の演出（transform）の影響を受けない位置
      y -= (hdr ? hdr.offsetHeight : 56) + (bar ? bar.offsetHeight : 44) + 6;
      return Math.max(0, Math.min(y, root.scrollHeight - window.innerHeight));
    }
    var from = window.scrollY, t0 = performance.now();
    var dur = reduce ? 0 : Math.min(800, 400 + Math.abs(goal() - from) * .05);
    var arrived = 0; // 着いた時刻。着いたあとに位置を直したら数え直す（最長6秒）
    root.style.scrollBehavior = 'auto';
    requestAnimationFrame(function step(now) {
      if (travel !== me) return;
      var t = dur ? Math.min(1, Math.max(0, (now - t0) / dur)) : 1, y = goal();
      if (t < 1) y = from + (y - from) * (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
      var off = Math.abs(window.scrollY - y) > 1;
      if (off) window.scrollTo(0, y);
      if (t >= 1 && (off || !arrived)) arrived = now;
      if (!arrived || (now - arrived < 1500 && now - t0 < 6000)) requestAnimationFrame(step); else stopTravel();
    });
  }

  /* ---- ページ内リンク：URL には #… を残さない ----
     （#… が残ると更新時にそのセクションから表示されてしまうため）。#top はページ最上部（HERO）へ */
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!a) return;
    var id = a.getAttribute('href').slice(1);
    var target = id && id !== 'top' ? document.getElementById(id) : null;
    if (!id || (id !== 'top' && !target)) return;
    e.preventDefault();
    travelTo(target, id);
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  });

  /* ---- 重要 5 か所の独自演出（HERO 見出し／バッテリー／セット割／口コミ評価／これからのオシスマ） ----
     きっかけ要素が 30% 以上見えたら .fx-on を付けて再生、画面から完全に外れたら外して再生可能に戻す。
     演出そのものは CSS（@keyframes）。ここでは対象への目印付けと、バッテリーの数字のカウントアップだけを行う。 */
  (function () {
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !('IntersectionObserver' in window)) return;
    var mobile = window.matchMedia('(max-width: 759px)').matches;
    var units = [];
    function unit(el, trigger, onPlay, onReset, ratio) {
      if (!el) return;
      el.classList.add('fx');
      units.push({ el: el, tr: trigger || el, play: onPlay, reset: onReset, ratio: ratio || 0.3, on: false });
    }

    // 1. HERO 見出し
    var hh = $('#hero-heading');
    if (hh && hh.children.length >= 2) {
      // 最初の再生は見出し直後のスクリプトが始めている。ここでは、画面外に出て戻ったときの再生だけを受け持つ
      unit(hh);
      units[units.length - 1].on = hh.classList.contains('fx-on');
    }

    // 2. BATTERY CARE：数字とゲージ幅を同時に動かす
    //    85% 側＝劣化：100 → 85% にゆっくり減る → 止まって一度だけ軽い警告（.fx-warn）
    //    100% 側＝回復：30 → 100% にゆっくり満タン → 一度だけ軽い pop（.fx-full）
    //    85% 側が再生中なら、その「劣化 → 警告」が終わってから「回復」を始める（PC の横並びでも、スマホで両方見えている時も）
    function easeInOut(t) { return t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
    function easeOut(t) { return 1 - Math.pow(1 - t, 3); }
    var bcB = $('#bc-before'), bcA = $('#bc-after');
    var degradeEnd = 0; // 85% 側の減少が終わる時刻（performance.now 基準）
    [
      { box: bcB, from: 100, to: 85, full: 172, ease: easeInOut, done: 'fx-warn', delay: function () { return 250; } },
      { box: bcA, from: 30, to: 100, full: 188, ease: easeOut, done: 'fx-full', delay: function () { return Math.max(300, degradeEnd + 450 - performance.now()); } }
    ].forEach(function (g) {
      var num = g.box && $('svg + span', g.box);
      var bar = g.box && $('rect[style*="osm-battery"]', g.box);
      if (!num || !bar) return;
      num.classList.add('fx-count');
      var raf = 0;
      function set(v) { num.textContent = Math.round(v) + '%'; bar.setAttribute('width', (g.full * v / 100).toFixed(1)); }
      function reset() { cancelAnimationFrame(raf); g.box.classList.remove(g.done); set(g.from); if (g.box === bcB) degradeEnd = 0; }
      reset();
      unit(g.box, $('svg', g.box), function () {
        reset();
        var dur = mobile ? 1600 : 1900;
        var t0 = performance.now() + g.delay();
        if (g.box === bcB) degradeEnd = t0 + dur;
        raf = requestAnimationFrame(function tick(now) {
          var t = Math.min(1, Math.max(0, (now - t0) / dur));
          set(g.from + (g.to - g.from) * g.ease(t));
          if (t < 1) raf = requestAnimationFrame(tick);
          else g.box.classList.add(g.done);
        });
      }, reset);
    });

    // 3. SET DISCOUNT
    var amt = $('#discount [data-reveal][style*="1.1s"]');
    if (amt) {
      var s15 = amt.children[0] && $('strong', amt.children[0]);
      var s30 = amt.children[1] && amt.children[1].lastElementChild;
      if (s15) s15.classList.add('fx-1500');
      if (s30) s30.classList.add('fx-3000');
      unit(amt, s15 || amt);
    }

    // 4. Google 口コミ評価
    var rate = $('#reviews-rating'), score = $('#google-rating');
    if (rate && score) {
      score.classList.add('fx-rate');
      if (rate.children[1]) {
        rate.children[1].classList.add('rv-stars');
        $all('svg', rate.children[1]).forEach(function (s, i) { s.classList.add('fx-star'); s.style.setProperty('--i', i); });
      }
      // 「4.9」：評価値の 0.4 手前から 0.1 刻みの 5 段階（例：4.5 → 4.6 → 4.7 → 4.8 → 4.9）を、落ち着いたテンポで切り替えて止める。
      //  最初の数字はブロックのフェードインと一緒に現れ、0.5 秒ごとに軽いクロスフェード（少し薄く＋上下 3px）で次へ（全体 約 2.5 秒）。
      //  星 5 個も同じ 0.5 秒間隔で 1 個ずつ黄色へフェード（数字の n 段目 ＝ 星 n 個目）。
      //  切り替えは filter:opacity と translate で行い、ブロック全体のフェードイン（opacity / transform）とは干渉させない。
      //  拡大・バウンド・点滅はしない。最終値は data/google-reviews.json の更新後の実際の評価値を使う。
      var rateTimers = [], rateAnims = [];
      var target = function () { var v = parseFloat(score.getAttribute('data-value') || score.textContent); return v > 0 && v <= 5 ? v : 0; };
      score.setAttribute('data-value', score.textContent.trim());
      function rateStop() {
        rateTimers.forEach(clearTimeout); rateTimers = [];
        rateAnims.forEach(function (a) { a.cancel(); }); rateAnims = [];
      }
      function rateSwap(text) {
        if (!score.animate) { score.textContent = text; return; }
        var out = score.animate([{ filter: 'opacity(1)', translate: '0 0' }, { filter: 'opacity(.25)', translate: '0 -3px' }], { duration: 160, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
        rateAnims.push(out);
        out.onfinish = function () {
          score.textContent = text;
          var inn = score.animate([{ filter: 'opacity(.25)', translate: '0 3px' }, { filter: 'opacity(1)', translate: '0 0' }], { duration: 260, easing: 'cubic-bezier(.22,.61,.36,1)' });
          rateAnims.push(inn);
          out.cancel();
        };
      }
      unit(rate, score, function () {
        rateStop();
        var to = target(); if (!to) return;
        var n = Math.round(to * 10);
        var seq = [n - 4, n - 3, n - 2, n - 1].filter(function (v) { return v > 0; }); // 最終値の手前の段階（0.1 刻み）
        score.textContent = seq.length ? (seq[0] / 10).toFixed(1) : to.toFixed(1);
        var at = [600, 1100, 1600, 2100]; // 次の数字へ切り替える時刻（ms、再生開始から 0.5 秒間隔。星の点灯（CSS の rv-star-lit：.25s＋i×.5s）と同じ拍。最終値で止まるのは約 2.5 秒後）
        var next = seq.slice(1).map(function (v) { return (v / 10).toFixed(1); });
        if (seq.length) next.push(null); // null＝最終値（切り替え時点の実際の評価値）
        var times = at.slice(at.length - next.length);
        next.forEach(function (txt, i) {
          rateTimers.push(setTimeout(function () { rateSwap(txt === null ? target().toFixed(1) : txt); }, times[i]));
        });
      }, function () {
        rateStop();
        if (target()) score.textContent = target().toFixed(1);
      });
    }

    // 5. これからのオシスマ：見出しブロック → AI → FC → 「スマホ修理から、その先へ。」
    var heads = $all('#future > div > div[data-reveal]');
    var fh = heads[0], nx = heads[heads.length - 1];
    if (fh && fh.children.length >= 3) {
      fh.children[0].classList.add('fx-flabel');
      fh.children[1].classList.add('fx-fkeys');
      $all('span', fh.children[1]).forEach(function (s, i) { s.style.setProperty('--i', i); });
      var fh2 = $('h2', fh);
      if (fh2) fh2.classList.add('fx-fh2');
      unit(fh, fh, null, null, 0.15); // きっかけはブロック全体（clip-path で隠している見出し自体だと「見えていない」と判定されるため）。早めに表示
    }
    unit($('#future-ai'), $('#future-ai h3'));
    unit($('#future-fc'), $('#future-fc h3'));
    if (nx && nx !== fh && nx.children[1]) {
      nx.children[1].classList.add('fx-fnext');
      unit(nx, nx, null, null, 0.15);
    }

    document.documentElement.classList.add('fx-ready');
    // 再生：きっかけ要素が指定割合以上見えたら。リセット：ブロック全体（u.el）が画面から完全に外れた時だけ
    // （きっかけ要素だけで判定すると、長いブロックを読んでいる途中でブロックごと隠れて白画面になるため）
    var byTrigger = new Map(), byRoot = new Map();
    units.forEach(function (u) { byTrigger.set(u.tr, u); byRoot.set(u.el, u); });
    var playIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        var u = byTrigger.get(en.target);
        if (!u || u.on || !en.isIntersecting || en.intersectionRatio < u.ratio) return;
        u.on = true;
        u.el.classList.add('fx-on', 'seen');
        if (u.play) u.play();
      });
    }, { threshold: [0, 0.15, 0.3] });
    var resetIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        var u = byRoot.get(en.target);
        if (!u || !u.on || en.isIntersecting) return;
        u.on = false;
        u.el.classList.remove('fx-on');
        if (u.reset) u.reset();
      });
    }, { threshold: 0 });
    units.forEach(function (u) { playIO.observe(u.tr); resetIO.observe(u.el); });
  })();

  /* ---- 各セクションの大見出し：画面に入るたびに再生 ----
     画面下端から少し入った位置で 35% 以上見えたら再生。画面の外へ 120px 以上離れたら再生可能に戻す
     （再生とリセットの位置に差を設け、境界付近の細かいスクロールでチラつかない）。
     見出し内のオレンジの短い強調語は、本体より少し遅れてふわっと現れる。セクションラベル（「01 · …」）は fade-in。 */
  (function () {
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !('IntersectionObserver' in window)) return;
    var LABEL = /^\d{2}\s*·/;
    // 独自演出（.fx）の中の見出し・ラベルはそちらを優先
    var heads = $all('#hero-heading, section h2, #anshin5 h2, #intl h3, #manga-cta h3').filter(function (h) { return !h.closest('.fx'); });
    var subs = $all('section span, #anshin5 span').filter(function (s) {
      if (s.classList.contains('lbl-t') || s.closest('.fx') || !LABEL.test(s.textContent.trim())) return false; // .lbl-t＝2 段表示用の内側の包み（ラベル本体は外側）
      return !Array.prototype.some.call(s.children, function (c) { return !c.classList.contains('lbl-t') && LABEL.test(c.textContent.trim()); });
    });
    heads.forEach(function (h) {
      h.classList.add('rh');
      $all('span', h).forEach(function (s) {
        var c = (s.getAttribute('style') || '').replace(/\s/g, '').toLowerCase();
        var txt = s.textContent.trim();
        if (/color:#ff6a00/.test(c) && txt.length > 0 && txt.length <= 8 && !s.querySelector('span')) s.classList.add('rh-em');
      });
    });
    subs.forEach(function (s) { s.classList.add('rh', 'rh-sub'); });
    var all = heads.concat(subs);
    var hero = $('#hero-heading');
    if (hero) hero.style.setProperty('--rh-d', '.12s'); // 初回だけ HERO の表示順に合わせて少し遅らせる
    all.forEach(function (el) { el.__rhOut = true; el.classList.add('rh-out'); });

    function play(el) {
      if (!el.__rhOut) return;
      el.__rhOut = false;
      el.classList.remove('rh-out');
      el.classList.add('seen');
      $all('.rh-em', el).forEach(function (s) { s.classList.remove('rh-go'); void s.offsetWidth; s.classList.add('rh-go'); });
      if (el.style.getPropertyValue('--rh-d')) setTimeout(function () { el.style.removeProperty('--rh-d'); }, 1600);
    }
    function reset(el) {
      if (el.__rhOut) return;
      el.__rhOut = true;
      el.classList.add('rh-out');
      $all('.rh-em', el).forEach(function (s) { s.classList.remove('rh-go'); });
    }
    var playIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting && en.intersectionRatio >= 0.35) play(en.target); });
    }, { threshold: [0, 0.35, 0.7], rootMargin: '0px 0px -6% 0px' });
    var resetIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (!en.isIntersecting) reset(en.target); });
    }, { threshold: 0, rootMargin: '120px 0px 120px 0px' });
    all.forEach(function (el) { playIO.observe(el); resetIO.observe(el); });
  })();

  /* ---- スクロール連動の表示アニメーション（視線誘導） ----
     画面に入った時に 1 回だけ再生。動かすのは opacity と transform のみ（レイアウトシフトなし）。
     終了後はクラスを外し、各要素の元のスタイル・ホバー表現に戻す。 */
  (function () {
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !('IntersectionObserver' in window)) return;
    document.documentElement.classList.add('js-anim');

    // 静止を優先する要素（写真そのもの・FAQ の質問リストなど）
    var STATIC = '#hero-grid>div, #hero-photo-wrap, #rm1, #faq details.faqItem, #faq-more-btn';
    // 計画にない data-reveal 要素に使う、セクションごとの強さ（既定は中）
    var LEVEL = { manga: 'w', used: 'w', philosophy: 'ws', 'real-moments': 'w', future: 'w', intl: 'w', access: 'w' };
    var discountAmount = function () { return $all('#discount [data-reveal][style*="1.1s"]'); };

    // [対象, 種類(up=fade-up / in=fade-in / sl・sr=subtle-slide / pop=subtle-pop), 強さ(s=強 m=中 w=弱 ws=弱・ゆったり), 開始遅延(秒), 時間差(秒), 時間差の周期]
    var PLAN = [
      // HERO は CSS（hero-up / hero-in / hero-pop）が最初の描画から表示するので、ここでは扱わない
      // 06 修理・トラブル（安心は03側）：見出し → 説明 → カードを順に
      ['#repair-grid>a', 'up', 'm', .12, .07],
      ['#trouble [data-reveal]:not([id^="tr-"]):not(.hv-repair-card)', 'up', 'm', 0, .08],
      ['#tr-row1>*, #tr-row2>*, #tr-row3>*, #tr-row4>*, #tr-mobile-mosaic>*', 'up', 'm', .05, .06],
      ['#trouble-cta', 'up', 'm', 0],
      ['#anshin5-label, #anshin5-h2, #anshin5-sub, #anshin5-h2-sp, #anshin5-sub-sp', 'up', 'm', 0, .08],
      ['#anshin5-list>*, #anshin5-list-sp>*', 'up', 'm', .1, .06],
      ['#anshin5-note', 'up', 'w', 0],
      // 03 選ばれる理由
      ['#reasons-label, #reasons-h2, #reasons-sub', 'up', 'm', 0, .08],
      ['#reasons-list>*', 'up', 's', .15, .16],
      // 02 漫画：タイトルのみ fade-up、漫画画像は弱い fade-in（移動なし）
      ['#manga-label, #manga-h2, #manga-sub, #manga-lead-pc, #manga-lead', 'up', 'w', 0, .08],
      ['#manga-strip>img', 'in', 'w', 0],
      ['#manga-cta', 'up', 'w', 0],
      // 01 口コミ
      ['#reviews-head', 'up', 'm', 0],
      ['#reviews-wall>div', 'up', 'm', 0, .07, 3],
      ['#reviews-mobile>div', 'up', 'm', 0],
      // 04 セット割：重要金額だけ subtle-pop、説明は静かに
      ['#sd-head', 'up', 'm', 0],
      ['#sd-steps-row>*, #sd-steps-sp>*', 'up', 'm', .08, .1],
      [function () { var b = discountAmount()[0]; return b ? Array.from(b.children).slice(2) : []; }, 'up', 'w', .35, .06],
      // 07 修理事例
      ['#cases-grid>*', 'up', 'm', .05, .08],
      // 09 SUPPORT：写真を先に fade-in → サポート項目を順に
      ['#support-photo-card', 'in', 'm', 0],
      ['#support-photo-card-mobile', 'up', 'm', .1],
      ['#support-inner-grid>*', 'up', 'm', .18, .07],
      // 10 中古iPhone：写真 fade-in → 文章 → 特徴カード
      ['#used-photos', 'in', 'w', 0],
      ['#used-text', 'up', 'w', .1],
      ['#used-steps, #used-for, #used-support', 'up', 'w', .05],
      // 11 「直すのは、機械。向き合うのは、人。」：コピー → 本文 → 大写真 → 小写真（ゆったり・控えめ）
      ['#philo-left>h2', 'up', 'xs', .12],
      ['#philo-left>*', 'up', 'ws', 0, .2],
      ['#philo-photos>div>div:first-child', 'in', 'xs', .7],
      ['#philo-photos>div>div:nth-child(2)>*', 'up', 'ws', 1.1, .18],
      ['#philo-sp>h2', 'up', 'xs', .1],
      ['#philo-sp>*:not(#philo-photos-sp)', 'up', 'ws', 0, .15],
      ['#philo-photos-sp>div>div:first-child', 'in', 'xs', .3],
      ['#philo-photos-sp>div>div:nth-child(2)>*', 'up', 'ws', .6, .15],
      // 12 いつものオシスマ：見出し → 写真を短い時間差で（一番上の横長写真は静止）
      ['#rm-head, #rm-head-sp', 'up', 'w', 0],
      ['#real-moments-grid>div:not(#rm1)', 'in', 'w', 0, .05, 3],
      // 14 地域密着：見出し → 文章 → 地図（地図は表示後静止）
      [function () { var h = $('#local h2'); return h && h.previousElementSibling ? [h.previousElementSibling] : []; }, 'up', 'm', 0],
      ['#local h2', 'up', 'm', .06],
      ['#local-copy', 'up', 'm', .14],
      ['#local-map-wrap', 'in', 'm', .2],
      // 15 地域サービス
      ['#brands-grid>div', 'up', 'm', 0, .08],
      // 16 外国人対応
      ['#intl-inner, #intl-inner-sp', 'up', 'w', 0],
      // 17 FAQ：まとめて fade-up（質問リスト自体は静止）
      ['#faq-body', 'up', 'm', .05],
      // 18 ACCESS：店舗情報 → 店内写真 → 地図、最後に電話・LINE（重要度：強）
      ['#access h2', 'up', 'w', 0],
      ['#access-cta-row>*', 'pop', 'xs', .5, .14],
      ['#access-contact', 'up', 's', .05],
      ['#access-photo', 'in', 'w', .12],
      [function () { var f = $('#access iframe'); return f ? [f.parentElement] : []; }, 'in', 'w', .2]
    ];

    var planned = [];
    function mark(el, type, lv, delay) {
      // 大見出し・セクションラベル（.rh）は「毎回再生」側で扱うので、ここでは動かさない
      if (!el || el.__anim || el.matches(STATIC) || el.classList.contains('rh') || el.classList.contains('fx')) return;
      // 毎回再生する大見出しを含むブロックは、移動させず fade-in だけ（見出しの動きと重ねない）
      if (el.querySelector('.rh:not(.rh-sub)')) type = 'in';
      el.__anim = true;
      el.classList.add('anim', 't-' + type, 'l-' + lv);
      if (delay) el.style.setProperty('--d', delay.toFixed(2) + 's');
      planned.push(el);
    }
    PLAN.forEach(function (p) {
      var els = typeof p[0] === 'function' ? p[0]() : $all(p[0]);
      var seen = new Map();
      els.forEach(function (el) {
        if (!el) return;
        var i = seen.get(el.parentNode) || 0;
        seen.set(el.parentNode, i + 1);
        var k = p[5] ? i % p[5] : Math.min(i, 4);
        mark(el, p[1], p[2], (p[3] || 0) + (p[4] || 0) * k);
      });
    });
    // 計画にない data-reveal は所属セクションの強さで fade-up。計画済み要素の親子は除外（二重に動かさない）
    $all('[data-reveal]').forEach(function (el) {
      if (el.__anim || el.matches(STATIC)) return;
      for (var j = 0; j < planned.length; j++) {
        if (el.contains(planned[j]) || planned[j].contains(el)) return;
      }
      var sec = el.closest('section');
      mark(el, 'up', (sec && LEVEL[sec.id]) || 'm', 0);
    });
    var bc = $('#bc-panel');
    if (bc && !bc.__anim) bc.classList.add('seen');

    var ALL = ['anim', 'in', 't-up', 't-in', 't-sl', 't-sr', 't-pop', 'l-s', 'l-m', 'l-w', 'l-ws'];
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        var el = en.target;
        io.unobserve(el);
        el.classList.add('in', 'seen');
        var cs = getComputedStyle(el);
        var t = (parseFloat(cs.getPropertyValue('--dur')) || .6) + (parseFloat(cs.getPropertyValue('--d')) || 0);
        setTimeout(function () {
          ALL.forEach(function (c) { el.classList.remove(c); });
          el.style.removeProperty('--d');
        }, t * 1000 + 150);
      });
    // 判定範囲は「画面下端の少し上より上すべて」。ナビで大きくジャンプして通り過ぎた要素も取りこぼさず表示する
    }, { threshold: 0, rootMargin: '100000px 0px -8% 0px' });
    planned.forEach(function (el) { io.observe(el); });
  })();

  /* ---- ページ内セクションナビ（スクロール連動・ドラッグスクロール） ---- */
  (function () {
    var SEC_IDS = ["reviews","manga","anshin5","reasons","guide","discount","battery","trouble","board-repair","cases","promise","support","used","philosophy","real-moments","future","local","area-list","brands","intl","visit","faq","access"];
    var bar = $('#sec-nav');
    var track = $('#sec-nav-track');
    var fadeL = $('#sec-fade-l');
    var fadeR = $('#sec-fade-r');
    if (!bar || !track) return;

    var secRaf = null, dragging = false, shown = null, current = null, held = false, followTimer = 0, slide = 0;

    // 選択中のボタンを中央へ寄せる。ページが動いている間は寄せない（指の下でボタンが動き、別のボタンを押してしまうため）
    // now＝ボタンを押したとき。続けて別のボタンを押せるように、動かさずその場で切り替える
    function center(id, now) {
      var a = id && $('a[data-sec="' + id + '"]', track);
      if (!a || dragging || (id === shown && !now)) return;
      shown = id;
      var x0 = track.scrollLeft, t0 = performance.now(), me = ++slide;
      var x1 = Math.max(0, Math.min(a.offsetLeft - track.clientWidth / 2 + a.offsetWidth / 2, track.scrollWidth - track.clientWidth));
      if (now) { track.scrollLeft = x1; return; }
      requestAnimationFrame(function step(now) {
        if (me !== slide) return;
        var t = Math.min(1, Math.max(0, (now - t0) / 200));
        track.scrollLeft = x0 + (x1 - x0) * (1 - Math.pow(1 - t, 3));
        if (t < 1) requestAnimationFrame(step);
      });
    }
    showChip = function (id) { clearTimeout(followTimer); center(id, true); };
    // ページが止まってから、いまのセクションのボタンを中央へ
    function follow(wait) {
      clearTimeout(followTimer);
      if (!held && !travel) followTimer = setTimeout(function () { center(current); }, wait);
    }
    // 指がボタンの列に触れている間は、列を動かさない（離すまでに動くと、別のボタンを押してしまうため）
    ['touchstart', 'pointerdown'].forEach(function (t) { track.addEventListener(t, function () { held = true; slide++; clearTimeout(followTimer); }, { passive: true }); });
    ['touchend', 'touchcancel', 'pointerup'].forEach(function (t) { window.addEventListener(t, function () { if (held) { held = false; follow(500); } }, { passive: true }); });
    track.addEventListener('wheel', function () { slide++; clearTimeout(followTimer); }, { passive: true });

    function onScroll() {
      if (secRaf) return;
      secRaf = requestAnimationFrame(function () {
        secRaf = null;
        var hdr = $('#site-header');
        var h = hdr ? hdr.offsetHeight : 56;
        var bh = bar.offsetHeight || 44;
        var pad = (h + bh + 6) + 'px';
        if (document.documentElement.style.scrollPaddingTop !== pad) document.documentElement.style.scrollPaddingTop = pad;
        if (bar.style.top !== h + 'px') bar.style.top = h + 'px';
        var hero = $('#top');
        var show = window.scrollY > (hero ? hero.offsetHeight * 0.6 : 400);
        bar.classList.toggle('show', show);
        var line = h + bh + 40;
        var active = null;
        SEC_IDS.forEach(function (id) {
          var el = document.getElementById(id);
          if (el && el.getBoundingClientRect().top <= line) active = id;
        });
        if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) active = SEC_IDS[SEC_IDS.length - 1];
        // ボタンで移動している間は、通り過ぎるセクションではなく行き先を選択状態にする
        if (travel) active = SEC_IDS.indexOf(travel.id) < 0 ? null : travel.id;
        $all('a[data-sec]', track).forEach(function (a) {
          a.classList.toggle('active', a.getAttribute('data-sec') === active);
        });
        current = active;
        follow(180);
        // 「トップ」（スマホ）は、まだどのセクションにも入っていない＝HERO 表示中に選択状態
        var topChipEl = $('#sec-top');
        if (topChipEl) topChipEl.classList.toggle('active', !active);
      });
    }

    var topChip = $('#sec-top');
    function updateFades() {
      // 左のグラデーションは「トップ」（スマホのみ表示）の右隣から始める
      if (fadeL) fadeL.style.left = topChip && topChip.offsetParent ? (topChip.offsetLeft + topChip.offsetWidth) + 'px' : '0px';
      var l = track.scrollLeft > 4;
      var r = track.scrollLeft + track.clientWidth < track.scrollWidth - 4;
      if (fadeL) fadeL.style.opacity = l ? 1 : 0;
      if (fadeR) fadeR.style.opacity = r ? 1 : 0;
    }

    track.addEventListener('scroll', updateFades, { passive: true });
    window.addEventListener('resize', updateFades);
    setTimeout(updateFades, 300);

    track.addEventListener('wheel', function (e) {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && track.scrollWidth > track.clientWidth) {
        track.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    }, { passive: false });

    var sx = 0, sl = 0, down = false, moved = false;
    track.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'mouse') return;
      down = true; moved = false; sx = e.clientX; sl = track.scrollLeft;
    });
    window.addEventListener('pointermove', function (e) {
      if (!down) return;
      var dx = e.clientX - sx;
      if (!moved && Math.abs(dx) > 5) { moved = true; dragging = true; track.style.cursor = 'grabbing'; }
      if (moved) { track.scrollLeft = sl - dx; e.preventDefault(); }
    });
    window.addEventListener('pointerup', function () {
      if (!down) return;
      down = false; track.style.cursor = '';
      setTimeout(function () { dragging = false; }, 50);
    });
    track.addEventListener('click', function (e) { if (dragging) { e.preventDefault(); e.stopPropagation(); } }, true);
    track.addEventListener('dragstart', function (e) { e.preventDefault(); });

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    onScroll();
  })();
})();
