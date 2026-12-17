#!/usr/bin/env bash
set -euo pipefail

# Expose Sandbox Studio privately to your Tailnet over automatic HTTPS
# using `tailscale serve`. Your server stays completely off the public internet.

PORT="${PORT:-4173}"
HTTPS_PORT="${TAILSCALE_HTTPS_PORT:-443}"

if ! command -v tailscale >/dev/null 2>&1; then
  echo "Error: tailscale CLI not found. Install Tailscale from https://tailscale.com/download"
  exit 1
fi

echo "Configuring Tailscale Serve: https://<your-machine>.ts.net:${HTTPS_PORT} -> http://127.0.0.1:${PORT}"
tailscale serve --bg --https="${HTTPS_PORT}" "http://127.0.0.1:${PORT}"

echo ""
echo "Active Tailscale Serve status:"
tailscale serve status

echo ""
echo "Tip: Set PUBLIC_ORIGIN in your .env to your https://<machine>.<tailnet>.ts.net URL"
echo "so copyable temporary-site share links use your Tailnet HTTPS domain."
