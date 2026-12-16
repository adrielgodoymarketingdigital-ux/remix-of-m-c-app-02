#!/usr/bin/env bash
# Testa o render da seção "Conexão com o emissor" (etapa 3 fiscal): empacota
# tela.test.tsx com esbuild (alias @ -> src) e roda com node --test. Sem rede.
# Uso: bash scripts/fiscal-etapa3/testar-tela.sh
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
SAIDA="$RAIZ/prova-cache.local/fiscal-etapa3"  # *.local está no .gitignore
mkdir -p "$SAIDA"
"$RAIZ/node_modules/.bin/esbuild" "$RAIZ/scripts/fiscal-etapa3/tela.test.tsx" \
  --bundle --platform=node --format=esm --jsx=automatic --alias:@="$RAIZ/src" \
  --banner:js="import{createRequire as __cr}from'module';const require=__cr(import.meta.url);" \
  --outfile="$SAIDA/tela.test.mjs" --log-level=warning
node --test "$SAIDA/tela.test.mjs"
