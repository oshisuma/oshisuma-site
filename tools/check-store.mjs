// 店舗情報（営業時間・定休日・住所・電話・LINE）が、各ページで食い違っていないかを調べる（読むだけ）。
// 正しい値は content/areas/areas.json の store。tools/build-area-pages.mjs から呼ばれる。
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { stripPhrase } from './phrase.mjs';

export function checkStore(root, store) {
  const cases = readdirSync(path.join(root, 'repair/cases'), { withFileTypes: true }).filter((d) => d.isDirectory() && /^\d{4}-/.test(d.name)).map((d) => `repair/cases/${d.name}/index.html`);
  const files = ['index.html', 'privacy-policy.html', ...['', 'iphone/', 'android/', 'switch/', 'ipad/', 'cases/'].map((d) => `repair/${d}index.html`), ...cases];
  const [open, close] = store.hours.match(/\d{1,2}:\d{2}/g), gap = '(?:<[^>]+>|[\\s：:])*';
  const rules = [
    ['営業時間', new RegExp(`営業時間${gap}(\\d{1,2}:\\d{2}[〜～]\\d{1,2}:\\d{2})`, 'g'), `${open}〜${close}`],
    ['構造化データの開店', /"opens":"([^"]*)"/g, open], ['構造化データの閉店', /"closes":"([^"]*)"/g, close],
    ['定休日', new RegExp(`定休日${gap}([月火水木金土日]曜日?)`, 'g'), store.closed],
    ['番地', /常井 ?(\d+-\d+)/g, store.address.match(/\d+-\d+$/)[0]],
    ['電話（リンク）', /href="tel:([^"]*)"/g, store.tel.replaceAll('-', '')], ['電話（表示）', /\b(0\d{1,3}-\d{2,4}-\d{4})\b/g, store.tel],
    ['LINE', /href="(https:\/\/lin\.ee\/[^"]*)"/g, store.line]
  ];
  return files.flatMap((f) => {
    const s = stripPhrase(readFileSync(path.join(root, f), 'utf8'));
    return rules.flatMap(([name, re, want]) => [...new Set([...s.matchAll(re)].map((m) => m[1]))].filter((v) => v !== want && !(name === '定休日' && want.startsWith(v))).map((v) => `${f}：${name}が「${v}」です（正しい値「${want}」）`));
  });
}
