/* 地域別ページ・基板修理ページの修理事例を、公開済みの一覧（/repair/cases/）の最新の内容にそろえる。
   事例を追加するたびに地域別ページを作り直さなくてよいようにするためのもの。
   読み込めないときは、ページに入っている事例をそのまま表示する。 */
(function () {
  'use strict';
  var box = document.querySelector('[data-case-area],[data-case-keyword]');
  if (!box || !window.fetch || !window.DOMParser) return;
  var area = box.getAttribute('data-case-area');
  var keyword = box.getAttribute('data-case-keyword');
  function update() {
    fetch('/repair/cases/').then(function (r) { return r.ok ? r.text() : ''; }).then(function (html) {
      if (!html) return;
      var doc = new DOMParser().parseFromString(html, 'text/html');
      var cards = Array.prototype.slice.call(doc.querySelectorAll('.case-list-card'));
      if (!cards.length) return;
      var own = cards.filter(function (c) {
        if (keyword) return c.textContent.indexOf(keyword) >= 0;
        return Array.prototype.some.call(c.querySelectorAll('.case-list-meta span'), function (s) { return s.textContent.trim() === area; });
      });
      var show = keyword ? own : own.concat(cards.filter(function (c) { return own.indexOf(c) < 0; }));
      if (!show.length) return;
      var next = document.createDocumentFragment();
      show.slice(0, 3).forEach(function (c) {
        var h2 = c.querySelector('h2');
        if (h2) { var h3 = document.createElement('h3'); h3.innerHTML = h2.innerHTML; h2.replaceWith(h3); }
        next.appendChild(document.importNode(c, true));
      });
      var urls = function (root) { return Array.prototype.map.call(root.querySelectorAll('a'), function (a) { return a.getAttribute('href'); }).join(); };
      if (urls(next) === urls(box)) return;
      box.replaceChildren(next);
      box.closest('section').hidden = false;
    }).catch(function () { /* 入っている事例をそのまま使う */ });
  }
  // 事例の近くまで来たときだけ読み込む（基板修理は、事例があるまで隠れているため読み込み後に確認）
  if (keyword || !('IntersectionObserver' in window)) { window.addEventListener('load', update); return; }
  var io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); update(); } }, { rootMargin: '800px' });
  io.observe(box);
})();
