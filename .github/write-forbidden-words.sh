#!/bin/sh
set -eu
if [ -z "${FORBIDDEN_WORDS:-}" ]; then
  if [ "${FROM_FORK:-}" = true ]; then
    echo "::notice::Pull requests from forks get no secrets, so the forbidden-words checks are skipped here. They run when the change reaches main."
    exit 0
  fi
  echo "::error::The FORBIDDEN_WORDS secret is missing, so the fixtures can't be checked for client names."
  exit 1
fi
printf '%s\n' "$FORBIDDEN_WORDS" > "$RUNNER_TEMP/forbidden-words.txt"
echo "OPENCPM_FORBIDDEN_WORDS=$RUNNER_TEMP/forbidden-words.txt" >> "$GITHUB_ENV"
