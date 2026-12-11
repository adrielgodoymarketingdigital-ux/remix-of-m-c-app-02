#!/usr/bin/env bash
# Prova de que os testes do PIX de renovação com desconto de indicação
# (_shared/descontoPixRenovacao.ts + as partes de _shared/descontoPix.ts que
# ele usa; create-pix-order-renovacao) pegam erros: estraga uma regra por vez,
# roda os testes e exige que FALHEM. Restaura no fim.
# Saída 0 = todos pegos; 1 = algum sobreviveu; 2 = arquivo não voltou; 3 = base já vermelha.
# Uso (na raiz do repo): bash scripts/indicacao-fase2/mutantes-desconto-pix-renovacao.sh
set -u
cd "$(git rev-parse --show-toplevel)"
REN=supabase/functions/_shared/descontoPixRenovacao.ts
BASE=supabase/functions/_shared/descontoPix.ts
TESTES="supabase/functions/_shared/descontoPixRenovacao.test.ts"
sobreviventes=0
pegos=0
antes=$(cat "$REN" "$BASE" | shasum)

# shellcheck disable=SC2086
if ! deno test --no-lock --no-check $TESTES >/dev/null 2>&1; then
  echo "ABORTADO: os testes já falham sem mutação. Rode: deno test --no-lock $TESTES"
  exit 3
fi

mutar() { # nome arquivo de para
  local nome="$1" arq="$2" de="$3" para="$4"
  cp "$arq" "$arq.bak"
  if ! python3 -c 'import sys; p,a,b=sys.argv[1:]; s=open(p).read(); assert s.count(a)==1, "trecho não encontrado: "+a; open(p,"w").write(s.replace(a,b))' "$arq" "$de" "$para"; then
    mv "$arq.bak" "$arq"; echo "ERRO ao aplicar: $nome"; sobreviventes=$((sobreviventes+1)); return
  fi
  # shellcheck disable=SC2086
  if deno test --no-lock --no-check $TESTES >/dev/null 2>&1; then
    echo "SOBREVIVEU: $nome"; sobreviventes=$((sobreviventes+1))
  else
    echo "pego:       $nome"; pegos=$((pegos+1))
  fi
  mv "$arq.bak" "$arq"
}

# ── faixa e CPF ──
mutar "registra o CPF ANTES do pedido (origem pix, sem pedido)" "$REN" "cpfDigits: e.cpfDigits, registrarCpf: false }, deps);" "cpfDigits: e.cpfDigits, registrarCpf: true }, deps);"
mutar "não registra o CPF depois do pedido" "$REN" "  await registrarCpfAposPedido({ userId: e.userId, cpfDigits: e.cpfDigits, orderId: pagarmeData.id }, deps);" ""
mutar "registra o CPF sem o pedido" "$REN" "cpfDigits: e.cpfDigits, orderId: pagarmeData.id }, deps);" "cpfDigits: e.cpfDigits, orderId: null as unknown as string }, deps);"
mutar "registra o CPF com origem pix (confiável sem pagar)" "$BASE" 'chave, origem: "pix_renovacao", orderId: params.orderId },' 'chave, origem: "pix", orderId: params.orderId },'
mutar "registra o CPF mesmo sem chave" "$BASE" '    if (!chave || chave.length < TAMANHO_MINIMO_CHAVE) return naoGravou("sem_chave");' '    if (!chave) return naoGravou("sem_chave");'
mutar "falha ao registrar o CPF derruba a venda" "$BASE" '    return naoGravou("indicacao_erro", e);' "    throw e;"
mutar "registro do CPF sem timeout" "$BASE" "  const ms = deps.timeoutRpcMs ?? TIMEOUT_RPC_INDICACAO_MS;
  const naoGravou" "  const ms = 60_000;
  const naoGravou"
