#!/usr/bin/env bash
# Prova de que os testes do pedido PIX logado com desconto de indicação
# (_shared/descontoPix.ts, usado pelo create-pix-order) pegam erros: estraga
# uma regra por vez, roda os testes e exige que FALHEM. Restaura no fim.
# Saída 0 = todos pegos; 1 = algum sobreviveu; 3 = base já vermelha.
# Uso (na raiz do repo): bash scripts/indicacao-fase2/mutantes-desconto-pix.sh
set -u
cd "$(git rev-parse --show-toplevel)"
MOD=supabase/functions/_shared/descontoPix.ts
TESTES="supabase/functions/_shared/descontoPix.test.ts"
sobreviventes=0
pegos=0
antes=$(shasum < "$MOD")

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

# ── indicação: chave, CPF, RPCs ──
mutar "sem checar a chave (segue com desconto sem chave)" "$MOD" '    if (!chave || chave.length < TAMANHO_MINIMO_CHAVE) return semDesconto("sem_chave");' ""
mutar "aceita chave curta" "$MOD" '    if (!chave || chave.length < TAMANHO_MINIMO_CHAVE) return semDesconto("sem_chave");' '    if (!chave) return semDesconto("sem_chave");'
mutar "não registra o CPF no pedido real" "$MOD" "    if (params.registrarCpf) {" "    if (false) {"
mutar "registra o CPF também ao simular" "$MOD" "    if (params.registrarCpf) {" "    if (true) {"
mutar "faixa antes de registrar o CPF" "$MOD" '    const res = await comTimeout(deps.rpc("indicacao_desconto_percentual", { p_user_id: params.userId }), ms);' '    const res = await comTimeout(deps.rpc("indicacao_desconto_percentual", { p_user_id: params.userId }), ms);
    if (params.registrarCpf) await deps.rpc("indicacao_registrar_cpf", { p_user_id: params.userId });'
mutar "registra com origem errada" "$MOD" 'chave, origem: "pix", orderId: null },' 'chave, origem: "pix_renovacao", orderId: null },'
mutar "ignora erro ao registrar o CPF" "$MOD" '      if (falha) return semDesconto(falha.motivo, falha.erro);' ""
mutar "ignora erro do banco no registro do CPF" "$MOD" '  if (reg.error) return { motivo: "registrar_cpf_falhou", erro: reg.error };' ""
mutar "erro da indicação derruba a venda" "$MOD" '    return semDesconto("indicacao_erro", e);' "    throw e;"
mutar "sem timeout nas RPCs (espera para sempre)" "$MOD" "  return Promise.race([promessa, limite]).finally(() => clearTimeout(timer));" "  clearTimeout(timer); void limite.catch(() => {}); return Promise.race([promessa, new Promise<never>((_, r) => setTimeout(() => r(new Error(\"timeout\")), 60_000))]);"
mutar "faixa pedida para outra conta" "$MOD" 'deps.rpc("indicacao_desconto_percentual", { p_user_id: params.userId })' 'deps.rpc("indicacao_desconto_percentual", { p_user_id: "outra" })'
mutar "log com o details do erro do banco" "$MOD" '  const b = (e ?? {}) as { code?: unknown; message?: unknown };' '  return { erro: JSON.stringify(e) };
  const b = (e ?? {}) as { code?: unknown; message?: unknown };'
# ── valor ──
mutar "falha do cálculo derruba a venda" "$MOD" '    log("Cálculo de desconto falhou — usando o cálculo antigo", resumoErro(e));' "    throw e;"
mutar "cupom de tipo desconhecido vira percentual" "$MOD" '  return { tipo: cupom.tipo === "percent" ? "percent" : "flat", valor: cupom.valor as number };' '  return { tipo: cupom.tipo === "flat" ? "flat" : "percent", valor: cupom.valor as number };'
mutar "cálculo antigo aceita cupom negativo (cobra acima do preço)" "$MOD" "  if (!Number.isFinite(desconto) || desconto < 0) return base;" "  if (!Number.isFinite(desconto)) return base;"
mutar "Pagar.me recebe o valor-base (sem desconto)" "$MOD" "  const amount = calculo.valorFinal;" "  const amount = calculo.valorBase;"
mutar "crédito pro-rata pelo preço do plano NOVO" "$MOD" "        creditAmount = Math.round((remainingDays / totalDays) * currentPrice);" "        creditAmount = Math.round((remainingDays / totalDays) * fullAmount);"
# ── gravação ──
mutar "colunas novas nunca gravadas" "$MOD" "  if (!c.calculoFase2) return {};" "  return {};"
mutar "colunas novas gravadas mesmo no cálculo antigo" "$MOD" "  if (!c.calculoFase2) return {};" ""
mutar "nova tentativa para qualquer erro" "$MOD" "  if (!temNovas || !erroDasColunasNovas(primeira.error)) return { ok: false, semColunasNovas: !temNovas };" "  if (!temNovas) return { ok: false, semColunasNovas: !temNovas };"
mutar "sem nova tentativa" "$MOD" "  const segunda = await inserir(linhaBase);" "  const segunda = { error: primeira.error };"
mutar "nova tentativa repete as colunas novas" "$MOD" "  const segunda = await inserir(linhaBase);" "  const segunda = await inserir({ ...linhaBase, ...colunasNovas });"
mutar "CHECK (23514) não dispara nova tentativa" "$MOD" ' || erro.code === "23514") return true;' ") return true;"
mutar "PIX sem registro devolve o QR (comportamento antigo)" "$MOD" "    throw new Error(MENSAGEM_PIX_SEM_REGISTRO);" ""
mutar "PIX sem registro não cancela a cobrança" "$MOD" "  const cancelada = p.chargeId ? await deps.cancelarCobrancaPagarme(p.chargeId) : false;" "  const cancelada = false;"
mutar "PIX sem registro não avisa o admin" "$MOD" "  await deps.avisarAdmin({" "  ({"
# ── pedido e resposta ──
mutar "metadata sem desconto_origem" "$MOD" "      desconto_origem: calculo.descontoOrigem," ""
mutar "metadata sem a faixa" "$MOD" "      desconto_indicacao_percent: String(calculo.descontoIndicacaoPercent)," ""
mutar "simular chama a Pagar.me e grava" "$MOD" "  if (e.simular) {" "  if (false && e.simular) {"
mutar "resposta sem o bloco desconto" "$MOD" "    ...upgrade,
    desconto: blocoDesconto(calculo),
  };" "    ...upgrade,
  };"
mutar "bloco desconto com a faixa no lugar dos centavos" "$MOD" "    centavos: c.descontoCentavos," "    centavos: c.descontoIndicacaoPercent,"

depois=$(shasum < "$MOD")
if [ "$antes" != "$depois" ]; then echo "ERRO: o módulo não voltou ao original"; exit 2; fi
echo
echo "$pegos pegos, $sobreviventes sobreviventes (de $((pegos+sobreviventes)))"
[ "$sobreviventes" -eq 0 ]
