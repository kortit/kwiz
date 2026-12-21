#!/usr/bin/env bash
# Changes the Azure resources themselves (infra/main.bicep), from a signed-in PC: only the subscription's owner can,
# since it hands out rights. Everyday versions go online by themselves from GitHub, see .github/workflows/main.yml.
# Needs `az login` and `gh auth login`. Usage: bash tools/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1 PYTHONIOENCODING=utf-8 PYTHONUTF8=1
GROUP=kwiz-rg
if [ -n "$(git status --porcelain)" ]; then echo "Commit your changes first."; exit 1; fi
SHA=$(git rev-parse HEAD)
git fetch -q origin main
if [ "$SHA" != "$(git rev-parse origin/main)" ]; then echo "Push to main first (or pull)."; exit 1; fi
NAME="kwiz-${SHA:0:7}-$(date -u +%H%M%S)"

echo "== server image ${SHA:0:7}"
for _ in $(seq 30); do
  RUN=$(gh run list -w main.yml -c "$SHA" -e push --json databaseId --jq '.[0].databaseId // empty')
  [ -n "$RUN" ] && break
  sleep 2
done
[ -n "$RUN" ] || { echo "GitHub has not started building this version."; exit 1; }
# Only the image job matters here: this script may be what makes the deploy job possible.
for _ in $(seq 120); do
  STATE=$(gh run view "$RUN" --json jobs --jq '.jobs[] | select(.name == "image") | .status + " " + .conclusion')
  [[ $STATE == completed* ]] && break
  sleep 5
done
[ "$STATE" = "completed success" ] || { echo "The image was not built: gh run view $RUN"; exit 1; }
# The digest names these exact bytes, so a tag rewritten later changes nothing online.
REPO=kortit/kwiz-server
TOKEN=$(curl -sf "https://ghcr.io/token?scope=repository:$REPO:pull" | sed -E 's/.*"token":"([^"]+)".*/\1/')
DIGEST=$(curl -sfI -H "Authorization: Bearer $TOKEN" -H "Accept: application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.v2+json, application/vnd.oci.image.manifest.v1+json" \
  "https://ghcr.io/v2/$REPO/manifests/$SHA" | tr -d '\r' | sed -n 's/^docker-content-digest: //Ip')
[[ $DIGEST == sha256:* ]] || { echo "Could not find the image's digest."; exit 1; }

echo "== Azure resources"
az deployment group create -g $GROUP -n "$NAME" -f infra/main.bicep -o none \
  -p adminId="$(az ad signed-in-user show --query id -o tsv)" image="ghcr.io/$REPO@$DIGEST"
get() { az deployment group show -g $GROUP -n "$NAME" --query "properties.outputs.$1.value" -o tsv | tr -d '\r'; }
SERVER=$(get server)

bash tools/publish-web.sh "$SERVER"

echo "== check"
curl -sf --retry 8 --retry-all-errors --max-time 60 "$SERVER/health"
echo
echo "Page:   $(get site)"
echo "Server: $SERVER"
echo "GitHub signs in as: $(get deployer)"
