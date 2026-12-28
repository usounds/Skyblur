#!/usr/bin/env bash
set -euo pipefail

command=${1:?Expected changed, begin or finish}
package=${2:?Expected frontend or backend}
stage=${3:?Expected preview or production}

case "$package" in frontend|backend) ;; *) exit 2 ;; esac
case "$stage" in preview|production) ;; *) exit 2 ;; esac

repository="repos/${GITHUB_REPOSITORY:?}"
revision=${GITHUB_SHA:?}
task="deploy:$package"

case "$command" in
  changed)
    # A queued or manually rerun workflow for an older branch tip must not
    # deploy it after a newer push has been processed (or skipped as unchanged).
    branch_tip=$(gh api --method GET "$repository/git/ref/heads/${GITHUB_REF_NAME:?}" --jq '.object.sha')
    if [[ "$revision" != "$branch_tip" ]]; then
      echo "Skipping superseded revision $revision (branch tip $branch_tip)" >&2
      echo false
      exit 0
    fi

    # Automatic Environment deployments use the default task. Only successful
    # records for this package are our baseline.
    deployments=$(gh api --method GET "$repository/deployments" \
      -f environment="$stage" -f task="$task" -f per_page=100 \
      --paginate --jq '.[] | [.id, .sha] | @tsv')
    baseline=''
    dirty=false
    while IFS=$'\t' read -r id sha; do
      [[ -n "$id" ]] || continue
      states=$(gh api --method GET "$repository/deployments/$id/statuses" \
        -f per_page=100 --paginate --jq '.[].state')
      # An older successful deployment may later be marked inactive by GitHub.
      if grep -Fxq success <<< "$states"; then
        baseline=$sha
        break
      fi
      # A failed/interrupted deployment may have partially changed resources.
      dirty=true
    done <<< "$deployments"

    if [[ -z "$baseline" ]] || ! git cat-file -e "$baseline^{commit}" 2>/dev/null; then
      echo true
      exit 0
    fi

    if [[ "$dirty" == true || "${GITHUB_EVENT_NAME:-}" == workflow_dispatch ]]; then
      echo true
    elif git diff --quiet "$baseline" "$revision" -- \
      "packages/$package/" packages/shared/ package.json pnpm-lock.yaml pnpm-workspace.yaml .node-version lexicon/ scripts/ .github/workflows/ .github/scripts/; then
      echo false
    else
      status=$?
      [[ "$status" == 1 ]] || exit "$status"
      echo true
    fi
    ;;
  begin)
    body=$(jq -n --arg ref "$revision" --arg task "$task" --arg environment "$stage" \
      '{ref: $ref, task: $task, environment: $environment, auto_merge: false,
        required_contexts: [], production_environment: ($environment == "production")}')
    deployment_id=$(gh api --method POST "$repository/deployments" \
      --input - --jq '.id' <<< "$body")
    gh api --method POST "$repository/deployments/$deployment_id/statuses" \
      -f state=in_progress -F auto_inactive=false \
      -f log_url="${GITHUB_SERVER_URL:?}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID:?}" \
      --jq '.state' >&2
    echo "$deployment_id"
    ;;
  finish)
    deployment_id=${4:?Expected deployment ID}
    state=${5:?Expected success or failure}
    case "$state" in success|failure) ;; *) exit 2 ;; esac
    gh api --method POST "$repository/deployments/$deployment_id/statuses" \
      -f state="$state" -F auto_inactive=false \
      -f log_url="${GITHUB_SERVER_URL:?}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID:?}" \
      --jq '.state'
    ;;
  *) exit 2 ;;
esac
