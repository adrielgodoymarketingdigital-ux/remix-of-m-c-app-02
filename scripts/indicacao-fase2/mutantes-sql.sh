#!/usr/bin/env bash
# Prova de que o teste PGlite da fase 2 pega erros na migração: estraga uma
# regra por vez, roda o teste e exige que FALHE. Restaura o arquivo no fim de
# cada um. Saída 0 = todos pegos; 1 = algum sobreviveu; 3 = base já vermelha.
# Uso (na raiz do repo):
#   PGLITE_DIR=/tmp/pg bash scripts/indicacao-fase2/mutantes-sql.sh
set -u
cd "$(git rev-parse --show-toplevel)"
: "${PGLITE_DIR:?defina PGLITE_DIR (pasta com @electric-sql/pglite@0.3.16)}"
MIG=supabase/migrations/20261211130000_indicacao_fase2_desconto_pix.sql
TESTE="node scripts/indicacao-fase2/teste-pglite.mjs"
sobreviventes=0
pegos=0
antes=$(shasum < "$MIG")

if ! $TESTE >/dev/null 2>&1; then
  echo "ABORTADO: o teste já falha sem mutação. Rode: PGLITE_DIR=$PGLITE_DIR $TESTE"
  exit 3
fi

mutar() { # nome arquivo de para
  local nome="$1" arq="$2" de="$3" para="$4"
  cp "$arq" "$arq.bak"
  if ! python3 -c 'import sys; p,a,b=sys.argv[1:]; s=open(p).read(); assert s.count(a)==1, "trecho não encontrado: "+a; open(p,"w").write(s.replace(a,b))' "$arq" "$de" "$para"; then
    mv "$arq.bak" "$arq"; echo "ERRO ao aplicar: $nome"; sobreviventes=$((sobreviventes+1)); return
  fi
  if $TESTE >/dev/null 2>&1; then
    echo "SOBREVIVEU: $nome"; sobreviventes=$((sobreviventes+1))
  else
    echo "pego:       $nome"; pegos=$((pegos+1))
  fi
  mv "$arq.bak" "$arq"
}

# ── trava de CPF ──
mutar "tira a trava de CPF do indicado_ativo" "$MIG" "
      AND NOT EXISTS (
        SELECT 1 FROM public.indicacoes i
        WHERE i.indicado_id = a.user_id
          AND public.indicacao_mesmo_cpf(i.indicado_id, i.indicador_id))" ""
mutar "renovação não paga vira CPF confiável" "$MIG" "        c.origem IN ('pix', 'cartao')
        OR" "        c.origem IN ('pix', 'cartao', 'pix_renovacao')
        OR"
mutar "renovação com PIX pendente vale (sem status paid)" "$MIG" "                AND p.user_id = c.user_id
                AND p.status = 'paid'))" "                AND p.user_id = c.user_id))"
mutar "renovação paga por OUTRA conta vale" "$MIG" "                AND p.user_id = c.user_id
                AND p.status = 'paid'))" "                AND p.status = 'paid'))"
mutar "registrar_cpf rebaixa pix para pix_renovacao" "$MIG" "    origem = CASE WHEN c.origem IN ('pix', 'cartao') THEN c.origem
                  ELSE EXCLUDED.origem END," "    origem = EXCLUDED.origem,"
mutar "registrar_cpf perde o pedido já pago" "$MIG" "      WHEN EXISTS (SELECT 1 FROM public.pagamentos_pix p
                   WHERE p.pagarme_order_id = c.pagarme_order_id
                     AND p.user_id = c.user_id
                     AND p.status = 'paid') THEN c.pagarme_order_id
" ""
mutar "CPF em texto aceito (CHECK do HMAC frouxo)" "$MIG" "CHECK (cpf_hmac ~ '^[0-9a-f]{64}\$')" "CHECK (length(cpf_hmac) > 0)"
mutar "renovação sem pedido aceita" "$MIG" "    CHECK (origem <> 'pix_renovacao' OR pagarme_order_id IS NOT NULL)" "    CHECK (true)"
# ── faixa / desconto ──
mutar "faixa errada (2 ativos = 10%)" "$MIG" "              WHEN p_ativos = 2  THEN 15" "              WHEN p_ativos = 2  THEN 10"
mutar "teto ignorado (5+ ativos = 25%)" "$MIG" "  SELECT CASE WHEN p_ativos >= 3 THEN 20" "  SELECT CASE WHEN p_ativos >= 5 THEN 25 WHEN p_ativos >= 3 THEN 20"
mutar "desconto no indicado (conta quem o indicou)" "$MIG" "      WHERE i.indicador_id = p_user_id
        AND public.indicacao_indicado_ativo(i.indicado_id)))" "      WHERE (i.indicador_id = p_user_id OR i.indicado_id = p_user_id)
        AND public.indicacao_indicado_ativo(i.indicado_id)))"
