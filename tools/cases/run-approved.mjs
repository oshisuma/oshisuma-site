// 公開セット（承認画面が作る1ファイル）から、HPのプレビューまでを1回で行う
//   node tools/cases/run-approved.mjs [--set <公開セット（…-set.json）>] --privacy <写真のプライバシー確認> [--push] [--work <作業フォルダ>] [--no-git]
//
//   --privacy   … AI（Claude Code）が写真を見て作った「写真のプライバシー確認」ファイル（必須）。
//                 公開OKの写真すべてについて、処理不要／塗りつぶし・ぼかし・切り抜き／公開しない を決めたもの（tools/cases/privacy.mjs）
//
//   --set 省略時 … このパソコンの「ダウンロード」フォルダで、いちばん新しい …-set.json を使う
//   --push      … 作業用ブランチを GitHub に送り、Cloudflare のプレビューができるまで待って URL を表示する
//                 （送らないときは、このパソコンの作業用ブランチに記録するところまで）
//   --no-git    … ブランチを作らず、今のフォルダに公開用ファイルを作るだけ（テスト用）
//
// 流れ：公開セットの確認 → 作業用ブランチ（main から）→ 公開用の画像 → 記事・一覧・サイトマップ → テストデータの確認
//       → 変わったファイルの確認 → 記録（コミット）→（--push）プレビュー
//
// 守ること
// - main には書き込まない・送らない。本番への公開は、オーナーがプレビューを確認して承認した後、別に行う
// - 承認した時点から内容が変わっていたら止める（HP記事・Google最新情報・Google写真一覧の指紋）
// - 写真は「公開OK」のものだけ。運ぶ途中で壊れた・すり替わった写真（SHA-256 が違う）は使わない
// - 同じ内容で公開済みなら何もしない。テストデータは本番用に作らない
// - 途中で問題があれば、そこで止めて理由を表示する（作ったファイルは消さずに残す）
// - 写真一覧用の画像・作業用のファイルはリポジトリの外（--work）に置く

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, SITE, CASES_URL, fingerprint, hpTitle } from './lib.mjs';
import { isPublishable } from './photos.mjs';
import { loadPrivacy, CHECK_ITEMS } from './privacy.mjs';
import { verifySetSignature, assertPhotoSafety } from './handoff.mjs';
import { checkStoreName, describe } from '../store-name.mjs';
import { stripPhrase } from '../phrase.mjs';
import { withoutCaseBlocks } from '../case-pages.mjs';
import { socialMarkdown } from './social.mjs';

// 事例を1件公開したときに、自動で反映されるページ（トップ・機種別・基板修理・地域別・ほかの記事の関連リンク）
const REFLECTED = /^(?:index\.html|repair\/(?:iphone|android|ipad|switch|board)\/index\.html|area\/[a-z-]+\/index\.html|repair\/cases\/\d{4}-[a-z0-9-]+\/index\.html)$/;

export const PAGES_PROJECT = 'oshisuma-site';

// Cloudflare Pages のブランチ用プレビューの名前（英小文字・数字以外はハイフン、28文字まで、末尾のハイフンは除く）
export function previewAlias(branch) {
  return branch.toLowerCase().replace(/[^a-z0-9]/g, '-').slice(0, 28).replace(/-+$/, '');
}
export function previewBase(branch) {
  return `https://${previewAlias(branch)}.${PAGES_PROJECT}.pages.dev`;
}
// 作業用ブランチの名前：報告IDの末尾（英数字）＋版。プレビューの名前が報告ごとに別になるようにする
export function branchName(c) {
  const tail = String(c.reportId).split('-').pop().toLowerCase();
  if (!/^[a-z0-9]{4,}$/.test(tail)) throw new Error(`報告ID「${c.reportId}」から作業用ブランチの名前を作れません。`);
  return `work/case-${tail}-v${Number(c.revision)}`;
}

// ダウンロードフォルダで、いちばん新しい公開セット（ブラウザが付ける「 (1)」などにも対応）
export function newestSet(dir = join(homedir(), 'Downloads')) {
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir).filter((f) => /-set(\s*\(\d+\))?\.json$/i.test(f)).map((f) => join(dir, f));
  files.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return files[0] || null;
}

// 承認者（メールアドレスの SHA-256・カンマ区切り）。GitHub の秘密の設定 CASE_APPROVER_SHA256 から渡す
export function approverHashesFromEnv(env = process.env) {
  const list = String(env.CASE_APPROVER_SHA256 || '').split(',').map((s) => s.trim().toLowerCase()).filter((s) => /^[0-9a-f]{64}$/.test(s));
  return list.length ? list : null;
}

