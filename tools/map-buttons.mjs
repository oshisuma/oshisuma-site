// Googleマップ関連ボタンを全ページで統一する。
// 使い方：node tools/map-buttons.mjs（反映）／ node tools/map-buttons.mjs --check（確認だけ。書き換えない）
// - デザインは components/map-buttons/map-buttons.css だけを直す。index.html と repair/repair.css の目印の間へ写す。
//   （地域別トップページは index.html から、ほかのページは repair/repair.css から同じデザインを受け取る）
// - 埋め込み地図のすぐ下に「Googleマップで経路案内」を入れる。
// - area/ と repair/board/ は生成物なので書き換えない。このあと tools/build-area-pages.mjs を実行する。
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { stripPhrase } from './phrase.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OPEN_URL = 'https://maps.app.goo.gl/Yyu5oE9d9i3NH4rD6?g_st=ac'; // 店舗をGoogleマップで開く
const ROUTE_ICON = '<svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="#fff" d="M21.71 11.29l-9-9a1 1 0 0 0-1.42 0l-9 9a1 1 0 0 0 0 1.42l9 9a1 1 0 0 0 1.42 0l9-9a1 1 0 0 0 0-1.42zM14 14.5V12h-4v3H8v-4a1 1 0 0 1 1-1h5V7.5l3.5 3.5z"/></svg>';
export const routeButton = (url, cls = '') => `<a class="map-btn map-btn--route${cls ? ` ${cls}` : ''}" href="${url}" target="_blank" rel="noopener noreferrer">${ROUTE_ICON}<span>Googleマップで経路案内</span></a>`;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check'), problems = [], changed = [];
  const read = (f) => stripPhrase(readFileSync(path.join(root, f), 'utf8')); // 改行の区切りは、あとで phrase.mjs が入れ直す
  const put = (f, before, after) => {
    if (before === after) return;
    if (check) problems.push(`${f}：共通のマップボタンが反映されていません。`);
    else { writeFileSync(path.join(root, f), after); changed.push(f); }
  };
  const home = read('index.html');
  const routeUrl = home.match(/href="(https:\/\/www\.google\.com\/maps\/dir\/[^"]*)"/)?.[1];
  if (!routeUrl) throw new Error('index.html に経路案内のリンクが見つかりません。');

  // 1. デザイン
  const css = read('components/map-buttons/map-buttons.css').replace(/\r\n/g, '\n').replace(/^\/\*[\s\S]*?\*\/\n/, '').trim();
  const START = '/* map-buttons:start（編集は components/map-buttons/map-buttons.css で） */', END = '/* map-buttons:end */';
  const withCss = (s, first) => {
    const nl = s.includes('\r\n') ? '\r\n' : '\n', body = `${START}\n${css}\n${END}`.replace(/\n/g, nl);
    const a = s.indexOf(START), b = s.indexOf(END);
    return a >= 0 && b > a ? s.slice(0, a) + body + s.slice(b + END.length) : first(s, body, nl);
  };
  const isPage = (f) => f.endsWith('.html') && !/^(node_modules|content|components|docs)\//.test(f);
  const files = readdirSync(root, { recursive: true }).map((f) => String(f).replaceAll('\\', '/')).filter((f) => isPage(f) && !f.includes('node_modules/') && !f.startsWith('.'));
  const repairCss = read('repair/repair.css');
  put('repair/repair.css', repairCss, withCss(repairCss, (s, body, nl) => `${s.trimEnd()}${nl}${nl}${body}${nl}`));

  // 2. 埋め込み地図の下の経路案内ボタン
  const embed = /(<iframe\b[^>]*google\.com\/maps\/embed[^>]*><\/iframe>\s*<\/div>)(\s*<a class="map-btn map-btn--route map-btn--under"[\s\S]*?<\/a>)?/g;
  const under = routeButton(routeUrl, 'map-btn--under');
  for (const f of files) {
    const generated = /^area\/|^repair\/board\//.test(f), before = f === 'index.html' ? home : read(f);
    let s = before;
    if (!generated) {
      if (f === 'index.html') s = withCss(s, (x, body, nl) => x.replace('</head>', () => `<style>${body}</style>${nl}</head>`));
      const indent = f === 'index.html' ? '\r\n      ' : '';
      // 問い合わせ欄の経路案内ボタン（横幅いっぱい）
      s = s.replace(/<a class="(?:btn maps access-action|map-btn map-btn--route map-btn--wide)" href="https:\/\/www\.google\.com\/maps\/dir\/[^"]*"[^>]*>[\s\S]*?<\/a>/g, () => routeButton(routeUrl, 'map-btn--wide'));
      s = s.replace(embed, (_, map) => `${map}${indent}${under}`);
      put(f, before, s);
    }
    // 3. 確認：リンク先・デザインが共通ルールどおりか
    const page = check ? before : s;
    const maps = (page.match(embed) || []).length, unders = page.split('map-btn--under"').length - 1;
    if (maps !== unders) problems.push(`${f}：埋め込み地図が${maps}か所に対して、地図の下の経路案内ボタンが${unders}か所です。`);
    for (const [tag, attrs, inner] of page.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)) {
      const href = attrs.match(/href="([^"]*)"/)?.[1] || '', cls = attrs.match(/class="([^"]*)"/)?.[1] || '', text = inner.replace(/<[^>]+>/g, '').trim();
      const isMap = /maps\.app\.goo\.gl|google\.[a-z.]+\/maps/.test(href) || /Googleマップで/.test(text);
      if (!isMap || /口コミ/.test(text)) continue;
      const route = /経路案内/.test(text);
      if (href !== (route ? routeUrl : OPEN_URL)) problems.push(`${f}：「${text}」のリンク先が共通のものと違います。`);
      if (route ? !/\bmap-btn--route\b/.test(cls) : !/\bmap-btn--open\b|\bmaps access-action\b/.test(cls)) problems.push(`${f}：「${text}」が共通デザインになっていません。`);
      if (!/target="_blank"/.test(tag) || !/rel="noopener/.test(tag)) problems.push(`${f}：「${text}」が新しいタブで開く設定になっていません。`);
    }
  }
  console.log(check ? `マップボタン：${files.length}ページを確認` : `反映：${changed.join('、') || '変更なし'}`);
  if (problems.length) { console.log([...new Set(problems)].join('\n')); process.exitCode = 1; } else console.log('問題ありません。');
}
