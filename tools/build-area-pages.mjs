// 地域別ページ（/area/〇〇/）・対応地域一覧（/area/）・基板修理ページ（/repair/board/）を作る。
// 使い方：node tools/build-area-pages.mjs
// - 地域ごとの文章：content/areas/areas.json ／ 基板修理の文章：content/areas/board.json
// - ヘッダー・電話とLINEのボタン・店舗情報・フッター：repair/index.html からそのまま読み込む（営業時間などはそちらを直して再実行）
// - 口コミ・よくある質問：index.html に掲載済みの文章をそのまま読み込む（ここで新しく作らない）
// - 修理事例：repair/cases/index.html のカードを読み込む。公開後に事例が増えた分は area/cases.js が表示時に反映する
// - 地域ページは、トップページの内容を取り込んだ「地域別トップページ」にする（tools/area-top.mjs）
// 書き込むのは area/・repair/board/ と sitemap.xml の該当行だけ。通信・公開はしない。
// 確認だけ：node tools/build-area-pages.mjs --check（ファイルを変えずに、更新忘れ・分類もれ・店舗情報の違いを知らせる）
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createAreaTop } from './area-top.mjs';
import { routeButton as mapRouteButton } from './map-buttons.mjs';
import { faqItem } from './faq.mjs';
import { checkStore } from './check-store.mjs';
import { STORE_NAME, withStoreName } from './store-name.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const CHECK = process.argv.includes('--check');
const output = new Map(); // すべて作り終えてから、変わったファイルだけをまとめて書き込む（途中で止まったら何も変えない）
const write = (f, s) => output.set(f, s);
const pick = (src, re, name) => { const m = src.match(re); if (!m) throw new Error(`「${name}」が見つかりません。元のページの構造を確認してください。`); return m[1] ?? m[0]; };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ld = (o) => JSON.stringify(o).replace(/</g, '\\u003c');

const SITE = 'https://oshisuma.jp';
const VERSION = '20261224c';
const hub = read('repair/index.html');
const home = read('index.html');
const caseList = read('repair/cases/index.html');
const { store, areas } = JSON.parse(withStoreName(read('content/areas/areas.json')));
const board = JSON.parse(withStoreName(read('content/areas/board.json')));
const bySlug = new Map(areas.map((a) => [a.slug, a]));

// ---------------------------------------------------------------- 既存ページから読み込む共通部分
const header = pick(hub, /<header class="head"[\s\S]*?<\/nav>(?=<div class="hero">)/, 'ヘッダー').replace(' aria-current="page"', '');
const contact = pick(hub, /(<div class="repair-contact-wrap">[\s\S]*?<\/button>\n<\/div>)<p class="hero-visit-note">/, '電話・LINEのボタン');
const visitNote = pick(hub, /<p class="hero-visit-note">.*?<\/p>/, '来店前のご案内');
const tail = pick(hub, /<section class="repair-access[\s\S]*<\/body><\/html>/, '店舗情報・フッター');
const deviceCards = hub.match(/<article class="card hub-device-card">[\s\S]*?<\/article>/g);
if (deviceCards?.length !== 4) throw new Error('機種別のカード（4枚）が見つかりません。');
const mapUrl = pick(tail, /href="(https:\/\/www\.google\.com\/maps\/dir\/[^"]*)"/, 'Googleマップで経路案内のリンク');

const homeLd = JSON.parse(pick(home, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/, 'トップの構造化データ'));
const homeFaq = new Map(homeLd['@graph'].find((x) => x['@type'] === 'FAQPage').mainEntity.map((q) => [q.name, q.acceptedAnswer.text]));
const faqOf = (q) => { if (!homeFaq.has(q)) throw new Error(`トップのよくある質問に「${q}」がありません。`); return [q, homeFaq.get(q)]; };

// 公開済みの修理事例カード（見出しは、このページの構成に合わせて h3 にする）
const cards = (caseList.match(/ {4}<article class="case-list-card">[\s\S]*?<\/article>\n/g) || []).map((html) => ({
  html: html.replace(/<(\/?)h2>/g, '<$1h3>'),
  area: (html.match(/<div class="case-list-meta">[\s\S]*?<span>([^<]*)<\/span><\/div>/) || [])[1] || ''
}));
if (!cards.length) throw new Error('修理事例のカードが見つかりません。');