// 公開セットを読み、承認と写真を確かめる（読むだけ）
// opts.hmacKey … 署名を確かめる鍵（あれば必ず確かめる）／opts.requireSignature … 署名がなければ止める
// opts.approverHashes … 承認者の確認（assertPhotoSafety）
export function readSet(file, opts = {}) {
  const s = JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''));
  if (s.exportVersion !== 1 || s.setVersion !== 1 || !Array.isArray(s.candidates) || !Array.isArray(s.photos)) throw new Error('公開セットの形式が正しくありません（承認画面の「公開セットをダウンロード」のファイルを使ってください）。');
  if (opts.requireSignature || opts.hmacKey) verifySetSignature(s, opts.hmacKey);
  if (s.candidates.length !== 1) throw new Error('公開セットには、報告が1件だけ入っている必要があります。');
  const c = s.candidates[0];
  const r = c.report;
  if (!r || r.reportId !== c.reportId || !r.drafts || !r.drafts.hp) throw new Error('公開セットの報告データが正しくありません。');
  // 保留中の記事は公開しない
  if (r.hold && r.hold.on) throw new Error('この記事は保留中です（承認画面で保留を解除し、承認し直してください）。');
  // 承認：HP記事は必須。Google最新情報・写真一覧は、承認済みなら内容が変わっていないこと
  const a = c.approval || {};
  if (!a.hp || a.hp.state !== 'approved') throw new Error('HP記事が承認済みではありません。');
  if (a.hp.fp !== fingerprint(r, 'hp')) throw new Error('HP記事が、承認した後に変わっています（承認画面で承認し直してください）。');
  for (const ch of ['gbp', 'gbpPhotos']) {
    if (a[ch] && a[ch].state === 'approved' && a[ch].fp !== fingerprint(r, ch)) throw new Error(`${ch === 'gbp' ? 'Google最新情報' : 'Google写真一覧'}が、承認した後に変わっています。`);
  }
  // 写真：「公開OK」の写真がちょうど全部入っていて、壊れていない
  const okIds = r.media.filter((m) => isPublishable(m) && m.alt).map((m) => m.id);
  const got = s.photos.map((p) => p.id);
  const missing = okIds.filter((id) => !got.includes(id));
  const extra = got.filter((id) => !okIds.includes(id));
  if (missing.length) throw new Error(`「公開OK」の写真 ${missing.join('・')} が公開セットに入っていません。`);
  if (extra.length) throw new Error(`「公開OK」ではない写真 ${extra.join('・')} が公開セットに入っています（使いません）。`);
  if (new Set(got).size !== got.length) throw new Error('同じ写真が2つ入っています。');
  // AIの写真チェックで警告がある写真は、オーナーが警告を確認して「公開OK」にしたものだけ
  const unchecked = r.media.filter((m) => got.includes(m.id) && m.aiCheck && (m.aiCheck.concerns || []).length && !m.warningsCheckedAt).map((m) => m.id);
  if (unchecked.length) throw new Error(`写真 ${unchecked.join('・')} にはAIの警告があり、オーナーの確認の記録がありません（承認画面で確認してください）。`);
  // AIの写真チェックが未実施・失敗・結果不明の写真は使わない。オーナー本人の「公開OK」の記録も確かめる
  assertPhotoSafety(c, got, { approverHashes: opts.approverHashes || null });
  const photos = s.photos.map((p) => {
    if (p.reportId !== c.reportId) throw new Error(`写真 ${p.id} が別の報告のものです。`);
    if (!new RegExp(`^${p.id}\\.(jpe?g|png|heic|webp)$`, 'i').test(p.name || '')) throw new Error(`写真 ${p.id} のファイル名が正しくありません。`);
    const buf = Buffer.from(p.base64 || '', 'base64');
    if (buf.length !== p.bytes) throw new Error(`写真 ${p.id} が途中で切れています（${buf.length}／${p.bytes}バイト）。`);
    if (createHash('sha256').update(buf).digest('hex') !== p.sha256) throw new Error(`写真 ${p.id} が承認画面で作ったものと違います（SHA-256 が一致しません）。`);
    return { id: p.id, name: p.name, buf };
  });
  return { set: s, candidate: c, photos };
}

