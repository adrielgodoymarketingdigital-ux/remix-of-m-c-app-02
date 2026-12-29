-- =====================================================================
-- Extrato: movimentos do dono (retirada, aplicação, resgate, rendimento).
-- ADITIVA, reexecutável, numa transação só. Sem DROP, DELETE ou UPDATE.
-- NUNCA aplicar com `supabase db push`: colar no SQL Editor.
--
-- 1) extrato_lancamentos_manuais ganha 3 colunas NULLABLE:
--      natureza       NULL = lançamento manual/balanço, igual a antes;
--      periodo_inicio e periodo_fim: a que dias o rendimento se refere
--                     (`data` continua sendo o dia em que o dinheiro caiu).
--    conta_no_saldo segue valendo só para o Saldo do Extrato:
--      rendimento true  = caiu na conta da loja; false = ficou na aplicação;
--      demais     false = o valor já tinha saído (ou entrado) no saldo.
-- 2) fn_extrato_eventos_raw: só o bloco 8 muda (origem e descrição quando
--    natureza não é NULL). Mesma assinatura. Valor, data, tipo e
--    conta_no_saldo não mudam para linha nenhuma. A migration PARA se a
--    função em produção não for a de 20261208120000 (nem a desta migration).
-- 3) fn_aplicacoes_resumo: totais por mês (SECURITY INVOKER: vale a RLS da
--    tabela). RLS e permissões da tabela não mudam; _zerar_catalogo também
--    não (a tabela já está lá, por inteiro).
-- Conferência e reversão: scripts/financeiro-rendimento/.
-- =====================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ---------- 0. trava: só substitui a função que conhecemos ---------------
DO $$
DECLARE
  v_corpo text;
BEGIN
  SELECT md5(p.prosrc) INTO v_corpo
  FROM pg_proc p
  WHERE p.oid = to_regprocedure('public.fn_extrato_eventos_raw(uuid,uuid,boolean,date,date)');
  IF v_corpo IS NULL OR v_corpo NOT IN ('d19a676635055d22d59a3abf25fe9181', 'b00c16857ad92eb5f58deacfdcc7dbda') THEN
    RAISE EXCEPTION 'fn_extrato_eventos_raw em producao e diferente da esperada (md5 %). Nada foi alterado.', v_corpo;
  END IF;
END $$;

-- ---------- 1. colunas ---------------------------------------------------
ALTER TABLE public.extrato_lancamentos_manuais
  ADD COLUMN IF NOT EXISTS natureza text,
  ADD COLUMN IF NOT EXISTS periodo_inicio date,
  ADD COLUMN IF NOT EXISTS periodo_fim date;

COMMENT ON COLUMN public.extrato_lancamentos_manuais.natureza IS
  'Movimento do dono: retirada, aplicacao, resgate ou rendimento. NULL = lançamento manual ou balanço (comportamento original).';
COMMENT ON COLUMN public.extrato_lancamentos_manuais.periodo_inicio IS
  'Rendimento: primeiro dia a que se refere. NULL nos demais.';
COMMENT ON COLUMN public.extrato_lancamentos_manuais.periodo_fim IS
  'Rendimento: último dia a que se refere. NULL nos demais.';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'extrato_lancamentos_natureza_chk'
                 AND conrelid = 'public.extrato_lancamentos_manuais'::regclass) THEN
    ALTER TABLE public.extrato_lancamentos_manuais ADD CONSTRAINT extrato_lancamentos_natureza_chk
      CHECK (natureza IS NULL
             OR (categoria = 'manual'
                 AND ((natureza IN ('retirada', 'aplicacao') AND tipo = 'saida')
                      OR (natureza IN ('resgate', 'rendimento') AND tipo = 'entrada'))));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'extrato_lancamentos_periodo_chk'
                 AND conrelid = 'public.extrato_lancamentos_manuais'::regclass) THEN
    ALTER TABLE public.extrato_lancamentos_manuais ADD CONSTRAINT extrato_lancamentos_periodo_chk
      CHECK ((periodo_inicio IS NULL AND periodo_fim IS NULL)
             OR (natureza IS NOT NULL AND natureza = 'rendimento'
                 AND periodo_inicio IS NOT NULL AND periodo_fim IS NOT NULL
                 AND periodo_inicio <= periodo_fim));
  END IF;
