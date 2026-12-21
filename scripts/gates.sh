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

STARTED_DB=0
cleanup() {
  if [ "$STARTED_DB" -eq 1 ]; then
    "$DOCKER" compose stop db >/dev/null 2>&1 || true
    "$DOCKER" compose rm -f db >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

if [ -z "$("$DOCKER" compose ps -q db --status running 2>/dev/null || true)" ]; then
  echo "[catraca:gates] Iniciando PostgreSQL temporário para os gates..."
  "$DOCKER" compose up -d --wait db
  STARTED_DB=1
fi

echo "[catraca:gates] Construindo imagem do app..."
"$DOCKER" compose build app

echo "[catraca:gates] Preparando banco isolado catraca_test..."
"$DOCKER" compose exec -T db psql -U catraca -d postgres -tc "SELECT 1 FROM pg_database WHERE datname = 'catraca_test'" | grep -q 1 \
  || "$DOCKER" compose exec -T db psql -U catraca -d postgres -c "CREATE DATABASE catraca_test;"

echo "[catraca:gates] Executando typecheck, lint e testes automatizados..."
"$DOCKER" compose run --rm --no-deps \
  -e DATABASE_URL="postgres://catraca:catraca@db:5432/catraca_test" \
  -e GATEWAY_FAST_MIN_MS="60" \
  -e GATEWAY_FAST_MAX_MS="120" \
  -e GATEWAY_SLOW_MIN_MS="600" \
  -e GATEWAY_SLOW_MAX_MS="800" \
  app npm run gates

echo "[catraca:gates] Todos os gates passaram!"
