// 修理事例を、関係するすべてのページへ反映する（1件の事例＝記事ページ1つ。ほかのページからはリンクする）。
// 使い方：node tools/case-pages.mjs（反映）／ node tools/case-pages.mjs --check（確認だけ。書き換えない）
// - 元のデータは、修理事例一覧（repair/cases/index.html）のカードだけ。事例を公開すると一覧に1枚増え、ここから次のページへ広がる。
//   トップページの最新3件・iPhone／Android／iPad／Switch の修理ページ・記事の関連リンクと構造化データ・一覧の構造化データ
//   地域ページと基板修理ページは build-area-pages.mjs が、ここの部品（areaCases・boardCases）を使って作る。
// - 書き換えるのは <!-- case-auto:start --> 〜 <!-- case-auto:end --> の間だけ。地域・機種は、一覧に書かれた事実だけで分ける（推測しない）。
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { stripPhrase, phraseHtml } from './phrase.mjs';
import { withStoreName } from './store-name.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://oshisuma.jp', LIST = '/repair/cases/';
const raw = (f) => readFileSync(path.join(root, f), 'utf8');
const read = (f) => stripPhrase(raw(f).replace(/\r\n/g, '\n'));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const plain = (s) => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim();

export const START = '<!-- case-auto:start（tools/case-pages.mjs が作る。直接編集しない） -->', END = '<!-- case-auto:end -->';
const BLOCK = /<!-- case-auto:start[^>]*-->[\s\S]*?<!-- case-auto:end -->/g;
export const withoutCaseBlocks = (html) => html.replace(BLOCK, '');
const wrap = (s) => `${START}${s}${END}`;

// 機種の分類：機種名に書かれている言葉だけで決める。分からないものはどのページにも入れない（一覧・トップ・地域には載る）
export const DEVICES = [
  { key: 'iphone', name: 'iPhone', re: /iphone/i }, { key: 'ipad', name: 'iPad', re: /ipad/i }, { key: 'switch', name: 'Nintendo Switch', re: /switch|スイッチ/i },
  { key: 'android', name: 'Android', re: /android|アンドロイド|galaxy|aquos|pixel|xperia|arrows|oppo|redmi|xiaomi|zenfone/i }
];
const categoryOf = (device) => DEVICES.find((d) => d.re.test(device.normalize('NFKC')))?.key || '';

// ---------------------------------------------------------------- 事例のデータ（新しい順）
export function loadCases() {
  const cards = read('repair/cases/index.html').match(/<article class="case-list-card">[\s\S]*?<\/article>/g) || [];
  const list = cards.map((h) => {
    const get = (re, name) => { const m = h.match(re); if (!m) throw new Error(`修理事例一覧のカードに「${name}」がありません。`); return m[1]; };
    const url = get(/<a href="([^"]+)"/, 'リンク'), slug = url.split('/').filter(Boolean).at(-1), date = slug.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`修理事例「${slug}」の掲載日が分かりません。`);
    if (!existsSync(path.join(root, url, 'index.html'))) throw new Error(`修理事例「${slug}」の記事ページがありません。`);
    const meta = [...get(/<div class="case-list-meta">([\s\S]*?)<\/div>/, '年・地域').matchAll(/<span>([^<]*)<\/span>/g)].map((m) => m[1]);
    const device = plain(get(/class="case-title-device">([\s\S]*?)<\/span>/, '機種')), service = plain(get(/class="case-title-service">([\s\S]*?)<\/span>/, '修理内容'));
    return { url, slug, date, year: meta[0], area: meta[1] || '', device, service, summary: plain(get(/<p>([\s\S]*?)<\/p>/, '説明')), category: categoryOf(device), picture: get(/<div class="case-list-image">([\s\S]*?)<\/div>/, '写真') };
  });
  if (!list.length) throw new Error('修理事例のカードが見つかりません。');
  if (new Set(list.map((c) => c.url)).size !== list.length) throw new Error('修理事例一覧に、同じ記事のカードが2枚あります。');
  // 記事ページのない、以前からの事例（トップページに掲載していたもの）。必ず記事のある事例の後ろに置く
  const old = JSON.parse(read('content/cases/home-cases.json')).cases.map((c) => ({ ...c, url: '', picture: `<img src="${c.image.src}" srcset="${c.image.srcset}" sizes="(max-width:640px) 100vw, 400px" alt="${esc(c.image.alt)}" width="${c.image.width}" height="${c.image.height}" loading="lazy" decoding="async">` }));
  return [...list.map((c, i) => [c, i]).sort(([a, i], [b, j]) => b.date.localeCompare(a.date) || i - j).map(([c]) => c), ...old];
}
export const isBoard = (c) => /基板/.test(c.service + c.summary);

