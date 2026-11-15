# Gherkin Review — 設計書

**Version:** 0.1.0（初期設計）
**Status:** Draft
**Language:** TypeScript
**License:** MIT（予定）

## 1. 概要

### 1.1 プロダクトの目的

Gherkin Reviewは、AIコーディングエージェントによって変更されるGherkin仕様を、人間がリアルタイムに確認・レビューするためのTerminal User Interface（TUI）ツールである。

Claude CodeやCodexなどのAIエージェントによる開発では、実装だけでなく仕様の追加・変更もエージェントが行う。しかし、ターミナルでの対話を中心とした開発環境では、変更された仕様の全体像や差分を継続的に把握しにくい。

本ツールは、Gherkinファイルの変更を監視し、仕様の構造と変更内容を表示することで、人間によるレビューを支援する。

### 1.2 基本方針

- **File First:** `.feature` ファイルを仕様の唯一の正本とする。
- **Agent Agnostic:** 特定のAIエージェントやその内部APIに依存しない。
- **Review First:** 単なる閲覧よりも、変更の発見・確認・レビューを重視する。
- **Non-Invasive:** 開発中のターミナルやAIエージェントの操作を妨げない。
- **Local First:** ローカルで完結し、外部サービスやLLM APIを必要としない。
- **Semantic Awareness:** 行単位のテキスト差分だけでなく、Gherkinの意味構造に基づいて差分を扱う。

### 1.3 対象ユーザー

- Gherkinを仕様書として利用している開発者
- Claude CodeやCodexを利用して仕様駆動開発を行う開発者
- BDDのシナリオレビューを日常的に行う開発者

### 1.4 非目標

初期バージョンでは、以下を実装しない。

- Gherkinファイルの直接編集
- ワークフロー図や状態遷移図の自動生成
- Cucumberのテスト実行・結果収集
- AIによる仕様の妥当性判定
- エージェントへの自動フィードバック
- 複数人によるリアルタイム共同レビュー
- 独自のGherkin方言・構文拡張

## 2. ユーザー体験

### 2.1 基本フロー

1. 開発者がClaude CodeやCodexを使用している。
2. `gherkin-review open` を実行する。
3. 対応するターミナルマルチプレクサを検出し、新しいペインを生成する。
4. 新しいペインでレビューTUIを起動する。
5. AIエージェントが `.feature` ファイルを更新する。
6. TUIに変更されたScenarioが自動表示される。
7. 開発者が差分を確認し、レビュー済みとしてマークする。
8. 再度変更されたScenarioは未レビュー状態に戻る。

基本的には、開発者が操作していない間もTUIを常駐させる。

### 2.2 CLIインターフェース

以下は実装予定のCLI仕様である。

```bash
# 自動検出して分割ビューを開く
gherkin-review open

# 監視ディレクトリを指定
gherkin-review open ./features

# tmuxを明示
gherkin-review open --terminal tmux

# Orcaを明示
gherkin-review open --terminal orca

# 分割せずに現在のターミナルで起動
gherkin-review tui

# Gitとの比較
gherkin-review tui --base HEAD
```

`open` は表示環境の制御、`tui` はレビュー画面の起動のみを担当する。

### 2.3 TUIの基本レイアウト

```text
┌─ Gherkin Review ─────────────────────┐
│ ● WATCHING             4 unreviewed │
├──────────────────────────────────────┤
│ Features                             │
│                                      │
│ ▼ 経費申請                           │
│   ● 高額申請            MODIFIED     │
│   + 代理承認            ADDED        │
│   ✓ 通常申請            REVIEWED     │
│   ● 差戻し              MODIFIED     │
│                                      │
├─ 高額申請 ───────────────────────────┤
│                                      │
│ Given 申請額が10万円以上              │
│ When  申請を提出する                  │
│                                      │
│ - Then 支店長が承認する               │
│ + Then 取締役が承認する               │
│                                      │
├──────────────────────────────────────┤
│ j/k Move  Enter Expand  a Review     │
│ d Diff    f Filter     q Quit       │
└──────────────────────────────────────┘
```

### 2.4 レイアウト要件

ターミナル分割によって画面幅が狭くなることを前提とし、レスポンシブに表示する。

| 横幅 | 表示 |
|---|---|
| 80列以上 | Scenario一覧と詳細を表示 |
| 50〜79列 | コンパクトな一覧・詳細を表示 |
| 50列未満 | 一覧を優先し、詳細は選択時に切替 |

横幅によって情報が失われることは許容するが、レビュー状態と変更内容へのアクセスは維持する。

