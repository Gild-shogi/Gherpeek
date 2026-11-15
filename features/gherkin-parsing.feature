Feature: レビュー対象のGherkin解析
  公式パーサーの結果を、表示や差分計算から独立したレビュー用モデルへ変換する。

  Rule: R-PARSE-01 公式の言語指定と構造を保持する
    独自の構文解釈は、Gherkinとして有効な仕様を読み落とす原因になる。
    レビューにはScenarioだけでなく、その前提や具体例も必要になる。

    Example: 日本語の仕様を解析する
      Given "features/expense.feature" の内容が次のとおりである
        """
        # language: ja
        機能: 経費申請
          シナリオ: 高額申請
            前提 申請額が10万円である
            もし 申請する
            ならば 取締役が承認する
        """
      When レビュー用モデルへ変換する
      Then Feature名は "経費申請" になる
      And Scenario名は "高額申請" になる
      And 3つのStepの順序と本文とキーワードを保持する

    Example: シナリオの前提と具体例を保持する
      Given Feature "経費申請" にタグ "@expense" とBackground "ログイン済み" がある
      And Rule "高額申請" に説明とBackground "承認者が在席中" がある
      And そのRuleにタグ "@approval" 付きのScenario Outline "金額別の承認" がある
      And そのOutlineにExamplesとData TableとDoc Stringがある
      When レビュー用モデルへ変換する
      Then FeatureとRuleの階層と説明を保持する
      And タグと適用される2つのBackgroundを保持する
      And Examplesのヘッダーと行と値を保持する
      And Data TableのセルとDoc Stringの本文とメディア種別を保持する

  Rule: R-PARSE-02 構文エラーを正常な空の仕様として扱わない
    書き込み途中の解析失敗を削除として扱うと、存在するScenarioまで削除済みになる。
    呼び出し元が正常な解析結果と失敗を区別できる必要がある。

    Example: Data Tableの列数が一致しない
      Given "features/expense.feature" の内容が次のとおりである
        """
        Feature: Expenses
          Scenario: Submit
            Given a signed-in employee
              | amount |
              | 1 | 2 |
        """
      When レビュー用モデルへ変換する
      Then 解析失敗を返す
      And エラーにはファイルパス "features/expense.feature" と行番号 5 が含まれる
      And 正常な空のFeatureとして返さない
