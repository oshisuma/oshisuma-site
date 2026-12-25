// 承認画面（Apps Script）が Googleドライブの approved フォルダに置いた公開セットを、GitHub Actions が取りに行き、
// 作業用ブランチ・Cloudflare のプレビュー・GitHubのレビュー（PR）まで自動で作る。パソコンの常時起動・手動ダウンロードは不要。
//
//   node tools/cases/cloud-handoff.mjs [--dry-run] [--no-wait]
//     --dry-run … 公開セットの一覧と確認だけ（ブランチ・PR・記録を作らない）
//     --no-wait … プレビューができるのを待たない（テスト用）
//
// 必要な設定（GitHub の秘密の設定。値はログに出さない）
//   GDRIVE_SA_KEY           … Google Cloud のサービスアカウントの鍵（JSON）。approved フォルダだけを「閲覧者」で共有する
//   CASE_APPROVED_FOLDER_ID … approved フォルダのID（オシスマ_修理事例_受け渡し/approved）
//   CASE_HANDOFF_HMAC_KEY   … 公開セットの署名の鍵（承認画面のスクリプトプロパティ HANDOFF_HMAC_KEY と同じ値）
//   CASE_APPROVER_SHA256    … 承認者のメールアドレスの SHA-256（カンマ区切り。メールアドレスそのものは置かない）
//   GITHUB_TOKEN            … GitHub Actions が自動で渡す（このリポジトリの作業用ブランチ・PR・記録用ブランチだけに使う）
//
// 守ること
// - 公開セット（スタッフの報告・元の写真を含む）はリポジトリに入れない。リポジトリの外の一時フォルダで使い、終わったら消す
// - 確認待ちの PR があるうちは次の記事を作らない。失敗した分は、続きから行う（--retry-failed で、止めたものもやり直す）
// - 変数 CASE_AUTO_MERGE=on のときだけ、承認画面の承認1回で本番公開まで進める（初期はオフ）
// - リポジトリに入るのは、承認された記事・一覧・関係するページの事例欄・サイトマップ・撮影情報を消した公開用の画像・公開の記録だけ（run-approved.mjs の確認）
// - main には書き込まない。PR を作るだけで、統合（＝本番公開）はオーナーが GitHub で承認したときだけ
// - 署名がない・一致しない公開セット、AIの写真チェックが未実施・失敗・不明の写真、オーナーの確認の記録がない写真は止める
// - 処理した公開セットは、記録用ブランチ（case-handoff-state）にファイルIDと結果だけを残す（顧客情報・記事の中身は入れない）
//   → 同じ公開セットを二度処理しない・止まったものを30分ごとに繰り返さない（承認し直すと新しい公開セットになる）
// - プルリクエスト（他人のコード）から実行されたときは、秘密の設定を使わずに止める
import { readFileSync, writeFileSync, mkdtempSync, rmSync, chmodSync } from 'node:fs';
import { createSign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT } from './lib.mjs';
import { main as runApproved, branchName, waitPreview } from './run-approved.mjs';

export const STATE_BRANCH = 'case-handoff-state';
// 承認1回での公開（スイッチ）：GitHub の変数 CASE_AUTO_MERGE が on のときだけ。初期はオフ＝PR をオーナーが統合するまで公開しない
export const autoMergeOn = (env = process.env) => env.CASE_AUTO_MERGE === 'on';
// 途中まで進んでいて、次の実行で続きから行うもの（記事やブランチは作り直さない）
const RESUME = ['pr-failed', 'preview-wait', 'merge-failed', 'live-wait'];
const MAX_TRIES = 5;
const TIME_LIMIT = 20 * 60000;   // 1回の実行で新しい記事に取りかかるのは20分まで。残りは次の実行で続ける
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';

const git = (args, input) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', input, stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'pipe'] }).trim();
const tryGit = (args) => { try { return git(args); } catch { return null; } };