### 2.5 キーボード操作

| Key | Action |
|---|---|
| `j / k` | 項目移動 |
| `Enter` | Scenario詳細表示 |
| `d` | 差分表示切替 |
| `a` | レビュー済みにする |
| `u` | レビュー済みを解除 |
| `f` | 未レビューのみ表示 |
| `r` | 再読み込み |
| `?` | ヘルプ |
| `q` | 終了 |

操作はキーボードのみで完結させる。

## 3. 機能要件

### FR-01: Gherkinファイルの監視

指定ディレクトリ以下の `.feature` ファイルを監視する。

- ファイルの追加・変更・削除を検出する。
- ネストしたディレクトリに対応する。
- 短時間の連続変更をまとめて処理する。
- 一時的な読み込みエラーや不完全な書き込みに耐える。
- 対象外ディレクトリを除外できる。

ファイルイベントは直接画面に反映せず、再読み込み・解析完了後に反映する。

### FR-02: Gherkin構造の解析

公式Gherkin Parserを使用してASTを生成する。

対応する構造は以下とする。

- Feature
- Rule
- Background
- Scenario
- Scenario Outline / Scenario Template
- Examples
- Given / When / Then / And / But
- Tags
- Data Table / Doc String
- Description / Comments

日本語Gherkinを含む公式対応言語をサポートする。

構文解析には `@cucumber/gherkin` を使用し、Gherkinの構文自体は独自実装しない。

### FR-03: Semantic Diff

Gherkin ASTを比較し、次の変更を検出する。

| 対象 | 検出する変更 |
|---|---|
| Feature / Rule | 追加・削除・名称・説明変更 |
| Scenario | 追加・削除・名称変更 |
| Step | 追加・削除・内容変更・順序変更 |
| Tags | 追加・削除 |
| Examples | ヘッダー・行・値の変更 |
| Data Table / Doc String | 内容変更 |
| Background | 追加・削除・内容変更 |

変更をFeature → Rule → Scenario → Stepの階層に集約する。

**Backgroundに変更があった場合、その適用対象となるScenarioにも影響があることを表示する。**

また、表示上は次の区別を設ける。

- Semantic Change：仕様の構造・内容に関する変更
- Textual Change：コメントや書式などのテキスト変更
- Affected：直接変更されていないが、親要素などの変更によって影響を受けるScenario

意味的に等価かどうかを完全に判定するものではない。自然言語で記述されたStepの内容は、基本的に文字列として比較する。

### FR-04: Scenarioの同一性判定

Semantic Diffには、変更前後のScenarioが同一であるかを判定する仕組みが必要となる。

Gherkin Parserが生成するASTのIDは、解析をまたいだ永続的な識別子として使用しない。

初期バージョンでは、以下の情報からScenarioを対応付ける。

1. ファイルパスとFeature / Ruleの階層
2. Scenario名
3. Step列の類似性
4. ファイル内の順序

名称が変更された場合は、Step列の類似性から同一Scenarioの可能性を評価する。

同一性を確定できない場合は、無理に対応付けず、削除と追加として扱う。

誤った対応付けによって変更が見落とされることを避ける。

### FR-05: レビュー状態管理

Scenarioごとに以下の状態を管理する。

| 状態 | 意味 |
|---|---|
| Unreviewed | 未確認の変更が存在する |
| Reviewed | 現在の内容が確認済み |
| Changed Again | 確認後に再変更された |
| Deleted | 削除され、未確認の状態 |
| Invalid | 構文エラー等で正しく評価できない |

削除されたScenarioについても、削除を確認するまではレビュー対象として保持する。

**レビュー済みは「現在の仕様を人間が確認した」という意味であり、ファイル操作やGit上の承認とは独立した概念とする。**

### FR-06: レビュースナップショット

重要な設計要件として、Git HEADとの比較とは別に、レビュー確認時点のスナップショットを保持する。

例：

```text
Git HEAD
  │
  ├─ AI: Scenario Aを変更
  │
  ├─ Human: Scenario Aをレビュー
  │           │
  │           └─ Snapshot A1
  │
  ├─ AI: Scenario Bを追加
  │
  └─ AI: Scenario Aを再変更
              │
              └─ Snapshot A1との差分を表示
```

比較基準は、各Scenarioについて次の優先順位とする。

1. 前回のレビュー済みスナップショット
2. 明示的に指定されたGitリビジョン
3. デフォルトのGit HEAD
4. 初期状態の空スナップショット（Git未管理の場合）

Scenarioをレビュー済みにすると、その時点の内容を保存する。

