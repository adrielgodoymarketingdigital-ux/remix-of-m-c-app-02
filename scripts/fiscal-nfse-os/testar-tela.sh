#!/usr/bin/env bash
# Testa o render da NFS-e da OS (fase 4 fiscal: seção da tela Fiscal e painel da OS): empacota
# tela.test.tsx com esbuild (alias @ -> src) e roda com node --test. Sem rede.
# Uso: bash scripts/fiscal-nfse-os/testar-tela.sh
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
SAIDA="$RAIZ/prova-cache.local/fiscal-nfse-os"  # *.local está no .gitignore
mkdir -p "$SAIDA"
"$RAIZ/node_modules/.bin/esbuild" "$RAIZ/scripts/fiscal-nfse-os/tela.test.tsx" \
  --bundle --platform=node --format=esm --jsx=automatic --alias:@="$RAIZ/src" \
  --banner:js="import{createRequire as __cr}from'module';const require=__cr(import.meta.url);" \
  --outfile="$SAIDA/tela.test.mjs" --log-level=warning
node --test "$SAIDA/tela.test.mjs"
