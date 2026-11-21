Feature: 仕様と変更内容のキーボード閲覧
  FeatureとRuleとScenarioの構造をたどり、変更内容を確認する。

  Rule: R-VIEW-01 仕様の階層と変更種別を一覧で区別する
    Scenarioの変更と共有する前提の影響を、同じ表示へ混同しない。
    子Scenarioを持たないFeatureやRuleの変更も確認できる必要がある。

    Example: 変更種別を一覧で確認する
      Given 同じFeatureに追加と内容変更と削除と影響ありと未変更のScenarioがある
      When TUIの一覧を表示する
      Then ファイルとFeatureとRuleの所属を確認できる
      And 各Scenarioの変更種別を区別できる

    Example: 空のRuleの説明が変わる
      Given Scenarioを持たないRule "承認権限" の説明が変更されている
      When TUIの一覧を表示する
      Then Rule "承認権限" の変更を確認できる項目がある

  Rule: R-VIEW-02 選択項目の現在の内容と変更前後を切り替えて確認する
    Stepだけでなくタグや具体例や共有前提の変更も、レビューに必要な情報になる。
    コメントだけの変更もファイルの変更として確認できるようにする。

    Example: Scenarioの承認者変更を確認する
      Given Scenario "高額申請" のThenが "支店長が承認する" から "取締役が承認する" に変わった
      When jキーとkキーで "高額申請" を選択してEnterキーを押す
      Then 変更前後のThenを削除と追加として確認できる
      When dキーで表示を切り替える
      Then 現在のScenario全体を確認できる

    Example: Step以外の変更を確認する
      Given 選択中のScenarioのExamplesとDoc Stringとタグが変更されている
      When 詳細を表示する
      Then 変更したExamplesのヘッダーと行と値を確認できる
      And Doc Stringとタグの変更前後を確認できる

    Example: 共有するBackgroundの変更を確認する
      Given 選択中のScenarioはFeatureのBackground変更の影響を受けている
      When 詳細を表示する
      Then 影響の理由とBackgroundの変更前後を確認できる

    Example: コメントだけの変更を確認する
      Given ファイルのコメントだけが変更されている
      When ファイルの詳細を表示する
      Then テキスト変更であることと変更前後のソースを確認できる

    Example: 初回から解析エラーがある
      Given 起動時からfeatureファイルに構文エラーがある
      When ファイルの詳細を表示する
      Then 比較できない理由と各診断を重複なく確認できる

  Rule: R-VIEW-03 自動更新で選択中の項目を勝手に切り替えない
    他の仕様の保存によって、確認している内容が入れ替わらないようにする。
    対応付けできる改名でも選択を維持する。

    Example: 一覧の前方に項目が追加される
      Given Scenario "高額申請" を選択している
      When 一覧の前方にScenario "通常申請" が追加される
      Then 選択は "高額申請" のままである

    Example: 選択したScenarioが一意に改名される
      Given Scenario "高額申請" を選択している
      When Step列を変えずに名前だけが "10万円以上の申請" に変わる
      And Coreの同一性判定で対応付けが確定する
      Then 選択は改名後の "10万円以上の申請" を追跡する

    Example: 改名したScenarioを続けて編集する
      Given 比較基準のScenario "高額申請" を "10万円以上の申請" に改名して選択している
      When "10万円以上の申請" のThenを "支店長が承認する" から "取締役が承認する" に変える
      Then 選択は "10万円以上の申請" のままである

  Rule: R-VIEW-04 端末の幅と高さに応じて詳細へのアクセスを維持する
    分割ペインでも項目と変更内容を確認できるようにする。
    表示範囲を超える内容はスクロールし、狭い画面では一覧へ戻れるようにする。

    Example: 保存で詳細が短くなる
      Given 60行の詳細を1ページ10行で末尾までスクロールしている
      When 保存によって詳細が26行へ短くなる
      And PageUpキーを1回押す
      Then 表示中の末尾ページから1ページ上へ戻り7行目から表示する

    Scenario Outline: 横幅に応じた表示を選ぶ
      Given 端末の幅が<列数>列である
      When TUIを表示する
      Then <表示>で一覧と詳細にアクセスできる

      Examples:
        | 列数 | 表示                               |
        | 100  | 一覧と詳細を左右に表示             |
        | 60   | 一覧と詳細を上下にコンパクトに表示 |
        | 40   | 一覧と詳細をEnterとEscで切り替え    |

    Example: 表示範囲を超える詳細を確認する
      Given 選択項目の詳細が端末の高さに収まらない
      When PageDownキーとPageUpキーで詳細をスクロールする
      Then 末尾を含む変更内容へアクセスできる
      And ?キーで操作方法を確認できる

  Rule: R-VIEW-05 仕様中の端末制御文字は実行せず可視化する
    読み込む仕様が、表示中の端末やクリップボードを操作しないようにする。
    比較対象の本文は保持し、表示する境界で制御文字を処理する。

    Example: Scenario名にESC文字がある
      Given Scenario名に端末制御用のESC文字が含まれている
      When 一覧と詳細に表示する
      Then ESC文字を可視化した文字列として表示する
      And 元の仕様の端末制御シーケンスを出力しない