// ---------------------------------------------------------------- 部品
const PHOTOS = {
  consult: ['smartphone-consultation-staff-customer', 1536, 685, 'スタッフとお客様がスマホを見ながら相談する様子'],
  map: ['customer-staff-tablet-map', 1536, 688, 'タブレットの地図を一緒に見るお客様とスタッフ'],
  sw: ['staff-nintendo-switch', 1536, 864, 'Nintendo Switchを手にするスタッフ'],
  two: ['two-staff-repair-counter', 1536, 688, 'カウンターで二人のスタッフがそれぞれ修理作業をする様子'],
  evening: ['staff-evening-counter', 1536, 685, '夜のカウンターで作業する二人のスタッフ']
};
const PHOTO_FOR = { mito: 'two', hitachinaka: 'sw', 'ibaraki-machi': 'consult', omitama: 'consult', kasama: 'two', oarai: 'map', hokota: 'evening', naka: 'consult', ishioka: 'two', hitachiomiya: 'map', shirosato: 'consult', tokai: 'evening' };
const photo = (k) => { const [f, w, h, alt] = PHOTOS[k]; const p = `/optimized/uploads/${f}`; return `<figure class="area-photo"><img src="${p}.webp" srcset="${p}-800w.webp 800w, ${p}-1200w.webp 1200w, ${p}.webp ${w}w" sizes="(max-width:900px) 155vw, 740px" width="${w}" height="${h}" loading="lazy" decoding="async" alt="${alt}"></figure>`; };
const routeButton = mapRouteButton(mapUrl, 'area-route');
const section = (id, kicker, h2, body, cls = '') => `<section class="section ${cls}" id="${id}"><div class="wrap"><p class="kicker">${kicker}</p><h2>${h2}</h2>${body}</div></section>\n`;
const paras = (list) => list.map((p) => `<p>${esc(p)}</p>`).join('');
const plainCards = (list) => `<div class="cards">${list.map(([t, d]) => `<article class="card"><h3>${esc(t)}</h3><p>${esc(d)}</p></article>`).join('')}</div>`;
const faqHtml = (list) => `<div class="faq">${list.map(([q, a]) => faqItem(esc(q), esc(a), 'page-faq')).join('')}</div>`;
const links = (list) => `<ul class="area-links">${list.map(([h, t]) => `<li><a href="${h}">${esc(t)}</a></li>`).join('')}</ul>`;

function page({ url, title, description, crumbs, eyebrow, h1, lead, note, main, graph, scripts = '' }) {
  const full = SITE + url;
  const image = `${SITE}/optimized/og/oshietesumaho-store-exterior-og.jpg`;
  const t = esc(title), d = esc(description);
  const data = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'WebPage', '@id': `${full}#webpage`, url: full, name: title, description, inLanguage: 'ja', isPartOf: { '@id': `${SITE}/#website` }, about: { '@id': `${SITE}/#store` } },
    { '@type': 'BreadcrumbList', itemListElement: [['トップ', '/'], ...crumbs].map(([name, u], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + u })) },
    ...graph
  ] };
  const crumbHtml = [['トップ', '/'], ...crumbs].map(([name, u], i, a) => (i === a.length - 1 ? esc(name) : `<a href="${u}">${esc(name)}</a>`)).join(' › ');
  return `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<!-- このページは tools/build-area-pages.mjs が作成。直接編集せず content/areas/ の文章を直して再実行する -->
<title>${t}</title>
<meta name="description" content="${d}">
<meta name="robots" content="index,follow,max-image-preview:large">
<link rel="canonical" href="${full}">
<link rel="icon" href="/favicon.ico"><meta name="theme-color" content="#ff6a00">
<link rel="stylesheet" href="/repair/repair.css?v=common-20261224"><link rel="stylesheet" href="/area/area.css?v=${VERSION}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Archivo+Black&family=Zen+Kaku+Gothic+New:wght@400;500;700;900&display=swap" rel="stylesheet" media="print" onload="this.media='all'"><noscript><link href="https://fonts.googleapis.com/css2?family=Archivo+Black&family=Zen+Kaku+Gothic+New:wght@400;500;700;900&display=swap" rel="stylesheet"></noscript>
<meta property="og:type" content="website"><meta property="og:title" content="${t}"><meta property="og:description" content="${d}"><meta property="og:url" content="${full}"><meta property="og:site_name" content="${esc(store.name)}"><meta property="og:locale" content="ja_JP">
<meta property="og:image" content="${image}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${esc(store.name)}の店舗外観">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${t}"><meta name="twitter:description" content="${d}"><meta name="twitter:image" content="${image}">
<script type="application/ld+json">${ld(data)}</script>
</head><body class="area-page">${header}
<div class="hero"><div class="wrap"><nav class="crumb" aria-label="パンくず">${crumbHtml}</nav><p class="eyebrow">${eyebrow}</p><h1>${h1}</h1><p class="lead">${lead}</p><p class="note">${note}</p>${contact}${visitNote}</div></div>
<main>
${main}</main>
${tail.replace('</body></html>', `${scripts}</body></html>\n`)}`;
}

