// 修理事例の反映（tools/case-pages.mjs）と改行の区切り（tools/phrase.mjs）のテスト：node --test tools/cases/test/reflect.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCases, areaCases, boardCases, buildCasePages, withoutCaseBlocks } from '../../case-pages.mjs';
import { phraseHtml, stripPhrase, boundaries } from '../../phrase.mjs';
import { loadShell, KNOWN_AREAS } from '../lib.mjs';

const c = (o) => ({ url: '/repair/cases/2026-12-01-x/', slug: '2026-12-01-x', date: '2026-12-01', year: '2026年', area: '水戸市', device: 'iPhone 15', service: '画面修理', summary: 'テスト', category: 'iphone', picture: '<img src="/x.jpg" alt="">', ...o });
const own = (html) => html.match(/data-cases="own"[\s\S]*?(?=data-cases="all"|$)/)?.[0] || '', all = (html) => html.match(/data-cases="all"[\s\S]*$/)?.[0] || '';

test('地域固有の欄には、その地域から来店した事例だけが入る', () => {
  const html = areaCases([c({ device: 'A機' }), c({ area: '笠間市', device: 'B機' }), c({ area: '', device: 'C機' })], '水戸市');
  assert.ok(own(html).includes('A機') && !/B機|C機/.test(own(html)));
  assert.ok(/B機/.test(all(html)) && /C機/.test(all(html)) && !/A機/.test(all(html)));
});
test('その地域の事例がなければ、固有の欄は出さない', () => {
  const html = areaCases([c()], '東海村');
  assert.equal(own(html), ''); assert.ok(html.includes('全地域の最新修理事例') && !html.includes('東海村からご来店'));
});
test('基板修理ページには「基板」と書かれた事例だけが入る（0件なら欄を出さない）', () => {
  assert.ok(!boardCases([c()]).includes('<section'));
  const html = boardCases([c({ device: 'A機' }), c({ device: 'B機', service: '基板修理' })]);
  assert.ok(html.includes('B機') && !html.includes('A機'));
});
test('公開中の事例：トップは新しい順、記事は1件1ページ、構造化データは正しい形', () => {
  const cases = loadCases(), pages = buildCasePages(), arts = cases.filter((x) => x.url);
  assert.deepEqual(arts.map((x) => x.date), arts.map((x) => x.date).sort().reverse());
  const home = pages.get('index.html');
  cases.slice(0, 3).filter((x) => x.url).forEach((x) => assert.ok(home.includes(`href="${x.url}"`)));
  for (const x of arts) {
    const html = pages.get(`${x.url.slice(1)}index.html`), graph = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => JSON.parse(m[1])['@graph']);
    assert.deepEqual(graph.map((g) => g['@type']), ['Article', 'BreadcrumbList']);
    assert.equal(graph[0].mainEntityOfPage, `https://oshisuma.jp${x.url}`);
    assert.ok(!JSON.stringify(graph).includes('aggregateRating') && !html.includes(`<a class="case-list-link" href="${x.url}"`));
  }
});
test('新しい記事の外枠に、基準にした記事の関連リンクや構造化データが残らない', () => {
  const s = loadShell(); assert.ok(!/case-auto|ld\+json|<wbr\/>|ja-p/.test(s));
});
test('地域ページのある地域は、本文の地域名の確認にも含まれる', () => ['水戸市', '東海村', '城里町'].forEach((a) => assert.ok(KNOWN_AREAS.includes(a))));
test('改行の区切り：文章を変えず、何度実行しても同じ', () => {
  const src = '<body><p>症状や対応内容を<strong>ご確認</strong>ください。</p><a class="btn" href="#">修理内容を詳しく見る</a><section id="reviews"><p>口コミの原文はそのままです。</p></section></body>';
  const a = phraseHtml(src); assert.equal(phraseHtml(a), a); assert.equal(stripPhrase(a), src); assert.ok(a.includes('<wbr/>')); assert.ok(a.includes('<p>口コミの原文はそのままです。</p>'));
});
test('改行の区切り：店名・英数字・短い語の途中では分けない', () => {
  assert.ok(boundaries('ひたちなか市からご来店のお客様').every((i) => i >= 6));
  const t = 'オシエテスマホ+茨城町本店でiPhone 16 Proのお問い合わせを', cut = boundaries(t).map((i) => t.slice(0, i));
  for (const w of ['オシエテスマホ+茨城町本店', 'お問い合わせ', 'iPhone']) { const at = t.indexOf(w); assert.ok(!cut.some((x) => x.length > at && x.length < at + w.length), w); }
});
test('目印の外は変えない', () => assert.equal(withoutCaseBlocks('a<!-- case-auto:start x -->b<!-- case-auto:end -->c'), 'ac'));
