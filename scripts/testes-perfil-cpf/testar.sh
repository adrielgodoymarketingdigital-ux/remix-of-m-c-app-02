#!/usr/bin/env bash
# Perfil da loja com CPF: validação do CPF, formulário (resolver + o que o Salvar grava),
# render do formulário e impressões. Sem navegador, banco nem rede.
# Uso: bash scripts/testes-perfil-cpf/testar.sh
# (a parte da Edge Function: deno test supabase/functions/fiscal-empresa-criar/)
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
SAIDA="$RAIZ/prova-cache.local/testes-perfil-cpf"  # *.local está no .gitignore
mkdir -p "$SAIDA"
node "$RAIZ/scripts/testes-perfil-cpf/build.mjs" "$SAIDA/perfilCpf.test.mjs"
node --test "$SAIDA/perfilCpf.test.mjs"