以後は保存済みスナップショットと現在の内容を比較する。

現在の内容がレビュー済みの内容と一致する場合、変更なしとして表示する。

未確認の変更が残っていても、他のScenarioのレビュー状態には影響しない。

### FR-07: 構文エラーへの対応

AIエージェントがファイルを書き換えている途中では、Gherkinが一時的に不正な状態になる可能性がある。

構文解析に失敗した場合は、

- 最後に成功した解析結果を保持する。
- 画面に構文エラーの状態を表示する。
- エラーのファイルと行番号を表示する。
- 無効なファイルのレビュー確定を禁止する。
- 修正後は自動的に通常状態へ戻す。

最後に成功した結果は、必ず古い情報であることが分かるよう表示する。

### FR-08: 自動表示更新

ファイル変更後、ユーザー操作なしでTUIを再描画する。

ただし、レビュー中の選択位置やスクロール位置は可能な限り維持する。

現在表示しているScenarioが削除された場合も、削除済みのレビュー項目として扱う。

変更発生のたびに選択中のScenarioを強制的に移動させない。

## 4. システムアーキテクチャ

### 4.1 全体構成

```text
┌─────────────────────────────────┐
│           CLI Entry             │
│   gherkin-review open / tui     │
└────────────────┬────────────────┘
                 │
       ┌─────────▼─────────┐
       │ Terminal Adapter  │
       │  tmux / Orca /    │
       │     Standalone    │
       └─────────┬─────────┘
                 │
       ┌─────────▼─────────┐
       │     Review TUI    │
       │      React       │
       └─────────┬─────────┘
                 │
       ┌─────────▼─────────┐
       │ Review Controller │
       └──────┬──────┬─────┘
              │      │
      ┌───────▼──┐ ┌─▼────────────┐
      │ Watcher  │ │ Review Store │
      └───────┬──┘ └──────────────┘
              │
      ┌───────▼──────────┐
      │ Gherkin Parser   │
      └───────┬──────────┘
              │
      ┌───────▼──────────┐
      │ Semantic Diff    │
      └──────────────────┘
```

### 4.2 モジュール構成

初期段階では1リポジトリ・1パッケージとし、内部の責務のみを分離する。

```text
src/
├── cli/
│   ├── index.ts
│   └── commands/
│       ├── open.ts
│       └── tui.ts
│
├── terminal/
│   ├── adapter.ts
│   ├── detect.ts
│   ├── tmux.ts
│   ├── orca.ts
│   └── standalone.ts
│
├── core/
│   ├── parser/
│   ├── model/
│   ├── diff/
│   ├── review/
│   └── watcher/
│
├── tui/
│   ├── app.tsx
│   ├── components/
│   ├── screens/
│   └── hooks/
│
└── infrastructure/
    ├── git/
    └── storage/
```

将来的にcoreを独立したパッケージとして公開できる構造を維持する。ただし、最初からmonorepoや複数パッケージには分けない。

### 4.3 技術スタック

| 役割 | 技術 |
|---|---|
| 実行環境 | Node.js（Active LTS） |
| 言語 | TypeScript |
| CLI | Node.js標準API中心 |
| TUI | Ink + React |
| Gherkin解析 | @cucumber/gherkin |
| AST型 | @cucumber/messages |
| ファイル監視 | chokidar |
| 差分検出 | 独自ドメイン実装 |
| テスト | Vitest |
| 配布 | npm |

`Ink` はMVPの候補であり、分割ペインでの入力・描画性能を検証してから確定する。

## 5. データ設計

### 5.1 内部モデル

外部のGherkin ASTを直接UIへ渡さず、レビュー用の正規化モデルに変換する。

```ts
type ScenarioSnapshot = {
  identity: string;
  filePath: string;
  feature: string;
  rule?: string;
  name: string;
  tags: string[];
  steps: StepSnapshot[];
  examples: ExampleSnapshot[];
  semanticHash: string;
};

type StepSnapshot = {
  keyword: string;
  text: string;
  argument?: StepArgument;
};

type ReviewRecord = {
  identity: string;
  reviewedSnapshot: ScenarioSnapshot;
  reviewedAt: string;
};

type ScenarioChange = {
  identity: string;
  kind: "added" | "modified" | "deleted";
  before?: ScenarioSnapshot;
  after?: ScenarioSnapshot;
  changes: SemanticChange[];
};
```

型は概念的なものであり、具体的なASTフィールドは実装時に整理する。

### 5.2 差分計算

基本アルゴリズムは次のとおり。