// ---------------------------------------------------------------- 実行してよい場所か
export function assertTrustedContext(env = process.env) {
  if (!env.GITHUB_ACTIONS) return;                              // このパソコンでのテスト
  const ev = env.GITHUB_EVENT_NAME || '';
  if (/^pull_request/.test(ev)) throw new Error('プルリクエストからは実行しません（秘密の設定を使わない）。');
  if (!['schedule', 'workflow_dispatch'].includes(ev)) throw new Error(`この起動方法（${ev}）では実行しません。`);
  if (env.GITHUB_REF !== 'refs/heads/main') throw new Error('main のワークフローからだけ実行します。');
}

// ---------------------------------------------------------------- Googleドライブ（読むだけ）
function b64url(v) { return Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url'); }

export async function driveToken(saJson, env = process.env, fetchFn = fetch) {
  let sa;
  try { sa = JSON.parse(saJson); } catch { throw new Error('GDRIVE_SA_KEY の形式が正しくありません。'); }
  if (sa.type !== 'service_account' || !sa.client_email || !sa.private_key) throw new Error('GDRIVE_SA_KEY はサービスアカウントの鍵ではありません。');
  const tokenUrl = env.GOOGLE_TOKEN_URL || sa.token_uri || 'https://oauth2.googleapis.com/token';
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url({ iss: sa.client_email, scope: DRIVE_SCOPE, aud: tokenUrl, iat: now, exp: now + 3000 })}`;
  const sig = createSign('RSA-SHA256').update(unsigned).sign(sa.private_key).toString('base64url');
  const res = await fetchFn(tokenUrl, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }) });
  if (!res.ok) throw new Error(`Googleドライブに接続できませんでした（${res.status}）。`);
  const j = await res.json();
  if (!j.access_token) throw new Error('Googleドライブの接続の許可を受け取れませんでした。');
  return j.access_token;
}

export async function listSets(token, folderId, env = process.env, fetchFn = fetch) {
  if (!/^[A-Za-z0-9_-]{10,}$/.test(folderId || '')) throw new Error('CASE_APPROVED_FOLDER_ID が正しくありません。');
  const base = env.GDRIVE_API_BASE || 'https://www.googleapis.com/drive/v3';
  const q = `'${folderId}' in parents and trashed = false and name contains '-set.json'`;
  const out = [];
  let page = '';
  do {
    const u = new URL(`${base}/files`);
    u.searchParams.set('q', q);
    u.searchParams.set('fields', 'nextPageToken,files(id,name,md5Checksum,size,createdTime)');
    u.searchParams.set('orderBy', 'createdTime');
    u.searchParams.set('pageSize', '100');
    if (page) u.searchParams.set('pageToken', page);
    const res = await fetchFn(u, { headers: { authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`approved フォルダの一覧を読めませんでした（${res.status}）。フォルダをサービスアカウントと共有してあるか確かめてください。`);
    const j = await res.json();
    out.push(...(j.files || []).filter((f) => /-set\.json$/.test(f.name)));
    page = j.nextPageToken || '';
  } while (page);
  return out;
}

export async function downloadSet(token, file, dir, env = process.env, fetchFn = fetch) {
  const base = env.GDRIVE_API_BASE || 'https://www.googleapis.com/drive/v3';
  const res = await fetchFn(`${base}/files/${encodeURIComponent(file.id)}?alt=media`, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`公開セットを読めませんでした（${res.status}）。`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > 60 * 1024 * 1024) throw new Error('公開セットが大きすぎます。');
  const path = join(dir, `${file.id}-set.json`);
  writeFileSync(path, buf);
  try { chmodSync(path, 0o600); } catch { /* Windows */ }
  return path;
}

// ---------------------------------------------------------------- 記録用ブランチ（ファイルIDと結果だけ）
export const stateKey = (f) => `${f.id}:${f.md5Checksum || f.size || ''}`;

export function loadState() {
  if (tryGit(['fetch', '--quiet', 'origin', `+refs/heads/${STATE_BRANCH}:refs/remotes/origin/${STATE_BRANCH}`]) === null) return { state: { version: 1, sets: {} }, parent: null };
  const parent = tryGit(['rev-parse', `refs/remotes/origin/${STATE_BRANCH}`]);
  const text = parent && tryGit(['show', `${parent}:state.json`]);
  return { state: text ? JSON.parse(text) : { version: 1, sets: {} }, parent };
}

export function saveState(state, parent, message) {
  const blob = git(['hash-object', '-w', '--stdin'], `${JSON.stringify(state, null, 2)}\n`);
  const tree = git(['mktree'], `100644 blob ${blob}\tstate.json\n`);
  const commit = git(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', message]);
  git(['push', '--quiet', 'origin', `${commit}:refs/heads/${STATE_BRANCH}`]);
  return commit;
}

// ---------------------------------------------------------------- GitHubのレビュー（PR）
export function prBody(out) {
  return [
    '## 修理事例の追加（プレビュー確認待ち）',
    '',
    `- 記事のプレビュー：${out.articleUrl}`,
    `- 一覧のプレビュー：${out.listUrl}`,
    `- 報告ID：${out.reportId}（版${out.revision}）／HP記事の承認：\`${out.hpFp}\``,
    '',
    'オーナーが承認画面（スマホ）で記事と写真を確認・承認した内容から、自動で作りました。',
    '写真：AIの写真チェック済み・オーナーが「公開OK」にしたものだけ。公開用のコピーだけ、サイズの変換・撮影情報（位置情報など）の削除・明るさと色味の軽い補正をしています（ぼかし・切り抜きなし。元の写真はそのまま）。',
    '',
    '### 本番に公開するには',
    '1. 上のプレビューをスマホで開いて、記事・写真・一覧を確認する',
    '2. 問題なければ、この PR を GitHub アプリで承認して統合（Merge）する → 本番のHPに反映されます',
    '3. 直したいところがあれば、統合せずに承認画面で差し戻してください',
    '',
    '※ Googleビジネスプロフィールへの投稿は、API の審査が終わるまで行いません。',
    '',
    ...(out.social ? [out.social, ''] : []),
    '🤖 自動作成（tools/cases/cloud-handoff.mjs）'
  ].join('\n');
}

