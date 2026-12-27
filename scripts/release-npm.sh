#!/usr/bin/env bash
# release-npm.sh <package.tgz> <npm-tag>
set -euo pipefail

TARBALL="$1"; NPM_TAG="$2"
MANIFEST="$(tar -xzOf "$TARBALL" package/package.json)"
NAME="$(jq -r .name <<<"$MANIFEST")"
VERSION="$(jq -r .version <<<"$MANIFEST")"

RESPONSE="$(mktemp)"
trap 'rm -f "$RESPONSE"' EXIT
STATUS="$(curl -sS -o "$RESPONSE" -w '%{http_code}' "https://registry.npmjs.org/${NAME/\//%2f}/$VERSION")"

case "$STATUS" in
  404) npm publish "$TARBALL" --tag "$NPM_TAG" --ignore-scripts ;;
  200)
    # Already there: fine when a failed release is run again, wrong if the content differs.
    WANTED="sha512-$(openssl dgst -sha512 -binary "$TARBALL" | openssl base64 -A)"
    if [[ "$(jq -r .dist.integrity "$RESPONSE")" != "$WANTED" ]]; then
      echo "FAIL $NAME@$VERSION is already on npm with different content. Release a new version." >&2
      exit 1
    fi
    echo "Already published $NAME@$VERSION"
    ;;
  *) echo "FAIL npm answered $STATUS for $NAME@$VERSION" >&2; exit 1 ;;
esac
