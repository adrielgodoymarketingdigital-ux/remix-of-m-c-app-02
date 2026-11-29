#!/usr/bin/env bash
# Sugestões de defeito (chips) do campo "Defeito Relatado" da OS. Sem banco de produção e sem rede.
#   bash scripts/testes-os-sugestoes-defeito/run.sh
#   PGLITE_DIR=/tmp/pg bash scripts/testes-os-sugestoes-defeito/run.sh     (inclui o teste da migration)
# Tela (Playwright, dialogs reais com Supabase simulado): ver o cabeçalho de tela.playwright.mjs.
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
RAIZ="$(cd "$AQUI/../.." && pwd)"
echo "== 1. regras puras (src/lib/ordemServico/sugestoesDefeito.ts)"
deno test -A --no-check --no-lock "$AQUI/sugestoesDefeito.test.ts"
if [ -n "${PGLITE_DIR:-}" ]; then
  echo "== 2. migration 20261129120000 no PGlite (npm i --prefix \$PGLITE_DIR @electric-sql/pglite@0.3.16)"
  node "$RAIZ/scripts/os-sugestoes-defeito/teste-pglite.mjs"
else
  echo "== 2. migration: pulado (defina PGLITE_DIR)"
fi
