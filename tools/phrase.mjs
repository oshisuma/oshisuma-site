// 日本語の改行を、文節（意味のまとまり）の区切りだけにそろえる。ルール：docs/line-break-rules.md
// 使い方：node tools/phrase.mjs（反映）／ node tools/phrase.mjs --check（確認だけ。書き換えない）
// - 文節の区切りに <wbr/> を入れる。改行してよいのは <wbr/>・句読点・空白だけ（CSS の word-break:keep-all と組で働く）。
//   ブラウザの文節改行（auto-phrase）は iPhone の Safari で効かないため、ページを作るときに入れておく。お客様の画面で動くプログラムは増えない。
// - 自動で入れたものは <wbr/>、手で入れたものは <wbr>。自動の分だけを入れ直すので、何度実行しても同じ結果になる。
// - 文章は変えない。口コミの原文・ナビ・ボタンの一部・手で改行を決めた段落には入れない。
// - area/ と repair/board/ は build-area-pages.mjs が、作るときに同じ処理をする。
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { model } from './vendor/budoux-ja.mjs';
import { STORE_NAME, STORE_SHORT } from './store-name.mjs';

export const AUTO = '<wbr/>';
export const stripPhrase = (s) => s.replace(/<wbr\/>|<\/?ja-p>/g, '');