// ---------------------------------------------------------------- 部品
const CSS = 'components/case-cards/case-cards.css';
const cssLink = () => `<style>${read(CSS).replace(/^\/\*[\s\S]*?\*\/\n/, '').replace(/\n\s*/g, '')}</style>`; // ページの中に入れる（読み込むファイルを増やさない）
const card = (c, tag) => {
  const meta = [c.year, c.area && `${c.area}からご来店`].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join('<span aria-hidden="true">·</span>');
  const body = `<div class="case-list-image">${c.picture}</div><div class="case-list-body"><div class="case-list-meta">${meta}</div><${tag} class="case-list-title"><span class="case-title-device">${esc(c.device)}</span><span class="case-title-service">${esc(c.service)}</span></${tag}><p>${esc(c.summary)}</p>${c.url ? '<span class="case-list-more">修理内容を詳しく見る →</span>' : ''}</div>`;
  return `<article class="case-list-card">${c.url ? `<a class="case-list-link" href="${esc(c.url)}">${body}</a>` : `<div class="case-list-link">${body}</div>`}</article>`;
};
const grid = (list, tag) => `<div class="area-cases">\n${list.map((c) => card(c, tag)).join('\n')}\n</div>`;

// 地域ページ：その地域から実際にご来店いただいた事例と、全地域の最新事例を、見出しを分けて載せる
export function areaCases(cases, area) {
  const own = cases.filter((c) => c.area === area).slice(0, 6), rest = cases.filter((c) => c.area !== area).slice(0, 3);
  return `    ${START}${cssLink()}\n`
    + (own.length ? `    <div class="at-cases" data-cases="own"><h3 class="at-sub">${esc(area)}からご来店のお客様の修理事例</h3>\n${grid(own, 'h4')}</div>\n` : '')
    + (rest.length ? `    <div class="at-cases" data-cases="all"><h3 class="at-sub">${own.length ? 'そのほかの地域の最新修理事例' : '全地域の最新修理事例'}</h3>\n    <p class="at-note">茨城町のお店で行った修理です。地域名は、実際にご来店いただいたお客様の地域です。</p>\n${grid(rest, 'h4')}</div>\n` : '')
    + `    ${END}\n`;
}
// 基板修理ページ：「基板」と書かれた事例だけ
export function boardCases(cases) {
  const list = cases.filter(isBoard).slice(0, 6);
  return `${wrap(list.length ? `${cssLink()}<section class="section" id="board-cases"><div class="wrap"><p class="kicker">修理事例</p><h2>基板修理の事例</h2>${grid(list, 'h3')}</div></section>` : '')}\n`;
}