const boardCard = `<article class="card hub-device-card"><p class="small-label">BOARD REPAIR</p><h3>基板修理</h3><p>電源が入らない、充電できない、部品を交換しても改善しない症状など。基板の故障が疑われる端末の診断・修理をご相談ください。</p><p style="margin-top:18px"><a class="btn ghost repair-menu-link" href="/repair/board/">詳しい修理を見る →</a></p></article>`;

// 事例：その地域の事例を先に、残りは新しい順。どの地域の事例かはカードに表示される
const caseHtml = (area) => {
  const own = cards.filter((c) => c.area === area);
  return [...own, ...cards.filter((c) => c.area !== area)].slice(0, 3).map((c) => c.html).join('');
};

function full(u) { return SITE + u; }

function listPage() {
  const group = (tier) => `<div class="cards area-list">${areas.filter((a) => a.tier === tier).map((a) => `<article class="card"><h3>${a.name}</h3><p>${esc(a.guide[0])}</p><p style="margin-top:18px"><a class="btn ghost repair-menu-link" href="/area/${a.slug}/">${a.name}の方へのご案内 →</a></p></article>`).join('')}</div>`;
  const title = `対応地域一覧｜水戸市・ひたちなか市・茨城町ほか｜${STORE_NAME}`;
  const description = `茨城町のスマホ修理店、${STORE_NAME}` + 'の対応地域一覧です。茨城町・水戸市・ひたちなか市・小美玉市・笠間市・大洗町・鉾田市・那珂市・石岡市・常陸大宮市・城里町・東海村の方へ、ご来店前のご案内をまとめています。';
  const main = section('area-tier1', '01 / 茨城町と近隣の地域', '茨城町・水戸市・ひたちなか市と、<br>近隣の地域の方へ', group(1), 'repair-hub-services')
    + section('area-tier2', '02 / そのほかの地域', '少し離れた地域の方へ', `<p class="intro">ご来店の前に、電話・LINEで機種と症状をお聞かせください。部品の有無やお時間の目安を確認してからご案内いたします。</p>${group(2)}`, 'repair-hub-services')
    + section('area-wide', '03 / 茨城県内のみなさまへ', '基板修理のご相談は、<br>県内の広い地域から', '<p class="intro">電源が入らない、部品を交換しても直らないなど、基板の故障が疑われる端末のご相談もお受けしております。上にない地域の方も、ご来店いただける場合はご相談ください。</p><p class="area-more"><a class="btn ghost" href="/repair/board/">基板修理について詳しく見る →</a></p>')
    + section('area-visit', '04 / アクセス', 'お店は茨城町の1店舗です', `<div class="area-access-box"><div class="area-text"><p>対応地域は、ご来店いただくお客様の地域の目安です。各地域に店舗や支店はなく、ご自宅などへの出張修理をお約束するものではございません。</p><p>${esc(store.name)}（${esc(store.address)}）まで、ご予約のうえお越しください。</p></div>${routeButton}</div>`);
  return page({
    url: '/area/', title, description, crumbs: [['対応地域', '/area/']], eyebrow: 'SERVICE AREA', h1: '対応地域のご案内',
    lead: '茨城町のお店で、近隣地域の皆さまの<br>スマホ・Switch・iPad修理をお手伝いしています。',
    note: `店舗は${esc(store.address)}にございます。各地域に支店はございません。`, main,
    graph: [{ '@type': 'ItemList', name: '対応地域一覧', itemListElement: areas.map((a, i) => ({ '@type': 'ListItem', position: i + 1, name: a.name, url: `${SITE}/area/${a.slug}/` })) }]
  });
}

