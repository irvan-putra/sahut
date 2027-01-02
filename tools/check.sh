#!/bin/sh
# Every check, in one command, and the one that fails names itself.
#
# This was an `&&` chain in package.json until 2 January 2027, and code-checks.yml ran it as a
# single step called "Every check": a red said the step failed and not which check did, so every
# failing run sent the next reader into the log to find out (patuh #55, and the queue page could
# only call it "a combined check step").
#
# Each check now announces itself before it runs, and the one that fails is named twice - on
# stderr and in a GitHub annotation, which is what the run list shows - before this exits with
# the check's own status. The order is the order the chain had.
set -u
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"

for check in \
  lint \
  format \
  html \
  css \
  markdown \
  yaml \
  links \
  coverage \
  duplication \
  build \
  bombadil \
  assets; do
  echo "check: $check"
  if ! npm run --silent "$check"; then
    echo "::error title=$check failed::$check failed; its own output is above this line" >&2
    echo "check: $check FAILED" >&2
    exit 1
  fi
done

echo "check: every check passed"
