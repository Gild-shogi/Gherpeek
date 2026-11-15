# Gherpeek

AIが変更するGherkin仕様を、人間が作業を中断せずにレビューするためのTUIを開発しています。行単位の差分では把握しにくい、Scenarioの変更や共有するBackgroundの影響を確認できることが目的です。

現在は **Phase 1のCore** を実装しています。変更前後のGherkinから、Feature・Rule・Scenario・Stepの構造化差分を返します。TUI、ファイル監視、レビュー状態の保存、Git連携、tmux・Orcaの分割起動は後続フェーズです。

## 開発環境と実行方法

[Mise](https://mise.jdx.dev/) でNode.js、pnpm、CI検証ツールのバージョンを [mise.toml](mise.toml) に固定しています。CIも同じ設定を読み込みます。pnpmの `packageManager` はMiseの指定と同じ版にそろえます。

```bash
mise install
mise exec -- pnpm install --frozen-lockfile
mise exec -- pnpm check
mise exec -- pnpm demo
```

`pnpm check` は型とGherkin構文を検査し、テストを実行してRule IDの参照も照合します。`pnpm demo` は日本語仕様の承認者変更を比較します。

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

CIはNode.js 24で `pnpm check` を実行します。アクションの依存は [actions.lock](.github/workflows/actions.lock) で固定しています。

## 設計資料

- [プロダクト設計](idea.md)
- [Coreの実装計画](docs/implementation-plan.md)
- [検証計画と保証先](docs/tdd.md)
