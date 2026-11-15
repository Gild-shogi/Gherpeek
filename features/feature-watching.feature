Feature: レビュー対象ファイルの監視と復旧
  保存が途中の状態でも、最後に読めた仕様と現在の問題を区別して表示する。

  Rule: R-WATCH-01 対象内のfeatureファイルの追加と更新と削除を反映する
    ネストした仕様も監視し、対象外のファイルを読み込まないようにする。
    .gitとnode_modulesは標準で除外し、exclude指定で除外ディレクトリを追加する。

    Example: ネストしたファイルを追加する
      Given "./features" を監視している
      When "./features/approval/expense.feature" にScenario "高額申請" を保存する
      Then 操作なしでScenario "高額申請" を一覧へ追加する

    Example: 比較基準にあるScenarioを削除する
      Given 比較基準と作業ファイルにScenario "代理申請" がある
      When 作業ファイルからScenario "代理申請" を削除する
      Then 変更前の内容を持つ削除済みの項目として表示する

    Example: 指定したディレクトリを除外する
      Given "gherpeek tui . --exclude vendor" で起動した
      When "vendor/sample.feature" と "features/expense.feature" を保存する
      Then "features/expense.feature" だけをレビュー対象として反映する

  Rule: R-WATCH-02 連続保存をまとめて読み込み最新の結果だけを反映する
    書き込み途中のイベントごとに画面を更新すると、表示が不安定になる。
    古い読み込みが後から完了しても、最新の結果を上書きしない。

    Example: 同じファイルを連続保存する
      Given Scenario "高額申請" を含むファイルを監視している
      When 短時間にThenを "支店長" と "部長" と "取締役" の順で保存する
      Then 読み込みが落ち着いた時点で "取締役" を含む最新の差分を表示する
      And 変更されていない別のファイルは再解析しない

  Rule: R-WATCH-03 解析や読み込みの失敗中は最後の正常な内容を古い情報として表示する
    不完全な保存を削除と扱わず、閲覧できる内容と現在のファイル状態を区別する。
    読める状態に戻ったら、自動的に最新の内容へ復旧する。

    Example: Data Tableの列数が一時的に不一致になる
      Given "features/expense.feature" を正常に表示している
      When 保存後のData Tableの列数が一致しなくなる
      Then ファイルパスとエラー行を表示する
      And 最後の正常な仕様を古い情報と明示して残す
      When Data Tableの列数を修正して保存する
      Then エラー表示を消して修正後の仕様を表示する

    Example: 起動時から構文エラーがある
      Given まだ正常に読めていない "features/expense.feature" に構文エラーがある
      When TUIを起動する
      Then ファイルパスとエラー行を表示する
      And エラーのファイルを正常な空の仕様と扱わない
      And 正常に読める他のファイルは表示する

    Example: ファイルの読み込みが失敗する
      Given "features/expense.feature" を正常に表示している
      When 同じファイルの読み込みが一時的に失敗する
      Then ファイルパスと読み込みエラーを表示する
      And 最後の正常な仕様を古い情報と明示して残す

  Rule: R-WATCH-04 監視対象内のシンボリックリンクを追跡しない
    プロジェクト外のファイルを意図せず読み込むことを防ぐ。
    初回走査と再読み込みに同じ境界を適用する。

    Example: 外部ディレクトリへのリンクがある
      Given "features/external" は監視対象外のディレクトリへのシンボリックリンクである
      When "./features" を監視する
      Then リンク先のfeatureファイルを読み込まない

    Example: 通常のファイルがリンクに置き換わる
      Given "features/expense.feature" は通常のファイルとして表示されている
      When 監視対象外へのシンボリックリンクに置き換わる
      Then リンク先の内容を読み込まない
      And 対象の境界を外れたことを表示する
