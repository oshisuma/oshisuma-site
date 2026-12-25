// よくある質問（FAQ）のデザインを全ページで統一する。
// 使い方：node tools/faq.mjs（反映）／ node tools/faq.mjs --check（確認だけ。書き換えない）
// - デザインは components/faq/faq.css だけを直す。index.html と repair/repair.css の目印の間へ写す。
//   （地域別トップページは index.html から、修理ページは repair/repair.css から同じデザインを受け取る）
// - 質問と回答の文章は各ページのもの。ここでは変えない。
// - area/ と repair/board/ は生成物なので書き換えない。このあと tools/build-area-pages.mjs を実行する。
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { stripPhrase } from './phrase.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 1件分の形。q・a はエスケープ済みのHTML、name を同じにすると1件ずつ開く
export const faqItem = (q, a, name) => `<details class="faqItem" name="${name}"><summary><span class="faqMark">Q</span><span class="faqQ">${q}</span><span class="faqIcon"><span class="faqPlus">＋</span><span class="faqMinus">−</span></span></summary><p class="faqA">${a}</p></details>`;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check'), problems = [], changed = [];
  const read = (f) => stripPhrase(readFileSync(path.join(root, f), 'utf8')); // 改行の区切りは、あとで phrase.mjs が入れ直す
  const css = read('components/faq/faq.css').replace(/\r\n/g, '\n').replace(/^\/\*[\s\S]*?\*\/\n/, '').trim();
  const START = '/* faq:start（編集は components/faq/faq.css で） */', END = '/* faq:end */';
  const withCss = (s, first) => {
    const nl = s.includes('\r\n') ? '\r\n' : '\n', body = `${START}\n${css}\n${END}`.replace(/\n/g, nl);
    const a = s.indexOf(START), b = s.indexOf(END);
    return a >= 0 && b > a ? s.slice(0, a) + body + s.slice(b + END.length) : first(s, body, nl);
  };
  const put = (f, before, after) => {
    if (before === after) return;
    if (check) problems.push(`${f}：FAQの共通デザインが反映されていません。`);
    else { writeFileSync(path.join(root, f), after); changed.push(f); }
  };
  const home = read('index.html'), repair = read('repair/repair.css');
  put('index.html', home, withCss(home, (s, body, nl) => s.replace('</head>', () => `<style>${body}</style>${nl}</head>`)));
  put('repair/repair.css', repair, withCss(repair, (s, body, nl) => `${s.trimEnd()}${nl}${nl}${body}${nl}`));
  if (/\.faq(?![-\w])|\.faq-item/.test(repair.replace(/\/\* faq:start[\s\S]*?faq:end \*\//, ''))) problems.push('repair/repair.css：共通デザイン以外の場所に、FAQの見た目が書かれています。');

  const files = readdirSync(root, { recursive: true }).map((f) => String(f).replaceAll('\\', '/')).filter((f) => f.endsWith('.html') && !/^(node_modules|content|components|docs|\.)/.test(f) && !f.includes('node_modules/'));
  let pages = 0, count = 0;
  for (const f of files) {
    const s = read(f).replace(/<!--[\s\S]*?-->/g, ''), items = s.match(/<details\b[\s\S]*?<\/details>/g) || [];
    if (!items.length) continue;
    pages++; count += items.length;
    const good = /^<details (?:data-reveal )?(?:name="[^"]+" )?class="faqItem"(?: name="[^"]+")?>\s*<summary><span class="faqMark">Q<\/span><span class="faqQ">[^<]+<\/span><span class="faqIcon"><span class="faqPlus">＋<\/span><span class="faqMinus">−<\/span><\/span><\/summary>\s*<p class="faqA">(?:(?!<\/p>)[\s\S])+<\/p>\s*<\/details>$/;
    const bad = items.filter((x) => !good.test(x));
    if (bad.length) problems.push(`${f}：共通の形になっていないFAQが${bad.length}件あります。`);
  }
  console.log(check ? `FAQ：${pages}ページ・${count}件を確認` : `反映：${changed.join('、') || '変更なし'}`);
  if (problems.length) { console.log(problems.join('\n')); process.exitCode = 1; } else console.log('問題ありません。');
}
