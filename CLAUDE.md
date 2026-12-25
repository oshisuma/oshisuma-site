# オシエテスマホ+茨城町本店 ホームページ

## 最重要：正式店舗名
「オシエテスマホ+茨城町本店」。プラスは半角（U+002B）、前後にスペースを入れない。短い形は「オシエテスマホ+」。
お客様の口コミ原文・検索用の別名（alternateName）・承認済みの記録は書き換えない。詳しくは [docs/store-name-rules.md](docs/store-name-rules.md)。

## 作業の前に読むルール
| 作業 | ルール |
|---|---|
| 地域ページ・文章・道路案内 | [docs/area-page-rules.md](docs/area-page-rules.md)、[docs/area-pages.md](docs/area-pages.md) |
| よくある質問 | [docs/faq-rules.md](docs/faq-rules.md) |
| 電話・LINEのボタン | [docs/contact-button-rules.md](docs/contact-button-rules.md) |
| 改行（文章を足す・直すとき） | [docs/line-break-rules.md](docs/line-break-rules.md) |
| Googleマップのボタン | [docs/map-button-rules.md](docs/map-button-rules.md) |
| 修理事例 | [docs/case-writing-rules.md](docs/case-writing-rules.md)、[docs/case-automation.md](docs/case-automation.md) |
| お客様向けのすべての文章（敬語・サービス案内） | [docs/area-page-rules.md](docs/area-page-rules.md) の10章 |

## 直したあとに必ず行うこと
1. `node tools/update-all.mjs` を実行し、最後に「すべて問題ありません。」と出ることを確かめる。出ないときは、公開できると報告しない。
2. `area/` と `repair/board/` は自動で作られるページ。直接編集せず、`index.html`・`content/areas/`・`components/`・`tools/` を直す。
3. SEO・構造化データ・表示速度・電話・LINE・地図の導線・戻る操作に影響がないことを確かめる。

## 代表の承認が必要なこと
コミット、push、mainへの統合、本番公開、GitHub Actions・Google API・公開設定の変更、元画像や既存データの削除、GitHubの履歴の変更。
