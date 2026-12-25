// Instagram・note・アメブロの投稿用の文章を、承認済みのHP記事から作る（投稿はしない。通信もしない）
// - 使うのは、承認済みの記事の文章・公開OKの写真だけ。事実を足さない（要約や言い換えもしない）
// - note・アメブロには記事を丸ごと載せず、紹介文とHP記事へのリンクにする（同じ文章のページを増やさない）
// 使い方：node tools/cases/social.mjs <報告ID>（公開済みの記録から文章を表示する）
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, SITE, CASES_URL, hpTitle, featurePhoto } from './lib.mjs';
import { fixStoreName, STORE_NAME, STORE_SHORT } from '../store-name.mjs';

const tag = (s) => `#${String(s).normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '')}`;
export function socialPosts(report) {
  const hp = report.drafts.hp, url = `${SITE}${CASES_URL}${hp.slug}/`, title = hpTitle(hp);
  const paras = hp.sections.map((s) => [s.heading, s.paragraphs.filter((p) => typeof p === 'string' || !p.note).map((p) => (typeof p === 'string' ? p : p.text))]);
  const store = JSON.parse(readFileSync(join(ROOT, 'content/areas/areas.json'), 'utf8')).store;
  const visit = `${STORE_NAME}\n${store.address}\n営業時間 ${store.hours}／定休日 ${store.closed}`;
  const device = { iphone: 'iPhone修理', android: 'Android修理', ipad: 'iPad修理', switch: 'Switch修理' }[report.facts.device.category] || 'スマホ修理';
  const tags = [...new Set([hp.titleArea && tag(`${hp.titleArea}${device}`), tag(device), tag(hp.titleDevice), tag(hp.titleServices[0]), tag(STORE_SHORT)].filter(Boolean))].slice(0, 5);
  const body = paras.map(([h, ps]) => `■${h}\n${ps.join('\n')}`).join('\n\n');
  const lead = paras[0][1].join('\n');
  return Object.fromEntries(Object.entries({
    instagram: `${title}\n\n${body}\n\n${visit}\n\n詳しくは、プロフィールのリンクからホームページの「修理事例」をご覧ください。\n\n${tags.join(' ')}`,
    note: `${title}\n\n${lead}\n\n${hp.cardSummary}\n\n修理の内容と写真は、ホームページの記事でご紹介しております。\n${url}\n\n${visit}`,
    ameblo: `${title}\n\n${lead}\n\n${hp.cardSummary}\n\n▼修理事例の続きはこちら\n${url}\n\n${visit}`
  }).map(([k, v]) => [k, { text: fixStoreName(v), image: SITE + featurePhoto(report).src, url }]));
}
export const LIMITS = { instagram: 2200 };
// PR（スマホのGitHubアプリ）から、そのままコピーして使える形にする
export function socialMarkdown(report) {
  const p = socialPosts(report), name = { instagram: 'Instagram', note: 'note', ameblo: 'アメブロ' };
  return ['### ほかの媒体の投稿用の文章（公開後に、コピーしてお使いください）', `写真：公開した記事の写真（${p.instagram.image}）`, ...Object.keys(name).map((k) => `<details><summary>${name[k]}</summary>\n\n\`\`\`text\n${p[k].text.replaceAll('```', '')}\n\`\`\`\n\n</details>`)].join('\n\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const id = process.argv[2] || '';
  if (!/^R-[0-9]{8}-[0-9a-z]+$/.test(id)) { console.error('報告IDを指定してください。'); process.exit(1); }
  for (const [k, v] of Object.entries(socialPosts(JSON.parse(readFileSync(join(ROOT, 'content/case-reports/published', `${id}.json`), 'utf8'))))) console.log(`\n===== ${k}\n写真：${v.image}\n${v.text}`);
}
