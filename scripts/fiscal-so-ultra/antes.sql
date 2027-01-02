-- ANTES de aplicar (SOMENTE LEITURA). Uma tabela só; rode inteira no SQL Editor.
WITH base AS (
  SELECT a.user_id, a.plano_tipo::text AS plano, a.status::text AS status, a.data_fim, a.payment_provider, a.payment_method,
         coalesce(l.liberada, false) AS liberada, coalesce(l.acesso_bloqueado, false) AS bloqueada, l.limite_notas_mes, coalesce(l.sem_limite, false) AS sem_limite,
         EXISTS (SELECT 1 FROM public.notas_fiscais n WHERE n.user_id = a.user_id AND n.ambiente = 'producao'
                   AND n.status IN ('autorizada', 'cancelada', 'processando')) AS nota_real
  FROM public.assinaturas a
  LEFT JOIN public.fiscal_lojas_liberadas l ON l.user_id = a.user_id
), saida AS (
  SELECT 1 AS ordem, 'chave acesso_por_plano' AS item, NULL::uuid AS loja, CASE WHEN g.acesso_por_plano THEN 'LIGADA' ELSE 'desligada' END AS detalhe
  FROM public.fiscal_liberacao_global g WHERE g.id
  UNION ALL
  SELECT 2, 'chave geral do fiscal', NULL, CASE WHEN g.ligada THEN 'LIGADA' ELSE 'desligada' END FROM public.fiscal_liberacao_global g WHERE g.id
  UNION ALL
  SELECT 3, 'limite do plano Ultra', NULL, coalesce(p.limite_notas_mes || ' notas por mês (NÃO é sem limite)', 'sem limite')
  FROM public.fiscal_limites_plano p WHERE p.plano = 'ultra'
  UNION ALL
  SELECT 4, 'loja liberada à mão', l.user_id,
         coalesce(b.plano || ' / ' || b.status, 'sem assinatura') || CASE WHEN l.acesso_bloqueado THEN ' / BLOQUEADA' ELSE '' END
  FROM public.fiscal_lojas_liberadas l LEFT JOIN base b ON b.user_id = l.user_id WHERE l.liberada
  UNION ALL
  SELECT 5, 'Profissional com nota real', b.user_id,
         b.status || CASE WHEN b.bloqueada THEN ' / bloqueada: só consulta' WHEN b.liberada THEN ' / liberada à mão: continua emitindo' ELSE ' / sem liberação: só consulta' END
  FROM base b WHERE b.plano IN ('profissional_mensal', 'profissional_anual') AND b.nota_real
  UNION ALL
  SELECT 6, 'Ultra cancelado com dias pela frente', b.user_id,
         'até ' || to_char(b.data_fim AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') || ' / ' || coalesce(b.payment_provider, 'sem provedor') || ' ' || coalesce(b.payment_method, '')
  FROM base b WHERE b.plano LIKE 'profissional\_ultra%' AND b.status = 'canceled' AND b.data_fim > now()
  UNION ALL
  SELECT 7, 'Ultra com limite próprio', b.user_id, CASE WHEN b.sem_limite THEN 'sem limite' ELSE b.limite_notas_mes || ' notas por mês (BLOQUEIA ao atingir)' END
  FROM base b WHERE b.plano LIKE 'profissional\_ultra%' AND (b.sem_limite OR b.limite_notas_mes IS NOT NULL)
)
SELECT s.item, public.fiscal_nome_loja(s.loja) AS nome_loja, s.loja, s.detalhe
FROM saida s ORDER BY s.ordem, 2 NULLS LAST LIMIT 500;
