#!/usr/bin/env bash
# Ocultar itens do Catálogo de Dispositivos na criação de OS. Sem banco de produção e sem rede.
#   bash scripts/testes-catalogo-ocultar/run.sh
#   PGLITE_DIR=/tmp/pg bash scripts/testes-catalogo-ocultar/run.sh     (inclui o teste da migration)
# Tela (Playwright, componentes reais com Supabase simulado): ver o cabeçalho de tela.playwright.mjs.
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
RAIZ="$(cd "$AQUI/../.." && pwd)"
echo "== 1. regras puras (src/lib/ordemServico/catalogoOcultos.ts)"
deno test --no-check --no-lock "$AQUI/catalogoOcultos.test.ts"
if [ -n "${PGLITE_DIR:-}" ]; then
  echo "== 2. migration 20261130120000 no PGlite"
  node "$RAIZ/scripts/catalogo-dispositivos-ocultar/teste-pglite.mjs"
else
  echo "== 2. migration: pulado (defina PGLITE_DIR)"
fi
