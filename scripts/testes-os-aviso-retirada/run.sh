#!/usr/bin/env bash
# Retirada prevista da OS + popup de aviso — lógica pura, sem banco e sem rede.
#   bash scripts/testes-os-aviso-retirada/run.sh
# Roda no fuso de Brasília (o dos clientes); o 1º teste confere o fuso.
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
echo "== lógica pura (TZ=America/Sao_Paulo)"
TZ=America/Sao_Paulo deno test --no-check --no-lock "$AQUI/avisoRetirada.test.ts"
echo "== migration no PGlite (opcional: PGLITE_PATH=<.../@electric-sql/pglite/dist/index.js>)"
if [ -n "${PGLITE_PATH:-}" ]; then node "$AQUI/migration.pglite.mjs"; else echo "(pulado: sem PGLITE_PATH)"; fi
