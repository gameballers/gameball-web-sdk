#!/usr/bin/env bash
# release-cdn.sh upload  <dist-dir> <version>     permanent files, never overwritten
# release-cdn.sh go-live <dist-dir> <live-link>   moves the link clients load, e.g. v1
set -euo pipefail

COMMAND="$1"; DIST="$2"; FOLDER="web-sdk/$3"
CDN="https://assets.gameball.co"
SCRIPT="gameball.min.js"
FILES=("$SCRIPT.map" "$SCRIPT")

sha() { shasum -a 256 | cut -d' ' -f1; }
content_type() { case "$1" in *.map) echo application/json ;; *) echo "text/javascript; charset=utf-8" ;; esac; }

put() {
  local file="$1" cache="$2"; shift 2
  aws s3api put-object --bucket "$CDN_BUCKET" --key "$FOLDER/$file" --body "$DIST/$file" \
    --content-type "$(content_type "$file")" --cache-control "$cache" "$@"
}

upload() {
  local file error wanted actual
  for file in "${FILES[@]}"; do
    if error="$(put "$file" "public, max-age=31536000, immutable" --if-none-match '*' 2>&1 >/dev/null)"; then
      echo "Uploaded $FOLDER/$file"
      continue
    fi
    if [[ "$error" != *PreconditionFailed* ]]; then echo "$error" >&2; exit 1; fi
    # Already there: fine when a failed release is run again, wrong if the content differs.
    wanted="$(sha <"$DIST/$file")"
    actual="$(curl -fsS "$CDN/$FOLDER/$file?check=$wanted" | sha)"
    if [[ "$actual" != "$wanted" ]]; then
      echo "FAIL $FOLDER/$file already exists with different content. Release a new version." >&2
      exit 1
    fi
    echo "Already uploaded $FOLDER/$file"
  done
}

go_live() {
  local file id urls wanted attempt
  for file in "${FILES[@]}"; do put "$file" "public, max-age=300" >/dev/null; done

  # Cloudflare refills from CloudFront, so CloudFront has to be clean first.
  id="$(aws cloudfront create-invalidation --distribution-id "$CLOUDFRONT_DISTRIBUTION_ID" \
    --paths "/$FOLDER/*" --query Invalidation.Id --output text)"
  aws cloudfront wait invalidation-completed --distribution-id "$CLOUDFRONT_DISTRIBUTION_ID" --id "$id"

  urls="$(printf '%s\n' "${FILES[@]/#/$CDN/$FOLDER/}" | jq -R . | jq -sc '{files: .}')"
  if ! curl -fsS -X POST "https://api.cloudflare.com/client/v4/zones/$CLOUDFLARE_ZONE_ID/purge_cache" \
    -H "Authorization: Bearer $CLOUDFLARE_PURGE_TOKEN" -H "Content-Type: application/json" \
    --data "$urls" | jq -e .success >/dev/null; then
    echo "FAIL Cloudflare did not clear its cache, so clients may still get the old $FOLDER." >&2
    exit 1
  fi

  wanted="$(sha <"$DIST/$SCRIPT")"
  for attempt in 1 2 3 4 5 6; do
    if [[ "$(curl -fsS "$CDN/$FOLDER/$SCRIPT" | sha)" == "$wanted" ]]; then
      echo "Live: $CDN/$FOLDER/$SCRIPT"
      return
    fi
    [[ "$attempt" == 6 ]] || sleep "${RETRY_SECONDS:-10}"
  done
  echo "FAIL $CDN/$FOLDER/$SCRIPT still serves other content." >&2
  exit 1
}

case "$COMMAND" in
  upload) upload ;;
  go-live) go_live ;;
  *) echo "Unknown command: $COMMAND" >&2; exit 1 ;;
esac
