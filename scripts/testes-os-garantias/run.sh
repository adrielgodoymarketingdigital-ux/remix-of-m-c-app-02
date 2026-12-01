#!/usr/bin/env bash
# Aba "Garantias" da OS — lógica pura, sem banco e sem rede.
#   bash scripts/testes-os-garantias/run.sh
# Roda em dois fusos: o resultado não pode depender do fuso do aparelho.
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
for fuso in America/Sao_Paulo UTC Asia/Tokyo; do
  echo "== lógica pura (TZ=$fuso)"
  TZ=$fuso deno test --no-check --no-lock "$AQUI/garantiaOS.test.ts"
done
echo "== tela (opcional: vite na porta 8241 + PLAYWRIGHT_PATH; capturas em \$CAPTURAS)"
if [ -n "${PLAYWRIGHT_PATH:-}" ]; then node "$AQUI/tela.playwright.mjs" "${CAPTURAS:-${TMPDIR:-/tmp}/capturas-os-garantias}" "${NAVEGADOR:-ambos}"; else echo "(pulado: sem PLAYWRIGHT_PATH)"; fi
