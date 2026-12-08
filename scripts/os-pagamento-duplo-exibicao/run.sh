#!/usr/bin/env bash
# Prova do texto da forma de pagamento nas impressões da OS (Fase 3 do pagamento em duas formas e
# fix "nome da forma de pagamento e entrada"), dados fictícios, sem banco e sem rede:
#   1. gera as impressões (A4 Padrão, Tech, Personalizado n0-n3, cupom 80 mm, OSPrintLayout e os PDFs do jsPDF)
#      com o src de REF_ANTES e com o src atual;
#   2. mede no Chrome (mídia de impressão; desktop, Android e cupom 80 mm) e imprime em PDF contando as folhas;
#   3. compara (comparar.mjs): sai com erro se a OS de uma forma mudar além da linha da forma (ou de altura),
#      se alguma impressão ganhar folha ou se o cupom passar de 1 folha / da largura.
# Uso: bash scripts/os-pagamento-duplo-exibicao/run.sh [pasta-de-saída]
#   REF_ANTES=<commit> (padrão origin/main)   PLAYWRIGHT_PATH=<.../node_modules/playwright>   CHROME_PATH=<chrome>
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
SAIDA="${1:-$(mktemp -d)}"
REF_ANTES="${REF_ANTES:-origin/main}"
CACHE="$RAIZ/prova-cache.local/os-pagamento-duplo-exibicao"  # *.local está no .gitignore; dentro da raiz p/ achar node_modules
DIR="$RAIZ/scripts/os-pagamento-duplo-exibicao"
export PLAYWRIGHT_PATH="${PLAYWRIGHT_PATH:-$HOME/Downloads/teste-carencia/node_modules/playwright}"
mkdir -p "$SAIDA" "$CACHE"

empacotar() { # $1 = pasta src usada no alias @, $2 = saída .mjs
  "$RAIZ/node_modules/.bin/esbuild" "$DIR/gerar.tsx" \
    --bundle --platform=node --format=esm --jsx=automatic \
    --alias:jspdf="$RAIZ/node_modules/jspdf/dist/jspdf.es.min.js" --alias:@="$1" \
    --banner:js="import{createRequire as __cr}from'module';const require=__cr(import.meta.url);" \
    --outfile="$2" --log-level=warning
}
css() { # $1 = pasta src, $2 = saída .css (index.css compilado como no app)
  "$RAIZ/node_modules/.bin/tailwindcss" -i "$1/index.css" -c "$RAIZ/tailwind.config.ts" -o "$2" 2>/dev/null
}

rm -rf "$CACHE/antes-src" && mkdir -p "$CACHE/antes-src"
git -C "$RAIZ" archive "$REF_ANTES" src | tar -x -C "$CACHE/antes-src"

for lado in antes depois; do
  if [ "$lado" = antes ]; then SRC="$CACHE/antes-src/src"; else SRC="$RAIZ/src"; fi
  empacotar "$SRC" "$CACHE/$lado.mjs"
  css "$SRC" "$CACHE/$lado.css"
  rm -rf "${SAIDA:?}/$lado"
  (cd "$RAIZ" && node "$CACHE/$lado.mjs" "$SAIDA/$lado")
done

node "$DIR/medir.mjs" "$SAIDA/antes" "$CACHE/antes.css" "$CACHE/antes-src/src/components/ordens/ImpressaoOrdemServico.tsx" &
P1=$!
node "$DIR/medir.mjs" "$SAIDA/depois" "$CACHE/depois.css" "$RAIZ/src/components/ordens/ImpressaoOrdemServico.tsx" &
P2=$!
wait $P1; wait $P2

echo
node "$DIR/comparar.mjs" "$SAIDA/antes" "$SAIDA/depois"
echo "Arquivos em: $SAIDA  (antes|depois/html, pdf, pdf-html, png)"
