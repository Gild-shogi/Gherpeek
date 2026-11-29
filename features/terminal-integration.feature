Feature: ターミナル統合による分割起動
  AIエージェントを止めずに、隣のペインでレビューTUIを開く。

  Rule: R-OPEN-01 openは検出したターミナルの隣のペインにTUIを開き、起動元のペインを操作しない
    レビュー画面を開くたびにエージェントの入力やフォーカスが奪われると、作業を中断させてしまう。
    検出の優先順は --terminal の指定、tmux、Orca、現在のターミナルとし、Orca内のtmuxではtmuxを使う。

    Example: tmux内でopenを実行する
      Given tmuxのペイン "%3" でAIエージェントを使用している
      When "gherpeek open ./features" を実行する
      Then ペイン "%3" の横に新しいペインを作りレビューTUIを表示する
      And フォーカスはペイン "%3" に残る

    Example: Orcaのターミナルでopenを実行する
      Given tmuxを使わずOrcaのターミナル "term_abc" でAIエージェントを使用している
      When "gherpeek open ./features" を実行する
      Then "orca terminal split" でターミナル "term_abc" を横に分割しレビューTUIを表示する

    Example: Orca内のtmuxでOrcaを明示する
      Given Orcaのターミナル内でtmuxを使用している
      When "gherpeek open ./features --terminal orca" を実行する
      Then tmuxではなくOrcaのターミナルを分割する

  Rule: R-OPEN-02 新しいペインのTUIは起動元と同じ監視対象・比較基準・除外で起動する
    ペインの作業ディレクトリやシェルの解釈に依存すると、別のディレクトリや別のbaseを表示してしまう。
    監視ディレクトリは絶対パスにし、空白や引用符を含む引数もそのまま渡す。

    Example: 空白を含むディレクトリを開く
      Given 監視ディレクトリ "./my specs" が存在する
      When "gherpeek open './my specs' --base HEAD~1 --exclude vendor" を実行する
      Then 新しいペインで "my specs" の絶対パスを "--base HEAD~1 --exclude vendor" 付きで監視する

  Rule: R-OPEN-03 開けない入力ではペインを作らずに理由を示して終了する
    分割後にTUIが即座に終了すると、ペインごと閉じてエラーを読めない。
    監視ディレクトリと比較リビジョンは分割前に検証する。

    Example: 存在しないリビジョンを指定する
      Given tmux内で実行している
      And リビジョン "missing" が存在しない
      When "gherpeek open ./features --base missing" を実行する
      Then ペインを作らず比較リビジョンを解決できない理由を標準エラーへ返す
      And 終了コード1で終了する

  Rule: R-OPEN-04 自動検出で分割できなければ現在のターミナルでTUIを起動し、明示した端末で分割できなければ終了する
    tmux・Orca以外でも同じコマンドでレビューできるようにする。明示した端末を別の方法へ置き換えると、指定の誤りに気づけない。
    分割できなかった理由は標準エラーへ返す。

    Scenario Outline: 分割できない
      Given <環境>
      When <コマンド>を実行する
      Then <結果>

      Examples:
        | 環境                                     | コマンド                                  | 結果                                                      |
        | tmuxでもOrcaでもない対話端末              | gherpeek open ./features                  | 現在のターミナルでレビューTUIを起動する                   |
        | tmuxの分割コマンドが失敗する対話端末      | gherpeek open ./features                  | 失敗理由を表示し現在のターミナルでレビューTUIを起動する   |
        | tmuxでもOrcaでもなく標準入力がパイプである | gherpeek open ./features                  | 対話端末が必要である理由を返し終了コード1で終了する       |
        | tmuxの外である                           | gherpeek open ./features --terminal tmux  | tmux内で実行する必要がある理由を返し終了コード1で終了する |

  Rule: R-OPEN-05 対象のペインを特定できない場合は分割しない
    推測したペインを分割すると、別のエージェントの作業画面を壊すおそれがある。
    tmuxのペインIDとOrcaのターミナルハンドルは形式を検証してから渡す。

    Example: Orcaのターミナルハンドルがない
      Given Orca CLIは利用できるがターミナルハンドルの環境変数がない
      When "gherpeek open ./features --terminal orca" を実行する
      Then どのターミナルも分割せず、Orcaのターミナル内で実行する必要がある理由を返す

    Example: tmuxのペインIDが不正な形式である
      Given 環境変数TMUX_PANEが "%3; kill-server" である
      When "gherpeek open ./features" を実行する
      Then tmuxへ渡さず現在のターミナルでの起動へ切り替える