1. 変更前後のGherkin ASTを正規化する。
2. Feature / Rule / Scenarioを対応付ける。
3. Scenarioの各構成要素を比較する。
4. Step列について順序を考慮したDiffを計算する。
5. 変更を階層化してレビュー項目に変換する。

Stepの挿入・削除・並び替えが発生しても、以降のStepがすべて変更扱いにならないようにする。

初期段階ではLCSなどの既存の差分アルゴリズムを利用する。独自アルゴリズムの研究開発は目的としない。

### 5.3 レビュー状態の保存

Git管理プロジェクトでは、worktreeごとのGit管理領域に状態を保存する。

保存先は `git rev-parse --git-path` などを用いて解決し、通常の作業ファイルに混入させない。

Git未管理の場合はXDG State Directory等のユーザーローカル領域を使用する。

保存するもの：

- プロジェクト・worktreeの識別情報
- スナップショット
- Scenarioの対応付け情報
- レビュー済み情報
- スキーマバージョン

書き込みは一時ファイルと置換処理を利用し、不完全なJSONによって状態全体が破損しないようにする。

リポジトリのブランチや比較基準が変更された場合は、古いレビュー情報を無条件に引き継がない。対応関係が曖昧な項目は未レビューとして扱う。

## 6. Terminal Integration

### 6.1 抽象化

ターミナルの違いをAdapterとして分離する。

```ts
interface TerminalAdapter {
  isAvailable(): Promise<boolean>;
  openPane(options: {
    command: string;
    cwd: string;
  }): Promise<void>;
}
```

MVPでは、Orca、tmux、単独起動をサポートする。

### 6.2 tmux

tmuxでは `split-window` を利用する。

横並びの新規ペインを生成し、レビューTUIを実行する。

アクティブペインの変更を防ぐため、`-d` オプションを利用する。

tmux内から起動した場合は、現在のセッション・ペインを対象とする。

### 6.3 Orca

Orca CLIの `orca terminal split` を使用する。

- アクティブなターミナルを対象とする。
- 横並びに分割する。
- 新しいペインでレビューTUIを実行する。
- 起動元の作業環境・ディレクトリを維持する。
- 起動中のAIエージェントを終了・再起動しない。

対象ターミナルを特定できない場合は、別のターミナルを誤って分割しないようにする。

### 6.4 自動検出

自動検出は次の優先順位とする。

1. `--terminal` による明示的な指定
2. tmux環境変数とセッション情報による確認
3. Orca CLIと現在の実行環境の確認
4. 単独起動

Orca内でtmuxが起動している場合、デフォルトではtmuxを優先する。

Orcaを明示した場合はOrca側の分割を利用する。

### 6.5 エラー・安全性

- 分割に失敗しても、実行中のエージェントには影響を与えない。
- 不正なターミナルIDへの操作を防止する。
- コマンド引数・ファイルパスを安全にエスケープする。
- 新規ペイン生成後のフォーカス移動を最小化する。
- エラー内容をCLI上で確認できるようにする。
- Orcaとtmux以外の環境では通常のTUIとして利用できる。

## 7. 非機能要件

### 7.1 パフォーマンス

MVPの性能目標：

- 通常規模のプロジェクト（100 Feature程度）で、起動から初期表示まで1秒以内を目指す。
- ファイル保存後、通常300ms程度以内に差分が反映されることを目指す。
- 変更されたファイルだけを再解析する。
- UI更新による過度なCPU使用を避ける。
- 大量の変更イベントはまとめて処理する。

数値は初期目標であり、実測によって調整する。

### 7.2 互換性

- Linux / macOS
- Windows上のWSL2
- 標準的なANSI互換ターミナル
- 日本語GherkinとUTF-8

ネイティブWindows環境はMVPでの必須対象から除外する。

### 7.3 セキュリティ

- プロジェクトのファイルを変更しない。
- 外部ネットワーク通信を行わない。
- `.feature` に含まれる情報を外部へ送信しない。
- レビューデータはローカルに保存する。
- 任意のリポジトリ内スクリプトを自動実行しない。
- シンボリックリンクを介した監視対象外へのアクセスを制限する。

## 8. テスト設計

### 8.1 単体テスト

重点的に検証するもの：

- Gherkin ASTの正規化
- Scenario同一性判定
- Step列の差分
- Tags / Examples / Background変更
- ハッシュ生成
- レビュー状態の遷移
- スナップショットの保存・復元

特にSemantic Diffでは、異なる書き方や構造によって変更の見落としが発生しないことを重視する。

### 8.2 統合テスト

