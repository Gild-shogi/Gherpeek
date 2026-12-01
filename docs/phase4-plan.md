# Phase 4のtmux・Orcaの分割起動

## 目的と成果物

AIエージェントを止めずに、1コマンドで隣のペインにレビューTUIを開けるようにします。`gherpeek open` を追加し、仕様の正本は `features/terminal-integration.feature` の `R-OPEN-01`〜`R-OPEN-05` です。

## 検出と分割

| 優先順 | 条件 | 分割方法 |
|---|---|---|
| 1 | `--terminal tmux\|orca` の指定 | 指定した端末 |
| 2 | `TMUX` がある | `tmux split-window -h -d -t $TMUX_PANE -c <cwd> -- <argv>` |
| 3 | `ORCA_TERMINAL_HANDLE` がある | `orca terminal split --terminal <handle> --direction horizontal --command 'exec <argv>' --json` |
| 4 | いずれもない | 現在のターミナルで `tui` と同じ起動 |

Orca内のtmuxではtmuxを使います。新しいペインのTUIは `process.execPath` と同梱の `bin/gherpeek.ts` で起動し、監視ディレクトリは絶対パス、`--base` と `--exclude` は起動元の値をそのまま渡します。tmuxには引数配列をシェルを通さずに渡します。Orcaの `--command` はシェルが解釈するため、各引数を単一引用符でクォートし、`exec` でTUIの終了と同時にペインを閉じます。

OrcaのWSL環境ではCLIがPATHになく、`ORCA_WSL_CLI_DIR` に `ORCA_CLI_COMMAND`（`orca-ide`）として置かれます。この組があればそれを、なければ `orca` を実行します。

## 安全性と失敗時の動作

監視ディレクトリと比較リビジョンは分割前に検証し、不正ならペインを作りません。tmuxのペインIDは `%数字`、Orcaのハンドルは `term_英数字とハイフン` だけを受け付け、特定できない場合は推測で分割しません。

自動検出で分割できない場合は理由を標準エラーへ表示し、現在のターミナルで起動します。対話端末でなければ終了コード1で終了します。明示した端末で分割できない場合は、別の方法へ置き換えずに終了コード1で終了します。

## 検証

| 保証する内容 | 保証先 |
|---|---|
| 検出の優先順、引数の受け渡しとクォート | `test/terminal.test.ts` の単体テスト（R-OPEN-02） |
| 不正なペインID・ハンドルの拒否 | `test/terminal.test.ts` の単体テスト（R-OPEN-05） |
| 分割前の検証、明示・自動検出の失敗時の動作 | `test/cli.test.ts` の偽tmuxを使ったCLI結合テスト（R-OPEN-03・R-OPEN-04） |
| 横の新ペインでのTUI表示とフォーカスの維持 | `test/terminal.e2e.ts` の実tmux 3.4のE2E（R-OPEN-01） |

実tmuxのE2Eは `-d` を外すと失敗することを確認しています。tmuxのない環境ではスキップします。

OrcaはWSL2（Ubuntu）上で手動で確認しました。`open` で同じタブに新しいペインが開き、TUIが表示され、`q` でペインごと閉じます。画面は `.artifacts/phase4/orca-split-wsl2.txt` に保存しています。Orcaの分割は自動テストに含めていません。

## 対象外

`--terminal` は `auto`・`tmux`・`orca` だけです。分割しない起動は `gherpeek tui` を使います。WindowsネイティブのOrcaシェル（PowerShell）、他のマルチプレクサ、Orcaの分割のタイムアウト後の再試行（`--retry-split`）は扱いません。