function homeCases(cases) {
  const [head, ...subs] = cases.slice(0, 3);
  const num = (i, big) => big ? `<span style="position:absolute;top:20px;left:20px;z-index:1;display:flex;align-items:baseline;gap:8px"><span style="font-family:'Archivo Black',sans-serif;font-size:13px;color:#FFB37A;letter-spacing:.16em;text-shadow:0 1px 6px rgba(0,0,0,.5)">CASE</span><span style="font-family:'Archivo Black',sans-serif;font-size:clamp(32px,4.4vw,46px);color:#fff;line-height:1;text-shadow:0 2px 10px rgba(0,0,0,.55)">0${i}</span></span>`
    : `<span style="position:absolute;top:18px;left:18px;z-index:1;display:flex;align-items:baseline;gap:7px"><span style="font-family:'Archivo Black',sans-serif;font-size:13px;color:#FFB37A;letter-spacing:.15em;text-shadow:0 1px 6px rgba(0,0,0,.5)">CASE</span><span style="font-family:'Archivo Black',sans-serif;font-size:clamp(26px,3.2vw,34px);color:#fff;line-height:1;text-shadow:0 2px 10px rgba(0,0,0,.55)">0${i}</span></span>`;
  const one = (c, i) => {
    const big = i === 0, tag = c.url ? 'a' : 'div';
    // 大きい枠は、記事の写真（一覧用より大きい）を使う
    const photo = big && c.url ? read(`${c.url.slice(1)}index.html`).match(/<div class="case-feature-photo">([\s\S]*?)<\/div>/)?.[1] || c.picture : c.picture;
    const picture = photo.replace('<picture>', '<picture style="display:contents">').replace(/ (?:loading|decoding|style)="[^"]*"/g, (m) => (m.includes('display:contents') ? m : '')).replace('<img ', '<img loading="lazy" decoding="async" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover" ');
    return `      <${tag}${c.url ? ` href="${esc(c.url)}"` : ''} data-reveal id="${big ? 'case-main' : `case-sub-${i}`}" style="position:relative;display:flex;height:100%;border-radius:4px;overflow:hidden;color:#fff;text-decoration:none">${picture}
        <div style="position:absolute;inset:0;background:${big ? 'linear-gradient(180deg,rgba(15,43,70,0) 30%,rgba(15,43,70,.9) 100%)' : 'linear-gradient(180deg,rgba(15,43,70,.12) 0%,rgba(15,43,70,.72) 48%,rgba(15,43,70,.92) 100%)'}"></div>${num(i + 1, big)}
        <div style="position:relative;box-sizing:border-box;padding:${big ? 24 : 18}px;min-height:100%;width:100%;display:flex;flex-direction:column;justify-content:flex-end;gap:${big ? 8 : 6}px">
          ${c.area ? `<span style="align-self:flex-start;background:#FF6A00;color:#fff;font-size:12px;font-weight:900;padding:4px 9px;border-radius:3px;letter-spacing:.02em">${esc(c.area)}からご来店</span>` : ''}
          <span style="font-size:${big ? 'clamp(22px,2.6vw,28px)' : '17px'};font-weight:900;line-height:1.35">${esc(c.device)}｜${esc(c.service)}</span>
          <span style="font-size:${big ? 16 : 14}px;color:rgba(255,255,255,.85);font-weight:500;line-height:${big ? 1.8 : 1.7}${big ? ';max-width:32em' : ''}">${esc(c.summary)}</span>
        </div>
      </${tag}>`;
  };
  return `\n${[head, ...subs].map(one).join('\n')}\n      `;
}

function deviceCases(cases, d) {
  const list = cases.filter((c) => c.category === d.key).slice(0, 3);
  if (!list.length) return '';
  return `${cssLink()}<section class="section repair-cases-section" id="repair-cases"><div class="wrap"><p class="kicker">修理事例</p><h2 class="repair-h2-compact">${d.name}の修理事例</h2>${grid(list, 'h3')}<p class="repair-cases-more"><a class="btn ghost" href="${LIST}">修理事例をもっと見る →</a></p></div></section>\n`;
}

const ld = (graph) => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c')}</script>`;
const crumbs = (list) => ({ '@type': 'BreadcrumbList', itemListElement: list.map(([name, u], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + u })) });
function articleLd(c, html, store) {
  const pick = (re) => plain(html.match(re)?.[1] || '');
  const url = SITE + c.url, name = pick(/<span class="case-crumb-current">([\s\S]*?)<\/span>/), shop = { '@type': 'MobilePhoneStore', '@id': `${SITE}/#store`, name: store.name, url: `${SITE}/` };
  return ld([
    { '@type': 'Article', '@id': `${url}#article`, headline: name, description: pick(/<meta name="description" content="([^"]*)"/), image: [pick(/<meta property="og:image" content="([^"]*)"/)], datePublished: c.date, inLanguage: 'ja', mainEntityOfPage: url, author: shop, publisher: { '@id': shop['@id'] } },
    crumbs([['トップ', '/'], ['修理事例一覧', LIST], [name, c.url]])
  ]);
}
function related(c, cases, areas) {
  const area = areas.find((a) => a.name === c.area), dev = DEVICES.find((d) => d.key === c.category);
  const links = [area && [`/area/${area.slug}/`, `${area.name}からご来店の方へのご案内`], dev && [`/repair/${dev.key}/`, `${dev.name}修理の症状とメニュー`], isBoard(c) && ['/repair/board/', '基板修理のご案内'], ['/repair/', '修理メニュー一覧']].filter(Boolean);
  const score = (x) => (x.category && x.category === c.category ? 2 : 0) + (x.area && x.area === c.area ? 1 : 0);
  const others = cases.filter((x) => x.url && x.url !== c.url).map((x, i) => [x, i]).sort(([a, i], [b, j]) => score(b) - score(a) || i - j).slice(0, 3).map(([x]) => x);
  return `${cssLink()}<section class="case-related" aria-label="関連する修理事例とご案内">${others.length ? `<h2>ほかの修理事例</h2>${grid(others, 'h3')}` : ''}<h2>関連するご案内</h2><ul class="case-related-links">${links.map(([u, t]) => `<li><a class="case-related-link" href="${u}">${esc(t)}</a></li>`).join('')}</ul></section>`;
}