// オーナーの確認（承認画面で「公開OK」・AIの警告の確認）から、写真の確認の内容を作る
// - 確認項目（CHECK_ITEMS）は、AIの写真チェックが実際に行われ（同じ項目を見るよう指示している）、
//   その結果を見てオーナー本人が「公開OK」にした写真だけに付ける（assertPhotoSafety を通らない写真は止める）
// - 写真は加工しない：塗りつぶし・ぼかし・切り抜き・傾きの修正はしない。
//   公開用のコピーだけ、サイズの変換・撮影情報の削除・明るさと色味の軽い補正（tone：悪くなる写真は補正しない）を行う。元の写真はそのまま
export function ownerPrivacy(c, photos, opts = {}) {
  const r = c.report;
  assertPhotoSafety(c, photos.map((p) => p.id), opts);
  const out = { reportId: c.reportId, version: 1, checkedBy: 'AIの写真チェック＋オーナー（承認画面で確認して公開OK）', checkedAt: (c.approval.hp && c.approval.hp.at) || '', photos: {} };
  for (const p of photos) {
    const m = r.media.find((x) => x.id === p.id);
    if (!m || !isPublishable(m)) throw new Stop(`写真 ${p.id} はオーナーの「公開OK」になっていません。`);
    out.photos[p.id] = {
      sha256: createHash('sha256').update(p.buf).digest('hex'), status: 'ok', checked: CHECK_ITEMS.slice(),
      crop: null, redact: [], rotate: 0, enhance: opts.enhance === 'off' ? 'off' : 'tone',
      note: (m.aiCheck.concerns || []).length ? 'AIの警告をオーナーが確認して公開OK' : 'AIの警告なし・オーナーが確認して公開OK'
    };
  }
  return out;
}

// ---------------------------------------------------------------- 実行
const gitRaw = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const git = (args) => gitRaw(args).trim();
const node = (script, args) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, [join(ROOT, 'tools/cases', script), ...args], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) };
  } catch (e) {
    return { code: e.status || 1, out: `${e.stdout || ''}${e.stderr || ''}` };
  }
};
const stamp = () => new Date(Date.now() + 9 * 3600000).toISOString().replace(/[-:]/g, '').slice(0, 15).replace('T', '-');
class Stop extends Error {}
const stop = (msg) => { throw new Stop(msg); };

export async function waitPreview(url, mark, minutes = 10) {
  const until = Date.now() + minutes * 60000;
  while (Date.now() < until) {
    try {
      const res = await fetch(url, { redirect: 'follow' });
      // 見つからないページでもトップページが返ることがあるため、記事の中身（URLの記載）で確かめる
      if (res.ok && (await res.text()).includes(mark)) return true;
    } catch { /* まだできていない */ }
    await new Promise((r) => setTimeout(r, 15000));
  }
  return false;
}

