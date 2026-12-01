// 承認者のメールアドレスから、GitHub の秘密の設定 CASE_APPROVER_SHA256 に入れる値（SHA-256）を作る
//   node tools/cases/approver-hash.mjs <メールアドレス> [<メールアドレス>…]
// メールアドレスそのものは GitHub に置かない（この値からメールアドレスには戻せない）。表示するのは SHA-256 だけ
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { emailHash } from './handoff.mjs';

export function approverHashes(emails) {
  const list = emails.map((e) => String(e).trim()).filter(Boolean);
  if (!list.length || list.some((e) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))) throw new Error('承認者のメールアドレスを指定してください。');
  return list.map(emailHash).join(',');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(approverHashes(process.argv.slice(2))); } catch (e) { console.error(`× ${e.message}`); process.exit(1); }
}