export async function createPr(out, env = process.env, fetchFn = fetch) {
  const api = env.GITHUB_API_URL || 'https://api.github.com';
  const repo = env.GITHUB_REPOSITORY || 'oshisuma/oshisuma-site';
  const headers = { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'content-type': 'application/json', 'user-agent': 'oshisuma-case-handoff' };
  if (!env.GITHUB_TOKEN) throw new Error('GITHUB_TOKEN がないため、PR を作れません。');
  if (out.branch === 'main' || !/^work\/case-[a-z0-9]+-v\d+$/.test(out.branch)) throw new Error('作業用ブランチ以外の PR は作りません。');
  // 通信が切れたときは少し待ってやり直す（返事が届かずに PR だけできていた場合は、下の 422 で既存の PR を使う）
  const call = async (url, init) => {
    for (let i = 0; ; i++) {
      try { return await fetchFn(url, init); } catch (e) { if (i >= 2) throw e; await new Promise((r) => setTimeout(r, 2000 * (i + 1))); }
    }
  };
  let res = await call(`${api}/repos/${repo}/pulls`, { method: 'POST', headers, body: JSON.stringify({ title: `【修理事例・プレビュー確認待ち】${out.title}`, head: out.branch, base: 'main', body: prBody(out), maintainer_can_modify: true }) });
  if (res.status === 422) {
    // 同じブランチの PR がすでにある
    res = await call(`${api}/repos/${repo}/pulls?state=open&head=${encodeURIComponent(`${repo.split('/')[0]}:${out.branch}`)}`, { headers });
    const list = res.ok ? await res.json() : [];
    if (!list.length) throw new Error('PR を作れませんでした（422）。');
    return { number: list[0].number, url: list[0].html_url, existing: true };
  }
  if (!res.ok) throw new Error(`PR を作れませんでした（${res.status}）。`);
  const pr = await res.json();
  // 目印（承認画面が Gmail で知らせるときに使う）。付けられなくても PR はそのまま
  try { await call(`${api}/repos/${repo}/issues/${pr.number}/labels`, { method: 'POST', headers, body: JSON.stringify({ labels: ['case-auto'] }) }); } catch { /* 目印なし */ }
  return { number: pr.number, url: pr.html_url };
}

