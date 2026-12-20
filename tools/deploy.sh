#!/usr/bin/env bash
# Puts the pushed version of Kwiz online. Needs `az login` and `gh auth login`. Usage: bash tools/deploy.sh
# GitHub tests each push and builds its server image; this script waits for that image.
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
  RUN=$(gh run list -w image.yml -c "$SHA" --json databaseId --jq '.[0].databaseId // empty')
  [ -n "$RUN" ] && break
  sleep 2
done
[ -n "$RUN" ] || { echo "GitHub has not started building this version."; exit 1; }
gh run watch "$RUN" --exit-status -i 5 > /dev/null || { echo "The build failed: gh run view $RUN --log-failed"; exit 1; }

echo "== Azure resources"
az deployment group create -g $GROUP -n "$NAME" -f infra/main.bicep -o none \
  -p adminId="$(az ad signed-in-user show --query id -o tsv)" image="ghcr.io/kortit/kwiz-server:$SHA"
get() { az deployment group show -g $GROUP -n "$NAME" --query "properties.outputs.$1.value" -o tsv | tr -d '\r'; }
SERVER=$(get server)
SITE=$(get site)
CLIENT_ID=$(tr -d '[:space:]' < infra/google-client-id)

echo "== page"
VITE_SERVER="$SERVER" VITE_GOOGLE_CLIENT_ID="$CLIENT_ID" npm run -s build:web
cat > dist/web/staticwebapp.config.json <<EOF
{
  "globalHeaders": {
    "Content-Security-Policy": "default-src 'self'; connect-src 'self' $SERVER ${SERVER/https/wss}; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()"
  },
  "routes": [
    { "route": "/assets/*", "headers": { "Cache-Control": "public, max-age=31536000, immutable" } },
    { "route": "/img/*", "headers": { "Cache-Control": "public, max-age=86400" } }
  ]
}
EOF
SWA_CLI_DEPLOYMENT_TOKEN=$(az staticwebapp secrets list -n kwiz -g $GROUP --query properties.apiKey -o tsv | tr -d '\r') \
  npx -y @azure/static-web-apps-cli@2 deploy dist/web --env production --no-use-keychain

echo "== check"
curl -sf --retry 8 --retry-all-errors --max-time 60 "$SERVER/health"
echo
echo "Page:   $SITE"
echo "Server: $SERVER"
