// photo-process.js を、画面なしの Chromium 系ブラウザ（Edge／Chrome／Chromium）で動かすための部品
// - Windows（このパソコンのEdge）・macOS・Linux（GitHub Actions の Ubuntu に入っている Chrome）のどれでも動く（PR #14 の移植）
// - PHOTO_BROWSER_PATH（または従来の EDGE_PATH）で、使うブラウザを指定できる
// - 元の写真は読むだけ。ブラウザの作業用フォルダは終了時に消す
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { ROOT } from './lib.mjs';

export function browserCandidates(platform = process.platform, env = process.env) {
  const explicit = [env.PHOTO_BROWSER_PATH, env.EDGE_PATH].filter(Boolean);
  if (platform === 'win32') return [...explicit,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe'];
  if (platform === 'darwin') return [...explicit,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium'];
  return [...explicit, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium', '/usr/bin/chromium-browser', '/opt/google/chrome/chrome'];
}

export function findBrowser(platform = process.platform, env = process.env, exists = existsSync) {
  const found = browserCandidates(platform, env).find((p) => exists(p));
  if (!found) throw new Error('Chrome／Edge／Chromium が見つかりません。PHOTO_BROWSER_PATH に実行ファイルの場所を設定してください。');
  return found;
}

// 写真の形式（拡張子から）。HEIC はブラウザによって読めないため、偽の JPEG として扱わずに止める
export function imageMimeFromFilename(file) {
  const ext = extname(file).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.heic' || ext === '.heif') throw new Error('HEIC の写真はブラウザによって読めないため止めました。JPEG か PNG で送ってください（元の写真はそのまま）。');
  throw new Error(`対応していない写真の形式です：${ext}`);
}

export async function startBrowser() {
  const executable = findBrowser();
  if (typeof WebSocket !== 'function') throw new Error('Node.js 22 以上（WebSocket 対応）が必要です。');
  const profile = mkdtempSync(join(tmpdir(), 'oshisuma-photo-'));
  const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-background-networking', '--disable-sync', '--disable-features=Translate',
    `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'];
  // GitHub Actions（Ubuntu 24 以降）や root で動く Linux では、Chrome のサンドボックスが起動できない（OS の制限）。
  // そこでは --no-sandbox を使う。対象は承認済みの写真だけで、ブラウザはネットに接続しない（about:blank のみ）
  if (process.platform === 'linux' && (process.env.CI || process.env.GITHUB_ACTIONS || (process.getuid && process.getuid() === 0))) args.unshift('--no-sandbox');
  const proc = spawn(executable, args, { stdio: 'ignore' });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const cleanup = () => {
    try { proc.kill(); } catch { /* 終了済み */ }
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch { /* Windows は使用中のことがある */ }
  };
  let wsUrl;
  for (let i = 0; i < 100 && !wsUrl; i++) {
    await sleep(200);
    if (proc.exitCode !== null) break;
    try {
      const port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
      wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page')?.webSocketDebuggerUrl;
    } catch { /* 起動待ち */ }
  }
  if (!wsUrl) { cleanup(); throw new Error('ブラウザ（Chrome／Edge）を起動できませんでした。'); }
  const ws = new WebSocket(wsUrl);
  try {
    await Promise.race([
      new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', () => rej(new Error('ブラウザへの接続に失敗しました。')), { once: true }); }),
      sleep(10000).then(() => { throw new Error('ブラウザへの接続がタイムアウトしました。'); })
    ]);
    let seq = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    });
    const send = (method, params = {}) => new Promise((res, rej) => {
      if (ws.readyState !== WebSocket.OPEN) { rej(new Error('ブラウザの接続が切れています。')); return; }
      const id = ++seq;
      pending.set(id, res);
      ws.send(JSON.stringify({ id, method, params }));
      // 終わらない処理は、写真を公開せずに止める
      setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error('写真の処理がタイムアウトしました。')); } }, 120000).unref?.();
    });
    const evaluate = async (expression) => {
      const m = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (m.error) throw new Error('ブラウザでの写真の処理に失敗しました。');
      if (m.result?.exceptionDetails) throw new Error(m.result.exceptionDetails.exception?.description || 'ブラウザ内でエラー');
      return m.result?.result?.value;
    };
    await evaluate(readFileSync(join(ROOT, 'tools/cases/photo-process.js'), 'utf8'));
    return { evaluate, close: () => { try { ws.close(); } catch { /* 終了 */ } cleanup(); } };
  } catch (e) { try { ws.close(); } catch { /* 終了 */ } cleanup(); throw e; }
}

function blobExpr(file) {
  return `(() => { const bin = atob(${JSON.stringify(readFileSync(file).toString('base64'))}); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type: ${JSON.stringify(imageMimeFromFilename(file))} }); })()`;
}

// 元写真（ファイル）から、renditions で指定した公開用の画像を作る
// redactions … 読み取れなくする部分（--privacy の確認で決めたもの。--owner-check では使わない）
// opts … { rotate: 傾きの修正（度）, enhance: false | true | 'tone' }（'tone' は明るさ・色味だけの軽い補正）
export function processPhoto(browser, file, renditions, region, redactions, opts) {
  return browser.evaluate(`(async () => OshismaPhoto.process(${blobExpr(file)}, ${JSON.stringify(renditions)}, ${JSON.stringify(region || null)}, ${JSON.stringify(redactions || [])}, ${JSON.stringify(opts || {})}))()`);
}

// 2つの画像（ファイル）の同じ範囲の形がどれだけ同じか（確認用）
export function similarityFiles(browser, fileA, fileB, rect) {
  return browser.evaluate(`(async () => OshismaPhoto.similarity(${blobExpr(fileA)}, ${blobExpr(fileB)}, ${JSON.stringify(rect)}))()`);
}

// 画像（ファイル）の決まった範囲に、細かい模様が残っていないかを測る（確認用）
export function measureFile(browser, file, rects) {
  return browser.evaluate(`(async () => OshismaPhoto.measure(${blobExpr(file)}, ${JSON.stringify(rects)}))()`);
}
