Feature: Scenarioのレビュー状態

  Rule: R-REVIEW-01 レビュー確定は親コンテキストを含むScenario単位で保存する
    親の変更もScenarioの意味に影響するため、確定した時点の親コンテキストを保持する。

    Example: Background変更後の確定
      Given Backgroundが変更されたScenarioがaffectedである
      When aでレビューを確定する
      Then 親コンテキストを含むスナップショットが保存されreviewedになる

  Rule: R-REVIEW-02 前回レビューとの意味的な差を再変更として表示する
    確認済みの変更を繰り返し提示せず、前回の確認後に生じた変更を提示する。

    Example: レビュー後の変更と取り消し
      Given 承認者が部長のScenarioをレビュー済みである
      When 承認者を取締役に変更する
      Then changed-againになり部長から取締役への差分が表示される
      When 承認者を部長に戻す
      Then reviewedに戻る

  Rule: R-REVIEW-03 一意なStep列による改名だけをレビューに対応付ける
    曖昧な対応付けによる確認漏れを避けるため、空のStep列や複数候補を改名と推測しない。

    Example: 同じ階層内の改名
      Given 一意なStep列を持つ申請Scenarioをレビュー済みである
      When 名前だけを送信に変更する
      Then changed-againになりScenario名の差分が表示される

  Rule: R-REVIEW-04 削除確認と再追加を区別する
    削除への確認は再追加への確認を意味しない。解除すると起動時の比較基準に戻る。

    Example: 削除確認後の再追加
      Given 削除された申請Scenarioをaで確認済みである
      When 同名のScenarioを再追加する
      Then changed-againとして再浮上する
      When uでレビューを解除する
      Then 保存レコードが削除され起動時の比較基準との差分になる

    Example: 同名Scenarioの個別の削除確認
      Given 同名でStep列がfirstとsecondのScenarioを両方削除している
      When secondの削除だけを確認する
      Then firstはdeletedのままsecondだけがreviewedになる

    Example: 識別できない削除の確定
      Given 同名で同じStep列のScenarioを両方削除している
      When 片方の削除を確定しようとする
      Then 一意に識別できない理由を通知してレビュー状態を変更しない

  Rule: R-REVIEW-05 構文エラーのあるファイルはレビュー確定できない
    最後の正常な内容への確認を現在の壊れた仕様への確認として保存しない。

    Example: STALE表示中の確定
      Given 選択Scenarioのファイルがstaleである
      When aを押す
      Then 理由を通知してレビュー状態を変更しない

  Rule: R-REVIEW-06 未レビューフィルタは未確認変更とエラーファイルを表示する
    変更のないScenarioを除き、未確認の変更とその親だけを残して確認対象を絞る。

    Example: フィルタ中のレビュー確定
      Given 未レビューScenarioが1件だけあり未レビューフィルタ中である
      When aでレビューを確定する
      Then 一覧は空になり選択はnullになる

  Rule: R-REVIEW-07 保存状態は作業領域と比較基準とブランチが一致するときだけ復元する
    異なる比較の確認結果を混同せず、保存の破損時もレビュー作業を継続できるようにする。

    Example: ブランチの切り替えと復帰
      Given ブランチAのHEAD基準でレビューを保存している
      When ブランチBで起動する
      Then ブランチAのレビューを引き継がない
      When 元のブランチAと比較基準に戻る
      Then 保存したレビューを復元する