mutar "funcionário não zera" "$MIG" "    WHEN p_user_id IS NULL OR public.indicacao_eh_funcionario(p_user_id) THEN 0" "    WHEN p_user_id IS NULL THEN 0"
mutar "desconto conta indicado inativo" "$MIG" "      WHERE i.indicador_id = p_user_id
        AND public.indicacao_indicado_ativo(i.indicado_id)))" "      WHERE i.indicador_id = p_user_id))"
mutar "meu_resumo volta ao CASE local (faixa não centralizada)" "$MIG" "    public.indicacao_faixa(v_ativos)," "    CASE WHEN v_ativos >= 3 THEN 20 WHEN v_ativos = 2 THEN 15 WHEN v_ativos = 1 THEN 10 ELSE 0 END,"
# ── privilégios ──
mutar "GRANT de desconto_percentual para authenticated" "$MIG" "
COMMIT;" "
GRANT EXECUTE ON FUNCTION public.indicacao_desconto_percentual(uuid) TO authenticated;
COMMIT;"
mutar "GRANT de registrar_cpf para authenticated" "$MIG" "
COMMIT;" "
GRANT EXECUTE ON FUNCTION public.indicacao_registrar_cpf(uuid, text, text, text) TO authenticated;
COMMIT;"
mutar "sem REVOKE de anon/authenticated em desconto_percentual" "$MIG" "REVOKE EXECUTE ON FUNCTION public.indicacao_desconto_percentual(uuid)             FROM PUBLIC, anon, authenticated;" ""
mutar "sem REVOKE em indicacao_faixa" "$MIG" "REVOKE EXECUTE ON FUNCTION public.indicacao_faixa(integer)               FROM PUBLIC, anon, authenticated;" ""
mutar "sem GRANT para service_role" "$MIG" "GRANT  EXECUTE ON FUNCTION public.indicacao_desconto_percentual(uuid)             TO service_role;" "REVOKE EXECUTE ON FUNCTION public.indicacao_desconto_percentual(uuid) FROM service_role;"
mutar "authenticated lê indicacao_cpf" "$MIG" "REVOKE ALL ON public.indicacao_cpf FROM PUBLIC, anon, authenticated;" "REVOKE ALL ON public.indicacao_cpf FROM PUBLIC, anon;"
mutar "RLS desligada em indicacao_cpf" "$MIG" "ALTER TABLE public.indicacao_cpf ENABLE ROW LEVEL SECURITY;" ""
# ── pagamentos_pix ──
mutar "CHECK de coerência aceita final < 100" "$MIG" "             OR valor_centavos BETWEEN 100 AND valor_original_centavos);" "             OR valor_centavos <= valor_original_centavos);"
mutar "CHECK de coerência aceita final > original" "$MIG" "             OR valor_centavos BETWEEN 100 AND valor_original_centavos);" "             OR valor_centavos >= 100);"
mutar "CHECK de percentual aceita qualquer valor" "$MIG" "desconto_indicacao_percent IN (0, 10, 15, 20)" "desconto_indicacao_percent BETWEEN 0 AND 100"
mutar "CHECK de desconto_origem removido" "$MIG" "desconto_origem IS NULL OR desconto_origem IN ('indicacao', 'cupom', 'nenhum')" "true"
mutar "CHECK de centavos aceita negativo" "$MIG" "desconto_indicacao_centavos IS NULL OR desconto_indicacao_centavos >= 0" "true"
mutar "coluna nova com default (backfill implícito)" "$MIG" "  ADD COLUMN IF NOT EXISTS desconto_indicacao_centavos integer;" "  ADD COLUMN IF NOT EXISTS desconto_indicacao_centavos integer DEFAULT 0;"

depois=$(shasum < "$MIG")
if [ "$antes" != "$depois" ]; then echo "ERRO: a migração não voltou ao original"; exit 2; fi
echo
echo "$pegos pegos, $sobreviventes sobreviventes (de $((pegos+sobreviventes)))"
[ "$sobreviventes" -eq 0 ]
