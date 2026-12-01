# Trackers: preflight, filing and fallback

How to detect a tracker and its command-line client, file a spec as an issue or work item, link the hierarchy, and what to do when no client is there. Read this before step 2 of the workflow.

## Contents

- [Preflight](#preflight)
- [Install and sign in](#install-and-sign-in)
- [GitHub: filing](#github-filing)
- [GitLab: filing](#gitlab-filing)
- [Labels](#labels)
- [Hierarchy and dependencies](#hierarchy-and-dependencies)
- [Size limits](#size-limits)
- [Draft fallback](#draft-fallback)
- [What never substitutes for the client](#what-never-substitutes-for-the-client)

## Preflight

Run these before you write any spec, so the destination is known while you write. Never skip to filing without them.

```sh
git remote get-url origin                 # which host: github.com or a GitLab instance
command -v gh && gh auth status           # GitHub: installed, then authenticated
command -v glab && glab auth status       # GitLab: installed, then authenticated
```

Read the result this way:

| Result | Tracker | What to do |
|---|---|---|
| Remote is GitHub, `gh` present, auth reports a logged-in account | GitHub | File issues with `gh`. |
| Remote is a GitLab instance, `glab` present, auth reports a token | GitLab | File work items with `glab`. |
| Client present, auth fails or reports no account | neither yet | Give the sign-in command below, then stop at drafts until the user signs in. |
| Client present and authenticated, but for a different host than the remote | neither | The other host's client is no substitute. Say which host the account is for, name the client the remote needs, and stop at drafts. |
| Client missing | neither | Give the install command below, ask the user to install it, and stop at drafts. |
| Remote is neither host, or there is no remote | neither | Stop at drafts and say which client would be needed. |
| Both clients present and the remote is ambiguous | ask | Ask the user which tracker to file to. |

`gh auth status` exits non-zero when authentication has a problem, so test the exit code rather than parsing its text. For `glab auth status`, treat a non-zero exit the same way, and read its output for the host it found.

Two hosts need their project explicitly: pass `-R <owner>/<repo>` to `gh` and `-R <group>/<project>` to `glab` whenever the working directory is not the project's own clone. For a self-managed GitLab instance, `GITLAB_HOST` selects it.

## Install and sign in

Name the one command for the user's platform. Do not install anything yourself.

| Client | macOS | Linux | Windows | Sign in |
|---|---|---|---|---|
| `gh` | `brew install gh` | `sudo apt install gh` after adding the GitHub apt repository, or `sudo dnf install gh` | `winget install --id GitHub.cli --source winget` | `gh auth login` |
| `glab` | `brew install glab` | `brew install glab`, or a release binary from the project's releases page | release binary, or `brew install glab` under WSL | `glab auth login` |

Token environment variables let a non-interactive run skip the sign-in flow: `GH_TOKEN` for `gh`, `GITLAB_TOKEN` (or `GITLAB_ACCESS_TOKEN`) with `GITLAB_HOST` for `glab`. Suggest them only for automation; a person at a terminal should use the sign-in command.

## GitHub: filing

One spec file becomes one issue. The spec's markdown is the issue body, passed as a file so nothing is re-typed or truncated:

```sh
gh issue create \
  --title "<spec title>" \
  --body-file specs/draft/<nnn>-<slug>.md \
  --label "<label>" --label "<label>" \
  --assignee "<login>" \
  --milestone "<name>" \
  --repo "<owner>/<repo>"
```

Flags worth knowing:

| Flag | Use |
|---|---|
| `-F, --body-file <file>` | the spec file; `-` reads standard input |
| `-l, --label <name>` | repeat per label; the label must already exist |
| `-a, --assignee <login>` | `@me` assigns the signed-in user |
| `-m, --milestone <name>` | release or iteration |
| `--type <name>` | issue type, where the repository defines types |
| `--parent <number-or-url>` | makes the new issue a sub-issue of that parent |
| `--blocked-by <numbers>` | this issue waits on those |
| `--blocking <numbers>` | those wait on this |
| `-p, --project <title>` | needs the `project` scope: `gh auth refresh -s project` |
| `-R, --repo <[host/]owner/repo>` | target repository |

Passing `--title` and `--body-file` together keeps the command non-interactive. The command prints the new issue's URL; keep it.

## GitLab: filing

Issues, tasks and epics are all work item types. The command-line client's surface for them is `glab issue`; there is no separate work-item command, so file a work item as an issue and set its type and parent through the fields below.

```sh
glab issue create \
  --title "<spec title>" \
  --description-file specs/draft/<nnn>-<slug>.md \
  --label "<label>,<label>" \
  --assignee "<username>" \
  --milestone "<name>" \
  --yes --no-editor \
  --repo "<group>/<project>"
```

| Flag | Use |
|---|---|
| `-d, --description <string>` | inline body; `-` opens an editor |
| `--description-file <file>` | the spec file; `-` reads standard input |
| `-l, --label <names>` | comma-separated |
| `-a, --assignee <usernames>` | comma-separated |
| `-m, --milestone <name-or-id>` | milestone |
| `--epic <id>` | puts the issue under that epic |
| `-w, --weight <int>` | estimate, where the project uses weights |
| `-c, --confidential` | restricts visibility |
| `--linked-issues <ids>` with `--link-type` | relates one issue to others; `relates_to` by default |
| `--due-date <YYYY-MM-DD>` | due date |
| `-y, --yes` with `--no-editor` | skips the prompts and the editor |
| `-R, --repo <group>/<project>` | target project |

## Labels

Neither client is documented to create a missing label while creating an issue, and a filing command that fails on an unknown label wastes a round trip. Create the labels first, idempotently, then file:

```sh
gh label create "<name>" --description "<what it means>" --color "<hex>" --force
glab label create --name "<name>" --description "<what it means>" --color "<hex>"
```

`gh label create --force` updates a label that already exists instead of failing. For `glab`, treat an "already exists" error as success. List what exists first with `gh label list` or `glab label list` and reuse the project's own vocabulary rather than inventing a parallel set.

Label every spec with its type (`feature`, `fix`, `chore`, `spike`), and add `agent-ready` only to a spec whose check reports no `ERROR`, no `SP05` and no `SP14`. An `SP09` or `SP13` warning you have looked at and can account for does not disqualify a spec. That label is what an implementer filters on, so it must mean the spec is implementable as written.

## Hierarchy and dependencies

A spec's `depends_on` list has to survive the trip to the tracker, or the implementer will start in the wrong order.

1. Create the specs in dependency order, parents before children, so every number a link needs already exists.
2. Record each new issue's number and URL as you go.
3. Apply the links in a second pass, once every number is known.

| Relation | GitHub | GitLab |
|---|---|---|
| Parent to child | `--parent <number>` on create | `--epic <id>` on create, or set the parent in the work item afterwards |
| Blocked by | `--blocked-by <numbers>` | `--linked-issues <ids> --link-type blocks` from the blocking issue |
| Related | add the URL in the spec's Sources section | `--linked-issues <ids>` with the default `relates_to` |

When a relation has no flag on the client, write the dependency as a line in the issue body, as `Blocked by: #<number>`, and say in the report which links were left to the user.

## Size limits

A GitHub issue body is reported to reject more than 65,536 characters. Keep each spec body under 60,000 characters, which no single implementable unit should approach. A spec that does is too big: split it along the seams in the Feature map instead of trimming the detail an implementer needs. GitLab's description limit is not documented; the same budget is safe for both.

## Draft fallback

With no usable client, every spec stays at `specs/draft/<nnn>-<slug>.md`, complete, with `status: draft` and no `tracker` field. Nothing is cut: a draft is the same artifact as a filed issue, so the handoff works from the file alone. Tell the user:

- the paths of the drafts and the dependency order between them;
- the one install command for their platform, and the sign-in command;
- that re-running the skill files the drafts without rewriting them.

## What never substitutes for the client

Do not open a browser, post to the host's API with a hand-rolled token, or ask the user to paste a credential, when the client is missing. Those bypass the sign-in the user controls. Filing an issue is outward-facing: it notifies a team and cannot be quietly undone, so it happens through the client the user authenticated, after the user has approved the filing plan.
