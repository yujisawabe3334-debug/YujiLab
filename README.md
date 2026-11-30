# YujiLab

iPhoneのホーム画面に置いて使う、教養と隙間時間の勉強のためのウェブアプリ。

## セクション
- **ニュース**：NHK・Yahoo!トピックス・Google ニュース・BBC・NPR・The Guardian のRSSから毎時収集。
  同じ出来事を報じた媒体の数・各社の「主要ニュース」選定・新しさから重要度（●●●）を付け、カテゴリ別に表示。
  見出しと元記事へのリンクのみを表示（本文は転載しない）。
- **メモ**：知らなかった言葉を入れると、Wikipediaの要約と直近30日の閲覧数を取得し、
  閲覧数から重要度（S/A/B/C）を判定。間隔反復（忘れかけた頃に出題）で復習できる。
  メモはiPhone内に保存（バックアップ書き出し可）。

## 仕組み
- `site/` … サイト本体（PWA）
- `scripts/fetch_news.py` … ニュース収集・重要度付け
- `.github/workflows/news.yml` … 毎時ニュースを集めて GitHub Pages に公開

## 調整したいとき
- ニュースの配信元：`scripts/fetch_news.py` の `FEEDS`
- カテゴリ：同ファイルの `CATEGORIES` と `KEYWORDS`
- メモの重要度の基準：`site/app.js` の `tierOf`
- 新しいセクション：`site/index.html` に `<section class="view" data-tab="...">` とタブボタンを追加

## 勉強タブの教材（鍵付き）
- 教材の元データ（暗号化前）は `private/` に置き、Git には入れない。
- `DECK_PASSWORD=... python scripts/encrypt_deck.py private/xxx.json site/data/study/xxx.enc.json` で暗号化し、
  `site/data/study/index.json` に `{"id": "...", "file": "xxx.enc.json", "label": "鍵付きの教材"}` を追加する。
- iPhoneでは最初に一度パスワードを入れると、以後は端末に保存されて自動で開く。
