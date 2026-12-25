// 「地域別トップページ」を組み立てる部品（tools/build-area-pages.mjs から呼ばれる。単独では動かさない）
// - 口コミ・漫画・選ばれる理由・セット割などの共通部分は、index.html の掲載内容をそのまま取り込む。
//   トップを直して build-area-pages.mjs を実行すれば、対象の地域ページすべてに反映される。
// - 地域ごとの文章は content/areas/areas.json。全12地域がこの構成（"layout": "top"）。
// - 見た目とスクリプトはトップのものを area/top.css・area/top.js に書き出し、地域ページ全体で共有する。
// index.html・repair/ などの既存ページは読むだけで、書き換えない。
import { createHash } from 'node:crypto';
import { routeButton } from './map-buttons.mjs';
import { STORE_SHORT } from './store-name.mjs';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// 言葉の途中で改行させない語（スマホ幅での読みやすさ）
const nb = (html) => html.replace(/少しずつ|県道40号|内原塩崎線|お聞かせください|那珂IC|ひたちなかIC|ご予約のうえ|国道6号|二軒茶屋交差点|東海スマートIC|茨城町東IC|水戸南IC|水戸IC|ひたち海浜公園IC|酒門町交差点|ETC車専用|4車線|2車線|090-5014-5311|石岡小美玉スマートIC|水戸北IC|Joy-Con|茨城空港北IC|友部SAスマートIC|千代田石岡IC|水戸大洗IC|笠間西IC|友部IC|岩間IC|鉾田IC|行方IC|茨城町JCT|友部JCT|中野谷中央交差点|堅倉中央交差点|国道118号|国道123号|国道293号|国道355号|国道51号|県道18号|道の駅かさま|ひぬま～る|1156-5/g, '<span class="at-nb">$&</span>');
const txt = (s) => nb(esc(s));