// ---------------------------------------------------------------- 文節の区切り（BudouX の判定方法）
const base = -Object.values(model).reduce((n, g) => n + Object.values(g).reduce((a, b) => a + b, 0), 0);
const FEATURES = [['UW1', -3, 1], ['UW2', -2, 1], ['UW3', -1, 1], ['UW4', 0, 1], ['UW5', 1, 1], ['UW6', 2, 1], ['BW1', -2, 2], ['BW2', -1, 2], ['BW3', 0, 2], ['TW1', -3, 3], ['TW2', -2, 3], ['TW3', -1, 3], ['TW4', 0, 3]];
const JA = /[\u3040-\u30ff\u3400-\u9fff々〆]/;
const NOT_BEFORE = /[\s、。，．・：；！？!?,.:;）)」』】〉》ーぁぃぅぇぉっゃゅょァィゥェォッャュョ々〜～…%％→+＋]/, NOT_AFTER = /[\s、。！？（(「『【〈《〜～…]/;
// 途中で分けない語（分け方がおかしいものを見つけたら足す）
const AREAS = JSON.parse(readFileSync(new URL('../content/areas/areas.json', import.meta.url), 'utf8')).areas.map((a) => a.name); // 市町村名は分けない
const KEEP = [STORE_NAME, STORE_SHORT, ...AREAS, 'によって', 'により', 'による', 'によっては', 'について', 'に関する', 'という', 'として', 'にとって', '切り替え', '買い替え', 'お問い合わせ', '取り扱い', '水ぬれ', '組み立て', '立ち上がらない', '近隣'];
// 長いひとまとまりで、せまい枠に入りきらないときのために、分けてよい場所を足す（| の位置）
const SPLIT = ['起動|できなくなった', '膨らんで|いる', '画面が|緑色に', '最大|容量が', 'バッテリー|が膨らんで', '接続|トラブル'];
export function boundaries(t) {
  const out = [], ban = new Set(), add = new Set();
  for (const s of SPLIT) { const w = s.replace('|', ''), k = s.indexOf('|'); for (let i = t.indexOf(w); i >= 0; i = t.indexOf(w, i + 1)) add.add(i + k); }
  for (const m of t.matchAll(/&[#\w]+;|[A-Za-z0-9.,:/+-]+/g)) for (let i = 1; i < m[0].length; i++) ban.add(m.index + i);
  for (const w of KEEP) for (let i = t.indexOf(w); i >= 0; i = t.indexOf(w, i + 1)) for (let k = 1; k < w.length; k++) ban.add(i + k);
  for (let i = 1; i < t.length; i++) {
    const a = t[i - 1], b = t[i];
    if (ban.has(i) || NOT_BEFORE.test(b) || NOT_AFTER.test(a) || !(JA.test(a) || JA.test(b))) continue;
    if (/[・／｜」』】）]/.test(a)) { if (/[・／｜]/.test(a)) out.push(i); continue; }
    if (add.has(i)) { out.push(i); continue; }
    let score = base;
    for (const [k, from, len] of FEATURES) if (i + from >= 0 && i + from + len <= t.length) score += 2 * (model[k]?.[t.slice(i + from, i + from + len)] || 0);
    if (score > 0) out.push(i);
  }
  return out;
}

// ---------------------------------------------------------------- HTML に入れる
const TOKEN = /<!--[\s\S]*?-->|<(script|style|title|svg|textarea|select|noscript|iframe|button|header|nav|picture)\b[\s\S]*?<\/\1>|<(?:"[^"]*"|'[^']*'|[^>"'])+>|[^<]+/g;
const VOID = /^<(?:br|img|input|wbr|hr|source|link|meta|col|embed)\b/i;
// flex・grid の中に直接ある文章は、<wbr/> で部品が分かれないように、ひとまとまり（<ja-p>：見た目も意味も変えない入れ物）にする
const FLEX = /display:\s*(?:inline-)?(?:flex|grid)|^<h[23]>|^<a href="(?:\/area\/|#visit|\.\/")|class="(?:[^"]* )?(?:btn|at-back|case-return-link|case-top-link|case-related-link|osm-night-eyebrow|osm-night-notice-title)(?: [^"]*)?"/;
const INLINE = /^<\/?(?:span|strong|b|em|i|small|a|mark|u|s|code|time|wbr)\b/i;
// 入れない範囲：口コミの原文、共通のマップボタン、HERO の見出し（演出が中の要素を数えている）、手で決めた緊急電話の案内
const SKIP = /<section[^>]*\bid="reviews"[\s\S]*?<\/section>|<a class="map-btn[\s\S]*?<\/a>|<h1[^>]*\bid="hero-heading"[\s\S]*?<\/h1>|<[a-z]+[^>]*\bdata-no-phrase\b[\s\S]*?<\/[a-z]+>/g;
function phrasePart(html) {
  const out = [];
  const stack = [];
  let run = []; // ひと続きの文章：out の中の位置
  const flush = () => {
    const text = run.map((i) => out[i]).join('');
    if (JA.test(text) && !run.manual) {
      const cut = boundaries(text).filter((x) => x < text.trimEnd().length - 1 || !JA.test(text.trimEnd().at(-1)));
      let at = 0, c = 0;
      for (const i of run) {
        const s = out[i], end = at + s.length;
        let r = '', p = 0;
        for (; c < cut.length && cut[c] <= end; c++) { r += s.slice(p, cut[c] - at) + AUTO; p = cut[c] - at; }
        out[i] = r + s.slice(p);
        at = end;
      }
    }
    run = [];
  };
  for (const [tok] of html.matchAll(TOKEN)) {
    out.push(tok);
    if (tok[0] !== '<') { 
      if (!stack.at(-1)?.flex) { run.push(out.length - 1); continue; }
      flush(); run.push(out.length - 1); flush();
      if (out.at(-1).includes(AUTO)) out[out.length - 1] = out.at(-1).replace(/^(\s*)([\s\S]*?)(\s*)$/, '$1<ja-p>$2</ja-p>$3');
      continue;
    }
    const name = tok.match(/^<\/?([a-z0-9]+)/i)?.[1];
    if (/^<\//.test(tok)) { const i = stack.findLastIndex((x) => x.name === name); if (i >= 0) stack.length = i; }
    else if (name && !VOID.test(tok) && !/^<(?:script|style|title|svg|textarea|select|noscript|iframe|button|header|nav|picture)\b/i.test(tok)) stack.push({ name, flex: FLEX.test(tok) });
    if (/^<wbr\b/i.test(tok)) run.manual = true;
    else if (/^<!--/.test(tok) || INLINE.test(tok) && !/display:\s*(?:block|flex|inline-flex|grid)/.test(tok)) continue;
    else flush();
  }
  flush();
  return out.join('');
}
export function phraseHtml(src) {
  const s = stripPhrase(src), a = s.search(/<body\b/);
  if (a < 0) return s;
  const body = s.slice(a);
  let out = '', i = 0;
  for (const m of body.matchAll(SKIP)) { out += phrasePart(body.slice(i, m.index)) + m[0]; i = m.index + m[0].length; }
  return s.slice(0, a) + out + phrasePart(body.slice(i));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), check = process.argv.includes('--check');
  const files = readdirSync(root, { recursive: true }).map((f) => String(f).replaceAll('\\', '/')).filter((f) => f.endsWith('.html') && !/^(node_modules|content|components|docs|tools|optimized|uploads|\.)/.test(f) && !/^area\/|^repair\/board\/|_preview\//.test(f));
  const changed = files.filter((f) => { const p = path.join(root, f), s = readFileSync(p, 'utf8'), r = phraseHtml(s); if (r === s) return false; if (!check) writeFileSync(p, r); return true; });
  if (check) { console.log(changed.length ? `改行の区切りが古いページがあります。node tools/update-all.mjs を実行してください。\n  ${changed.join('\n  ')}` : `→ 改行の区切りは最新です（${files.length}ページ）。`); if (changed.length) process.exitCode = 1; }
  else console.log(changed.length ? `更新：${changed.join('、')}` : '変更はありません。');
}
