#!/usr/bin/env bash
# Builds the page for a given server and publishes it. Usage: bash tools/publish-web.sh <server url> <static site name>
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
GROUP=kwiz-rg SERVER=${1:?server url} SITE=${2:?static site name}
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
SWA_CLI_DEPLOYMENT_TOKEN=$(az staticwebapp secrets list -n "$SITE" -g $GROUP --query properties.apiKey -o tsv | tr -d '\r') \
  npx -y @azure/static-web-apps-cli@2.1.0 deploy dist/web --env production --no-use-keychain
