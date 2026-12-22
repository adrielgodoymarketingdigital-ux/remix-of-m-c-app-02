#!/usr/bin/env bash
# Testes de tela do "Cancelar NFS-e" (Parte C do fiscal): painel da OS e diálogo
# num DOM simulado (jsdom + testing-library). Sem banco, sem rede, sem Spedy.
# Não mexe no package.json: jsdom/testing-library numa pasta temporária.
#   bash scripts/testes-fiscal-cancelar-nfse/run.sh
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
RAIZ="$(cd "$AQUI/../.." && pwd)"
DEPS="${DEPS_TESTE_COMPRA:-${TMPDIR:-/tmp}/deps-teste-compra-varias-unidades}"
if [ ! -d "$DEPS/node_modules/jsdom" ]; then
  mkdir -p "$DEPS"
  (cd "$DEPS" && [ -f package.json ] || npm init -y >/dev/null)
  npm i --silent --prefix "$DEPS" jsdom@24.1.3 @testing-library/react@16.0.1 @testing-library/dom@10.4.0 @testing-library/user-event@14.5.2 >/dev/null
fi
node "$AQUI/build.mjs" "$RAIZ" "$DEPS"
node "$AQUI/run.cjs" "$DEPS"
