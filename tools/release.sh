#!/usr/bin/env bash
# Puts a new version online: the server image, then the page that goes with it. Run by GitHub for each push to main
# or staging, as an identity which may do this and nothing more.
# Usage: bash tools/release.sh <image@sha256:...> <production|staging>
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
GROUP=kwiz-rg IMAGE=${1:?image by digest}
[[ $IMAGE == *@sha256:* ]] || { echo "Give the image by digest, not by tag."; exit 1; }
case ${2:?production or staging} in
  production) APP=kwiz-server SITE=kwiz ;;
  staging) APP=kwiz-server-staging SITE=kwiz-staging ;;
  *) echo "Unknown environment: $2"; exit 1 ;;
esac

echo "== server $IMAGE on $APP"
az containerapp update -g $GROUP -n $APP --image "$IMAGE" -o none
SERVER="https://$(az containerapp show -g $GROUP -n $APP --query properties.configuration.ingress.fqdn -o tsv | tr -d '\r')"
curl -sf --retry 8 --retry-all-errors --max-time 60 "$SERVER/health"
echo
bash tools/publish-web.sh "$SERVER" $SITE
