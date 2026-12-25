// 正式店舗名の検査のテスト：node --test tools/cases/test/store-name.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STORE_NAME, STORE_SHORT, inspect, fixStoreName, withStoreName, checkStoreName } from '../../store-name.mjs';
import { renderGbpPost } from '../lib.mjs';

const B = 'オシエテスマホ', H = '茨城町本店', FULL = '\uFF0B';
test('正式表記は半角プラス・スペースなし', () => { assert.equal(STORE_NAME, `${B}\u002B${H}`); assert.equal(STORE_SHORT, `${B}\u002B`); });
test('間違った表記を見つけて直す', () => {
  for (const bad of [`${B}${FULL}${H}`, `${B}${FULL} ${H}`, `${B}+ ${H}`, `${B} +${H}`, `${B}+\u3000${H}`, `${B}+&nbsp;${H}`, `${B}&#65291;${H}`, `${B}${H}`, `${B}プラス${H}`]) {
    assert.equal(inspect(`<p>${bad}です</p>`).found.length, 1, bad);
    assert.equal(fixStoreName(`<p>${bad}です</p>`), `<p>${STORE_NAME}です</p>`, bad);
  }
  assert.equal(fixStoreName(`${B}${FULL}へ`), `${STORE_SHORT}へ`);
  assert.equal(fixStoreName(encodeURIComponent(`${B}${FULL} ${H}`)), encodeURIComponent(STORE_NAME));
  assert.equal(inspect(`${B}へ`).found.length, 1);
});
test('正しい表記・図形のロゴはそのまま', () => {
  for (const ok of [`${STORE_NAME}です`, `${STORE_SHORT}へ`, `${STORE_SHORT} ご来店`, `${B}<span class="plus"></span>`]) assert.deepEqual(inspect(ok), { text: ok, found: [] });
});
test('口コミの原文・別名・除外の目印は変えない', () => {
  for (const keep of [`<section id="reviews"><p>${B}${FULL}さん</p></section>`, `"alternateName":["${B}${FULL} ${H}","${B}プラス"]`, `<!-- store-name:ignore -->${B}${FULL}<!-- /store-name:ignore -->`]) assert.deepEqual(inspect(keep), { text: keep, found: [] });
});
test('文章データの {店名} を置き換える', () => assert.equal(withStoreName('{店名}・{店名短縮}'), `${STORE_NAME}・${STORE_SHORT}`));
test('修理事例のGoogle投稿も正式表記になる', () => {
  const post = renderGbpPost({ drafts: { gbp: { summary: `${B}${FULL} ${H}まで`, media: 'x' }, hp: { slug: 's' } }, media: [] });
  assert.equal(post.summary, `${STORE_NAME}まで`);
});
test('違う表記のファイルと行が分かる・指定したファイルだけも調べられる', () => {
  const dir = mkdtempSync(join(tmpdir(), 'oshisuma-name-'));
  try {
    mkdirSync(join(dir, 'content/case-reports'), { recursive: true });
    writeFileSync(join(dir, 'ok.html'), `<p>${STORE_NAME}</p>`);
    writeFileSync(join(dir, 'bad.html'), `<p>${STORE_NAME}</p>\r\n<!-- store-name:ignore -->\r\n${B}${FULL}\r\n<!-- /store-name:ignore -->\r\n<p>${B}${FULL} ${H}</p>`);
    writeFileSync(join(dir, 'content/case-reports/r.json'), JSON.stringify({ t: `${B}${FULL}` })); // 承認済みの記録は対象外
    assert.deepEqual(checkStoreName(dir), [{ file: 'bad.html', line: 5, text: `${B}${FULL} ${H}`, want: STORE_NAME }]);
    assert.deepEqual(checkStoreName(dir, ['ok.html']), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('サイト全体に、正式表記と違う店舗名がない', () => assert.deepEqual(checkStoreName(), []));
