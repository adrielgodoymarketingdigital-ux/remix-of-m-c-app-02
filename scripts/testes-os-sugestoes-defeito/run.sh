#!/usr/bin/env bash
# Sugestões de defeito (chips) do campo "Defeito Relatado" da OS. Sem banco e sem rede.
#   bash scripts/testes-os-sugestoes-defeito/run.sh
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
echo "== regras puras (src/lib/ordemServico/sugestoesDefeito.ts)"
deno test -A --no-check --no-lock "$AQUI/sugestoesDefeito.test.ts"
