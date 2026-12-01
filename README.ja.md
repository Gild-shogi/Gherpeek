# Gherpeek

[English](README.md) | 日本語

AIが変更するGherkin仕様を、人間が作業を中断せずにレビューするためのTUIを開発しています。行単位の差分では把握しにくい、Scenarioの変更や共有するBackgroundの影響を確認できることが目的です。

指定ディレクトリのGherkinを監視し、Scenarioの前回レビュー済みスナップショット、またはGitとの構造化差分を自動表示します。レビュー後の再変更・削除を追跡し、未確認の変更に表示を絞れます。構文エラー中は最後の正常な表示を保持し、レビュー確定を禁止します。`gherpeek open` でtmux・Orcaの隣のペインにTUIを開けます。

![承認者の変更をScenario単位の差分で表示するTUI](docs/images/demo.svg)

## インストール

Node.js 24が必要です。GitHub Packagesで配布しており、インストールにも `read:packages` スコープを持つPersonal access token（classic）が必要です。

```bash
echo "@gild-shogi:registry=https://npm.pkg.github.com" >> ~/.npmrc
npm login --scope=@gild-shogi --auth-type=legacy --registry=https://npm.pkg.github.com   # パスワードにトークンを入力
npm install -g @gild-shogi/gherpeek
gherpeek open ./features      # tmux・Orcaの隣のペインに開く
gherpeek tui ./features       # 現在のターミナルで開く
```

インストールせずに `npx @gild-shogi/gherpeek open ./features` でも実行できます。分割起動にはtmux、またはOrcaのターミナルが必要です。どちらもない場合は現在のターミナルで起動します。

## 開発環境と実行方法

