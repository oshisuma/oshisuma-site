// 写真の処理：ブラウザの選び方（Windows の Edge に限らない）・切り抜かない配置・軽い補正（架空の写真）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { browserCandidates, findBrowser, imageMimeFromFilename, startBrowser } from '../browser.mjs';
import { RENDITIONS } from '../photos.mjs';
import { ROOT } from '../lib.mjs';
import { fakePhotos } from './fixture.mjs';

test('ブラウザ：Windows・macOS・Linux（GitHub Actions）の候補があり、PHOTO_BROWSER_PATH が最優先', () => {
  assert.match(browserCandidates('win32', {})[0], /msedge\.exe$/);
  assert.ok(browserCandidates('linux', {}).includes('/usr/bin/google-chrome'));
  assert.ok(browserCandidates('darwin', {}).some((p) => /Google Chrome$/.test(p)));
  assert.equal(findBrowser('linux', { PHOTO_BROWSER_PATH: '/x/chrome' }, (p) => p === '/x/chrome'), '/x/chrome');
  assert.equal(findBrowser('linux', {}, (p) => p === '/usr/bin/chromium'), '/usr/bin/chromium');
  assert.throws(() => findBrowser('linux', {}, () => false), /見つかりません/);
});

test('写真の形式：HEIC は偽の JPEG にせず止める', () => {
  assert.equal(imageMimeFromFilename('p1.JPG'), 'image/jpeg');
  assert.equal(imageMimeFromFilename('p1.png'), 'image/png');
  assert.throws(() => imageMimeFromFilename('p1.heic'), /HEIC/);
  assert.throws(() => imageMimeFromFilename('p1.gif'), /対応していない/);
});

test('一覧用・Google投稿用は切り抜かない（contain）。縦長の写真は左右に余白、全体が入る', () => {
  const ctx = {}; ctx.globalThis = ctx;
  vm.runInNewContext(readFileSync(join(ROOT, 'tools/cases/photo-process.js'), 'utf8'), ctx);
  const { layout } = ctx.OshismaPhoto;
  for (const key of ['card', 'gbp']) assert.equal(RENDITIONS.find((r) => r.key === key).spec.mode, 'contain');
  const l = layout(1200, 1600, { mode: 'contain', w: 800, h: 600 });
  assert.deepEqual([l.sx, l.sy, l.sw, l.sh], [0, 0, 1200, 1600]);       // 元の写真を全部使う
  assert.deepEqual([l.dw, l.dh, l.dx, l.dy], [450, 600, 175, 0]);
  const w = layout(1600, 1200, { mode: 'contain', w: 800, h: 600 });
  assert.deepEqual([w.dx, w.dy, w.dw, w.dh], [0, 0, 800, 600]);
});

const hasBrowser = (() => { try { findBrowser(); return true; } catch { return false; } })();

test('ブラウザで処理：撮影情報なし・余白は白・端の修理箇所が残る・明るさと色味の軽い補正（tone）', { skip: !hasBrowser && 'ブラウザがありません' }, async () => {
  const b = await startBrowser();
  try {
    const { p2 } = await fakePhotos(b);   // 縦長・暗め・青み
    const b64 = p2.toString('base64');
    const run = (opts) => b.evaluate(`(async () => { const bin = atob(${JSON.stringify(b64)}); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const out = await OshismaPhoto.process(new Blob([u], { type: 'image/jpeg' }), ${JSON.stringify(RENDITIONS)}, null, [], ${JSON.stringify(opts)});
      const card = out.renditions.find((x) => x.key === 'card' && x.type === 'image/jpeg');
      const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(card.base64), (c) => c.charCodeAt(0))]));
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const x = c.getContext('2d'); x.drawImage(bmp, 0, 0);
      const px = (a, b) => Array.from(x.getImageData(a, b, 1, 1).data.slice(0, 3));
      return { quality: out.quality, w: card.width, h: card.height, margin: px(20, 300), corner: px(180, 8), center: px(400, 300) };
    })()`);
    const plain = await run({});
    const tone = await run({ enhance: 'tone' });
    assert.equal(plain.w, 800); assert.equal(plain.h, 600);
    assert.ok(plain.margin.every((v) => v > 245), `余白が白くない：${plain.margin}`);
    assert.ok(plain.corner[0] > 150 && plain.corner[1] < 120, `左上の印（修理箇所のつもり）が残っていない：${plain.corner}`);
    assert.equal(plain.quality, null);                       // 補正しないときは補正の記録なし
    assert.equal(tone.quality.mode, 'tone');
    if (tone.quality.applied) {
      const lum = (p) => 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2];
      assert.ok(lum(tone.center) > lum(plain.center), '暗い写真が明るくなっていない');
    } else {
      assert.ok(tone.quality.problems.length > 0);           // 悪くなるときは補正しない（理由が残る）
    }
  } finally { b.close(); }
});
