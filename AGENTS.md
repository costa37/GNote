# GitHub pushes

Use the `costa37` GitHub account for pushes to this repository. Its GitHub CLI
profile is at `~/.config/gh-costa37`. From the repository root, run the following
to verify the account and push the current branch using that profile.

```sh
(
  export GH_CONFIG_DIR="$HOME/.config/gh-costa37"
  test "$(gh api user --jq .login)" = costa37 &&
    git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push origin HEAD
)
```
