# 軽音班ポータル

軽音班のスケジュールとお知らせをまとめる静的サイト。

## 使い方

- `index.html` — メンバー向けトップページ
- `admin.html` — 管理者向け投稿フォーム
- GitHub Issues — 投稿データの保存場所

### お知らせ
管理者ページでタイトルと本文を入力 → 「GitHubで投稿する」 → GitHubで `Create issue`。
タイトルには自動で `[お知らせ]` が付き、トップページの「お知らせ」に表示される。

### 予定
管理者ページでタイトル・日時・場所・内容を入力 → GitHubで `Create issue`。
タイトルには自動で `[予定]` が付き、トップページのスケジュールに表示される。

## GitHub Pages

`.github/workflows/pages.yml` で `main` へのpush時にGitHub Pagesへデプロイする構成。
リポジトリの **Settings → Pages → Build and deployment → Source** を `GitHub Actions` にして使う。

## 権限について

管理者ページは静的HTMLなので、ページ自体にパスワードを埋め込んでいない。投稿時の認証・権限管理はGitHub側で行う。管理者以外にリポジトリのIssue作成権限を与えない運用を推奨。
