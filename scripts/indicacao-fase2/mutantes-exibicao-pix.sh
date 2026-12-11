#!/usr/bin/env bash
# Prova de que os testes da exibição do valor do PIX (src/lib/indicacao/
# exibicaoValorPix.ts, usado pelo PixCheckoutDialog) pegam erros: estraga uma
# regra por vez, roda os testes e exige que FALHEM. Restaura no fim.
# Saída 0 = todos pegos; 1 = algum sobreviveu; 2 = arquivo não voltou; 3 = base já vermelha.
# Uso (na raiz do repo): bash scripts/indicacao-fase2/mutantes-exibicao-pix.sh
set -u
cd "$(git rev-parse --show-toplevel)"
MOD=src/lib/indicacao/exibicaoValorPix.ts
TESTES=src/lib/indicacao/exibicaoValorPix.test.ts
sobreviventes=0
pegos=0
antes=$(shasum < "$MOD")

if ! node --test "$TESTES" >/dev/null 2>&1; then
  echo "ABORTADO: os testes já falham sem mutação. Rode: node --test $TESTES"
  exit 3
fi

mutar() { # nome de para
  local nome="$1" de="$2" para="$3"
  cp "$MOD" "$MOD.bak"
  if ! python3 -c 'import sys; p,a,b=sys.argv[1:]; s=open(p).read(); assert s.count(a)==1, "trecho não encontrado: "+a; open(p,"w").write(s.replace(a,b))' "$MOD" "$de" "$para"; then
    mv "$MOD.bak" "$MOD"; echo "ERRO ao aplicar: $nome"; sobreviventes=$((sobreviventes+1)); return
  fi
  if node --test "$TESTES" >/dev/null 2>&1; then
    echo "SOBREVIVEU: $nome"; sobreviventes=$((sobreviventes+1))
  else
    echo "pego:       $nome"; pegos=$((pegos+1))
  fi
  mv "$MOD.bak" "$MOD"
}

# ── formatação ──
mutar "aceita centavos quebrados" "!Number.isSafeInteger(centavos) || centavos < 0) return null;" "centavos < 0) return null;"
mutar "aceita negativo" "!Number.isSafeInteger(centavos) || centavos < 0) return null;" "!Number.isSafeInteger(centavos)) return null;"
mutar "sem zero à esquerda nos centavos" 'String(resto).padStart(2, "0")' "String(resto)"
mutar "sem separador de milhar" '.replace(/\B(?=(\d{3})+(?!\d))/g, ".")' ""
mutar "ponto no lugar da vírgula" '${milhar},${String' '${milhar}.${String'
mutar "espaço comum (quebra linha)" 'ESPACO_MOEDA = " "' 'ESPACO_MOEDA = " "'
mutar "float para dinheiro" "  const reais = Math.floor(centavos / 100);" "  const reais = Math.round(centavos / 100);"
# ── validação ──
mutar "centavos 0 vira valor válido" "Number.isSafeInteger(v) && v > 0;" "Number.isSafeInteger(v) && v >= 0;"
mutar "texto vira número" 'return typeof v === "number" && Number.isSafeInteger(v)' "return Number.isSafeInteger(Number(v))"
# ── textos ──
mutar "indicação sem a %" '`Desconto do programa de indicação (${percentual}%)`' '"Desconto do programa de indicação"'
mutar "% aceita texto" 'typeof percentual === "number" && Number.isInteger(percentual)' 'Number.isInteger(Number(percentual))'
mutar "% zero aparece" "percentual > 0 && percentual <= 100" "percentual >= 0 && percentual <= 100"
mutar "cupom com texto genérico" 'if (origem === "cupom") return "Desconto do cupom";' ""
mutar "origem desconhecida vira cupom" '  return "Desconto aplicado";
}' '  return "Desconto do cupom";
}'
# ── decisão ──
mutar "linha mesmo sem desconto (original = final)" "if (original === null || original <= final)" "if (original === null || original < final)"
mutar "linha nunca aparece" "if (original === null || original <= final)" "if (true)"
mutar "valor do desconto = original" "valor: formatarCentavos(original - final) as string," "valor: formatarCentavos(original) as string,"
mutar "logado mostra a base no lugar do final" "return montar(final, d.valor_base_centavos, textoDesconto(d.origem, d.percentual));" "return montar(d.valor_base_centavos, d.valor_base_centavos, textoDesconto(d.origem, d.percentual));"
mutar "logado ignora desconto.centavos" "if (!d || !centavosValidos(d.centavos) || !centavosValidos(d.valor_base_centavos))" "if (!d || !centavosValidos(d.valor_base_centavos))"
mutar "logado sem o valor final quando falta o desconto" 'return montar(final, null, "");' "return null;"
mutar "renovação revela a origem" 'return montar(final, original, "Desconto aplicado");' "return montar(final, original, textoDesconto(objeto(r.desconto)?.origem, objeto(r.desconto)?.percentual));"
mutar "renovação lê plan.amount_cents" "    const final = r.valor_final_centavos;" "    const final = r.valor_final_centavos ?? objeto(r.plan)?.amount_cents;"
mutar "renovação lança com original estranho" "const original = centavosValidos(r.valor_original_centavos) ? r.valor_original_centavos : null;" "const original = r.valor_original_centavos as number;"
mutar "resposta nula lança" "  if (!r) return null;" ""

depois=$(shasum < "$MOD")
if [ "$antes" != "$depois" ]; then echo "ERRO: o módulo não voltou ao original"; exit 2; fi
echo
echo "$pegos pegos, $sobreviventes sobreviventes (de $((pegos+sobreviventes)))"
[ "$sobreviventes" -eq 0 ]