// 目印の間を入れ替える。目印がまだないページは、決めた場所に入れる
function put(html, content, name, before) {
  const n = (html.match(BLOCK) || []).length;
  if (n > 1) throw new Error(`${name}：修理事例の目印が${n}か所あります。`);
  if (n) return html.replace(BLOCK, () => wrap(content));
  if (html.split(before).length !== 2) throw new Error(`${name}：修理事例を入れる場所が見つかりません。`);
  return html.replace(before, () => wrap(content) + before);
}
export function buildCasePages() {
  const cases = loadCases(), { store, areas } = JSON.parse(withStoreName(read('content/areas/areas.json'))), out = new Map();
  const home = read('index.html');
  if (!home.match(BLOCK)) throw new Error('index.html：修理事例の目印がありません。');
  out.set('index.html', put(home, homeCases(cases), 'index.html'));
  for (const d of DEVICES) { const f = `repair/${d.key}/index.html`; out.set(f, put(read(f), deviceCases(cases, d), f, '<section class="section final-contact-section">')); }
  const listed = new Set(cases.filter((c) => c.url).map((c) => c.slug));
  for (const e of readdirSync(path.join(root, 'repair/cases'), { withFileTypes: true })) if (e.isDirectory() && /^\d{4}-/.test(e.name) && !listed.has(e.name)) throw new Error(`記事「${e.name}」が修理事例一覧にありません。`);
  for (const c of cases.filter((x) => x.url)) {
    const f = `${c.url.slice(1)}index.html`, bare = withoutCaseBlocks(read(f)), nav = '  <nav class="case-return-nav"';
    if (bare.split(nav).length !== 2 || bare.split('</head>').length !== 2) throw new Error(`${f}：関連リンクを入れる場所が見つかりません。`);
    out.set(f, bare.replace('</head>', () => `${wrap(articleLd(c, bare, store))}</head>`).replace(nav, () => wrap(related(c, cases, areas)) + nav));
  }
  const lf = 'repair/cases/index.html';
  out.set(lf, put(read(lf), ld([{ '@type': 'ItemList', '@id': `${SITE}${LIST}#list`, name: '修理事例一覧', itemListElement: cases.filter((c) => c.url).map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: `${c.area ? `【${c.area}】` : ''}${c.device}の${c.service}`, url: SITE + c.url })) }]), lf, '</head>'));
  return new Map([...out].map(([f, s]) => [f, phraseHtml(s)]));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check'), stale = [];
  for (const [f, s] of buildCasePages()) {
    const before = raw(f), crlf = before.includes('\r\n');
    if (before.replace(/\r\n/g, '\n') === s) continue;
    stale.push(f);
    if (!check) writeFileSync(path.join(root, f), crlf ? s.replace(/\n/g, '\r\n') : s);
  }
  const cs = loadCases();
  if (check) { console.log(stale.length ? `修理事例の反映もれ：node tools/update-all.mjs を実行してください。\n  ${stale.join('\n  ')}` : `→ 修理事例は全ページに反映されています（記事${cs.filter((c) => c.url).length}件）。`); if (stale.length) process.exitCode = 1; }
  else console.log(stale.length ? `更新：${stale.join('、')}` : '変更はありません。');
}