function boardPage() {
  const b = board;
  const own = cards.filter((c) => c.html.includes('基板'));
  const flow = `<div class="steps">${b.flow.map(([t, d], i) => `<div class="step"><b>STEP ${i + 1}</b><h3>${esc(t)}</h3><p>${esc(d)}</p></div>`).join('')}</div>`;
  const faq = [...b.faq, ...b.homeFaq.map(faqOf)];
  const main = section('board-about', '01 / 基板修理とは', b.about.title, `<div class="area-guide"><div class="area-text">${paras(b.about.text)}</div><figure class="area-photo area-photo-tall"><img src="/optimized/uploads/smartphone-circuit-board-closeup.webp" width="448" height="336" loading="lazy" decoding="async" alt="スマートフォンの内部に見える緑色の基板と、その上に並ぶ小さな電子部品"></figure></div>`)
    + section('board-symptoms', '02 / 症状', b.symptoms.title, `<p class="intro">${esc(b.symptoms.intro)}</p>${plainCards(b.symptoms.items)}`, 'conditions-section')
    + section('board-difference', '03 / 部品交換との違い', b.difference.title, `<div class="area-table-wrap"><table class="area-table"><thead><tr><th scope="col"></th><th scope="col">通常の部品交換</th><th scope="col">基板修理</th></tr></thead><tbody>${b.difference.rows.map((r) => `<tr><th scope="row">${esc(r[0])}</th><td>${esc(r[1])}</td><td>${esc(r[2])}</td></tr>`).join('')}</tbody></table></div><p class="smallprint">${esc(b.difference.note)}</p>`)
    + section('board-flow', '04 / 修理の流れ', b.flowTitle, flow)
    + section('board-devices', '05 / ご相談いただける端末', b.devices.title, `<p class="intro">${esc(b.devices.intro)}</p><div class="cards">${deviceCards.join('')}</div>`, 'repair-hub-services')
    + section('board-notes', '06 / ご確認ください', b.notes.title, plainCards(b.notes.items), 'conditions-section')
    // 基板修理の事例は、公開済みの一覧に「基板」の事例ができるまで表示しない
    + section('board-cases', '修理事例', '基板修理の事例', `<div class="area-cases" data-case-keyword="基板">\n${own.slice(0, 3).map((c) => c.html).join('')}</div>`).replace('<section ', own.length ? '<section ' : '<section hidden ')
    + section('board-area', '07 / 対応地域', b.area.title, `<div class="area-access-box"><div class="area-text">${paras(b.area.text)}</div>${routeButton}</div>${links([...areas.map((a) => [`/area/${a.slug}/`, a.name]), ['/area/', '対応地域の一覧']])}`)
    + section('board-faq', '08 / よくあるご質問', '基板修理でよく聞かれること', faqHtml(faq), 'faq-section');
  return page({
    url: '/repair/board/', title: b.title, description: b.description, crumbs: [['修理メニュー', '/repair/'], ['基板修理', '/repair/board/']],
    eyebrow: 'BOARD REPAIR', h1: '基板修理', lead: b.lead, note: esc(b.note), main,
    graph: [
      { '@type': 'Service', '@id': `${SITE}/repair/board/#service`, name: 'スマホ・iPad・Switchの基板修理', serviceType: '基板修理', description: b.description, provider: { '@id': `${SITE}/#store` }, areaServed: { '@type': 'AdministrativeArea', name: '茨城県' }, url: `${SITE}/repair/board/` },
      { '@type': 'FAQPage', '@id': `${SITE}/repair/board/#faq`, mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }
    ],
    scripts: `<script src="/area/cases.js?v=${VERSION}" defer></script>`
  });
}

const areaTop = createAreaTop({ home, extraCss: read('components/area-top/area-top.css'), store, areas, mapUrl, caseHtml, areaVersion: VERSION, site: SITE });
write('area/top.css', areaTop.css);
write('area/top.js', areaTop.js);
for (const a of areas) write(`area/${a.slug}/index.html`, areaTop.render(a, photo(PHOTO_FOR[a.slug])));
write('area/index.html', listPage());
write('repair/board/index.html', boardPage());

// サイトマップ：足りない行だけを、修理事例の行（自動化が使う目印）の前に足す
let map = read('sitemap.xml');
const anchor = `  <url><loc>${SITE}/repair/cases/</loc></url>\n`;
if (!map.includes(anchor)) throw new Error('サイトマップに修理事例一覧の行が見つかりません。');
const add = ['/repair/board/', '/area/', ...areas.map((a) => `/area/${a.slug}/`)].map((u) => `  <url><loc>${SITE}${u}</loc></url>\n`).filter((l) => !map.includes(l));
if (add.length) { map = map.replace(anchor, add.join('') + anchor); write('sitemap.xml', map); }

// ---------------------------------------------------------------- 確認と書き込み
const problems = checkStore(root, store);
const stale = [...output].filter(([f, s]) => !existsSync(path.join(root, f)) || read(f) !== s).map(([f]) => f);
if (CHECK) {
  console.log(`セクションの構成（地域別トップページ）\n  ${areaTop.summary.join('\n  ')}`);
  if (stale.length) console.log(`更新忘れ：次のページが古いままです。node tools/build-area-pages.mjs を実行してください。\n  ${stale.join('\n  ')}`);
}
if (problems.length) console.log(`店舗情報の違い：\n  ${problems.join('\n  ')}`);
if (CHECK) {
  console.log(stale.length || problems.length ? '→ 直すところがあります。' : '→ 問題ありません。');
} else if (problems.length) console.log('→ 店舗情報をそろえてから、もう一度実行してください。ページは変更していません。');
else {
  for (const f of stale) { mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); writeFileSync(path.join(root, f), output.get(f)); console.log(`更新：${f}`); }
  console.log(stale.length ? `${stale.length}件を更新しました。` : '変更はありません。');
}
if (problems.length || (CHECK && stale.length)) process.exitCode = 1;
