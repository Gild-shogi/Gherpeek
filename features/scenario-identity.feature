Feature: 変更前後のScenarioの対応付け
  パーサーが生成するIDに依存せず、変更前後のレビュー対象を対応付ける。

  Rule: R-IDENTITY-01 同じファイルと階層にある一意な同名Scenarioを対応付ける
    保存のたびに生成されるASTのIDは、仕様の同一性を表さない。
    Scenarioの内容変更や並び替えを、削除と追加へ分断せずレビューできるようにする。

    Example: 同名ScenarioのStepが変更される
      Given "features/expense.feature" のFeature "経費申請" のRule "承認" にScenario "高額申請" がある
      And 変更前のThenは "支店長が承認する" である
      When 同じ階層のScenario "高額申請" のThenが "取締役が承認する" に変わる
      Then 変更前後を同じScenarioとして対応付ける
      And 削除と追加には分割しない

    Example: Scenarioの順序だけが変わる
      Given 同じ階層に一意な名前のScenario "通常申請" と "高額申請" がある
      When 2つのScenarioの順序を入れ替える
      Then "通常申請" は変更前の "通常申請" と対応付く
      And "高額申請" は変更前の "高額申請" と対応付く

  Rule: R-IDENTITY-02 名前だけの変更は一意に一致する空でないStep列で対応付ける
    初期実装では、類似度の閾値による推測よりも誤った対応付けの回避を優先する。
    Stepのキーワード種別と本文と引数が順序も含めて一致する候補が双方で1件の場合に限る。

    Example: Stepを変えずにScenario名を変える
      Given 同じファイルと階層にScenario "高額申請" がある
      And そのScenarioには3つのStepがある
      When 名前だけを "10万円以上の申請" に変える
      And 同じStep列を持つ他のScenarioが変更前後の候補にない
      Then 同じScenarioの名称変更として対応付ける

  Rule: R-IDENTITY-03 対応付けを確定できないScenarioは削除と追加に分ける
    誤って別のScenarioと対応付けると、将来のレビュー済み状態を引き継ぐ危険がある。
    曖昧な候補をファイル内の位置だけで選ばない。

    Example: 同じStep列の候補が複数ある
      Given 同じ階層のScenario "申請A" と "申請B" は同じStep列を持つ
      When 両方を削除して同じStep列のScenario "代理申請" を追加する
      Then "申請A" と "申請B" は削除として扱う
      And "代理申請" は追加として扱う

    Example: 名前とStepが同時に変わる
      Given Scenario "高額申請" のThenは "支店長が承認する" である
      When 名前を "特別申請" に変える
      And Thenを "取締役が承認する" に変える
      Then "高額申請" は削除として扱う
      And "特別申請" は追加として扱う

    Example: 同名のScenarioが別ファイルにある
      Given "features/expense.feature" にScenario "通常申請" がある
      When そのScenarioを削除する
      And "features/travel.feature" にScenario "通常申請" を追加する
      Then 元のファイルのScenarioは削除として扱う
      And 別ファイルのScenarioは追加として扱う

    Example: 同じ名前のRuleが複数ある
      Given 同じFeatureにRule "承認" が2つある
      And 一方にScenario "通常申請" と他方にScenario "高額申請" がある
      When 2つのRuleの並びを入れ替える
      Then 階層の対応付けが曖昧なため両方のScenarioを削除と追加として扱う
