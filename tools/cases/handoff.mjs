// 公開セット（承認画面が Googleドライブの approved フォルダに置く …-set.json）の「本物か」と「写真の安全確認」を確かめる部品
//
// 1) 署名（HMAC-SHA256）
//    承認画面（Apps Script・受け渡し.js の writeApprovedSet_）が、スクリプトプロパティ HANDOFF_HMAC_KEY の鍵で
//    公開セットに署名する。GitHub Actions は同じ鍵（GitHub の秘密の設定 CASE_HANDOFF_HMAC_KEY）で確かめる。
//    → Googleドライブに誰かが別のファイルを置いても、承認画面が作ったものでなければ使わない。
//    署名する内容は signedText(set)：写真の中身（base64）は SHA-256 で代表させる（写真の中身は別に SHA-256 で確かめる）。
//    ※ Apps Script 側も同じ並び順で JSON.stringify するため、項目の順番を変えないこと（tools/cases/test で一致を確認）
//
// 2) 写真の安全確認（AIの写真チェックとオーナーの確認）
//    公開する写真はすべて、
//    - AIの写真チェックが実際に行われている（aiCheck があり、checked が true、日時がある）。未実施・失敗・結果不明は止める
//    - オーナー本人が「公開OK」にした記録がある（decidedBy・decidedAt）。自動処理（AI）の名前では認めない
//    - オーナーの判断は、AIの写真チェックの後・HP記事の承認より前（承認時点の写真の判断であること）
//    - AIの警告がある写真は、オーナーが警告を確認した記録（warningsCheckedAt）が、AIの写真チェックの後にある
//    - （設定したとき）オーナーと承認者が、登録した承認者（メールアドレスの SHA-256）であること
import { createHmac, createHash, timingSafeEqual } from 'node:crypto';

export const AUTO_USER = '自動（AI）';

export function signedText(set) {
  return JSON.stringify({
    exportVersion: set.exportVersion,
    setVersion: set.setVersion,
    exportedAt: set.exportedAt,
    candidates: set.candidates,
    photos: (set.photos || []).map((p) => ({ reportId: p.reportId, id: p.id, name: p.name, mimeType: p.mimeType, bytes: p.bytes, sha256: p.sha256 }))
  });
}

export function signSet(set, key) {
  return { v: 1, alg: 'HMAC-SHA256', hex: createHmac('sha256', Buffer.from(String(key), 'utf8')).update(signedText(set), 'utf8').digest('hex') };
}

export function verifySetSignature(set, key) {
  if (!key) throw new Error('公開セットの署名を確かめる鍵が設定されていません（CASE_HANDOFF_HMAC_KEY）。');
  const s = set.signature;
  if (!s || s.v !== 1 || s.alg !== 'HMAC-SHA256' || !/^[0-9a-f]{64}$/.test(s.hex || '')) throw new Error('公開セットに署名がありません（承認画面が作った公開セットではないため使いません）。');
  const want = Buffer.from(signSet(set, key).hex, 'hex');
  if (!timingSafeEqual(want, Buffer.from(s.hex, 'hex'))) throw new Error('公開セットの署名が一致しません（承認画面が作った後に変わったか、別のファイルです）。');
  return true;
}

export const emailHash = (email) => createHash('sha256').update(String(email || '').trim().toLowerCase(), 'utf8').digest('hex');

const time = (v) => { const t = Date.parse(v || ''); return Number.isFinite(t) ? t : null; };

// 公開する写真（ids）すべての安全確認。問題があれば、理由を並べて止める
// approverHashes … 承認者のメールアドレスの SHA-256（なければ確かめない。GitHub Actions では必須にする）
export function assertPhotoSafety(candidate, ids, { approverHashes = null } = {}) {
  const r = candidate.report;
  const hp = (candidate.approval || {}).hp || {};
  const approvedAt = time(hp.at);
  const problems = [];
  if (!hp.by || hp.by === AUTO_USER) problems.push('HP記事を承認した人の記録がありません。');
  if (approvedAt === null) problems.push('HP記事を承認した日時の記録がありません。');
  if (approverHashes && hp.by && !approverHashes.includes(emailHash(hp.by))) problems.push('HP記事を承認した人が、登録した承認者ではありません。');
  for (const id of ids) {
    const m = (r.media || []).find((x) => x.id === id);
    if (!m) { problems.push(`写真 ${id} が報告にありません。`); continue; }
    const a = m.aiCheck;
    const aiAt = a ? time(a.at) : null;
    if (!a || typeof a !== 'object') problems.push(`写真 ${id}：AIの写真チェックが行われていません（未実施）。`);
    else if (a.checked !== true) problems.push(`写真 ${id}：AIが写真を確認できていません（チェックの失敗）。`);
    else if (!Array.isArray(a.concerns) || aiAt === null) problems.push(`写真 ${id}：AIの写真チェックの結果が分かりません。`);
    const decidedAt = time(m.decidedAt);
    if (!m.decidedBy || m.decidedBy === AUTO_USER || decidedAt === null) problems.push(`写真 ${id}：オーナーが「公開OK」にした記録がありません。`);
    else {
      if (approverHashes && !approverHashes.includes(emailHash(m.decidedBy))) problems.push(`写真 ${id}：「公開OK」にした人が、登録した承認者ではありません。`);
      if (aiAt !== null && decidedAt < aiAt) problems.push(`写真 ${id}：オーナーの「公開OK」が、AIの写真チェックより前です（チェックの結果を見て判断し直してください）。`);
      if (approvedAt !== null && decidedAt > approvedAt) problems.push(`写真 ${id}：オーナーの「公開OK」が、HP記事の承認より後です（承認し直してください）。`);
    }
    if (a && Array.isArray(a.concerns) && a.concerns.length) {
      const w = time(m.warningsCheckedAt);
      if (w === null) problems.push(`写真 ${id}：AIの警告（${a.concerns.length}件）をオーナーが確認した記録がありません。`);
      else if (aiAt !== null && w < aiAt) problems.push(`写真 ${id}：AIの警告の確認が、AIの写真チェックより前です。`);
    }
  }
  if (problems.length) throw new Error(`写真の安全確認ができないため止めました：${problems.join(' ')}`);
  return true;
}
