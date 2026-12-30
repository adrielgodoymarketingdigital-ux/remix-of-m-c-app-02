#!/usr/bin/env bash
# Salvar a OS não apaga os dados fiscais da peça.
#   bash scripts/testes-os-dados-fiscais-item/run.sh      (REF_ANTES padrão b140f27)
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
RAIZ="$(cd "$AQUI/../.." && pwd)"
SAIDA="${TMPDIR:-/tmp}/teste-os-dados-fiscais-item"
node "$AQUI/build.mjs" "$RAIZ" "$SAIDA" "${REF_ANTES:-b140f27}"
SALVAR_BUNDLES="$SAIDA" deno test --no-check --no-lock --allow-env --allow-read "$AQUI/salvar.test.ts"
