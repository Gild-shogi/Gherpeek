# Phase 5の公開準備

## 目的と成果物

`npm install -g @gild-shogi/gherpeek` でインストールしたCLIから、レビューTUIと分割起動を使えるようにします。成果物は、ビルド済みJSの配布物、英語と日本語のREADME、MITライセンス、GitHub Packagesへの公開ワークフローです。

## 配布物

Nodeは `node_modules` 配下の `.ts` の型除去に対応していないため、TypeScriptのまま配るとインストール後の起動に失敗します。`tsconfig.build.json` で `src/` を `dist/` へコンパイルし、`bin` は `dist/src/cli/index.js` を指します。`prepack` でビルドし、`files` で配布物を `dist/src`、`dist/package.json`、READMEに限ります。実行時にtsxは使いません。

`open` が新しいペインで起動するコマンドは、起動中のNode、Nodeのオプション、スクリプトのパスを引き継ぎます。開発時は `bin/gherpeek.ts`（tsx経由）、配布時は `dist/` のJSが使われます。

`pnpm check:package` は配布物をパックして一時ディレクトリへインストールし、不要なファイルが含まれないこと、`--version` と `--help` が動くことを確かめます。CIとリリースで実行します。

## 公開の手順

`.github/workflows/release.yml` は `v*` タグのpushで実行し、タグと `package.json` のバージョンを照合してから、`pnpm check`・`pnpm check:package`・`npm publish` を実行します。公開先は `publishConfig` で指定したGitHub Packagesで、認証はワークフローの `GITHUB_TOKEN`（`packages: write`）です。リポジトリに長期のトークンを置かず、npmjs.comのアカウントも不要です。

GitHub Packagesのnpmレジストリはスコープ付きの名前だけを受け付けるため、パッケージ名をオーナーのスコープ付きの `@gild-shogi/gherpeek` にしました。コマンド名は `gherpeek` のままです。リポジトリが非公開のため、パッケージもリポジトリの権限を引き継ぐ想定で、利用者は `read:packages` のトークンでログインしてからインストールします。

```bash
npm version patch    # package.jsonの更新、コミット、タグの作成
git push --follow-tags
```

## 検証

インストールした配布物から、`--version`・`--help`、tmuxの分割起動とTUIの表示を確認しました。`pnpm check` と `pnpm check:package` はローカルで通過し、ワークフローはactionlint、zizmor、`gh actions-lock --verify-local` を通過しています。実際の公開は実行していません。

## 対象外

Windowsネイティブ、Node 24以外の版の動作保証、変更履歴の自動生成、デモの動画は含めません。
