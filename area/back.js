/* 地域ページの「戻る」ボタン。サイト内から来たときは直前のページ（元の位置）へ、直接開いたときは対応地域一覧へ */
(function () {
  "use strict";
  var links = document.querySelectorAll('a[data-back]');
  var from = null;
  try { var u = new URL(document.referrer); if (u.origin === location.origin && u.pathname !== location.pathname) from = u.pathname.replace(/index\.html$/, ''); } catch (e) {}
  // 新しいタブで開いたときなど、戻り先の履歴がない場合は一覧へのリンクのまま
  if (!links.length || !from || history.length < 2 || (window.navigation && navigation.canGoBack === false)) return;
  var area = document.querySelector('#area-list li a[href="' + from + '"]');
  var name = area ? area.textContent.trim() : from === '/' ? 'トップページ' : from === '/area/' ? '対応地域一覧' : '前のページ';
  links.forEach(function (a) {
    a.querySelector('span').textContent = name + 'へ戻る';
    a.addEventListener('click', function (e) {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      history.back();
      // 戻り先があるか調べられない古いブラウザ用：動かなかったときは一覧へ
      if (!window.navigation) { var t = setTimeout(function () { location.href = a.href; }, 5000); addEventListener('pagehide', function () { clearTimeout(t); }, { once: true }); }
    });
  });
})();