[Mise](https://mise.jdx.dev/) でNode.js、pnpm、テスト用Python、CI検証ツールのバージョンを [mise.toml](mise.toml) に固定しています。CIも同じ設定を読み込みます。pnpmの `packageManager` はMiseの指定と同じ版にそろえます。

```bash
mise install
mise exec -- pnpm install --frozen-lockfile
mise exec -- pnpm check
mise exec -- pnpm start tui ./features
```

`pnpm check` は型とReactルールとGherkin構文を検査し、実PTYを含むテストを実行してRule IDの参照も照合します。起動時のGit HEADを比較基準とし、`r` で再読み込みしても基準は変えません。Git未管理・初回コミット前の場合は空の仕様と比較します。

`pnpm lint` はOxlintで `src/tui/**/*.tsx` のReact Hooks・React Compilerルールを検査します。設定は [oxlint.config.ts](oxlint.config.ts) にあり、ESLintのReact Hooks推奨ルールに対応する重大度を維持しています。CompilerルールはOxlintでは実験的です。`config`・`gating` はOxlintがコンパイラー設定・ゲーティング設定を公開しないため対象外です（[公式の対応表](https://oxc.rs/blog/2026-08-18-react-compiler-support)）。

```bash
mise exec -- pnpm start tui . --base HEAD~1 --exclude vendor
mise exec -- node bin/gherpeek.ts tui --help
```

AIエージェントの横でレビューする場合は `open` を使います。tmux、Orcaの順に自動検出し、起動元のペインのフォーカスを移さずに横へ分割します。どちらも検出できない場合や分割に失敗した場合は、理由を表示して現在のターミナルで起動します。`--terminal tmux|orca` で明示した場合は、分割できなければ終了コード1で終了します。

```bash
mise exec -- node bin/gherpeek.ts open ./features
mise exec -- node bin/gherpeek.ts open ./features --terminal orca
```

パス省略時は現在のディレクトリを監視します。`.git` と `node_modules` は標準で除外し、監視対象内のシンボリックリンクは追跡しません。対話端末から起動してください。

| キー | 操作 |
|---|---|
| `j/k`・`↑/↓` | 一覧を移動 |
| `Enter`・`Esc` | 詳細を開く・一覧へ戻る |
| `d` | 差分と現在の内容を切り替える |
| `PageUp/PageDown` | 詳細をスクロール |
| `a` | 選択Scenarioをレビュー確定・削除確認 |
| `u` | 選択Scenarioのレビュー解除 |
| `f` | 全表示と未レビュー表示を切り替える |
| `r` | 作業ファイルを再読み込み |
| `?` | 操作方法 |
| `q`・`Ctrl+C` | 終了 |

80列以上は一覧と詳細を左右、50〜79列は上下に表示します。50列未満は一覧と詳細を切り替えます。ヘッダーに未レビュー件数と `[ALL]` / `[UNREVIEWED]` を表示します。Scenario以外を選択して `a/u` を押すと選択の案内を表示します。

## レビュー状態と保存

`a` はScenario本体とFeature・Ruleのメタデータ、適用されるBackgroundを保存します。`✓` はレビュー済み、`●` はレビュー後の再変更です。再変更の差分は前回レビュー時点との比較になり、意味的に同じ内容に戻すとレビュー済みに戻ります。一意なStep列を保った同じファイル・階層内の改名も追跡します。

`-` の削除Scenarioに `a` を押すと削除確認済みになります。同名Scenarioが再追加されると再変更として表示します。`u` は保存レコードを削除し、起動時の `--base` / HEAD / 空との比較に戻します。変更のないScenarioも通常表示で確定できます。

`f` の未レビュー表示は、未確認の変更（unreviewed / changed-again / deleted）、構文エラーのファイルとその親階層だけを残します。未変更・レビュー済み・削除確認済みは除外します。一覧から選択項目が消えると近い項目へ選択を移します。`STALE` / `INVALID` のファイルはレビュー確定できません。

Git管理下では `git rev-parse --git-path gherpeek/review-state.json` のworktree固有領域に保存し、作業ツリーの仕様は変更しません。非Gitでは `${XDG_STATE_HOME:-~/.local/state}/gherpeek/<workspaceRootのSHA-256>.json` に保存します。保存は同じディレクトリ内の一時ファイルからrenameして置換します。

`schemaVersion: 2` の保存ファイル内で、実パスのworkspaceRoot・解決済み比較コミットOID（またはempty）・ブランチ識別情報ごとに状態を分けます。基準やブランチを変更すると別の状態を使用し、元に戻すと復元します。detached HEADはコミットOID、初回コミット前はunbornとブランチ名で区別します。破損JSON・未知のschemaVersion・不正な保存構造は警告し、空のレビュー状態で継続します。保存失敗も通知し、次のレビュー操作で保存を再試行します。

`mise exec -- pnpm demo` ではCoreだけの比較例も確認できます。

```text
変更種別: semantic
高額申請: modified
- ならば 支店長が承認する
+ ならば 取締役が承認する
```

実行例のコードは [examples/compare.ts](examples/compare.ts) にあります。

Miseをシェルで有効化している場合は、`pnpm check` などを直接実行できます。CI定義は固定したツールで次のように検証します。

```bash
mise exec -- actionlint .github/workflows/ci.yml
mise exec -- zizmor --offline .github/workflows/ci.yml
gh actions-lock --verify-local
```

## Coreの入口

[src/index.ts](src/index.ts) から次の関数と結果の型を公開しています。現段階ではリポジトリ内で直接利用する開発用の入口です。

| 関数 | 入力と結果 |
|---|---|
| `parseGherkin(filePath, source)` | ソース文字列を公式パーサーで解析し、成功時はレビュー用モデル、失敗時は位置付きのエラーを返します |
| `diffDocuments(before, after)` | 正常に解析した2つのモデルから、階層差分と意味的変更・テキスト変更の分類を返します |
| `matchScenarios(before, after)` | 変更前後のScenarioの対応付け、追加、削除を返します |
| `diffSteps(before, after)` | Step列から順序を考慮した追加・削除・未変更の列を返します |

解析結果は `ok` で判別します。解析失敗を空の仕様に置き換えて差分計算に渡さないでください。`filePath` は同一性判定と診断のための名前です。これらの関数はファイルを読み書きせず、ネットワークにも接続しません。

Scenario名が同じ場合は、同じファイル・Feature・Ruleの階層で一意な候補を対応付けます。改名は空でないStep列の完全一致により、双方で一意な候補だけ追跡します。名称とStepの同時変更、所属の移動、曖昧な候補は削除と追加に分けます。

Stepの挿入や入れ替えにはLCSを使います。移動したStepは削除と追加で表現し、結果の `before` と `after` から元の順序を確認できます。

## 振る舞いの仕様と検証

振る舞いの正本は [features/](features/) のRuleと具体例です。テスト名からRule IDを参照します。Gherkinは仕様文書として管理し、Cucumberのステップ定義は作りません。

```bash
pnpm test:watch
pnpm specs
```

`pnpm specs` は不正なGherkin、Rule IDの欠落・重複、存在しないRuleへのテスト参照をエラーにします。未参照Ruleは一覧と件数を表示し、一律の失敗条件にはしません。参照チェックはテストソース内のIDを静的に照合するもので、具体例の網羅性を保証するものではありません。

CIはNode.js 24で `pnpm check` と、配布物をインストールして起動する `pnpm check:package` を実行します。アクションの依存は [actions.lock](.github/workflows/actions.lock) で固定しています。

## 設計資料

- [プロダクト設計](idea.md)
- [Coreの実装計画](docs/implementation-plan.md)
- [検証計画と保証先](docs/tdd.md)
- [単独TUIとファイル監視](docs/phase2-plan.md)

- [レビュー状態・スナップショット保存](docs/phase3-plan.md)
- [tmux・Orcaの分割起動](docs/phase4-plan.md)
- [公開準備とGitHub Packagesへのリリース](docs/phase5-plan.md)