- `.feature` 変更からTUI状態更新まで
- ファイル追加・削除
- 大量の連続保存
- 不正なGherkinからの復旧
- レビュー後の再編集
- プロセス再起動後のレビュー状態復元
- Orca/tmuxの分割起動と終了

### 8.3 受け入れシナリオ

```gherkin
# language: ja

機能: Gherkin仕様のレビュー

  シナリオ: AIによる仕様変更を検出する
    前提 レビューTUIが起動している
    かつ Gherkinファイルが監視されている
    もし ScenarioのThenが変更された
    ならば 対象Scenarioが未レビューとして表示される
    かつ 変更前後のStepが比較できる

  シナリオ: レビュー済みの仕様が再変更される
    前提 Scenarioがレビュー済みである
    もし AIが同じScenarioを変更した
    ならば Scenarioは未レビューに戻る
    かつ 前回レビュー済みの内容との差分を表示する

  シナリオ: 変更途中で構文が不正になる
    前提 Gherkinファイルが正常に解析されている
    もし 不正なGherkinが保存された
    ならば 構文エラーを表示する
    かつ 最後の正常な表示内容を保持する
    かつ そのファイルのレビュー確定を禁止する

  シナリオ: レビュー画面を開く
    前提 tmuxでAIエージェントを使用している
    もし gherkin-review openを実行する
    ならば 新しいペインにレビューTUIが表示される
    かつ AIエージェントは中断されない
```

## 9. 開発フェーズ

### Phase 1 — Core

- Gherkinの解析
- レビュー用ASTへの正規化
- Semantic Diff
- Scenario同一性判定
- ユニットテスト

**完了条件：** 変更前後のGherkinを入力し、Scenario単位の構造化差分を返せる。

### Phase 2 — TUI

- Scenario一覧
- 詳細表示
- Semantic Diff表示
- ファイル監視
- キーボード操作
- 構文エラー表示

**完了条件：** 単独のターミナルで、AIによる仕様変更をリアルタイムに確認できる。

### Phase 3 — Review

- レビュー済み管理
- Snapshot保存・復元
- 再変更検知
- 未レビュー表示フィルタ
- 削除シナリオの確認

**完了条件：** 既にレビューした部分と、新たにレビューすべき部分を区別できる。

### Phase 4 — Terminal Integration

- tmux分割起動
- Orca分割起動
- ターミナル自動検出
- エラー時のフォールバック
- WSL2での動作確認

**完了条件：** AIコーディング中に1コマンドでレビュー画面を開ける。

### Phase 5 — Public Release

- README
- 使用例・デモ
- CI
- npm公開
- OSSライセンス整備

## 10. 将来的な拡張

以下はMVP外とする。

### 10.1 Inline Review Comment

ScenarioまたはStep単位でコメントを残す。

レビューコメントはGherkinファイルに書き込まず、独立した構造化データとして保存する。

### 10.2 Agent Feedback

レビューコメントをClaude CodeやCodexから取得できるようにする。

特定のエージェントAPIに依存しないよう、JSON出力やファイルベースの連携から始める。

### 10.3 Web Viewer

TUIのコアロジックを再利用してWeb版を提供する。

Web版は仕様全体の俯瞰や複雑な差分表示を中心にする。

### 10.4 Specification Quality Analysis

重複するScenario、矛盾の可能性があるStep、未定義の振る舞いなどを検査する。

ただし、自然言語の意味理解に依存する機能は、通常のSemantic Diffとは別のモジュールとする。

## 11. 設計上の主要判断

| 論点 | 採用する方針 |
|---|---|
| ビジュアライザの形式 | TUIを優先 |
| Gherkinの編集 | 行わない |
| ファイル監視 | エージェント非依存 |
| 変更検知 | ASTベースのSemantic Diff |
| 比較基準 | Gitとレビュー済みSnapshotを併用 |
| レビュー単位 | Scenario中心、Step差分を表示 |
| ターミナル | Orca / tmux |
| AI連携 | 初期段階では不要 |
| データ保存 | ローカル |
| ソフトウェア構成 | 単一パッケージ・モジュール分離 |

## 12. 成功基準

このツールの成功は、Gherkinを視覚的に美しく表示できることではない。

次の状態を実現できることを重視する。

**AIエージェントに開発を任せながら、人間が現在の仕様とその変更内容を、作業を中断せずに確認できる。**

そのために必要な最小限の情報を表示し、レビュー済みの内容を繰り返し確認する負担を減らす。

初期バージョンでは、特に「仕様の変更を見落とさないこと」「レビュー済み状態が正確であること」「導入にほぼ設定が不要であること」を最優先にする。
