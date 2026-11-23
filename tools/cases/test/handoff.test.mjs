// 公開セットの署名・写真の安全確認（AIの写真チェック・オーナーの確認）の単体テスト（架空データ）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signSet, verifySetSignature, assertPhotoSafety, emailHash, signedText } from '../handoff.mjs';
import { readSet, ownerPrivacy } from '../run-approved.mjs';
import { fakeReport, fakeSet, OWNER, HMAC_KEY } from './fixture.mjs';

const photos = { p1: Buffer.from('fake-jpeg-1'), p2: Buffer.from('fake-jpeg-2') };
const cand = (mut) => { const s = fakeSet(fakeReport(), photos); if (mut) mut(s.candidates[0].report, s.candidates[0]); return s.candidates[0]; };
const hashes = [emailHash(OWNER)];

test('署名：正しい鍵なら通り、鍵違い・改ざん・署名なしは止まる', () => {
  const s = fakeSet(fakeReport(), photos);
  assert.equal(verifySetSignature(s, HMAC_KEY), true);
  assert.throws(() => verifySetSignature(s, 'other-key'), /一致しません/);
  const t = JSON.parse(JSON.stringify(s)); t.candidates[0].report.drafts.hp.description += '（書き換え）';
  assert.throws(() => verifySetSignature(t, HMAC_KEY), /一致しません/);
  const u = JSON.parse(JSON.stringify(s)); u.photos[0].sha256 = '0'.repeat(64);
  assert.throws(() => verifySetSignature(u, HMAC_KEY), /一致しません/);
  const n = JSON.parse(JSON.stringify(s)); delete n.signature;
  assert.throws(() => verifySetSignature(n, HMAC_KEY), /署名がありません/);
  assert.throws(() => verifySetSignature(s, ''), /鍵が設定されていません/);
});

test('署名の対象：写真の中身（base64）は含めず SHA-256 で代表させる。JSON の往復で変わらない', () => {
  const s = fakeSet(fakeReport(), photos);
  assert.ok(!signedText(s).includes(photos.p1.toString('base64')));
  assert.equal(signSet(JSON.parse(JSON.stringify(s)), HMAC_KEY).hex, s.signature.hex);
});

test('写真の安全確認：正しい記録なら通る（警告ありの写真は確認の記録が必要）', () => {
  assert.equal(assertPhotoSafety(cand(), ['p1', 'p2'], { approverHashes: hashes }), true);
});

const stops = [
  ['AIの写真チェックが未実施', (r) => { delete r.media[0].aiCheck; }, /未実施/],
  ['AIが写真を見られなかった（失敗）', (r) => { r.media[0].aiCheck.checked = false; }, /確認できていません/],
  ['AIの結果が不明（日時なし）', (r) => { r.media[0].aiCheck.at = ''; }, /結果が分かりません/],
  ['AIの結果が不明（concerns が配列でない）', (r) => { r.media[0].aiCheck.concerns = null; }, /結果が分かりません/],
  ['オーナーの公開OKの記録がない', (r) => { delete r.media[0].decidedBy; }, /記録がありません/],
  ['公開OKにしたのが自動処理（AI）', (r) => { r.media[0].decidedBy = '自動（AI）'; }, /記録がありません/],
  ['公開OKが AIチェックより前', (r) => { r.media[0].decidedAt = '2026-11-23T00:00:00Z'; }, /AIの写真チェックより前/],
  ['公開OKが HP記事の承認より後', (r) => { r.media[0].decidedAt = '2026-11-23T04:00:00Z'; }, /承認より後/],
  ['警告の確認の記録がない', (r) => { delete r.media[1].warningsCheckedAt; }, /警告（1件）/],
  ['公開OKにした人が登録した承認者でない', (r) => { r.media[0].decidedBy = 'someone@example.invalid'; }, /登録した承認者ではありません/],
  ['承認した人が登録した承認者でない', (r, c) => { c.approval.hp.by = 'someone@example.invalid'; }, /HP記事を承認した人が/]
];
for (const [name, mut, re] of stops) {
  test(`写真の安全確認で止める：${name}`, () => {
    assert.throws(() => assertPhotoSafety(cand(mut), ['p1', 'p2'], { approverHashes: hashes }), re);
  });
}

test('readSet：署名を求めたときは署名がない公開セットを止める。AIチェックなしの写真も止める', () => {
  const dir = mkdtempSync(join(tmpdir(), 'oshisuma-test-'));
  try {
    const ok = fakeSet(fakeReport(), photos);
    writeFileSync(join(dir, 'ok-set.json'), JSON.stringify(ok));
    assert.equal(readSet(join(dir, 'ok-set.json'), { requireSignature: true, hmacKey: HMAC_KEY, approverHashes: hashes }).photos.length, 2);
    const unsigned = fakeSet(fakeReport(), photos, { sign: false });
    writeFileSync(join(dir, 'u-set.json'), JSON.stringify(unsigned));
    assert.throws(() => readSet(join(dir, 'u-set.json'), { requireSignature: true, hmacKey: HMAC_KEY }), /署名がありません/);
    const r = fakeReport(); delete r.media[1].aiCheck; delete r.media[1].warningsCheckedAt;
    writeFileSync(join(dir, 'n-set.json'), JSON.stringify(fakeSet(r, photos)));
    assert.throws(() => readSet(join(dir, 'n-set.json'), {}), /未実施/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('承認者の SHA-256：大文字・空白の違いは同じ値。メールアドレスでないものは止める', async () => {
  const { approverHashes } = await import('../approver-hash.mjs');
  assert.equal(approverHashes([' Owner@Example.invalid ']), emailHash(OWNER));
  assert.equal(approverHashes([OWNER, 'b@example.invalid']).split(',').length, 2);
  assert.throws(() => approverHashes(['not-an-email']), /メールアドレス/);
  assert.throws(() => approverHashes([]), /メールアドレス/);
});

test('ownerPrivacy：加工なし（ぼかし・切り抜きなし）で、明るさ・色味の軽い補正（tone）だけ', () => {
  const c = cand();
  const p = ownerPrivacy(c, [{ id: 'p1', buf: photos.p1 }, { id: 'p2', buf: photos.p2 }], { approverHashes: hashes });
  for (const id of ['p1', 'p2']) {
    assert.equal(p.photos[id].status, 'ok');
    assert.deepEqual(p.photos[id].redact, []);
    assert.equal(p.photos[id].crop, null);
    assert.equal(p.photos[id].rotate, 0);
    assert.equal(p.photos[id].enhance, 'tone');
  }
  assert.equal(ownerPrivacy(c, [{ id: 'p1', buf: photos.p1 }], { enhance: 'off' }).photos.p1.enhance, 'off');
  assert.throws(() => ownerPrivacy(cand((r) => { delete r.media[0].aiCheck; }), [{ id: 'p1', buf: photos.p1 }]), /未実施/);
});