END $$;

-- ---------- 2. Extrato: bloco 8 reconhece os movimentos do dono ----------
CREATE OR REPLACE FUNCTION public.fn_extrato_eventos_raw(p_user_id uuid, p_empresa_id uuid, p_is_filial boolean, p_data_inicio date DEFAULT NULL::date, p_data_fim date DEFAULT NULL::date)
 RETURNS TABLE(data date, tipo text, origem text, valor numeric, descricao text, referencia_id uuid, conta_no_saldo boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT (auth.uid() = p_user_id OR public.is_funcionario_of(p_user_id)) THEN
    RAISE EXCEPTION 'Acesso negado ao extrato financeiro deste usuário';
  END IF;

  RETURN QUERY
  WITH eventos AS (

    -- 1) VENDAS DO PDV (entrada) — inalterado, sempre conta no saldo.
    SELECT
      (v.data AT TIME ZONE 'America/Sao_Paulo')::date AS data,
      'entrada'::text AS tipo,
      'venda_pdv'::text AS origem,
      GREATEST(
        COALESCE(v.total, 0)
          - COALESCE(v.valor_desconto_manual, 0)
          - COALESCE(v.valor_desconto_cupom, 0)
          - COALESCE(v.valor_troca, 0) -- aparelho recebido na troca: pagamento em espécie, não entra no caixa
          - (CASE WHEN v.segunda_forma_pagamento = 'a_receber' AND COALESCE(v.valor_segunda_forma, 0) > 0
                  THEN v.valor_segunda_forma ELSE 0 END),
        0
      ) AS valor,
      COALESCE(NULLIF(v.observacoes, ''), 'Venda') AS descricao,
      v.id AS referencia_id,
      true AS conta_no_saldo
    FROM public.vendas v
    WHERE v.user_id = p_user_id
      AND (p_empresa_id IS NULL OR (
            CASE WHEN p_is_filial THEN v.empresa_id = p_empresa_id
                 ELSE (v.empresa_id = p_empresa_id OR v.empresa_id IS NULL) END
          ))
      AND v.deleted_at IS NULL
      AND COALESCE(v.cancelada, false) = false
      AND (p_data_inicio IS NULL OR (v.data AT TIME ZONE 'America/Sao_Paulo')::date >= p_data_inicio)
      AND (p_data_fim IS NULL OR (v.data AT TIME ZONE 'America/Sao_Paulo')::date <= p_data_fim)
      AND (
        (v.forma_pagamento::text IN ('a_receber', 'a_prazo') AND v.recebido = true)
        OR (v.forma_pagamento::text NOT IN ('a_receber', 'a_prazo') AND COALESCE(v.parcela_numero, 1) <= 1)
      )
      AND (v.observacoes IS NULL OR v.observacoes <> 'pagamento_duplo_secundario')
      AND (v.observacoes IS NULL OR v.observacoes NOT LIKE '%utilizado na OS%')
      AND v.peca_id IS NULL

    UNION ALL

    -- 2) VENDAS AVULSAS (entrada) — inalterado, sempre conta no saldo.
    SELECT
      (va.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
      'entrada',
      'venda_avulsa',
      COALESCE(va.valor, 0),
      COALESCE(NULLIF(va.descricao, ''), 'Venda avulsa'),
      va.id,
      true
    FROM public.vendas_avulsas va
    WHERE va.user_id = p_user_id
      AND va.deleted_at IS NULL
      AND (p_data_inicio IS NULL OR (va.created_at AT TIME ZONE 'America/Sao_Paulo')::date >= p_data_inicio)
      AND (p_data_fim IS NULL OR (va.created_at AT TIME ZONE 'America/Sao_Paulo')::date <= p_data_fim)

    UNION ALL

    -- 3) SERVIÇOS AVULSOS (entrada) — inalterado, sempre conta no saldo.
    SELECT
      (sa.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
      'entrada',
      'servico_avulso',
      COALESCE(sa.preco, 0),
      'Serviço avulso: ' || sa.nome,
      sa.id,
      true
    FROM public.servicos_avulsos sa
    WHERE sa.user_id = p_user_id
      AND (p_empresa_id IS NULL OR (
            CASE WHEN p_is_filial THEN sa.empresa_id = p_empresa_id
                 ELSE (sa.empresa_id = p_empresa_id OR sa.empresa_id IS NULL) END
          ))
      AND sa.status IN ('finalizado', 'entregue', 'garantia')
      AND (p_data_inicio IS NULL OR (sa.created_at AT TIME ZONE 'America/Sao_Paulo')::date >= p_data_inicio)
      AND (p_data_fim IS NULL OR (sa.created_at AT TIME ZONE 'America/Sao_Paulo')::date <= p_data_fim)

    UNION ALL

    -- 4) ORDENS DE SERVIÇO ENTREGUES (entrada) — sempre conta no saldo.
    -- MUDOU (os_pagamento_duplo_base): 1º WHEN novo para o saldo pago em DUAS
    -- formas com uma fatia a prazo; enquanto a conta da OS não for quitada, só
    -- essa fatia fica de fora. OS sem 2ª forma nunca entra nele: os outros WHEN
    -- ficam byte a byte iguais. Réplica de getValorFaturavelOS (vendasFinanceiras.ts).
    SELECT
      os.data_caixa AS data,
      'entrada',
      'ordem_servico',
      CASE
        WHEN os.segunda_forma_pagamento IS NOT NULL
             AND COALESCE(os.valor_segunda_forma, 0) > 0
             AND (os.avarias -> 'dados_pagamento' ->> 'saldo_cancelado')::boolean IS NOT TRUE
             AND (COALESCE(NULLIF(os.avarias -> 'dados_pagamento' ->> 'forma', ''), os.forma_pagamento::text, '') IN ('a_prazo', 'a_receber')
                  OR os.segunda_forma_pagamento::text IN ('a_prazo', 'a_receber'))
          THEN CASE
            WHEN c.status IS NOT NULL AND c.status::text <> 'pendente' THEN os.total
            ELSE os.total - (
              WITH r AS (
                SELECT GREATEST(0, GREATEST(os.total, 0)
                         - LEAST(GREATEST(COALESCE((os.avarias -> 'dados_pagamento' ->> 'entrada')::numeric, 0), 0), GREATEST(os.total, 0))) AS saldo
              )
              SELECT CASE WHEN os.segunda_forma_pagamento::text IN ('a_prazo', 'a_receber')
                          THEN LEAST(os.valor_segunda_forma, r.saldo)
                          ELSE r.saldo - LEAST(os.valor_segunda_forma, r.saldo) END
              FROM r
            )
          END
        WHEN COALESCE(os.avarias -> 'dados_pagamento' ->> 'forma', os.forma_pagamento::text, '') IN ('a_prazo', 'a_receber')
             AND COALESCE((os.avarias -> 'dados_pagamento' ->> 'entrada')::numeric, 0) <= 0
          THEN CASE WHEN c.status IS NULL OR c.status::text = 'pendente' THEN 0 ELSE os.total END
        WHEN os.avarias -> 'dados_pagamento' IS NULL
             OR COALESCE((os.avarias -> 'dados_pagamento' ->> 'entrada')::numeric, 0) <= 0
          THEN os.total
        WHEN (os.avarias -> 'dados_pagamento' ->> 'saldo_cancelado')::boolean IS TRUE
          THEN (os.avarias -> 'dados_pagamento' ->> 'entrada')::numeric
        WHEN c.status::text = 'pendente'
          THEN (os.avarias -> 'dados_pagamento' ->> 'entrada')::numeric
        ELSE os.total
      END AS valor,
      'OS ' || os.numero_os,
      os.id,
      true
    FROM public.ordens_servico os
    LEFT JOIN public.contas c
      ON c.os_numero = os.numero_os AND c.user_id = os.user_id AND c.tipo = 'receber'
    WHERE os.user_id = p_user_id
      AND (p_empresa_id IS NULL OR (
            CASE WHEN p_is_filial THEN os.empresa_id = p_empresa_id
                 ELSE (os.empresa_id = p_empresa_id OR os.empresa_id IS NULL) END
          ))
      AND os.deleted_at IS NULL
      AND os.status IN ('entregue', 'finalizado', 'garantia')
      AND os.data_caixa IS NOT NULL
      AND (p_data_inicio IS NULL OR os.data_caixa >= p_data_inicio)
      AND (p_data_fim IS NULL OR os.data_caixa <= p_data_fim)

    UNION ALL

    -- 5) CONTAS A RECEBER QUITADAS (entrada) — inalterado, sempre conta no saldo.
    SELECT
      c.data_pagamento AS data,
      'entrada',
      'conta_receber',
      COALESCE(NULLIF(c.valor_pago, 0), c.valor, 0),
      COALESCE(NULLIF(c.nome, ''), NULLIF(c.descricao, ''), 'Conta a receber'),
      c.id,
      true
    FROM public.contas c
    WHERE c.user_id = p_user_id
      AND (p_empresa_id IS NULL OR (
            CASE WHEN p_is_filial THEN c.empresa_id = p_empresa_id
                 ELSE (c.empresa_id = p_empresa_id OR c.empresa_id IS NULL) END
          ))
      AND c.tipo = 'receber'
      AND c.status::text = 'recebido'
      AND c.data_pagamento IS NOT NULL
      AND c.os_numero IS NULL
      AND (c.descricao IS NULL OR c.descricao NOT LIKE 'venda_id:%')
      AND (p_data_inicio IS NULL OR c.data_pagamento >= p_data_inicio)
      AND (p_data_fim IS NULL OR c.data_pagamento <= p_data_fim)

    UNION ALL

    -- 6) CONTAS A PAGAR QUITADAS (saída) — inalterado, sempre conta no saldo.
    SELECT
      c.data_pagamento AS data,
      'saida',
      'conta_pagar',
      COALESCE(NULLIF(c.valor_pago, 0), c.valor, 0),
      COALESCE(NULLIF(c.nome, ''), NULLIF(c.descricao, ''), 'Conta a pagar'),
      c.id,
      true
    FROM public.contas c
    LEFT JOIN public.ordens_servico os_check
      ON os_check.numero_os = c.os_numero AND os_check.user_id = c.user_id
    WHERE c.user_id = p_user_id
      AND (p_empresa_id IS NULL OR (
            CASE WHEN p_is_filial THEN c.empresa_id = p_empresa_id
                 ELSE (c.empresa_id = p_empresa_id OR c.empresa_id IS NULL) END
          ))
      AND c.tipo = 'pagar'
      AND c.status::text = 'pago'
      AND c.data_pagamento IS NOT NULL
      AND (c.os_numero IS NULL OR os_check.deleted_at IS NULL)
      AND (p_data_inicio IS NULL OR c.data_pagamento >= p_data_inicio)
      AND (p_data_fim IS NULL OR c.data_pagamento <= p_data_fim)

    UNION ALL

    -- 7) SANGRIA / SUPRIMENTO DO PDV — inalterado, sempre conta no saldo.
    SELECT
      (m.created_at AT TIME ZONE 'America/Sao_Paulo')::date,
      CASE WHEN m.tipo = 'sangria' THEN 'saida' ELSE 'entrada' END,
      CASE WHEN m.tipo = 'sangria' THEN 'pdv_sangria' ELSE 'pdv_suprimento' END,
      COALESCE(m.valor, 0),
      (CASE WHEN m.tipo = 'sangria' THEN 'Sangria' ELSE 'Suprimento' END)
        || COALESCE(': ' || NULLIF(btrim(m.motivo), ''), ''),
      m.id,
      true
    FROM public.caixa_movimentacoes m
    JOIN public.caixas cx ON cx.id = m.caixa_id
    WHERE (cx.proprietario_id = p_user_id OR (cx.proprietario_id IS NULL AND cx.user_id = p_user_id))
      AND (p_empresa_id IS NULL OR (
            CASE WHEN p_is_filial THEN cx.empresa_id = p_empresa_id
                 ELSE (cx.empresa_id = p_empresa_id OR cx.empresa_id IS NULL) END
          ))
      AND m.tipo IN ('sangria', 'suprimento')
      AND (p_data_inicio IS NULL OR (m.created_at AT TIME ZONE 'America/Sao_Paulo')::date >= p_data_inicio)
      AND (p_data_fim IS NULL OR (m.created_at AT TIME ZONE 'America/Sao_Paulo')::date <= p_data_fim)

    UNION ALL

    -- 8) LANÇAMENTOS MANUAIS, BALANÇO DO CAIXA E MOVIMENTOS DO DONO.
    -- natureza NULL (tudo o que já existia) = mesma origem e mesma descrição de
    -- antes. Retirada/aplicação/resgate/rendimento ganham origem própria.
    -- Não filtra
    -- por conta_no_saldo. A linha sempre aparece aqui (e portanto na lista
    -- do Extrato); quem decide o que fazer com conta_no_saldo = false é
    -- fn_extrato_resumo, que não soma essas linhas no saldo/cards.
    SELECT
      lm.data,
      lm.tipo,
      CASE lm.natureza
           WHEN 'retirada' THEN 'retirada_dono'
           WHEN 'aplicacao' THEN 'aplicacao'
           WHEN 'resgate' THEN 'resgate'
           WHEN 'rendimento' THEN 'rendimento'
           ELSE CASE WHEN lm.categoria = 'balanco' THEN 'balanco_caixa' ELSE 'lancamento_manual' END
      END,
      lm.valor,
      CASE WHEN lm.natureza IS NOT NULL
           THEN (CASE lm.natureza
                   WHEN 'retirada' THEN 'Retirada do dono'
                   WHEN 'aplicacao' THEN 'Aplicação'
                   WHEN 'resgate' THEN 'Resgate'
                   ELSE 'Rendimento'
                        || CASE WHEN lm.periodo_inicio IS NULL OR lm.periodo_fim IS NULL THEN ''
                                WHEN lm.periodo_inicio = lm.periodo_fim THEN ' de ' || to_char(lm.periodo_inicio, 'DD/MM/YYYY')
                                ELSE ' de ' || to_char(lm.periodo_inicio, 'DD/MM/YYYY') || ' a ' || to_char(lm.periodo_fim, 'DD/MM/YYYY') END
                 END) || COALESCE(': ' || NULLIF(btrim(lm.motivo), ''), '')
           WHEN lm.categoria = 'balanco'
           THEN 'Balanço do caixa' || COALESCE(': ' || NULLIF(btrim(lm.motivo), ''), '')
           ELSE COALESCE(NULLIF(btrim(lm.motivo), ''), 'Lançamento manual') END,
      lm.id,
      lm.conta_no_saldo
    FROM public.extrato_lancamentos_manuais lm
    WHERE lm.user_id = p_user_id
      AND (p_empresa_id IS NULL OR (
            CASE WHEN p_is_filial THEN lm.empresa_id = p_empresa_id
                 ELSE (lm.empresa_id = p_empresa_id OR lm.empresa_id IS NULL) END
          ))
      AND (p_data_inicio IS NULL OR lm.data >= p_data_inicio)
      AND (p_data_fim IS NULL OR lm.data <= p_data_fim)

    UNION ALL

    -- 9) DEVOLUÇÃO DA DIFERENÇA DA TROCA (saída) — Fase 2: o aparelho recebido
    -- valeu mais que a venda e a loja devolveu a diferença (dinheiro ou Pix).
    -- Data = data da venda (acompanha "alterar data"); some com a troca cancelada
    -- ou quando não sobra nenhuma linha ativa da venda.
    SELECT
      (gv.data AT TIME ZONE 'America/Sao_Paulo')::date,
      'saida',
      'devolucao_troca',
      vt.valor_devolvido,
      'Devolução de troca (' || CASE vt.forma_devolucao WHEN 'pix' THEN 'Pix' ELSE 'Dinheiro' END || ')',
      vt.id,
      true
    FROM public.vendas_trocas vt
    JOIN LATERAL (
      SELECT min(v.data) AS data
      FROM public.vendas v
      WHERE v.grupo_venda = vt.grupo_venda
        AND v.user_id = vt.user_id
        AND v.deleted_at IS NULL
        AND COALESCE(v.cancelada, false) = false
    ) gv ON gv.data IS NOT NULL
    WHERE vt.user_id = p_user_id
      AND (p_empresa_id IS NULL OR (
            CASE WHEN p_is_filial THEN vt.empresa_id = p_empresa_id
                 ELSE (vt.empresa_id = p_empresa_id OR vt.empresa_id IS NULL) END
          ))
      AND vt.cancelada = false
      AND vt.valor_devolvido > 0
      AND (p_data_inicio IS NULL OR (gv.data AT TIME ZONE 'America/Sao_Paulo')::date >= p_data_inicio)
      AND (p_data_fim IS NULL OR (gv.data AT TIME ZONE 'America/Sao_Paulo')::date <= p_data_fim)

  )
  SELECT eventos.data, eventos.tipo, eventos.origem, eventos.valor, eventos.descricao, eventos.referencia_id, eventos.conta_no_saldo
  FROM eventos
  WHERE eventos.valor > 0
    AND eventos.data IS NOT NULL;
