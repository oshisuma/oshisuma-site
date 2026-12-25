// 架空データで最初から最後まで（クラウド受け渡し）：
//   承認画面が approved フォルダに置いた公開セット（署名つき）→ Googleドライブ（模擬）→ cloud-handoff.mjs
//   → 作業用ブランチ（記事・一覧・サイトマップ・公開用の画像）→ 送信（このテストだけの一時リポジトリ。GitHub には送らない）
//   → PR（模擬の GitHub API）→ 記録用ブランチ → 2回目は何もしない／AIチェックのない公開セットは止める
// 実在のお客様・写真・Googleドライブ・GitHub・Cloudflare は使わない。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, cpSync, mkdirSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { ROOT } from '../lib.mjs';
import { findBrowser, startBrowser } from '../browser.mjs';
import { scanMetadata } from '../photos.mjs';
import { emailHash } from '../handoff.mjs';
import { stripPhrase } from '../../phrase.mjs';
import { withoutCaseBlocks } from '../../case-pages.mjs';
import { fakeReport, fakeSet, fakePhotos, OWNER, HMAC_KEY } from './fixture.mjs';

const hasBrowser = (() => { try { findBrowser(); return true; } catch { return false; } })();
const g = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const gBuf = (cwd, args) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });

function runNode(cwd, args, env) {
  return new Promise((res) => {
    const p = spawn(process.execPath, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    p.on('close', (code) => res({ code, out }));
  });
}

test('クラウド受け渡し：架空の公開セットから、作業用ブランチ・PR・記録まで（GitHubには送らない）', { skip: !hasBrowser && 'ブラウザがありません', timeout: 600000 }, async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'oshisuma-e2e-'));
  let server;
  try {
    // 1) 一時リポジトリ：今の作業中のコードを main にした複製と、送り先（bare）
    const bare = join(tmp, 'origin.git');
    const site = join(tmp, 'site');
    g(tmp, ['init', '--quiet', '--bare', bare]);
    g(tmp, ['clone', '--quiet', '--no-hardlinks', '--no-checkout', ROOT, site]);
    // 今の記録（HEAD）を取り込む。GitHub Actions の PR では HEAD がブランチ名のない記録（merge の記録）なので、clone だけでは中身が入らない
    g(site, ['fetch', '--quiet', ROOT, 'HEAD']);
    const changed = execFileSync('git', ['status', '--porcelain', '-uall'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean).map((l) => l.slice(3).replace(/^"|"$/g, ''));
    for (const f of changed) if (existsSync(join(ROOT, f))) { mkdirSync(dirname(join(site, f)), { recursive: true }); cpSync(join(ROOT, f), join(site, f)); }
    g(site, ['config', 'user.name', 'e2e-test']);
    g(site, ['config', 'user.email', 'e2e-test@example.invalid']);
    g(site, ['checkout', '--quiet', '-f', '-B', 'main', 'FETCH_HEAD']);
    g(site, ['add', '-A']);
    g(site, ['commit', '--quiet', '--allow-empty', '-m', 'e2e: 作業中のコードを main にする（一時リポジトリだけ）']);
    g(site, ['remote', 'set-url', 'origin', bare]);
    g(site, ['push', '--quiet', 'origin', 'main']);
    g(site, ['fetch', '--quiet', 'origin']);

    // 2) 架空の写真と公開セット（正しいもの・AIの写真チェックがないもの）
    const b = await startBrowser();
    let photos;
    try { photos = await fakePhotos(b); } finally { b.close(); }
    const good = fakeSet(fakeReport(), photos);
    const badReport = fakeReport({ reportId: 'R-20261123-e2ebad01', slugDate: '2026-11-22' });
    delete badReport.media[0].aiCheck;
    const bad = fakeSet(badReport, photos);
    const files = [
      { id: 'FILEbad0000002', name: 'R-20261123-e2ebad01-v3-bbbbbbbb-set.json', body: Buffer.from(JSON.stringify(bad, null, 2)) },
      // 鍵が違う（承認画面が作ったものではない）公開セット
      { id: 'FILEforged0003', name: 'R-20261123-e2ef0f0f-v3-cccccccc-set.json', body: Buffer.from(JSON.stringify(fakeSet(fakeReport({ reportId: 'R-20261123-e2ef0f0f', slugDate: '2026-11-21' }), photos, { key: 'forged-key' }))) },
      { id: 'FILEgood000001', name: 'R-20261123-e2e0c0de-v3-aaaaaaaa-set.json', body: Buffer.from(JSON.stringify(good, null, 2)) }
    ];

    // 3) 模擬の Google（トークン・Drive）と GitHub API
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const sa = { type: 'service_account', client_email: 'handoff@example.invalid', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
    const seen = { token: 0, list: 0, download: [], prs: [], labels: [], merges: 0, refuse: 1 };
    // 模擬の統合：一時リポジトリの main に、本物と同じ「統合の記録」を作る
    const mergeIn = (p) => { const tree = g(bare, ['merge-tree', '--write-tree', 'main', p.head]).split('\n')[0]; const c = g(bare, ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit-tree', tree, '-p', 'main', '-p', p.head, '-m', 'merge']); g(bare, ['update-ref', 'refs/heads/main', c]); p.merged = true; };
    server = createServer(async (req, res) => {
      let body = ''; for await (const c of req) body += c;
      const u = new URL(req.url, 'http://x');
      const json = (code, v) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
      if (u.pathname === '/token') {
        const jwt = new URLSearchParams(body).get('assertion').split('.');
        const ok = createVerify('RSA-SHA256').update(`${jwt[0]}.${jwt[1]}`).verify(publicKey, Buffer.from(jwt[2], 'base64url'));
        const claims = JSON.parse(Buffer.from(jwt[1], 'base64url'));
        seen.token++;
        if (!ok || claims.scope !== 'https://www.googleapis.com/auth/drive.readonly') return json(401, {});
        return json(200, { access_token: 'drive-token' });
      }
      if (u.pathname.startsWith('/drive/')) {
        if (req.headers.authorization !== 'Bearer drive-token') return json(401, {});
        if (u.pathname === '/drive/files') { seen.list++; assert.match(u.searchParams.get('q'), /'FOLDERapproved01' in parents/); return json(200, { files: files.map((f) => ({ id: f.id, name: f.name, md5Checksum: f.id.slice(-4), size: String(f.body.length) })) }); }
        const f = files.find((x) => u.pathname === `/drive/files/${x.id}`);
        if (f && u.searchParams.get('alt') === 'media') { seen.download.push(f.id); res.writeHead(200); return res.end(f.body); }
        return json(404, {});
      }
      if (u.pathname.startsWith('/gh/')) {
        if (req.headers.authorization !== 'Bearer gh-test-token') return json(401, {});
        if (u.pathname === '/gh/repos/oshisuma/oshisuma-site/pulls' && req.method === 'POST') { const p = JSON.parse(body); seen.prs.push(p); const n = 100 + seen.prs.length; return json(201, { number: n, html_url: `https://github.example.invalid/pull/${n}` }); }
        if (u.pathname.endsWith('/pulls')) return json(200, seen.prs.map((p, i) => ({ number: 101 + i, html_url: `https://github.example.invalid/pull/${101 + i}`, head: { ref: p.head }, open: !p.merged })).filter((p) => p.open && (!u.searchParams.get('head') || u.searchParams.get('head') === `oshisuma:${p.head.ref}`)));
        const one = u.pathname.match(/\/pulls\/(\d+)(\/merge)?$/), pr = one && seen.prs[one[1] - 101];
        if (pr && !one[2]) return json(200, { number: +one[1], state: pr.merged ? 'closed' : 'open', merged: !!pr.merged });
        if (pr && req.method === 'PUT') {
          seen.merges++;
          if (seen.refuse-- > 0) return json(405, { message: 'Pull Request is not mergeable' });
          if (JSON.parse(body).sha !== g(bare, ['rev-parse', pr.head])) return json(409, { message: 'Head branch was modified' });
          mergeIn(pr); return json(200, { merged: true });
        }
        if (/\/issues\/\d+\/labels$/.test(u.pathname)) { seen.labels.push(JSON.parse(body)); return json(200, []); }
      }
      json(404, {});
    });
    server.keepAliveTimeout = 1;   // 接続をすぐ切る（切れた接続を使ったときのやり直しも確かめる）
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const env = { ...process.env, GDRIVE_SA_KEY: JSON.stringify(sa), CASE_APPROVED_FOLDER_ID: 'FOLDERapproved01', CASE_HANDOFF_HMAC_KEY: HMAC_KEY,
      CASE_APPROVER_SHA256: emailHash(OWNER), GITHUB_TOKEN: 'gh-test-token', GITHUB_REPOSITORY: 'oshisuma/oshisuma-site',
      GOOGLE_TOKEN_URL: `${base}/token`, GDRIVE_API_BASE: `${base}/drive`, GITHUB_API_URL: `${base}/gh` };
    delete env.GITHUB_ACTIONS; delete env.GITHUB_STEP_SUMMARY; delete env.OSHISUMA_ALLOW_PHOTO_EDITS;

    // 4) 1回目：正しい公開セットは PR まで、AIチェックのない公開セットは止める（実行は「失敗」＝オーナーに知らせが届く）
    const first = await runNode(site, ['tools/cases/cloud-handoff.mjs', '--no-wait'], env);
    assert.equal(first.code, 1, first.out);
    assert.match(first.out, /○ PR：https:\/\/github\.example\.invalid\/pull\/101/, first.out);
    assert.match(first.out, /写真 p1：AIの写真チェックが行われていません（未実施）/, first.out);
    assert.match(first.out, /画質の補正：/, first.out);
    assert.match(first.out, /署名が一致しません/, first.out);
    assert.ok(!first.out.includes(OWNER), 'ログに承認者のメールアドレスが出ている');
    assert.ok(!first.out.includes(HMAC_KEY), 'ログに鍵が出ている');

    // 作業用ブランチ：送り先にあり、main は変わっていない
    const branch = 'work/case-e2e0c0de-v3';
    assert.ok(g(bare, ['branch', '--list', branch]), '作業用ブランチが送られていない');
    assert.ok(!g(bare, ['branch', '--list', 'work/case-e2ef0f0f-v3']), '偽の公開セットのブランチがある');
    assert.ok(!g(bare, ['branch', '--list', 'work/case-e2ebad01-v3']), '止めた公開セットのブランチがある');
    assert.equal(g(bare, ['rev-parse', 'main']), g(site, ['rev-parse', 'main']), 'main が変わっている');
    const diff = g(bare, ['diff', '--name-only', `main...${branch}`]).split('\n');
    const slug = good.candidates[0].report.drafts.hp.slug;
    assert.ok(diff.includes(`repair/cases/${slug}/index.html`));
    assert.ok(diff.includes('repair/cases/index.html') && diff.includes('sitemap.xml'));
    // 関係するページにも反映されている（トップ・機種別・地域別。記事は1件1ページのまま）
    assert.ok(diff.includes('index.html'), 'トップに反映されていない');
    assert.ok(diff.some((f) => /^area\/[a-z-]+\/index\.html$/.test(f)), '地域ページに反映されていない');
    assert.match(g(bare, ['show', `${branch}:index.html`]), new RegExp(`id="cases-grid"[\\s\\S]*/repair/cases/${slug}/`), 'トップから記事へのリンクがない');
    const images = diff.filter((f) => f.startsWith('repair/cases/images/'));
    assert.equal(images.length, 10, images.join(','));                          // 2枚 ×（記事 jpg/webp・一覧 jpg/webp・Google 用）
    for (const f of images) assert.match(f, /^repair\/cases\/images\/mito-iphone-15-battery-replacement-0[12](-card|-gbp)?\.(jpg|webp)$/);   // SEO 向けの名前
    const reflected = diff.filter((f) => /^(?:index\.html|repair\/(?:iphone|android|ipad|switch|board)\/index\.html|area\/[a-z-]+\/index\.html)$/.test(f));
    const rest = (b, f) => withoutCaseBlocks(stripPhrase(g(bare, ['show', `${b}:${f}`]).replace(/\r\n/g, '\n')));
    for (const f of reflected) assert.equal(rest(branch, f), rest('main', f), `修理事例の欄以外が変わっている：${f}`);
    for (const f of diff.filter((x) => !reflected.includes(x))) assert.match(f, /^(repair\/cases\/|sitemap\.xml$|content\/case-reports\/(published|photo-privacy)\/R-20261123-e2e0c0de\.json$|content\/case-reports\/_logs\/publish\.jsonl$)/, `予定外のファイル：${f}`);
    // 公開用の画像：撮影情報なし・元の写真そのものではない・重さの上限内
    const originals = [photos.p1, photos.p2].map((x) => x.toString('base64'));
    for (const f of images) {
      const buf = gBuf(bare, ['show', `${branch}:${f}`]);
      const meta = scanMetadata(buf);
      assert.ok(!meta.exif && !meta.gps && !meta.xmp, `${f} に撮影情報`);
      assert.ok(!originals.includes(buf.toString('base64')), `${f} が元の写真のまま`);
    }
    // 管理用の情報（承認者のメール・元写真のID・AIチェック・スタッフの報告文・公開セットそのもの）がリポジトリに入っていない
    const texts = diff.filter((f) => !f.startsWith('repair/cases/images/'));
    for (const word of [OWNER, 'FAKE-ORIGINAL', 'aiCheck', 'decidedBy', 'warningsCheckedAt', 'スタッフの報告文', '"signature"', '"base64"']) {
      const hit = (() => { try { return g(bare, ['grep', '-l', '-F', word, branch, '--', ...texts]); } catch { return ''; } })();
      assert.equal(hit, '', `「${word}」がリポジトリに入っています：${hit}`);
    }
    // PR：作業用ブランチ → main。プレビューの URL と承認の手順が入っている
    assert.equal(seen.prs.length, 1);
    assert.equal(seen.prs[0].head, branch);
    assert.equal(seen.prs[0].base, 'main');
    assert.match(seen.prs[0].body, /https:\/\/work-case-e2e0c0de-v3\.oshisuma-site\.pages\.dev\/repair\/cases\//);
    assert.match(seen.prs[0].body, /GitHub アプリで承認して統合/);
    assert.match(seen.prs[0].body, /<summary>Instagram<\/summary>[\s\S]*<summary>note<\/summary>[\s\S]*<summary>アメブロ<\/summary>/);
    assert.deepEqual(seen.labels, [{ labels: ['case-auto'] }]);
    // 記録用ブランチ：ファイルIDと結果だけ（メール・記事の中身なし）
    const state = JSON.parse(g(bare, ['show', 'case-handoff-state:state.json']));
    const recs = Object.values(state.sets);
    assert.deepEqual(recs.map((r) => r.result).sort(), ['pr', 'stopped', 'stopped']);
    const stateText = JSON.stringify(state);
    assert.ok(!stateText.includes(OWNER) && !stateText.includes('電池の減り'), '記録に管理用の情報');

    // 5) 2回目：同じ公開セットは処理しない（PR も増えない・成功で終わる）
    const second = await runNode(site, ['tools/cases/cloud-handoff.mjs', '--no-wait'], env);
    assert.equal(second.code, 0, second.out);
    assert.match(second.out, /新しいもの 0件/);
    assert.equal(seen.prs.length, 1);

    // 6) 確認待ちの PR があるうちは、次の記事を作らない（承認1回での公開はオフのまま）
    assert.equal(seen.merges, 0, 'オフなのに統合しようとした');
    files.push({ id: 'FILEgood000004', name: 'R-20261124-e2e0aaaa-v3-dddddddd-set.json', body: Buffer.from(JSON.stringify(fakeSet(fakeReport({ reportId: 'R-20261124-e2e0aaaa', slugDate: '2026-11-24' }), photos))) });
    const held = await runNode(site, ['tools/cases/cloud-handoff.mjs', '--no-wait'], env);
    assert.equal(held.code, 0, held.out);
    assert.match(held.out, /確認待ちの PR（#101）/);
    assert.equal(seen.prs.length, 1);

    // 7) オーナーが1件目を統合したあと、承認1回での公開をオンにする：統合を断られたら公開済みにせず、次の実行で続きから行う
    mergeIn(seen.prs[0]);
    const on = { ...env, CASE_AUTO_MERGE: 'on' };
    const refused = await runNode(site, ['tools/cases/cloud-handoff.mjs', '--no-wait'], on);
    assert.equal(refused.code, 1, refused.out);
    assert.match(refused.out, /統合できませんでした（405/);
    const done = await runNode(site, ['tools/cases/cloud-handoff.mjs', '--no-wait'], on);
    assert.equal(done.code, 0, done.out);
    assert.match(done.out, /（続きから）[\s\S]*○ 公開しました/);
    assert.equal(seen.prs.length, 2, '続きから行うときに PR が増えた');
    const list = g(bare, ['show', 'main:repair/cases/index.html']), top = g(bare, ['show', 'main:index.html']);
    for (const s of ['2026-11-23-mito-iphone15-battery-replacement', '2026-11-24-mito-iphone15-battery-replacement']) { assert.equal(list.split(`<a href="/repair/cases/${s}/"`).length, 2, `一覧に1枚だけ：${s}`); assert.ok(top.includes(s), `トップに反映：${s}`); }
    const again = await runNode(site, ['tools/cases/cloud-handoff.mjs', '--no-wait'], on);
    assert.equal(again.code, 0, again.out);
    assert.match(again.out, /新しいもの 0件/);
    assert.equal(seen.merges, 2, '公開済みのものをもう一度統合しようとした');
  } finally {
    if (server) server.close();
    rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
  }
});

test('プルリクエストや main 以外からは実行しない（秘密の設定を使わない）', async () => {
  const { assertTrustedContext } = await import('../cloud-handoff.mjs');
  assert.throws(() => assertTrustedContext({ GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/heads/main' }), /プルリクエスト/);
  assert.throws(() => assertTrustedContext({ GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'pull_request_target', GITHUB_REF: 'refs/heads/main' }), /プルリクエスト/);
  assert.throws(() => assertTrustedContext({ GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main' }), /起動方法/);
  assert.throws(() => assertTrustedContext({ GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/work/x' }), /main/);
  assert.doesNotThrow(() => assertTrustedContext({ GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'schedule', GITHUB_REF: 'refs/heads/main' }));
});
