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

    Example: 他のScenarioの復帰
      Given 基準のAとBが同じStep列を持ちCだけを追加として明示確認している
      When Bを再追加する
      Then 内容不変のCはreviewedを保ち二重表示されない

  Rule: R-REVIEW-03 一意なStep列による改名だけをレビューに対応付ける
    曖昧な対応付けによる確認漏れを避けるため、空のStep列や複数候補を改名と推測しない。比較基準で別Scenarioとの対応が確定した項目を、保存レコードの改名先にしない。

    Example: 同じ階層内の改名
      Given 一意なStep列を持つ申請Scenarioをレビュー済みである
      When 名前だけを送信に変更する
      Then changed-againになりScenario名の差分が表示される

    Example: 同名Scenarioの改名確定後のStep変更
      Given 同名でStep列がfirstとsecondのScenarioがある
      And firstをRenamedに改名してレビューを確定している
      When RenamedのStepをeditedに変えて再確定してからedited againに変える
      And secondのScenarioを削除する
      Then Renamedはchanged-againでsecondの削除だけがdeletedになる

    Example: 別ScenarioのStep列が同じ場合の削除
      Given 同じStep列のScenario AとBのうちAだけをレビュー済みである
      When Aだけを削除する
      Then BはunchangedのままAの削除を未確認として表示する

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

    Example: 同名Scenarioの片方の削除確認
      Given 同名でStep列がfirstとsecondのうちsecondだけを削除している
      When secondの削除を確認する
      Then firstはunchangedのままsecondの削除だけがreviewedになる

    Example: 同名の削除確認と現在の確認の共存
      Given 基準はA(x)とA(y)で現在はA(x)とB(x)である
      When 削除扱いのA(x)を確認して追加扱いのA(x)も確認する
      Then 現在のA(x)と削除確認の両方がreviewedになる
      And A(y)の削除とB(x)の追加は未確認として残る

    Example: 同名の削除確認後の個別の再追加
      Given 同名でStep列がfirstとsecondの削除を両方確認している
      When firstだけを再追加する
      Then firstはchanged-againになりsecondの削除はreviewedを保つ

    Example: 識別できない削除の確定
      Given 同名で同じStep列のScenarioを両方削除している
      When 片方の削除を確定しようとする
      Then 一意に識別できない理由を通知してレビュー状態を変更しない

    Example: 空ファイルのレビュー解除
      Given 比較基準にないScenarioをレビュー確定後にファイルを0バイトにしている
      When 最後のレビューを解除する
      Then 実在する空ファイルを通常一覧に残す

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

    Example: 同名Rule追加後の保存済みScenarioの削除
      Given Rule SameのScenario Savedをレビュー済みである
      When Savedを削除して同名のRule Sameを2つ配置する
      Then Savedの削除を独立した親階層で一覧に表示する

    Example: 同名Rule整理後のレビュー確定
      Given 比較基準の同名Ruleを作業側で1つに整理している
      When 残ったScenarioをレビュー確定する
      Then 現在のRuleの配下に表示し削除扱いの親を追加しない

  Rule: R-REVIEW-07 保存状態は作業領域と比較基準とブランチが一致するときだけ復元する
    異なる比較の確認結果を混同せず、保存の破損時もレビュー作業を継続できるようにする。

    Example: ブランチの切り替えと復帰
      Given ブランチAのHEAD基準でレビューを保存している
      When ブランチBで起動する
      Then ブランチAのレビューを引き継がない
      When 元のブランチAと比較基準に戻る
      Then 保存したレビューを復元する

    Example: 異なる比較基準の同時保存
      Given 同じ作業領域で基準Aのレビュー状態を保存中である
      When 別のTUIで基準Bのレビュー状態を保存する
      Then 保存競合を通知して既存のレビュー状態を上書きしない
      When 基準Aの保存完了後に基準Bを再保存する
      Then 基準Aと基準Bのレビュー状態を両方復元できる

    Example: 同じスコープの古い状態からの保存
      Given 同じ作業領域と比較基準を2つのTUIで読み込んでいる
      And 一方のTUIでScenario Aのレビューを保存している
      When もう一方のTUIでScenario Bのレビューを保存する
      Then 保存競合を通知してAのレビューを保持する
      And 再起動して最新状態を読み込むまで保存で上書きしない

    Example: 旧形式の改名元の移行
      Given 名前だけの改名元を持つ旧形式のレビュー状態が保存されている
      When 比較基準の同名候補をStep列で一意に特定できる
      Then Step列を含む改名元へ移行してレビュー状態を復元する
      But 一意に特定できない場合は警告して削除項目を未確認として残す
      And 次の保存で対象スコープだけを新形式にする
