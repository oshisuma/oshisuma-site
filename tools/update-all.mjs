// 共通部分を直したあとに、全ページへまとめて反映する（順番の間違い・反映漏れを防ぐ）。
// 使い方：node tools/update-all.mjs（反映して、そのまま確認）／ node tools/update-all.mjs --check（確認だけ）
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const run = (f, ...args) => { console.log(`\n■ ${f} ${args.join(' ')}`); return spawnSync(process.execPath, [fileURLToPath(new URL(f, import.meta.url)), ...args], { stdio: 'inherit' }).status === 0; };
const steps = ['store-name.mjs', 'map-buttons.mjs', 'faq.mjs', 'case-pages.mjs', 'phrase.mjs', 'build-area-pages.mjs'];
let ok = true;
if (!process.argv.includes('--check')) {
  // 地域ページを作り直す前は、確認結果に古いページの分も出るため、最後の確認で判断する
  for (const f of steps) { const done = run(f); if (!done && f === 'build-area-pages.mjs') ok = false; /* store-name は生成前の古いページも数えるため、最後の確認で判断 */ }
}
for (const f of steps) ok = run(f, '--check') && ok;
console.log(ok ? '\n→ すべて問題ありません。' : '\n→ 直すところがあります。上の表示を確認してください。');
process.exitCode = ok ? 0 : 1;
