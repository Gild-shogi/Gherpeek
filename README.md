# Gherpeek

English | [日本語](README.ja.md)

Gherpeek is a terminal UI for reviewing Gherkin specifications while an AI coding agent edits them. It watches your `.feature` files and shows **semantic, Scenario-level diffs** instead of line diffs, so you can see which Scenarios changed, which Steps moved, and which Scenarios a shared Background affects.

![Reviewing a changed Then step at the Scenario level](docs/images/demo.svg)

## Features

- **Semantic diff**: compares Feature / Rule / Scenario / Step structure parsed by the official Cucumber parser, and separates meaningful changes from formatting-only changes.
- **Live watching**: reflects saves from your AI agent automatically. While a file is syntactically invalid, the last valid view is kept and marked `STALE`.
- **Review state**: mark Scenarios as reviewed with `a`. If the agent changes a reviewed Scenario again, it returns to the unreviewed list and shows the diff since your last review. State survives restarts.
- **Split-pane launch**: `gherpeek open` opens the TUI in a new pane next to your agent in tmux or Orca, without moving focus away from the agent.
- **Read-only**: Gherpeek never writes to your specification files and never contacts external services.

## Install

Requires Node.js 24. The package is published to GitHub Packages, which requires a personal access token (classic) with the `read:packages` scope even for installs.

```bash
echo "@gild-shogi:registry=https://npm.pkg.github.com" >> ~/.npmrc
npm login --scope=@gild-shogi --auth-type=legacy --registry=https://npm.pkg.github.com   # password: the token
npm install -g @gild-shogi/gherpeek
```

Or run without installing: `npx @gild-shogi/gherpeek open ./features`.

## Usage

```bash
gherpeek open ./features                    # open next to the current pane (tmux, then Orca)
gherpeek open ./features --terminal orca    # force a specific terminal
gherpeek tui ./features                     # open in the current terminal
gherpeek tui ./features --base HEAD~1       # compare with a specific Git revision
gherpeek tui . --exclude vendor             # skip directories
```

By default the baseline is the Git `HEAD` commit resolved at startup (or an empty specification outside Git). Reviewed snapshots take precedence over the baseline.

`open` detects tmux first, then Orca. If neither is available, or splitting fails, it explains why and starts in the current terminal. With an explicit `--terminal`, a failed split exits with code 1 instead.

| Key | Action |
|---|---|
| `j/k`, `↑/↓` | Move |
| `Enter`, `Esc` | Open details / back to list |
| `d` | Toggle diff and current content |
| `PageUp/PageDown` | Scroll details |
| `a` | Mark the selected Scenario as reviewed (or confirm a deletion) |
| `u` | Undo the review |
| `f` | Toggle all / unreviewed |
| `r` | Reload files |
| `?` | Help |
| `q`, `Ctrl+C` | Quit |

Review state is stored outside your working tree: under the Git directory (`git rev-parse --git-path gherpeek/review-state.json`) in Git repositories, or under `${XDG_STATE_HOME:-~/.local/state}/gherpeek/` otherwise.

## Development

Tool versions are pinned in [mise.toml](mise.toml).

```bash
mise install
mise exec -- pnpm install --frozen-lockfile
mise exec -- pnpm check           # typecheck, lint, tests (including real PTY and tmux), spec references
mise exec -- pnpm check:package   # install the packed tarball and run the CLI
mise exec -- pnpm start tui ./features
```

Agreed behavior is recorded as Gherkin in [features/](features/), and tests reference each Rule ID. Design notes are in Japanese under [docs/](docs/) and [idea.md](idea.md).

## License

[MIT](LICENSE)
