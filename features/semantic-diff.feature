Feature: Gherkinの構造化差分
  変更前後の仕様を比較し、変更の種類と影響を階層ごとに返す。

  Rule: R-DIFF-01 Scenarioの追加と削除と内容変更を区別する
    レビューする人が、仕様の新設と廃止と修正を区別するために必要になる。
    削除された仕様も変更前の内容を確認できる必要がある。

    Example: Scenarioを追加する
      Given 変更前のFeature "経費申請" にはScenario "通常申請" だけがある
      When Scenario "代理申請" を追加する
      Then "代理申請" の変更種別は "added" になる
      And 変更後の内容を含む
      And "通常申請" は変更なしになる

    Example: Scenarioを削除する
      Given Feature "経費申請" にScenario "代理申請" がある
      When Scenario "代理申請" を削除する
      Then "代理申請" の変更種別は "deleted" になる
      And 変更前の内容を含む

    Example: 承認者を変更する
      Given Scenario "高額申請" のThenは "支店長が承認する" である
      When Thenを "取締役が承認する" に変える
      Then "高額申請" の変更種別は "modified" になる
      And 変更前後のThenを比較できる
      And 差分は所属するFeatureとRuleとScenarioの階層で取得できる

  Rule: R-DIFF-02 Stepの挿入や削除で後続の未変更Stepを変更扱いにしない
    行番号や配列の位置だけの比較では、1つの挿入が無関係な変更を大量に生む。
    順序を考慮した対応付けにより、実際に変わったStepを確認できるようにする。

    Example: 中間にStepを挿入する
      Given ScenarioのStep列は "Given ログイン済み" と "When 申請する" と "Then 受付済み" である
      When "When 申請する" の直前に "And 領収書を添付済み" を挿入する
      Then 追加されるStepは "And 領収書を添付済み" の1つである
      And 元の3つのStepは未変更として対応付く

    Example: Stepの順序を入れ替える
      Given ScenarioのStep列は "Given ログイン済み" と "When 申請する" と "Then 受付済み" である
      When "When 申請する" と "Then 受付済み" の順序を入れ替える
      Then Step列の意味的変更を検出する
      And 変更前後の順序を確認できる

  Rule: R-DIFF-03 Stepの本文以外の仕様変更も意味的変更として検出する
    タグや具体例や引数も仕様の適用範囲や内容を決めるため、本文だけの比較では変更を見落とす。

    Scenario Outline: 仕様の構成要素を変更する
      Given Scenario "金額別の承認" を含む有効なGherkinがある
      When <対象>を "<変更前>" から "<変更後>" に変える
      Then <対象>の意味的変更を検出する

      Examples:
        | 対象                  | 変更前             | 変更後             |
        | Scenario名            | 金額別の承認       | 申請金額別の承認   |
        | Scenarioの説明        | 通常の申請         | 代理を含む申請     |
        | Scenarioのタグ        | @normal            | @urgent            |
        | Stepのキーワード種別  | Given              | When               |
        | Examplesのヘッダー    | amount             | total              |
        | Examplesの値          | 100000             | 200000             |
        | Data Tableのセル      | 支店長             | 取締役             |
        | Doc Stringの本文      | 承認待ち           | 承認済み           |
        | Doc Stringの種別      | text/plain         | text/markdown      |

  Rule: R-DIFF-04 Backgroundの変更は適用対象のScenarioにも影響を伝える
    Scenario本文が同じでも共有する前提が変われば仕様の意味が変わる。
    RuleのBackgroundによる影響は、そのRuleの外には広げない。

    Example: FeatureのBackgroundが変わる
      Given Feature "経費申請" にBackground "一般社員でログイン" がある
      And そのFeatureにはRule内外に合計3つのScenarioがある
      When Backgroundを "管理者でログイン" に変える
      Then FeatureのBackgroundの意味的変更を検出する
      And 本文が未変更の3つのScenarioすべてを "affected" として扱う

    Example: RuleのBackgroundが変わる
      Given Rule "高額申請" にBackgroundとScenario "取締役承認" がある
      And 別のRule "通常申請" にScenario "支店長承認" がある
      When Rule "高額申請" のBackgroundを変更する
      Then "取締役承認" は "affected" になる
      And "支店長承認" は変更なしになる

  Rule: R-DIFF-05 コメントや書式だけの変更を意味的変更と区別する
    コメントや空白の編集を仕様変更と混同すると、確認すべき変更が埋もれる。
    自然言語の言い換えは自動で同義と判定せず、Step本文の変更として扱う。

    Example: コメントとインデントだけを変える
      Given 有効なGherkinにコメント "# 通常の申請" がある
      When コメントを "# 一般社員の申請" に変える
      And Stepのインデントだけを変える
      Then ファイルのテキスト変更を検出する
      And 意味的変更はない

    Example: Stepを別の表現に書き換える
      Given ScenarioのThenは "申請が承認される" である
      When Thenを "申請を承認する" に変える
      Then Step本文の意味的変更を検出する

  Rule: R-DIFF-06 子ScenarioがなくてもFeatureとRuleの変更を保持する
    階層の追加や削除や説明変更は、Scenarioの有無にかかわらず仕様の変更になる。
    Scenarioの差分だけを集める方法では空の構造の変更を見落とす。

    Example: 空のRuleの説明が変わる
      Given Feature "経費申請" にScenarioを持たないRule "承認権限" がある
      And Ruleの説明は "支店長が承認する" である
      When 説明を "取締役が承認する" に変える
      Then Rule "承認権限" の説明の意味的変更を検出する

    Example: 空のFeatureを追加する
      Given "features/travel.feature" は存在しない
      When Scenarioを持たないFeature "出張申請" を追加する
      Then Feature "出張申請" の追加を検出する
