-- =====================================================================
-- DIAGNÓSTICO SÓ DE LEITURA — programa de indicação, fase 1.
-- Um único SELECT: não grava nada. Devolve SOMENTE CONTAGENS (sem nome,
-- e-mail, telefone nem id). Pode rodar ANTES ou DEPOIS da migration
-- 20261210120000 (lê concedido_admin_em via to_jsonb, então não quebra se a
-- coluna ainda não existir).
--
-- Mesma regra de public.indicacao_indicado_ativo. Base = plano pago +
-- status 'active' + data_fim + 3 dias no futuro + não bloqueado + sem
-- liberação temporária. Cada assinatura cai em UMA categoria, nesta ordem:
-- cortesia → PIX → cartão Pagar.me → Ticto/Hotmart → Stripe → sem prova.
-- =====================================================================

WITH planos_pagos(plano) AS (
  VALUES ('basico_mensal'), ('basico_anual'),
         ('intermediario_mensal'), ('intermediario_anual'),
         ('profissional_mensal'), ('profissional_anual'),
         ('profissional_ultra_mensal'), ('profissional_ultra_anual')
),
base AS (
  SELECT
    a.user_id,
    a.data_inicio,
    a.data_fim,
    a.payment_provider,
    a.pagarme_subscription_id,
    a.stripe_subscription_id,
    (to_jsonb(a) ->> 'concedido_admin_em')::timestamptz AS concedido_admin_em
  FROM public.assinaturas a
  WHERE a.plano_tipo::text IN (SELECT plano FROM planos_pagos)
    AND a.status::text = 'active'
    AND a.data_fim IS NOT NULL
    AND a.data_fim + interval '3 days' > now()
    AND coalesce(a.bloqueado_admin, false) = false
    AND a.liberacao_temp_id IS NULL
),
classificada AS (
  SELECT
    b.data_fim,
    CASE
      WHEN b.concedido_admin_em IS NOT NULL
           AND b.concedido_admin_em >= coalesce(b.data_inicio, b.concedido_admin_em) - interval '1 minute'
        THEN 'descartado_cortesia'
      WHEN b.concedido_admin_em IS NULL
           AND b.data_inicio IS NOT NULL
           AND EXISTS (
             SELECT 1 FROM public.historico_bloqueios h
             WHERE h.user_id = b.user_id
               AND h.acao = 'desbloqueio'
               AND h.motivo IS DISTINCT FROM 'Desbloqueado pelo administrador'
               AND h.created_at BETWEEN b.data_inicio - interval '5 minutes'
                                    AND b.data_inicio + interval '5 minutes')
        THEN 'descartado_cortesia'
      WHEN EXISTS (
             SELECT 1 FROM public.pagamentos_pix p
             WHERE p.user_id = b.user_id
               AND p.status = 'paid'
               AND p.paid_at IS NOT NULL
               AND p.paid_at
                   + CASE WHEN p.plano_tipo LIKE '%anual' THEN interval '365 days'
                          ELSE interval '30 days' END
                   + interval '3 days' > now())
        THEN 'ativo_pix'
      WHEN b.payment_provider = 'pagarme' AND b.pagarme_subscription_id IS NOT NULL
        THEN 'ativo_cartao_pagarme'
      WHEN b.payment_provider IN ('ticto', 'hotmart')
        THEN 'ativo_ticto_hotmart'
      WHEN b.stripe_subscription_id IS NOT NULL
        THEN 'ativo_stripe'
      ELSE 'descartado_sem_prova_de_pagamento'
    END AS categoria
  FROM base b
),
fora_da_base AS (
  SELECT
    count(*) FILTER (WHERE a.status::text = 'canceled' AND a.data_fim > now())                      AS cancelado_dentro_do_prazo,
    count(*) FILTER (WHERE a.status::text IN ('past_due', 'unpaid'))                                 AS atrasado_past_due_unpaid,
    count(*) FILTER (WHERE a.status::text = 'active' AND a.liberacao_temp_id IS NOT NULL)            AS liberacao_temporaria,
    count(*) FILTER (WHERE a.status::text = 'active' AND coalesce(a.bloqueado_admin, false))         AS bloqueado_admin,
    count(*) FILTER (WHERE a.status::text = 'active' AND a.data_fim + interval '3 days' <= now())    AS active_vencido_fora_carencia
  FROM public.assinaturas a
  WHERE a.plano_tipo::text IN (SELECT plano FROM planos_pagos)
)
SELECT categoria, quantidade FROM (
  SELECT 1 AS ordem, categoria, count(*)::int AS quantidade
  FROM classificada GROUP BY categoria
  UNION ALL
  SELECT 2, 'TOTAL_ATIVOS', count(*)::int FROM classificada WHERE categoria LIKE 'ativo_%'
  UNION ALL
  SELECT 3, 'ativos_em_carencia (data_fim passou, < 3 dias)', count(*)::int
  FROM classificada WHERE categoria LIKE 'ativo_%' AND data_fim <= now()
  UNION ALL
  SELECT 4, 'nao_conta: cancelado_dentro_do_prazo',     cancelado_dentro_do_prazo::int    FROM fora_da_base
  UNION ALL
  SELECT 4, 'nao_conta: atrasado_past_due_unpaid',      atrasado_past_due_unpaid::int     FROM fora_da_base
  UNION ALL
  SELECT 4, 'nao_conta: liberacao_temporaria',          liberacao_temporaria::int         FROM fora_da_base
  UNION ALL
  SELECT 4, 'nao_conta: bloqueado_admin',               bloqueado_admin::int              FROM fora_da_base
  UNION ALL
  SELECT 4, 'nao_conta: active_vencido_fora_carencia',  active_vencido_fora_carencia::int FROM fora_da_base
) r
ORDER BY ordem, categoria;
