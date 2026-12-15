<p align="center"><img src="assets/codeotter-icon.png" alt="CodeOtter" width="140"></p>

# CodeOtter Review

AI pull request review from **your own** [CodeOtter](https://codeotter.io) server. Scores, findings, walkthroughs and comment commands. The code stays on your infrastructure: this action only tells your server that a pull request changed.

## Is this the right action?

CodeOtter has two GitHub Actions. A repository needs at most one:

| Your situation | Use |
| --- | --- |
| You run a CodeOtter server without a GitHub webhook, reachable from the runner, and want reviews to start at once | **This action** |
| You have a model key (or Ollama) and no CodeOtter server | The standalone action, [`dharmeshgurnani/CodeOtter`](https://github.com/dharmeshgurnani/CodeOtter#-github-action) |
| You run a CodeOtter server with a GitHub App webhook, or its 2-minute poll is soon enough | Neither: the server already reviews each pull request |

Full comparison: [docs.codeotter.io/docs/github-action](https://docs.codeotter.io/docs/github-action).

## Setup

1. In CodeOtter, open **Settings → Git providers → GitHub** and copy the **Action secret**.
2. Add it to the repository (or organization) as the secret `CODEOTTER_SECRET`.
3. Add `codeotter.yml` to the repository root on the default branch:

   ```yaml
   url: https://codeotter.example.com
   ```

4. Add `.github/workflows/codeotter.yml`:

   ```yaml
   name: CodeOtter
   on:
     pull_request_target:
       types: [opened, synchronize, reopened, ready_for_review]
     issue_comment:
       types: [created]
   permissions:
     contents: read
   jobs:
     review:
       if: github.event_name != 'issue_comment' || github.event.issue.pull_request
       runs-on: ubuntu-latest
       steps:
         - uses: dharmeshgurnani/codeotter-action@v1
           with:
             secret: ${{ secrets.CODEOTTER_SECRET }}
   ```

The repository must be onboarded in CodeOtter with auto review on. CodeOtter reads the pull request and posts the review with its own GitHub access (GitHub App or token).

## Inputs

| Input | Default | |
| --- | --- | --- |
| `secret` | required | Action secret from CodeOtter |
| `url` | `url` in `codeotter.yml` | CodeOtter server URL |
| `token` | `github.token` | Reads `codeotter.yml` |

## Notes

- `pull_request_target` runs for fork pull requests too, with secrets. It is safe here: the action never checks out or runs pull request code.
- `codeotter.yml` is read from the default branch, never from the pull request, so a pull request cannot redirect the delivery.
- The secret never leaves the runner. Requests are signed HMAC-SHA256 like GitHub webhooks; redirects are not followed.
- No App installation and no relay: the runner talks to your server directly, so it must be reachable from GitHub-hosted runners (or use a self-hosted runner).

## License

AGPL-3.0
