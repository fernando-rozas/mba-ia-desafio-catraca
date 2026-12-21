#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

if command -v docker >/dev/null 2>&1; then
  DOCKER="docker"
elif [ -x "/Applications/Docker.app/Contents/Resources/bin/docker" ]; then
  DOCKER="/Applications/Docker.app/Contents/Resources/bin/docker"
else
  echo "Erro: docker não encontrado no PATH." >&2
  exit 1
fi

cd "$ROOT_DIR"

echo "[catraca] Subindo ambiente (PostgreSQL + App + migrations + seed)..."
"$DOCKER" compose up -d --build --wait

echo "[catraca] Ambiente pronto!"
echo "  WEB: http://localhost:3000"
echo "  API: http://localhost:3000"
