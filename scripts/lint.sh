#!/bin/sh
# Checks the code for mistakes (names that don't exist, leftovers that aren't used,
# hooks used wrongly). The checker is fetched into a cache the first time, so it
# isn't part of the server's or website's installs.
set -e
cd "$(dirname "$0")/.."
TOOLS="node_modules/.cache/lint"
if [ ! -x "$TOOLS/node_modules/.bin/eslint" ]; then
  npm install --silent --no-save --no-audit --no-fund --prefix "$TOOLS" eslint@8.57.0 eslint-plugin-react@7.35.0 eslint-plugin-react-hooks@4.6.2
fi
ESLINT="$TOOLS/node_modules/.bin/eslint"
"$ESLINT" --max-warnings 0 src scripts test
"$ESLINT" --max-warnings 0 --resolve-plugins-relative-to "$TOOLS" --ext .js,.jsx frontend/src -c frontend/.eslintrc.json
echo "Lint: no problems."