// ---------------------------------------------------------------- GitHub：確認待ちの PR・統合
async function gh(path, env, fetchFn, init = {}) {
  const res = await fetchFn(`${env.GITHUB_API_URL || 'https://api.github.com'}/repos/${env.GITHUB_REPOSITORY || 'oshisuma/oshisuma-site'}${path}`, { ...init, headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'content-type': 'application/json', 'user-agent': 'oshisuma-case-handoff' } });
  return { status: res.status, ok: res.ok, json: await res.json().catch(() => ({})) };
}
// まだ統合していない修理事例の PR（あるうちは次の記事を作らない。一覧やトップを同時に変えて、ぶつかるのを防ぐ）
export async function waitingPr(state, env, fetchFn) {
  const res = await gh('/pulls?state=open&per_page=100', env, fetchFn);
  if (!res.ok) throw new Error(`確認待ちの PR を調べられませんでした（${res.status}）。`);
  const mine = new Set(Object.values(state.sets).map((r) => r.branch).filter(Boolean));
  return res.json.find((p) => mine.has(p.head && p.head.ref)) || null;
}
// 承認済みの公開セットから作った PR を統合し、本番に出たことを確かめる。sha を渡し、確認した内容と違うものは統合しない
export async function publishPr(rec, env, fetchFn, { waitLive = waitPreview } = {}) {
  if (!autoMergeOn(env)) throw new Error('承認1回での公開はオフです。');
  if (!/^work\/case-[a-z0-9]+-v\d+$/.test(rec.branch || '') || !/^[0-9a-f]{40}$/.test(rec.sha || '')) throw new Error('統合する内容の記録がありません。');
  const res = await gh(`/pulls/${rec.number}/merge`, env, fetchFn, { method: 'PUT', body: JSON.stringify({ merge_method: 'merge', sha: rec.sha }) });
  if (!res.ok || !res.json.merged) throw new Error(`PR を統合できませんでした（${res.status}${res.json.message ? `：${String(res.json.message).slice(0, 120)}` : ''}）。GitHub アプリから手で統合することもできます。`);
  return waitLive(rec.live, rec.live);
}

