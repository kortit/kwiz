#!/usr/bin/env bash
# Checks, builds and puts Kwiz online. Needs `az login`. Usage: bash tools/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1 PYTHONIOENCODING=utf-8 PYTHONUTF8=1
GROUP=kwiz-rg
TAG=$(date -u +%Y%m%d-%H%M%S)

npx tsc --noEmit
npx vitest run
npm run -s build:server

echo "== server image $TAG"
REGISTRY=$(az acr list -g $GROUP --query '[0].name' -o tsv)
rm -rf dist/image && mkdir -p dist/image
cp dist/server/main.js apps/server/Dockerfile dist/image/
az acr build -r "$REGISTRY" -t "kwiz-server:$TAG" --platform linux/amd64 --no-logs -o none dist/image

echo "== Azure resources"
az deployment group create -g $GROUP -n "kwiz-$TAG" -f infra/main.bicep -o none \
  -p adminId="$(az ad signed-in-user show --query id -o tsv)" tag="$TAG"
get() { az deployment group show -g $GROUP -n "kwiz-$TAG" --query "properties.outputs.$1.value" -o tsv | tr -d '\r'; }
SERVER=$(get server)
SITE=$(get site)

echo "== page"
VITE_SERVER="$SERVER" npm run -s build:web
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
