// 正式店舗名を1か所で管理し、全ページの表記をそろえる・確かめる。ルール：docs/store-name-rules.md
// 使い方：node tools/store-name.mjs（直す）／ node tools/store-name.mjs --check（確認だけ。違いがあれば終了コード1）
// - 正しい表記は content/areas/areas.json の store.name だけ。ほかの場所に正式表記を書き足さない。
// - 直さないもの：お客様の口コミ、検索用の別名（alternateName）、承認済みの報告の記録、外部から取得したデータ。
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const STORE_NAME = JSON.parse(readFileSync(path.join(root, 'content/areas/areas.json'), 'utf8')).store.name;
const BRANCH = '茨城町本店', BASE = 'オシエテスマホ';
if (!STORE_NAME.startsWith(BASE) || !STORE_NAME.endsWith(BRANCH) || STORE_NAME.includes('\uFF0B')) throw new Error(`content/areas/areas.json の店舗名「${STORE_NAME}」が正しくありません（docs/store-name-rules.md）。`);
export const STORE_SHORT = STORE_NAME.slice(0, -BRANCH.length).trim();
// 文章データの {店名}・{店名短縮} を正式表記に置き換える
export const withStoreName = (s) => s.replaceAll('{店名}', STORE_NAME).replaceAll('{店名短縮}', STORE_SHORT);

const GAP = '(?:\\s|&nbsp;|&#160;|<wbr>)*', PLUS = '(?:[+\\uFF0B\\uFE62\\u2795]|&#0*43;|&plus;|&#65291;|&#x(?:ff0b|2b);|プラス)';
const TEXT = new RegExp(`${BASE}(?:${GAP}(${PLUS}))?(?:${GAP}(${BRANCH}))?`, 'gi');
const enc = encodeURIComponent, UGAP = '(?:%20|\\+|%E3%80%80|%C2%A0)*';
const URL_ = new RegExp(`${enc(BASE)}(?:${UGAP}(%2B|%EF%BC%8B))?(?:${UGAP}(${enc(BRANCH)}))?`, 'gi');
// 原文・別名として残す部分
const KEEP = /"alternateName":\s*(?:\[[^\]]*\]|"[^"]*")|<section[^>]*\bid="reviews"[\s\S]*?<\/section>|<!-- store-name:ignore -->[\s\S]*?<!-- \/store-name:ignore -->/g;

// 正しい表記に直した文章（text）と、見つかった違い（found：行・見つけた表記・正しい表記）を返す
export function inspect(src) {
  const masked = src.replace(KEEP, (k) => k.replace(/[^\n]/g, ' ')); // 位置を変えずに、原文・別名を調べる対象から外す
  const hits = [];
  for (const [re, full, short] of [[TEXT, STORE_NAME, STORE_SHORT], [URL_, enc(STORE_NAME), enc(STORE_SHORT)]]) {
    for (const m of masked.matchAll(re)) {
      const [text, plus, branch] = m, want = branch ? full : plus ? short : null;
      if (want ? want !== text : re === TEXT && !/^<span/.test(masked.slice(m.index + text.length))) hits.push({ at: m.index, text, want }); // プラスなしは、プラスを図形で描いたロゴ（直後が <span）だけ正しい
    }
  }
  hits.sort((x, y) => x.at - y.at);
  let out = '', i = 0;
  for (const h of hits) { out += src.slice(i, h.at) + (h.want ?? h.text); i = h.at + h.text.length; }
  return { text: out + src.slice(i), found: hits.map((h) => ({ line: src.slice(0, h.at).split('\n').length, text: h.text, want: h.want ?? `${STORE_SHORT} または ${STORE_NAME}` })) };
}
export const fixStoreName = (s) => inspect(s).text;

const SKIP_DIR = /^(?:\.git|node_modules|data|uploads|optimized|content\/case-reports)(?:\/|$)/;
const SELF = /^tools\/(?:store-name\.mjs|cases\/test\/)/; // 間違いの見本を書く場所
export function targets(base = root) {
  const walk = (d) => readdirSync(path.join(base, d), { withFileTypes: true }).flatMap((e) => {
    const f = d ? `${d}/${e.name}` : e.name;
    return SKIP_DIR.test(f) ? [] : e.isDirectory() ? walk(f) : /\.(html|css|js|mjs|gs|json|md|yml|xml|txt|webmanifest|svg)$/.test(f) && !SELF.test(f) ? [f] : [];
  });
  return walk('');
}
// 違う表記の一覧（ファイル・行・見つけた表記・正しい表記）。only を渡すと、そのファイルだけを調べる
export function checkStoreName(base = root, only = null) {
  return targets(base).filter((f) => !only || only.includes(f)).flatMap((f) => inspect(readFileSync(path.join(base, f), 'utf8')).found.map((x) => ({ file: f, ...x })));
}
export const describe = (p) => `${p.file}:${p.line}行目「${p.text}」→ 正しくは「${p.want}」`;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv.includes('--check')) {
    let n = 0;
    for (const f of targets()) { const p = path.join(root, f), s = readFileSync(p, 'utf8'), r = inspect(s); if (r.text !== s) { writeFileSync(p, r.text); n += 1; console.log(`  直しました：${f}（${r.found.length}か所）`); } }
    console.log(`正式店舗名「${STORE_NAME}」：${n}ファイルを直しました。`);
  }
  const bad = checkStoreName();
  if (bad.length) { console.log(`正式店舗名「${STORE_NAME}」と違う表記があります。直るまで公開できません。\n  ${bad.map(describe).join('\n  ')}`);
    // GitHub Actions では、変更箇所の画面に該当のファイルと行を表示する
    if (process.env.GITHUB_ACTIONS) for (const p of bad) console.log(`::error file=${p.file},line=${p.line},title=店舗名の表記違い::「${p.text}」→ 正しくは「${p.want}」`);
    process.exitCode = 1;
  } else console.log(`→ 店舗名はすべて「${STORE_NAME}」にそろっています（確認 ${targets().length}ファイル）。`);
}