// 地域名だけを差し替えたページを作らせないための確認（docs/area-page-rules.md）
function checkLocal(a, areas) {
  const stop = (m) => { throw new Error(`${a.name}：${m}（docs/area-page-rules.md を確認してください）`); };
  const l = a.local;
  if (!l?.hero?.points?.length || !l.roads?.length || !l.prep?.length) stop('地域独自の情報（local）がありません。');
  if (!l.sources?.length || l.sources.some((s) => !s.name || !/^https:\/\//.test(s.url) || !/^\d{4}-\d{2}-\d{2}$/.test(s.checked))) stop('地域情報の出典（名前・URL・確認日）が必要です。');
  if (a.faq.length < 3) stop('地域に合わせたよくある質問が3件以上必要です。');
  // ご来店案内（access）とFAQは、分かりやすい共通の文章を使ってよい（docs/area-page-rules.md の10章）
  const texts = (x) => [...x.guide, ...(x.local ? [...x.local.hero.points, ...x.local.roads.map((r) => r.text)] : [])].map((s) => s.replaceAll(x.name, '〇〇'));
  for (const b of areas.filter((x) => x !== a)) { const other = new Set(texts(b)); const same = texts(a).find((s) => s.length > 30 && other.has(s)); if (same) stop(`${b.name}と、地域名以外が同じ文章があります：「${same.slice(0, 40)}…」`); }
}
// 地域別の集客方針（docs/area-page-rules.md の6章）から外れたページを作らせないための確認
const KEYWORDS = ['スマホ修理', 'iPhone修理', 'Switch修理', 'iPad修理'], DEVICES = ['iPhone', 'Android', 'Switch', 'iPad'];
function checkFocus(a, areas) {
  const stop = (m) => { throw new Error(`${a.name}：${m}（docs/area-page-rules.md の「地域別の集客方針」を確認してください）`); };
  if (!['phone', 'switch'].includes(a.focus)) stop('重点（focus）は "phone" か "switch" で指定してください。');
  const first = KEYWORDS.map((k) => [a.title.indexOf(k), k]).sort((x, y) => x[0] - y[0]);
  if (first[0][0] < 0) stop(`タイトルに「${first[0][1]}」がありません。`);
  if ((first[0][1] === 'Switch修理') !== (a.focus === 'switch') || first[0][1] === 'iPad修理') stop('タイトルの先頭のキーワードが、地域の重点と違います。');
  if (!a.title.startsWith(a.name) || areas.some((x) => x !== a && x.title === a.title)) stop('タイトルは地域名で始め、ほかの地域と重ならないようにしてください。');
  if (a.title.includes('基板')) stop('基板修理はタイトルの主要キーワードにしません。');
  if (a.name !== '茨城町' && !a.title.includes(`茨城町の${STORE_SHORT}`)) stop('お店が茨城町にあることが、タイトルから分かりません。');
  for (const w of [a.name, '茨城町', 'スマホ修理', ...DEVICES]) if (!a.description.includes(w)) stop(`説明文に「${w}」がありません。`);
  if (a.focus === 'switch' && a.description.indexOf('Switch修理') > a.description.indexOf('スマホ修理')) stop('説明文は、重点のSwitch修理を先に書いてください。');
  if (a.h1 !== a.top.h1.replace(/<br>/g, '') || !a.h1.includes(a.name) || !a.h1.includes('スマホ') || !a.h1.includes(a.focus === 'switch' ? 'Switch' : 'iPhone')) stop('h1が、地域の重点や top.h1 と合っていません。');
  for (const w of [a.name, ...DEVICES]) if (!a.guide[0].includes(w)) stop(`紹介文の最初の段落に「${w}」がありません。`);
  if (/事例|行いました/.test(a.guide[0])) stop('紹介文は、特定の修理事例から始めず、地域のお客様への案内から始めてください。');
  for (const d of ['iPhone', 'Android', 'iPad', 'Switch']) if (!a.top.intro.join('').includes(d)) stop(`最初の紹介文（top.intro）に「${d}」がありません。全地域で、4機種すべてに対応していることを伝えてください。`);
  for (const d of ['iPhone', 'Android', 'iPad', 'Switch']) if (!a.faq.flat().join('').includes(d)) stop(`よくある質問に「${d}」がありません。特定の機種に偏らないようにしてください。`);
  if (!a.access[0].includes('1156-5') || !a.access[0].includes('駐車場')) stop('ご来店案内（access）の最初に、お店の所在地と駐車場があることを書いてください。');
  const rough = JSON.stringify([a.top, a.local, a.guide, a.access, a.faq]).match(/.{0,12}(あります(?!か)|ありません|(ご案内|ご説明)します。|対応します。)/);
  if (rough) stop(`「${rough[0]}」を、丁寧な言い方（ございません・ございます・いたします）に直してください。`);
  if (a.top.facts) stop('丸枠の案内は全地域共通です。areas.json の store.facts だけで管理し、地域ごとに書かないでください。');
  if (/(多くの|たくさんの|大勢の)(お客様|方)|多数の|実績多数|からの[^"、。]{0,12}修理事例あり/.test(JSON.stringify([a.title, a.description, a.lead, a.top, a.local, a.guide, a.faq]))) stop('「多くのお客様」「多数の実績」「〇〇からの修理事例あり」のような、実績を強調する表現は使いません。');
  for (const t of [a.title, a.description, a.lead, ...a.top.intro, ...a.guide, ...a.faq.map((f) => f[1])]) if (/23(時|:00)|緊急電話/.test(t) && !t.includes('iPhone修理限定')) stop('夜23時までの緊急電話は「iPhone修理限定」と明記してください。');
}
const once = (src, from, to, name) => {
  const n = src.split(from).length - 1;
  if (n !== 1) throw new Error(`トップページの「${name}」が ${n} か所あります（1か所の想定）。index.html の変更に合わせて tools/area-top.mjs を直してください。`);
  return src.replace(from, () => to);
};
const cut = (src, start, end, name) => {
  const i = src.indexOf(start), j = src.indexOf(end, i);
  if (i < 0 || j < 0) throw new Error(`トップページの「${name}」が見つかりません。`);
  return src.slice(i, j + end.length);
};

// ---------------------------------------------------------------- セクション分類表
// トップページの全ブロックを、必ずここで分類する。並び順はトップページの順番をそのまま使う。
// - '共通'　　：トップと同じ内容をそのまま載せる（原則はこれ）
// - '地域版'　：下の LOCAL にある、地域向けの内容に置き換える
// - '載せない'：地域ページに載せない（行の最後に理由を書く。代表の承認が必要）
// 表にないブロックがトップに増えたとき、表のブロックがトップから消えたときは、ページを作らずに止まる。
const BLOCKS = {
  'site-header': '地域版', 'sec-nav': '地域版', top: '地域版', 'ticker-band': '共通', 'night-emergency': '共通',
  reviews: '地域版', manga: '共通', anshin5: '共通', reasons: '共通', discount: '共通', battery: '共通',
  trouble: '共通', 'trouble-cta-wrap': '共通', 'board-repair': '共通', cases: '地域版', promise: '共通', support: '共通',
  used: '共通', philosophy: '共通', 'real-moments': '共通', future: '共通', local: '地域版', brands: '地域版', intl: '共通',
  faq: '地域版', access: '共通', footer: '共通', 'line-modal-overlay': '共通', 'sp-guide-overlay': '共通', 'fixed-cta': '共通'
};
// 地域ページだけにあるセクション：どのブロックの直後に入れるか
const EXTRA = [
  { id: 'guide', nav: '地域のご案内', after: 'reasons' },
  { id: 'visit', nav: 'ご来店案内', after: 'intl' }
];

// トップページの本文を、いちばん外側のブロックごとに分ける
function splitBlocks(home) {
  const start = home.indexOf('<div style="max-width:100%;overflow-x:hidden'), end = home.indexOf('<script>\n(function () {\n  "use strict";');
  if (start < 0 || end < 0) throw new Error('トップページの本文の範囲が見つかりません。');
  const body = home.slice(start, end), tags = /<(script|style)\b[^>]*>[\s\S]*?<\/\1>|<(\/?)(div|section|header|footer|nav|main|aside|article)\b[^>]*>/g;
  const list = [];
  let depth = 0;
  for (let m; (m = tags.exec(body));) {
    if (m[1]) continue;
    if (m[2]) { depth--; continue; }
    if (depth === 1) list.push({ at: m.index, id: m[0].match(/\bid="([^"]+)"/)?.[1] || (m[3] === 'footer' ? 'footer' : /position:fixed;left:0;right:0;bottom:0/.test(m[0]) ? 'fixed-cta' : `名前のないブロック（${m[0].slice(0, 60)}…）`) });
    depth++;
  }
  if (depth !== 0) throw new Error('トップページのタグの開始と終了の数が合いません。');
  const found = list.map((b) => b.id), known = Object.keys(BLOCKS);
  const added = found.filter((x) => !known.includes(x)), gone = known.filter((x) => !found.includes(x)), twice = found.filter((x, i) => found.indexOf(x) !== i);
  if (added.length || gone.length || twice.length) throw new Error([
    added.length && `トップページに、分類していないセクションがあります：${added.join('、')}`,
    gone.length && `分類表にあるセクションが、トップページにありません：${gone.join('、')}`,
    twice.length && `同じ名前のセクションが2つあります：${twice.join('、')}`
  ].filter(Boolean).join('\n') + '\ntools/area-top.mjs の BLOCKS に「共通」「地域版」「載せない」のどれかを書いてから、もう一度実行してください（docs/area-pages.md）。');
  return { open: body.slice(0, list[0].at), blocks: list.map((b, i) => ({ id: b.id, html: body.slice(b.at, list[i + 1]?.at) })) };
}

export function createAreaTop({ home: rawHome, extraCss, store, areas, mapUrl, caseHtml, areaVersion, site }) {
  const nightCss = cut(rawHome, '<link rel="stylesheet" href="/components/night-emergency/', '>', '夜間案内のCSS');
  const home = rawHome.replace(/<!--[\s\S]*?-->/g, '');
  const abs = (s) => s
    .replace(/\b(src|href)="(?=(?:optimized|uploads)\/|privacy-policy\.html)/g, '$1="/')
    .replace(/\bsrcset="([^"]*)"/g, (_, v) => `srcset="${v.replace(/(^|,\s*)(?=(?:optimized|uploads)\/)/g, '$1/')}"`);

  const { open, blocks } = splitBlocks(home);
  // ページに出す順番：トップの順番に、地域だけのセクションを差し込む
  const order = blocks.filter((b) => BLOCKS[b.id] !== '載せない').flatMap((b) => [b, ...EXTRA.filter((x) => x.after === b.id)]);
  for (const x of EXTRA) if (!order.includes(x)) throw new Error(`地域のセクション「${x.nav}」を入れる場所（${x.after} の後）がありません。`);
  // 「01 · …」の番号ラベルがあるセクションに、上から番号を付け直す
  const numbered = order.filter((b) => !b.html || />\d{2} · /.test(b.html)).map((b) => b.id);
  const no = (id) => String(numbered.indexOf(id) + 1).padStart(2, '0');
  const section = (id) => blocks.find((b) => b.id === id).html.replace(/>\d{2} · /g, `>${no(id)} · `).trimEnd();
  // 上部のナビ：トップの項目に、地域だけの項目を足す（現在地の判定も同じ並び）
  const homeNav = [...section('sec-nav').matchAll(/ {4}<a href="#([a-z0-9-]+)" data-sec="\1"[^>]*>([^<]*)<\/a>\n/g)].map((m) => ({ id: m[1], html: m[0], name: m[2] }));
  const homeIds = (home.match(/var SEC_IDS = \[([^\]]*)\]/)?.[1] || '').match(/[a-z0-9-]+/g) || [];
  if (!homeNav.length || homeNav.map((x) => x.id).join() !== homeIds.join()) throw new Error('トップページの上部ナビと SEC_IDS の並びが違います。index.html をそろえてください。');
  const nav = homeNav.filter((x) => BLOCKS[x.id] !== '載せない').flatMap((x) => [x, ...EXTRA.filter((e) => e.after === x.id).map((e) => ({ id: e.id, html: x.html.replaceAll(`"#${x.id}"`, `"#${e.id}"`).replace(`data-sec="${x.id}"`, `data-sec="${e.id}"`).replace(`>${x.name}<`, `>${e.nav}<`) }))]);

  // ---------------------------------------------------------------- 共有ファイル（全地域で同じ）
  const css = '/* tools/build-area-pages.mjs が index.html のスタイルと components/area-top/area-top.css から作成。直接編集しない */\n'
    + [...home.slice(0, home.indexOf('</head>')).matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n')
      .replace(/url\("optimized\//g, 'url("/optimized/').replace(/a\[href="privacy-policy\.html"\]/g, 'a[href="/privacy-policy.html"]')
    + '\n' + extraCss;
  let js = cut(home, '<script>\n(function () {\n  "use strict";', '</script>', '共通スクリプト').slice('<script>\n'.length, -'</script>'.length);
  js = once(js, "'data/google-reviews.json'", "'/data/google-reviews.json'", '口コミ件数の読み込み先');
  js = js.replace(/var SEC_IDS = \[[^\]]*\];/, () => `var SEC_IDS = ${JSON.stringify(nav.map((x) => x.id))};`);
  if (!js.includes('"visit"')) throw new Error('トップページの SEC_IDS が見つかりません。');
  // 丸型ナビの行き先が、ページの中に1つだけあることを確かめる（トップページと、できた地域ページの両方で使う）
  const checkNav = (html, name, ids) => { for (const id of ids) { const n = html.split(` id="${id}"`).length - 1; if (n !== 1) throw new Error(`${name}：上部ナビの行き先「#${id}」が ${n} か所あります（1か所だけにしてください）。`); } };
  checkNav(home, 'トップページ', homeIds);
  js = `/* tools/build-area-pages.mjs が index.html のスクリプトから作成。直接編集しない */\n${js}`;
  const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 10);

  // ---------------------------------------------------------------- 部品
  const label = (id, text) => `<span class="at-label">${no(id)} · ${text}</span>`;
  const route = routeButton(mapUrl, 'area-route');
  // 直前のページへ戻るボタン（動きは area/back.js）。スクリプトが動かないときは対応地域一覧へのリンク
  const back = '<a class="at-back" href="/area/" data-back><b aria-hidden="true">←</b> <span>対応地域一覧へ</span></a>';
  const paras = (list) => list.map((p) => `<p>${txt(p)}</p>`).join('');

  // 見出しの演出を最初の描画から始める小さなスクリプト（トップページと同じもの）
  const heroStart = cut(section('top'), '\n      <script>/* HERO 見出しの演出', '</script>', 'HERO見出しの演出');
  function hero(a) {
    const right = cut(section('top'), '<div id="hero-right"', '\n</section>', 'ファーストビューの写真と連絡先');
    return `<section id="top" class="at-hero">
  <div class="at-backrow">${back}</div>
  <nav class="at-crumb" aria-label="パンくず"><a href="/">トップ</a> › <a href="/area/">対応地域</a> › ${esc(a.name)}</nav>
  <div id="hero-grid" style="position:relative;max-width:1280px;margin:0 auto;display:grid;gap:clamp(28px,4vw,56px);align-items:end;padding:clamp(20px,4vw,48px) clamp(18px,4vw,56px) clamp(56px,8vw,92px)">
    <div data-reveal style="position:relative;display:flex;flex-direction:column;gap:22px;padding:2px 0 6px">
      <span class="at-hero-label"><span></span>FOR ${esc(a.top.roman)} / SMARTPHONE REPAIR</span>
      <h1 id="hero-heading" style="margin:22px 0 0;font-weight:900;line-height:1.18">
        <span style="display:block;color:#0F2B46;font-size:clamp(26px,3.4vw,42px)">${a.top.h1}</span>
        <span style="display:block;margin-top:10px;line-height:1.32"><span style="color:#0F2B46;font-size:clamp(22px,4.6vw,34px);margin-right:.15em">まず</span><span style="color:#FF6A00;font-size:clamp(40px,9vw,112px);letter-spacing:-.02em;white-space:nowrap">オシスマ</span><span style="color:#0F2B46;font-size:clamp(22px,4.6vw,34px);white-space:nowrap;margin-left:0">へ。</span></span>
      </h1>${heroStart}
      <div id="hero-copy" class="at-hero-copy"><p class="at-hero-lead">${nb(a.lead)}</p>${paras(a.top.intro)}
        <ul class="at-facts">${store.facts.map((f) => `<li>${esc(f)}</li>`).join('')}</ul><p class="at-facts-note">${esc(store.factsNote)}</p>
        <div class="at-local"><p class="at-local-title">${esc(a.local.hero.title)}</p><ul>${a.local.hero.points.map((p) => `<li>${txt(p)}</li>`).join('')}</ul><p class="at-hero-place">お店は茨城町にございます（${esc(store.address)}）。<br><a href="#visit">道路と来店のご案内を見る ↓</a></p></div>
      </div>
    </div>
    ${right}\n`;
  }

  // 掲載済みの口コミはすべてそのまま。並び順だけ、地域ごとに選んだものを先頭にする
  function reviews(a) {
    let s = section('reviews');
    for (const id of ['reviews-wall', 'reviews-mobile']) {
      const open = s.match(new RegExp(`    <div id="${id}"[^>]*>\\n`))?.[0];
      if (!open) throw new Error(`口コミの一覧（${id}）が見つかりません。`);
      const from = s.indexOf(open) + open.length, to = s.indexOf('\n    </div>', from) + 1;
      const all = s.slice(from, to).split(/(?=^ {6}<div data-reveal)/m).filter((c) => c.trim());
      const visible = all.filter((c) => !c.includes('class="review-extra"')).length;
      const text = (c) => (c.match(/<p [^>]*>([\s\S]*?)<\/p>/)?.[1] || '').replace(/<[^>]+>/g, '').trim();
      const first = a.reviews.map((h) => { const hit = all.filter((c) => text(c).startsWith(h)); if (hit.length !== 1) throw new Error(`口コミ「${h}」を特定できません（${id}）。`); return hit[0]; });
      const cards = [...first, ...all.filter((c) => !first.includes(c))].map((c, i) => {
        const plain = c.replace(' class="review-extra"', '');
        return id === 'reviews-mobile' && i >= visible ? plain.replace('<div data-reveal', '<div data-reveal class="review-extra"') : plain;
      });
      s = s.slice(0, from) + cards.join('') + s.slice(to);
    }
    return once(s, '※掲載内容はGoogleクチコミを一部抜粋・要約しています。', '※掲載内容はGoogleクチコミを一部抜粋・要約しています。お客様のお住まいの地域を示すものではありません。', '口コミの注記');
  }

  const guide = (a, photo) => `<section id="guide" class="at-sec"><div class="at-wrap">
    <div class="at-guide"><div data-reveal class="at-text">${label('guide', `FOR ${esc(a.top.roman)} / ${esc(a.name)}の方へ`)}<h2>${a.guideTitle}</h2>${paras(a.guide)}</div>${photo}</div>
    <h3 class="at-sub">${esc(a.top.stepsTitle)}</h3>
    <ol class="at-steps">${a.top.steps.map(([t, d], i) => `<li data-reveal><b>0${i + 1}</b><strong>${esc(t)}</strong><p>${txt(d)}</p></li>`).join('')}</ol>
    <h3 class="at-sub">${esc(a.local.prepTitle)}</h3>
    <ul class="at-cards">${a.local.prep.map(([t, d]) => `<li data-reveal><strong>${esc(t)}</strong><p>${txt(d)}</p></li>`).join('')}</ul>
  </div></section>`;

  function cases(a) {
    const s = section('cases');
    const grid = s.indexOf('    <div id="cases-grid">'), more = s.lastIndexOf('    <div data-reveal style="display:flex;justify-content:center');
    if (grid < 0 || more < 0) throw new Error('修理事例の区切りが見つかりません。');
    // トップページだけに載っている、この地域の事例の案内（areas.json の homeCases）
    const own = (a.homeCases || []).length ? `    <p class="at-note">このほか、${esc(a.name)}からご来店のお客様の${a.homeCases.map((t) => { if (!home.includes(`>${t}</span>`)) throw new Error(`トップの修理事例に「${t}」がありません。`); return `「${esc(t)}」`; }).join('')}も<a href="/#cases">トップページの修理事例</a>でご紹介しております。</p>\n` : '';
    return `${s.slice(0, grid)}    <p class="at-note">${esc(a.name)}からの事例があるときは先に、そのほかは新しい順にご紹介いたします。地域名は、実際にご来店いただいたお客様の地域です。</p>\n    <div class="area-cases" data-case-area="${esc(a.name)}">\n${caseHtml(a.name)}</div>\n${own}${s.slice(more)}`;
  }

  const visit = (a) => `<section id="visit" class="at-sec at-warm"><div class="at-wrap">
    <div class="at-visit"><div data-reveal class="at-text">${label('visit', 'VISIT / ご来店案内')}<h2>${a.slug === 'ibaraki-machi' ? '茨城町のお店への<br>ご来店について' : `${esc(a.name)}からの<br>ご来店について`}</h2>${paras([...a.access, a.accessAsk || store.visit.ask, store.visit.common])}${route}</div>
    <dl data-reveal class="area-info"><div><dt>店舗</dt><dd>${esc(store.name)}</dd></div><div><dt>所在地</dt><dd>${esc(store.address)}</dd></div><div><dt>営業時間</dt><dd>${esc(store.hours)}</dd></div><div><dt>定休日</dt><dd>${esc(store.closed)}</dd></div><div><dt>駐車場</dt><dd>あり</dd></div><div><dt>夜間</dt><dd>${esc(store.night)}</dd></div></dl></div>
    <h3 class="at-sub">${esc(a.local.roadsTitle)}</h3>
    <ul class="at-cards">${a.local.roads.map((r) => `<li data-reveal><strong>${esc(r.title)}</strong><p>${txt(r.text)}</p></li>`).join('')}</ul>
    <p class="at-source">道路の状況は変わることがございます。お出かけ前に最新の交通情報をご確認ください。<br>参考：${a.local.sources.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.name)}</a>`).join('、')}（${a.local.sources.map((s) => s.checked).sort()[0].replace(/^(\d+)-0?(\d+)-0?(\d+)$/, '$1年$2月$3日')}確認）</p>
  </div></section>`;

  function faq(a) {
    const s = section('faq');
    const item = cut(s, '      <details data-reveal', '</details>\n', 'よくある質問の1件目');
    const own = a.faq.map(([q, ans]) => item.replace(/(<span class="faqQ"[^>]*>)[^<]*/, (_, o) => o + esc(q)).replace(/(<p class="faqA"[^>]*>)[^<]*/, (_, o) => o + esc(ans))).join('');
    return s.replace(item, () => own + item);
  }

  // 地図と12地域のリンクはトップと同じ。いま見ている地域にだけ印を付ける
  const local = (a) => once(once(section('local'), `<a href="/area/${a.slug}/">`, `<a href="/area/${a.slug}/" aria-current="page">`, `対応地域のリンク（${a.name}）`), '<div id="area-list">', `<div id="area-list">\n      ${back}`, '対応地域の一覧');

  // 地元サービス：全12地域で対応（2026-12-24 代表が確認）。対応が変わった地域だけ、areas.json の servicesNote に注記を書く
  const brands = (a) => (a.servicesNote ? once(section('brands'), '地域で相談できるサービスへ。</p>', `地域で相談できるサービスへ。</p>\n      <p class="at-services-note">${txt(a.servicesNote)}</p>`, '地元サービスの説明') : section('brands'));

  // ヘッダーは同じ見た目のまま、「トップ」は本店のトップページへ
  const header = () => section('site-header').replace(/href="#top"/g, 'href="/"');
  const secNav = () => { const s = section('sec-nav'), first = s.indexOf(homeNav[0].html), last = homeNav.at(-1).html; return s.slice(0, first) + nav.map((x) => x.html).join('') + s.slice(s.indexOf(last) + last.length); };
  const LOCAL = { 'site-header': header, 'sec-nav': secNav, top: hero, reviews, cases, local, brands, faq, guide, visit };

  function render(a, photo) {
    checkLocal(a, areas);
    checkFocus(a, areas);
    const url = `${site}/area/${a.slug}/`;
    const t = esc(a.title), d = esc(a.description), image = `${site}/optimized/og/oshietesumaho-store-exterior-og.jpg`;
    const headScripts = [...home.slice(0, home.indexOf('</head>')).matchAll(/<script>\/\*[\s\S]*?<\/script>/g)].map((m) => m[0]).join('\n');
    const fonts = cut(home, '<link rel="preconnect" href="https://fonts.googleapis.com">', '</noscript>', 'フォントと先読み');
    const data = { '@context': 'https://schema.org', '@graph': [
      { '@type': 'WebPage', '@id': `${url}#webpage`, url, name: a.title, description: a.description, inLanguage: 'ja', isPartOf: { '@id': `${site}/#website` }, about: { '@id': `${site}/#store` } },
      { '@type': 'BreadcrumbList', itemListElement: [['トップ', '/'], ['対応地域', '/area/'], [a.name, `/area/${a.slug}/`]].map(([name, u], i) => ({ '@type': 'ListItem', position: i + 1, name, item: site + u })) },
      { '@type': 'Service', '@id': `${url}#service`, name: `${a.name}の方への${a.focus === 'switch' ? 'Switch・スマホ・iPhone・iPad修理' : a.title.includes('のiPhone修理') ? 'iPhone・スマホ・Switch・iPad修理' : 'スマホ・iPhone・Switch・iPad修理'}`, serviceType: 'スマートフォン・タブレット・ゲーム機の修理', provider: { '@id': `${site}/#store` }, areaServed: { '@type': a.name.endsWith('市') ? 'City' : 'AdministrativeArea', name: a.name, containedInPlace: { '@type': 'AdministrativeArea', name: '茨城県' } }, url },
      { '@type': 'FAQPage', '@id': `${url}#faq`, mainEntity: a.faq.map(([q, x]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: x } })) }
    ] };

    const html = (b) => (BLOCKS[b.id] === '共通' ? section(b.id) : LOCAL[b.id](a, photo));
    let body = abs(open + order.map((b) => (b.id === 'top' ? '<main>\n' : '') + html(b) + (b.id === 'access' ? '\n</main>' : '')).join('\n') + '\n');
    // このページにない項目へのリンクは、本店トップの同じ項目へ
    const ids = new Set([...body.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
    body = body.replace(/href="#([a-z0-9-]+)"/g, (m, id) => (ids.has(id) ? m : `href="/#${id}"`));
    checkNav(body, a.name, nav.map((x) => x.id));

    return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<!-- このページは tools/build-area-pages.mjs が作成。直接編集しない（地域の文章：content/areas/areas.json ／ 共通部分：index.html） -->
<title>${t}</title>
<meta name="description" content="${d}">
<meta name="robots" content="index,follow,max-image-preview:large">
<link rel="canonical" href="${url}">
<link rel="icon" href="/favicon.ico"><meta name="theme-color" content="#ff6a00">
${headScripts}
${fonts.replace(/href="uploads\//g, 'href="/uploads/')}
<link rel="stylesheet" href="/area/area.css?v=${areaVersion}">
<link rel="stylesheet" href="/area/top.css?v=${hash(css)}">
${nightCss}
<meta property="og:type" content="website"><meta property="og:title" content="${t}"><meta property="og:description" content="${d}"><meta property="og:url" content="${url}"><meta property="og:site_name" content="${esc(store.name)}"><meta property="og:locale" content="ja_JP">
<meta property="og:image" content="${image}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${esc(store.name)}の店舗外観">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${t}"><meta name="twitter:description" content="${d}"><meta name="twitter:image" content="${image}">
<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
</head>
<body class="area-top">
${body}
<script src="/area/top.js?v=${hash(js)}" defer></script>
<script src="/area/cases.js?v=${areaVersion}" defer></script>
<script src="/area/back.js?v=${areaVersion}" defer></script>
</body>
</html>
`;
  }
  return { css, js, render, summary: order.map((b) => `${b.html ? BLOCKS[b.id] : '地域だけ'}：${b.id}`) };
}
