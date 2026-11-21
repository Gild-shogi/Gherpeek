Feature: 単独レビューTUIの起動と終了
  現在のターミナルで、指定したディレクトリの仕様を閲覧する。

  Rule: R-CLI-01 tuiコマンドは指定したディレクトリを監視する
    ペイン操作なしで動く入口を用意し、端末統合から独立して利用できるようにする。
    パスを省略した場合は現在のディレクトリを対象にする。

    Example: featuresディレクトリを指定する
      Given 対話端末から操作している
      When "gherpeek tui ./features" を実行する
      Then "./features" を対象にレビューTUIを表示する
      And 監視対象と比較基準を画面に表示する

    Example: ヘルプを非対話で読む
      Given 標準入力が対話端末ではない
      When "gherpeek tui --help" を実行する
      Then パスとbaseとexcludeの指定方法と実行例を標準出力へ返す
      And 監視を開始せず終了コード0で終了する

    Example: 監視先にモジュール解決設定がある
      Given 現在のディレクトリのtsconfig.jsonはreactをローカルスクリプトへ差し替える設定である
      When "gherpeek tui --help" を実行する
      Then 監視先のスクリプトを実行せずCLIのヘルプを表示する

  Rule: R-BASE-01 比較基準は起動時に確定したリビジョンまたは空の仕様に固定する
    起動中のコミットによって、まだ確認している変更が一覧から消えないようにする。
    保存や再読み込みは作業ファイルだけを更新し、比較基準は変えない。ローカルにないGitオブジェクトは自動取得しない。

    Example: Git HEADと作業ファイルを比較する
      Given Git HEADのScenario "高額申請" のThenは "支店長が承認する" である
      And 作業ファイルのThenは "取締役が承認する" である
      When baseを指定せずTUIを起動する
      Then "高額申請" を内容変更として表示する
      And 起動時のHEADのコミットを比較基準として表示する

    Example: 明示したリビジョンを比較する
      Given リビジョン "HEAD~1" が存在する
      When "gherpeek tui ./features --base HEAD~1" を実行する
      Then 起動時に解決した "HEAD~1" のコミットと比較する

    Example: Gitの比較元がまだない
      Given Git未管理または初回コミット前のディレクトリである
      And baseを明示していない
      When TUIを起動する
      Then 空の仕様を比較基準として表示する
      And 現在のScenarioを追加として表示する

    Example: 起動後にHEADが進む
      Given 起動時にHEADのコミットAを比較基準にした
      When 同じリポジトリにコミットBが作成される
      And rキーで作業ファイルを再読み込みする
      Then 比較基準はコミットAのままである

    Example: 比較基準のGitオブジェクトがローカルにない
      Given 比較基準のコミットはあるがfeatureファイルのオブジェクトがローカルにない
      When TUIを起動する
      Then 外部からオブジェクトを自動取得せず起動エラーにする

  Rule: R-CLI-02 起動できない入力では理由と修正方法を示して終了する
    誤ったリビジョンを空の仕様へ置き換えると、すべての仕様を追加と誤認する。
    TUIの対話入力を受け取れない場合も、待機し続けず診断を返す。

    Scenario Outline: 起動条件を満たさない
      Given <条件>
      When <コマンド>を実行する
      Then <理由>と修正方法を標準エラーへ返す
      And TUIや監視を開始せず終了コード1で終了する

      Examples:
        | 条件                              | コマンド                                              | 理由                       |
        | missingディレクトリが存在しない    | gherpeek tui ./missing                           | 監視ディレクトリがない     |
        | リビジョンmissingが存在しない      | gherpeek tui ./features --base missing            | 比較リビジョンを解決できない |
        | 標準入力がパイプである            | gherpeek tui ./features                          | 対話端末が必要である       |
        | unknownオプションが定義されていない | gherpeek tui ./features --unknown                | 未知のオプションである     |

  Rule: R-CLI-03 終了操作で監視と対話入力を解放する
    TUI終了後に監視や入力制御が残ると、元のシェル操作を妨げる。

    Scenario Outline: TUIを閉じる
      Given レビューTUIとファイル監視が起動している
      When <操作>で終了する
      Then 監視と再読み込みタイマーを停止する
      And 端末の入力状態を復元して終了コード0で終了する

      Examples:
        | 操作   |
        | qキー  |
        | Ctrl+C |
