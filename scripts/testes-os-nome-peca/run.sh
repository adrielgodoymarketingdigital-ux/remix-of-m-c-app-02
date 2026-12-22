#!/usr/bin/env bash
# Testes do "nome da peça separada": regras puras, componentes (jsdom) e documentos.
# Não usa banco. Não mexe no package.json: jsdom/testing-library numa pasta temporária.
#   bash scripts/testes-os-nome-peca/run.sh
# A função SQL tem teste próprio (PGlite): ver nomePeca.pglite.test.ts.
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
RAIZ="$(cd "$AQUI/../.." && pwd)"
DEPS="${DEPS_TESTE_COMPRA:-${TMPDIR:-/tmp}/deps-teste-compra-varias-unidades}"
if [ ! -d "$DEPS/node_modules/jsdom" ]; then
  mkdir -p "$DEPS"
  (cd "$DEPS" && [ -f package.json ] || npm init -y >/dev/null)
  npm i --silent --prefix "$DEPS" jsdom@24.1.3 @testing-library/react@16.0.1 @testing-library/dom@10.4.0 @testing-library/user-event@14.5.2 >/dev/null
fi
node --test "$AQUI/regras.test.ts"
node "$AQUI/build.mjs" "$RAIZ" "$DEPS"
node "$AQUI/run.cjs" "$DEPS" componentes
node "$AQUI/run.cjs" "$DEPS" documentos
