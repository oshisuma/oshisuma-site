// テスト用の架空データ（実在のお客様・報告・写真は使わない）
// 承認画面（Apps Script）が作る公開セットと同じ形を、架空の内容で作る
import { createHash } from 'node:crypto';
import { fingerprint } from '../lib.mjs';
import { signSet } from '../handoff.mjs';

export const OWNER = 'owner@example.invalid';          // 架空の承認者（実在しないドメイン）
export const HMAC_KEY = 'test-only-hmac-key-not-a-secret';

const iso = (s) => new Date(s).toISOString();

// 架空の報告（承認画面の報告データと同じ項目）。reportId の末尾が作業用ブランチの名前になる
export function fakeReport({ reportId = 'R-20261123-e2e0c0de', slugDate = '2026-11-23' } = {}) {
  return {
    schemaVersion: 1,
    reportId,
    status: 'review',
    source: { type: 'google-form', key: 'sent_fake0000000000000000', mode: 'production' },
    intake: { text: '（架空）スタッフの報告文。公開記録には入らない。' },
    facts: {
      workDate: slugDate,
      area: { name: '水戸市', slug: 'mito' },
      device: { category: 'iphone', name: 'iPhone 15', slug: 'iphone15' },
      consultation: '電池の減りが早くなった。',
      works: ['バッテリー交換'],
      result: '交換後は電池の持ちが戻った。',
      staffComment: 'ご来店ありがとうございました。'
    },
    media: [
      { id: 'p1', original: 'drive:FAKE-ORIGINAL-1', alt: '水戸市でバッテリー交換を行ったiPhone 15の作業の様子', caption: 'バッテリー交換の作業中のiPhone 15', privacyCheck: 'ok', contentMatch: 'ok', shows: 'during',
        aiCheck: { shows: 'during', concerns: [], checked: true, at: iso('2026-11-23T01:00:00Z') }, decidedBy: OWNER, decidedAt: iso('2026-11-23T02:00:00Z') },
      { id: 'p2', original: 'drive:FAKE-ORIGINAL-2', alt: '水戸市でバッテリー交換を行ったiPhone 15の修理後', caption: '修理後のiPhone 15', privacyCheck: 'ok', contentMatch: 'ok', shows: 'after',
        aiCheck: { shows: 'after', concerns: ['背景に紙が写っている可能性'], checked: true, at: iso('2026-11-23T01:00:00Z') }, decidedBy: OWNER, decidedAt: iso('2026-11-23T02:05:00Z'), warningsCheckedAt: iso('2026-11-23T02:05:00Z') }
    ],
    drafts: {
      hp: {
        slug: `${slugDate}-mito-iphone15-battery-replacement`,
        date: slugDate,
        titleArea: '水戸市',
        titleDevice: 'iPhone 15',
        titleServices: ['バッテリー交換'],
        description: '水戸市エリアのiPhone修理事例です。電池の減りが早くなったiPhone 15のバッテリー交換を行いました。',
        cardSummary: '電池の減りが早くなったiPhone 15のバッテリーを交換しました。',
        featureMedia: 'p1',
        cardMedia: 'p2',
        sections: [
          { heading: 'ご相談', paragraphs: ['水戸市からお越しのお客様、iPhone 15の修理事例です。', '電池の減りが早くなった、とのご相談をいただきました。'] },
          { heading: '修理内容', paragraphs: ['iPhone 15のバッテリーを交換しました。'] },
          { heading: '修理後', paragraphs: ['交換後は電池の持ちが戻りました。このたびはご相談いただき、ありがとうございました。'] }
        ]
      },
      gbp: { summary: '【水戸市からお越しのお客様｜修理事例｜iPhone 15 バッテリー交換】\n電池の減りが早くなったiPhone 15のバッテリーを交換しました。', media: 'p1' }
    },
    approval: { returns: [] },
    hold: { on: false, by: OWNER, at: iso('2026-11-23T00:30:00Z'), reason: '' }
  };
}

// 公開セット（…-set.json の中身）を作る。photos … { p1: Buffer, p2: Buffer }（JPEG）
export function fakeSet(report, photos, { revision = 3, sign = true, key = HMAC_KEY, approvedAt = '2026-11-23T03:00:00Z' } = {}) {
  const r = JSON.parse(JSON.stringify(report));
  const at = iso(approvedAt);
  r.approval.hp = { state: 'approved', by: OWNER, at, revision, fp: fingerprint(r, 'hp') };
  r.approval.gbp = { state: 'draft', by: OWNER, at, revision };
  r.approval.gbpPhotos = { state: 'draft' };
  const c = { reportId: r.reportId, revision, approval: { hp: r.approval.hp, gbp: r.approval.gbp, gbpPhotos: r.approval.gbpPhotos }, report: r };
  const set = {
    exportVersion: 1, setVersion: 1, exportedAt: at, candidates: [c],
    photos: Object.entries(photos).map(([id, buf]) => ({ reportId: r.reportId, id, name: `${id}.jpg`, mimeType: 'image/jpeg', bytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex'), base64: buf.toString('base64') }))
  };
  if (sign) set.signature = signSet(set, key);
  return set;
}

// ブラウザで架空の写真（JPEG）を作る。暗め・少し青みがかった写真にして、明るさ・色味の補正を確かめる
export async function fakePhotos(browser) {
  const make = (w, h, seed) => browser.evaluate(`(async () => {
    const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h};
    const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, ${w}, ${h}); g.addColorStop(0, '#1c2433'); g.addColorStop(1, '#3a4a66');
    x.fillStyle = g; x.fillRect(0, 0, ${w}, ${h});
    x.fillStyle = '#5a6a88'; x.fillRect(${w} * 0.3, ${h} * 0.2, ${w} * 0.4, ${h} * 0.6);   // 端末のつもり
    x.fillStyle = '#c8d0e0'; for (let i = 0; i < 40; i++) x.fillRect((i * ${seed} * 37) % ${w}, (i * 53) % ${h}, 6, 6);
    // 写真の端（修理箇所のつもり）：中央を切り抜くと消える位置に印を付ける
    x.fillStyle = '#e04040'; x.fillRect(4, 4, 24, 24); x.fillRect(${w} - 28, ${h} - 28, 24, 24);
    const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
    const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  })()`);
  return { p1: Buffer.from(await make(1600, 1200, 3), 'base64'), p2: Buffer.from(await make(1200, 1600, 7), 'base64') };
}
