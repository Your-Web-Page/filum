#!/usr/bin/env bash
# Asks Dokploy to deploy the image the last push to main pushed (:latest).
#
# One repository variable, DOKPLOY_WEBHOOK: the webhook URL from the service's
# Deployments tab (https://<your-dokploy>/api/deploy/<token>). Nothing else is
# needed, and without it this says so and stops.
#
# The webhook takes the push it would have received from the branch it watches,
# so that branch has to be the one below: main, as this repository's is.
set -euo pipefail

if [ -z "${DOKPLOY_WEBHOOK:-}" ]; then
  echo "::notice::Set the DOKPLOY_WEBHOOK repository variable to your Dokploy service's webhook URL (its Deployments tab). Nothing was deployed."
  exit 0
fi

answer=$(mktemp)
code=$(curl -sS -o "$answer" -w '%{http_code}' -X POST "${DOKPLOY_WEBHOOK}" \
  -H 'Content-Type: application/json' \
  -H 'X-GitHub-Event: push' \
  -d '{"ref":"refs/heads/main"}')
echo "Dokploy answered ${code}"
cat "$answer" || true
echo
rm -f "$answer"

case "$code" in
2??)
  echo "Dokploy is deploying"
  ;;
*)
  echo "::error::Dokploy did not start a deployment (HTTP ${code}); its answer above says why. A compose needs Auto Deploy turned on in its General tab, and its branch set to main — the webhook URL is the one its Deployments tab shows."
  exit 1
  ;;
esac