export async function main(argv) {
  const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
  const useGit = !argv.includes('--no-git');
  const push = argv.includes('--push');
  if (push && !useGit) stop('--push と --no-git は一緒に使えません。');
  const step = (s) => console.log(`\n■ ${s}`);

  step('1. 公開セットの確認');
  // --require-signature … 承認画面の署名がない公開セットは使わない（GitHub Actions での自動実行は必ずこれ）
  const requireSignature = argv.includes('--require-signature');
  if (requireSignature && !opt('--set')) stop('--require-signature のときは --set で公開セットを指定してください。');
  const setFile = opt('--set') ? resolve(opt('--set')) : newestSet();
  if (!setFile || !existsSync(setFile)) stop('公開セットが見つかりません。承認画面の「公開セットをダウンロード」でダウンロードしてください。');
  console.log(`  ファイル：${setFile.split(/[\\/]/).pop()}`);
  const safetyOpts = { approverHashes: approverHashesFromEnv() };
  if (requireSignature && !safetyOpts.approverHashes) stop('承認者の登録（CASE_APPROVER_SHA256）がないため、自動では進めません。');
  let read;
  try { read = readSet(setFile, { ...safetyOpts, requireSignature, hmacKey: process.env.CASE_HANDOFF_HMAC_KEY || '' }); } catch (e) { stop(e.message); }
  const { candidate: c, photos } = read;
  const r = c.report;
  const id = c.reportId;
  const hp = r.drafts.hp;
  const isTest = r.status === 'test' || (r.source && r.source.type === 'test');
  if (isTest) stop('テストデータは本番用に作りません。');
  if (hp.date !== hp.slug.slice(0, 10)) stop(`掲載日（${hp.date}）と記事のURLの日付（${hp.slug.slice(0, 10)}）が違います。`);
  const recFile = join(ROOT, 'content/case-reports/published', `${id}.json`);
  if (existsSync(recFile)) {
    const before = JSON.parse(readFileSync(recFile, 'utf8'));
    if (before.publishLog && before.publishLog.hp && before.publishLog.hp.fp === c.approval.hp.fp) stop('この内容はすでに公開済みです（何もしません）。');
  }
  // 写真のプライバシー確認（必須）：公開OKの写真すべてを、この写真そのもの（SHA-256）で確認してあること
  // --owner-check … オーナーが承認画面で写真を確認して「公開OK」にした判断をそのまま使う（写真は加工しない：
  //                 塗りつぶし・ぼかし・切り抜き・傾きの修正・画質の補正をしない。サイズの変換と撮影情報の削除だけ）
  const ownerCheck = argv.includes('--owner-check');
  if (ownerCheck && opt('--privacy')) stop('--owner-check と --privacy は一緒に使えません。');
  // 写真の自動加工（塗りつぶし・ぼかし・切り抜き）は、オーナーの決定（2026-11）で使わない。
  // 古い --privacy の方法は、OSHISUMA_ALLOW_PHOTO_EDITS=yes を明示したときだけ（自動実行では使わない）
  if (!ownerCheck && process.env.OSHISUMA_ALLOW_PHOTO_EDITS !== 'yes') stop('写真は加工しない方針のため、--owner-check で実行してください（--privacy の写真加工は使いません）。');
  if (!ownerCheck && requireSignature) stop('自動実行では写真を加工しません（--owner-check を使います）。');
  let privacyFile = opt('--privacy') ? resolve(opt('--privacy')) : null;
  let privacy;
  if (ownerCheck) {
    try { privacy = ownerPrivacy(c, photos, { ...safetyOpts, enhance: argv.includes('--no-tone') ? 'off' : 'tone' }); } catch (e) { stop(e.message); }
  } else {
    if (!privacyFile || !existsSync(privacyFile)) stop('写真のプライバシー確認ファイル（--privacy）がありません。公開OKの写真を確認して処理の内容を決めるか、--owner-check（オーナーの確認だけ・加工なし）で実行してください。');
    try { privacy = loadPrivacy(privacyFile, id); } catch (e) { stop(e.message); }
  }
  for (const p of photos) {
    const e = privacy.photos[p.id];
    if (!e) stop(`写真 ${p.id} のプライバシー確認がありません（確認していない写真は公開しません）。`);
    if (createHash('sha256').update(p.buf).digest('hex') !== e.sha256) stop(`写真 ${p.id} が、プライバシー確認をした写真と違います。`);
    if (e.status === 'unsafe') stop(`写真 ${p.id} は、個人情報を安全に処理できないため公開しません。承認画面でこの写真を「使わない」にしてから、承認し直してください。`);
  }
  const title = hpTitle(hp);
  console.log(`  ○ ${title}（報告ID ${id}・版${c.revision}）`);
  console.log(`  ○ 承認：HP記事 承認済み／Google最新情報 ${c.approval.gbp ? c.approval.gbp.state : '-'}／Google写真一覧 ${c.approval.gbpPhotos ? c.approval.gbpPhotos.state : '-'}（承認後の変更なし）`);
  console.log(`  ○ 写真：公開OKの ${photos.map((p) => p.id).join('・')}（${photos.length}枚・壊れていない）`);
  console.log(`  ○ 写真のプライバシー確認：${photos.map((p) => `${p.id}＝${{ ok: '処理不要', processed: '処理して公開' }[privacy.photos[p.id].status]}`).join('・')}`);
  console.log(`  ○ 掲載日：${hp.date}　記事のURL：${SITE}${CASES_URL}${hp.slug}/`);

  let branch = null;
  if (useGit) {
    step('2. 作業用ブランチ（main から作る）');
    if (git(['status', '--porcelain'])) stop('HPのフォルダに、記録していない変更があります。先に片付けてから実行してください。');
    // 記録（コミット）に使う名前がないと最後で止まるため、ブランチを作る前に確かめる
    let who = '';
    try { who = git(['config', 'user.email']); } catch { who = ''; }
    if (!who) stop('記録に使う名前・メールアドレスが、このリポジトリに設定されていません（git config user.name／user.email）。');
    git(['fetch', 'origin', '--quiet']);
    branch = branchName(c);
    if (git(['branch', '--list', branch]) || git(['ls-remote', '--heads', 'origin', branch])) stop(`作業用ブランチ ${branch} はすでにあります（同じ版を二度作りません）。`);
    git(['switch', '--no-track', '-c', branch, 'origin/main']);
    console.log(`  ○ ${branch}（${git(['log', '-1', '--format=%h %s'])} から）`);
  }

  step(`${useGit ? 3 : 2}. 公開用の画像を作る`);
  const work = resolve(opt('--work') || join(homedir(), 'oshisuma-case-work', `${id}-v${c.revision}-${stamp()}`));
  const rel = relative(ROOT, work);
  if (!rel.startsWith('..') && !isAbsolute(rel)) stop('作業フォルダはリポジトリの外にしてください。');
  if (existsSync(work) && readdirSync(work).length) stop(`作業フォルダ ${work} が空ではありません。`);
  mkdirSync(join(work, 'photos', id), { recursive: true });
  for (const p of photos) writeFileSync(join(work, 'photos', id, p.name), p.buf);
  if (ownerCheck) {
    privacyFile = join(work, 'photo-check-owner.json');      // 作業フォルダ（リポジトリの外）に置き、画像の作成で使う
    writeFileSync(privacyFile, JSON.stringify(privacy, null, 2));
  }
  const candFile = join(work, 'candidates.json');
  writeFileSync(candFile, JSON.stringify({ exportVersion: 1, exportedAt: read.set.exportedAt, candidates: [c] }, null, 2));
  const prepared = join(work, 'prepared.json');
  let res = node('prepare-approved.mjs', ['--candidates', candFile, '--photos', join(work, 'photos'), '--out', prepared, '--gbp-out', join(work, 'gbp-photos'), '--privacy', privacyFile]);
  console.log(res.out.trim().replace(/^/gm, '  '));
  if (res.code !== 0) stop('公開用の画像を作れませんでした。');

  step(`${useGit ? 4 : 3}. 記事・一覧のカード・サイトマップを作る`);
  res = node('publish.mjs', ['--candidates', prepared, '--mode', 'production']);
  console.log(res.out.trim().replace(/^/gm, '  '));
  if (res.code !== 0 || !/○ (公開用に作成|新しい版に更新)：/.test(res.out)) stop('記事を作れませんでした（上の理由を確認してください）。');
  // 公開した事例を、関係するページへ反映する（tools/case-pages.mjs）
  for (const f of ['../case-pages.mjs', '../phrase.mjs', '../build-area-pages.mjs']) {
    res = node(f, []);
    console.log(res.out.trim().replace(/^/gm, '  '));
    if (res.code !== 0) stop(`関係するページへの反映ができませんでした（${f}）。`);
  }
  const notes = JSON.parse(readFileSync(prepared, 'utf8')).candidates[0].report.media.filter((m) => m.qualityNote).map((m) => `写真 ${m.id}：${m.qualityNote}`);
  // 写真のプライバシー確認の記録（誰でも見られるため、メモは入れない。処理した範囲・方法・理由だけ）
  const privacyRec = { reportId: id, version: 1, checkedBy: privacy.checkedBy || 'AI（Claude Code）', checkedAt: privacy.checkedAt || '', photos: {} };
  for (const p of photos) {
    const e = privacy.photos[p.id];
    privacyRec.photos[p.id] = { sha256: e.sha256, status: e.status, checked: e.checked, crop: e.crop || null, redact: (e.redact || []).map((r) => ({ x: r.x, y: r.y, w: r.w, h: r.h, method: r.method, reason: r.reason })), rotate: e.rotate || 0, enhance: e.enhance || 'auto' };
  }
  mkdirSync(join(ROOT, 'content/case-reports/photo-privacy'), { recursive: true });
  writeFileSync(join(ROOT, 'content/case-reports/photo-privacy', `${id}.json`), `${JSON.stringify(privacyRec, null, 2)}\n`);

  if (!useGit) {
    console.log(`\n○ 完了（ブランチ・記録なし）：${title}\n  作業フォルダ：${work}`);
    return { work, title, slug: hp.slug, notes };
  }

  step('5. 変わったファイルとテストデータの確認');
  // 先頭の2文字は状態（例「 M」「??」）。trim すると1行目がずれるため、そのまま読む
  const changed = gitRaw(['status', '--porcelain', '-uall']).split('\n').filter(Boolean).map((l) => l.slice(3).replace(/^"|"$/g, ''));
  const allowed = (f) => f === `repair/cases/${hp.slug}/index.html` || f === 'repair/cases/index.html' || f === 'sitemap.xml' ||
    f === `content/case-reports/published/${id}.json` || f === 'content/case-reports/_logs/publish.jsonl' || f === `content/case-reports/photo-privacy/${id}.json` || /^repair\/cases\/images\/[a-z0-9-]+\.(jpg|webp)$/.test(f) || REFLECTED.test(f);
  const odd = changed.filter((f) => !allowed(f));
  if (odd.length) stop(`予定外のファイルが変わっています（記録しません）：${odd.join('、')}`);
  // 反映先のページは、修理事例の欄だけが変わっていることを確かめる（ほかの場所が変わっていたら止める）
  const rest = (s) => withoutCaseBlocks(stripPhrase(s.replace(/\r\n/g, '\n')));
  const touched = changed.filter((f) => REFLECTED.test(f) && f !== `repair/cases/${hp.slug}/index.html` && rest(gitRaw(['show', `HEAD:${f}`])) !== rest(readFileSync(join(ROOT, f), 'utf8')));
  if (touched.length) stop(`修理事例の欄以外が変わっているページがあります（記録しません）：${touched.join('、')}`);
  // 正式店舗名と違う表記があれば、記録・送信の前に止める（この作業で変わったファイルだけを見る）
  const names = checkStoreName(ROOT, changed);
  if (names.length) stop(`店舗名の表記が違います（記録しません）：${names.map(describe).join('、')}`);
  git(['add', '--', ...changed]);
  res = node('check-no-test-data.mjs', []);
  console.log(res.out.trim().replace(/^/gm, '  '));
  if (res.code !== 0) stop('テスト用のものが混ざっています（記録しません）。');
  changed.forEach((f) => console.log(`  ・${f}`));

  step('6. 作業用ブランチに記録');
  if (git(['rev-parse', '--abbrev-ref', 'HEAD']) !== branch || !branch.startsWith('work/case-')) stop('作業用ブランチではありません（記録しません）。');
  git(['commit', '-q', '-m', `修理事例を追加（プレビュー用）：${title}\n\n報告ID ${id}・版${c.revision}・HP記事の承認 ${c.approval.hp.fp}`]);
  console.log(`  ○ ${git(['log', '-1', '--format=%h %s'])}`);

  const base = previewBase(branch);
  const articleUrl = `${base}${CASES_URL}${hp.slug}/`;
  let previewReady = null;
  if (push) {
    step('7. GitHub の作業用ブランチへ送り、プレビューを待つ（main には送りません）');
    if (branch === 'main' || !branch.startsWith('work/case-')) stop('作業用ブランチ以外は送りません。');
    git(['push', '--quiet', 'origin', `${branch}:refs/heads/${branch}`]);
    // --no-wait … プレビューができるのを待たない（テスト用）
    if (!argv.includes('--no-wait')) {
      previewReady = await waitPreview(articleUrl, `${SITE}${CASES_URL}${hp.slug}/`);
      console.log(previewReady ? '  ○ プレビューができました。' : '  △ 10分待ってもプレビューを確認できませんでした（少し待ってから開いてください）。');
    }
  }
  console.log(`\n○ 完了：${title}`);
  console.log(`  記事のプレビュー：${articleUrl}${push ? '' : '（--push で送った後に見られます）'}`);
  console.log(`  一覧のプレビュー：${base}${CASES_URL}`);
  console.log(`  作業フォルダ（写真一覧用の画像など・リポジトリの外）：${work}`);
  notes.forEach((n) => console.log(`  ※ ${n}`));
  const prUrl = `https://github.com/oshisuma/oshisuma-site/compare/main...${branch}?expand=1`;
  if (push) console.log(`  GitHubのレビュー（PR）を作るページ：${prUrl}`);
  console.log('  まだ本番には公開していません。オーナーがプレビューを確認し、承認してから main に統合します。');
  return { work, title, slug: hp.slug, branch, articleUrl, listUrl: `${base}${CASES_URL}`, notes, prUrl, previewReady, sha: git(['rev-parse', 'HEAD']), liveUrl: `${SITE}${CASES_URL}${hp.slug}/`, social: socialMarkdown(r), reportId: id, revision: c.revision, hpFp: c.approval.hp.fp };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`\n× 止めました：${e.message}`);
    if (!(e instanceof Stop)) console.error(e.stack);
    process.exit(1);
  });
}
