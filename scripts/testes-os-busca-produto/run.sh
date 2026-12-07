#!/usr/bin/env bash
# Busca de produto/peça da OS (fix/os-busca-produto-recarregar). Sem banco de produção e sem rede.
#   bash scripts/testes-os-busca-produto/run.sh
# Tela (Playwright, dialogs reais com Supabase simulado): ver o cabeçalho de tela.playwright.mjs.
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
RAIZ="$(cd "$AQUI/../.." && pwd)"
TMP="$(mktemp -d)"
echo "== 1. regras puras (src/lib/produtos/carregamentoItens.ts)"
deno test -A --no-check --no-lock "$RAIZ/src/lib/produtos/carregamentoItens.test.ts"
echo "== 2. diagnóstico: os 6 cenários no hook de origin/main e no da branch"
node "$AQUI/empacotar.mjs" "$TMP/hook-base.mjs" origin/main >/dev/null
node "$AQUI/empacotar.mjs" "$TMP/hook-branch.mjs" >/dev/null
echo "-- origin/main"; node "$AQUI/diagnostico.mjs" "$TMP/hook-base.mjs"
echo "-- branch";      node "$AQUI/diagnostico.mjs" "$TMP/hook-branch.mjs"
echo "== 3. fluxo da branch (hook real + renovação de sessão do Selecionador)"
HOOK="$TMP/hook-branch.mjs" node --test "$AQUI/hook.test.mjs"