mutar "erro do registro sem log" "$BASE" '    deps.log("Indicação: CPF da renovação não registrado (a venda segue)", { motivo, ...(e ? resumoErro(e) : {}) });' ""
mutar "registra o CPF antes do insert" "$REN" "  const gravado = await gravarPagamentoPix(" "  await registrarCpfAposPedido({ userId: e.userId, cpfDigits: e.cpfDigits, orderId: pagarmeData.id }, deps);
  const gravado = await gravarPagamentoPix("
mutar "faixa sem checar a chave" "$BASE" '    if (!chave || chave.length < TAMANHO_MINIMO_CHAVE) return semDesconto("sem_chave");' ""
mutar "erro da faixa derruba a venda" "$BASE" '    return semDesconto("indicacao_erro", e);' "    throw e;"
mutar "faixa sem timeout" "$BASE" "  return Promise.race([promessa, limite]).finally(() => clearTimeout(timer));" "  clearTimeout(timer); void limite.catch(() => {}); return Promise.race([promessa, new Promise<never>((_, r) => setTimeout(() => r(new Error(\"timeout\")), 60_000))]);"
mutar "log com o details do erro do banco" "$BASE" '  const b = (e ?? {}) as { code?: unknown; message?: unknown };' '  return { erro: JSON.stringify(e) };
  const b = (e ?? {}) as { code?: unknown; message?: unknown };'
# ── valor ──
mutar "Pagar.me recebe o valor-base (sem desconto)" "$REN" "  const amount = calculo.valorFinal;" "  const amount = calculo.valorBase;"
mutar "faixa ignorada (sempre 0)" "$REN" "{ base, plano, cupom: e.cupom, faixa }" "{ base, plano, cupom: e.cupom, faixa: 0 }"
mutar "cupom ignorado" "$REN" "{ base, plano, cupom: e.cupom, faixa }" "{ base, plano, cupom: null, faixa }"
mutar "falha do cálculo derruba a venda" "$BASE" '    log("Cálculo de desconto falhou — usando o cálculo antigo", resumoErro(e));' "    throw e;"
# ── metadata e resposta pública ──
mutar "metadata sem desconto_origem" "$REN" "      desconto_origem: calculo.descontoOrigem," ""
mutar "metadata com a faixa como número" "$REN" "      desconto_indicacao_percent: String(calculo.descontoIndicacaoPercent)," "      desconto_indicacao_percent: calculo.descontoIndicacaoPercent,"
mutar "metadata sem origem renovacao" "$REN" '      origem: "renovacao",
      desconto_origem' '      desconto_origem'
mutar "resposta pública com o bloco desconto (faixa)" "$REN" "      valor_final_centavos: amount,
    }," "      valor_final_centavos: amount,
      desconto: { origem: calculo.descontoOrigem, percentual: calculo.descontoIndicacaoPercent },
    },"
mutar "resposta pública com a faixa" "$REN" "      valor_original_centavos: calculo.valorBase," "      valor_original_centavos: calculo.valorBase,
      faixa: calculo.descontoIndicacaoPercent,"
mutar "resposta sem o valor original" "$REN" "      valor_original_centavos: calculo.valorBase," ""
mutar "resposta com o valor-base no lugar do final" "$REN" "      valor_final_centavos: amount," "      valor_final_centavos: calculo.valorBase,"
mutar "n8n/valor final devolvido errado" "$REN" "    valorFinalCentavos: amount," "    valorFinalCentavos: calculo.valorBase,"
# ── gravação ──
mutar "insert sem as colunas novas" "$REN" "    colunasDesconto(calculo)," "    {},"
mutar "erro do insert ignorado (comportamento antigo)" "$REN" "  if (!gravado.ok) {" "  if (false) {"
mutar "PIX sem registro devolve o QR" "$REN" "    throw new Error(MENSAGEM_PIX_SEM_REGISTRO);" ""
mutar "PIX sem registro sem origem no aviso" "$REN" '      origem: "renovacao",
    });' '    });'
mutar "PIX sem registro não cancela a cobrança" "$BASE" "  const cancelada = p.chargeId ? await deps.cancelarCobrancaPagarme(p.chargeId) : false;" "  const cancelada = false;"
mutar "PIX sem registro não avisa o admin" "$BASE" "  await deps.avisarAdmin({" "  ({"
mutar "sem nova tentativa" "$BASE" "  const segunda = await inserir(linhaBase);" "  const segunda = { error: primeira.error };"
# ── Pagar.me (comportamento de antes) ──
mutar "mensagem genérica da Pagar.me trocada" "$REN" '    throw new Error(pagarmeData?.message ?? "Erro ao criar cobrança PIX.");' '    throw new Error("Erro ao criar cobrança PIX.");'
mutar "sem QR segue em frente" "$REN" "  if (!qrCode) {" "  if (false) {"

depois=$(cat "$REN" "$BASE" | shasum)
if [ "$antes" != "$depois" ]; then echo "ERRO: os módulos não voltaram ao original"; exit 2; fi
echo
echo "$pegos pegos, $sobreviventes sobreviventes (de $((pegos+sobreviventes)))"
[ "$sobreviventes" -eq 0 ]
