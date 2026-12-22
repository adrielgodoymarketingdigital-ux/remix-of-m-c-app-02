#!/usr/bin/env bash
# Salvar a OS com a peça separada renomeada: o nome novo vai na gravação, com as
# marcas avulso/separado_da_linha, sem estoque; e o save é o mesmo de antes.
#   bash scripts/testes-os-nome-peca/salvar.sh      (REF_ANTES padrão origin/main)
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
RAIZ="$(cd "$AQUI/../.." && pwd)"
SAIDA="${TMPDIR:-/tmp}/teste-os-nome-peca-salvar"
node "$AQUI/salvar.build.mjs" "$RAIZ" "$SAIDA" "${REF_ANTES:-origin/main}"
SALVAR_BUNDLES="$SAIDA" deno test --no-check --no-lock --allow-env --allow-read "$AQUI/salvar.test.ts"