// ---------------------------------------------------------------- 本体
export async function cloudHandoff(argv = [], env = process.env, deps = {}) {
  const fetchFn = deps.fetch || fetch;
  const run = deps.runApproved || runApproved;
  const dry = argv.includes('--dry-run');
  assertTrustedContext(env);
  for (const k of ['GDRIVE_SA_KEY', 'CASE_APPROVED_FOLDER_ID', 'CASE_HANDOFF_HMAC_KEY', 'CASE_APPROVER_SHA256']) if (!env[k]) throw new Error(`${k} が設定されていません。`);
  if (tryGit(['status', '--porcelain'])) throw new Error('リポジトリに記録していない変更があります。');
  const startBranch = git(['rev-parse', '--abbrev-ref', 'HEAD']);

  const token = await driveToken(env.GDRIVE_SA_KEY, env, fetchFn);
  const files = await listSets(token, env.CASE_APPROVED_FOLDER_ID, env, fetchFn);
  const loaded = loadState(), state = loaded.state;
  let parent = loaded.parent;
  // 止めたもの（stopped）は、オーナーが「失敗した分をやり直す」を選んだときだけ、もう一度行う
  const retryStopped = argv.includes('--retry-failed') || env.CASE_RETRY_FAILED === 'true';
  const todo = files.filter((f) => { const s = state.sets[stateKey(f)]; return !s || (RESUME.includes(s.result) && (retryStopped || (s.tries || 1) < MAX_TRIES)) || (retryStopped && s.result === 'stopped'); });
  console.log(`approved フォルダの公開セット：${files.length}件（新しいもの ${todo.length}件）`);
  const results = [];
  if (dry || !todo.length) return results;

  const auto = autoMergeOn(env), started = Date.now();
  const save = () => { parent = saveState(state, parent, `修理事例の自動受け渡し：${results.map((r) => r.result).join('・')}`); };
  const waitLive = argv.includes('--no-wait') ? async () => true : waitPreview;
  // PR を作り（あれば使い）、承認1回での公開がオンなら、統合して本番を確かめるところまで進める
  const advance = async (rec, out, f) => {
    if (rec.result !== 'live-wait') {
      // 続きから行うときは、前に作った PR をそのまま使う（二重に作らない）
      const pr = rec.number ? { url: rec.pr, number: rec.number } : await createPr(out, env, fetchFn);
      Object.assign(rec, { result: 'pr', pr: pr.url, number: pr.number });
      console.log(`○ PR：${pr.url}\n  プレビュー：${rec.preview}`);
      if (!auto) return;
      if (!argv.includes('--no-wait') && rec.previewReady !== true) {
        rec.previewReady = await waitLive(rec.preview, rec.live);
        if (!rec.previewReady) { Object.assign(rec, { result: 'preview-wait', reason: 'プレビューがまだできていません。次の実行で続けます。' }); return; }
      }
      // 統合の直前に、公開セットが approved フォルダに残っていること（承認が取り消されていないこと）を確かめる
      if (!(await listSets(token, env.CASE_APPROVED_FOLDER_ID, env, fetchFn)).some((x) => stateKey(x) === stateKey(f))) { Object.assign(rec, { result: 'stopped', reason: '公開セットが approved フォルダからなくなったため、公開しませんでした。' }); return; }
      Object.assign(rec, { result: 'merge-failed' });
      const live = await publishPr(rec, env, fetchFn, { waitLive });
      Object.assign(rec, live ? { result: 'published' } : { result: 'live-wait', reason: '統合しました。本番に出たことは、次の実行で確かめます。' });
    } else if (await waitLive(rec.live, rec.live)) rec.result = 'published';
    if (rec.result === 'published') { delete rec.reason; console.log(`○ 公開しました：${rec.live}`); }
  };
  const tmp = mkdtempSync(join(tmpdir(), 'oshisuma-handoff-'));   // リポジトリの外。最後に消す
  try {
    for (const f of todo) {
      const prev = state.sets[stateKey(f)];
      const resume = prev && RESUME.includes(prev.result) && prev.sha;
      if (!resume) {
        if (Date.now() - started > TIME_LIMIT) { console.log('\n残りは次の実行で続けます（時間の上限）。'); break; }
        const open = await waitingPr(state, env, fetchFn);
        if (open) { console.log(`\n確認待ちの PR（#${open.number}）があるため、残りの記事は、統合または終了したあとの実行で作ります。`); break; }
      }
      const rec = { ...(resume ? prev : {}), file: f.name.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120), at: new Date().toISOString(), tries: ((prev && prev.tries) || 0) + 1 };
      console.log(`\n=== ${rec.file}${resume ? '（続きから）' : ''}`);
      try {
        if (resume) {
          const now = tryGit(['ls-remote', '--heads', 'origin', rec.branch]) || '';
          if (rec.result !== 'live-wait' && !now.startsWith(rec.sha)) throw new Error('作業用ブランチの内容が、作ったときと違います（公開しません）。');
          // 前回のあとに統合されていれば（オーナーが手で統合した場合も）、統合はせず、本番の確認だけ行う
          if (rec.number && rec.result !== 'live-wait') {
            const pr = await gh(`/pulls/${rec.number}`, env, fetchFn);
            if (pr.ok && pr.json.merged) rec.result = 'live-wait';
            else if (pr.ok && pr.json.state === 'closed') throw new Error('PR が統合されずに閉じられたため、公開しません。');
          }
          try { await advance(rec, { branch: rec.branch, title: rec.title, articleUrl: rec.preview, listUrl: rec.preview.replace(/[^/]+\/$/, ''), reportId: rec.reportId, revision: rec.revision, hpFp: rec.hpFp }, f); }
          catch (e) { rec.reason = String(e.message).slice(0, 200); if (rec.result === 'pr') rec.result = 'pr-failed'; console.log(`△ ${rec.reason}`); }
        } else {
        const setPath = await downloadSet(token, f, tmp, env, fetchFn);
        // すでに同じ版の作業用ブランチがあれば、そのまま（二重に作らない）
        let br = null;
        try { br = branchName(JSON.parse(readFileSync(setPath, 'utf8')).candidates[0]); } catch { /* 確認は run-approved で */ }
        if (br && tryGit(['ls-remote', '--heads', 'origin', br])) {
          Object.assign(rec, { result: 'exists', branch: br });
        } else {
          const out = await run(['--set', setPath, '--owner-check', '--require-signature', '--push', '--work', join(tmp, `work-${f.id}`), ...(argv.includes('--no-wait') ? ['--no-wait'] : [])]);
          Object.assign(rec, { branch: out.branch, preview: out.articleUrl, previewReady: out.previewReady, sha: out.sha, live: out.liveUrl, title: out.title, reportId: out.reportId, revision: out.revision, hpFp: out.hpFp });
          try {
            await advance(rec, out, f);
          } catch (e) {
            if (rec.pr) { rec.reason = String(e.message).slice(0, 200); console.log(`△ PR まではできましたが、公開はまだです（${rec.reason}）`); }
            else {
            // ブランチとプレビューはできている。PR だけ手で作れるように、作るページを残す（実行は「失敗」にして知らせる）
            Object.assign(rec, { result: 'pr-failed', compare: out.prUrl, reason: String(e.message).slice(0, 200) });
            console.log(`△ プレビューはできましたが、PR を作れませんでした（${rec.reason}）。PR を作るページ：${out.prUrl}`);
            }
          }
        }
        }
      } catch (e) {
        // 理由は公開の記録に残るため、短く（報告の中身は入れない。run-approved の理由は写真ID・項目名だけ）
        Object.assign(rec, { result: /すでに公開済み/.test(e.message) ? 'already-published' : 'stopped', reason: String(e.message).slice(0, 300) });
        console.log(`× 止めました：${rec.reason}`);
      } finally {
        try { if (git(['rev-parse', '--abbrev-ref', 'HEAD']) !== startBranch && !tryGit(['status', '--porcelain'])) git(['switch', '--quiet', startBranch]); } catch { /* 次の確認で止まる */ }
      }
      state.sets[stateKey(f)] = rec;
      results.push(rec);
      save();   // 1件ごとに記録する（途中で止まっても、済んだものを繰り返さない）
      if (tryGit(['status', '--porcelain'])) { rec.note = '記録していない変更が残ったため、ここで止めました。'; break; }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  if (env.GITHUB_STEP_SUMMARY) {
    writeFileSync(env.GITHUB_STEP_SUMMARY, results.map((r) => `- ${['pr', 'published'].includes(r.result) ? '○' : r.result === 'stopped' ? '×' : '・'} ${r.file}：${r.pr || r.reason || r.result}`).join('\n') + '\n', { flag: 'a' });
  }
  return results;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cloudHandoff(process.argv.slice(2)).then((results) => {
    // 止まったものがあれば失敗にする（GitHub がオーナーにメールで知らせる）
    if (results.some((r) => ['stopped', 'pr-failed', 'merge-failed'].includes(r.result) || r.note)) process.exit(1);
  }).catch((e) => { console.error(`× ${e.message}`); process.exit(1); });
}