END;
$function$;

-- ---------- 3. totais por mês das aplicações -----------------------------
CREATE OR REPLACE FUNCTION public.fn_aplicacoes_resumo(
  p_user_id uuid,
  p_empresa_id uuid,
  p_is_filial boolean,
  p_data_inicio date DEFAULT NULL::date,
  p_data_fim date DEFAULT NULL::date
)
RETURNS TABLE (
  mes date,
  aplicado numeric,
  resgatado numeric,
  rendimento_aplicado numeric,
  rendimento_conta numeric,
  retirado numeric
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO 'public'
AS $function$
  SELECT
    date_trunc('month', lm.data)::date,
    COALESCE(SUM(lm.valor) FILTER (WHERE lm.natureza = 'aplicacao'), 0),
    COALESCE(SUM(lm.valor) FILTER (WHERE lm.natureza = 'resgate'), 0),
    COALESCE(SUM(lm.valor) FILTER (WHERE lm.natureza = 'rendimento' AND NOT lm.conta_no_saldo), 0),
    COALESCE(SUM(lm.valor) FILTER (WHERE lm.natureza = 'rendimento' AND lm.conta_no_saldo), 0),
    COALESCE(SUM(lm.valor) FILTER (WHERE lm.natureza = 'retirada'), 0)
  FROM public.extrato_lancamentos_manuais lm
  WHERE lm.user_id = p_user_id
    AND lm.natureza IS NOT NULL
    AND (p_empresa_id IS NULL OR (
          CASE WHEN p_is_filial THEN lm.empresa_id = p_empresa_id
               ELSE (lm.empresa_id = p_empresa_id OR lm.empresa_id IS NULL) END
        ))
    AND (p_data_inicio IS NULL OR lm.data >= p_data_inicio)
    AND (p_data_fim IS NULL OR lm.data <= p_data_fim)
  GROUP BY 1
  ORDER BY 1;
$function$;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS fn
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('fn_extrato_eventos_raw', 'fn_aplicacoes_resumo')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', r.fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.fn);
  END LOOP;
END $$;

COMMIT;

-- PostgREST passa a enxergar as colunas e a função novas na hora.
NOTIFY pgrst, 'reload schema';
