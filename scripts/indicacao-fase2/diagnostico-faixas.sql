-- =====================================================================
-- DIAGNÓSTICO SÓ DE LEITURA — programa de indicação, fase 2.
-- Um único SELECT, não grava nada. Devolve SOMENTE CONTAGENS (nunca id,
-- e-mail, nome ou telefone). Rodar DEPOIS da migração 20261211130000
-- (usa as funções dela).
--
-- Universo: contas que têm código de indicação ou ao menos um indicado.
-- "ativos" = indicacao_indicado_ativo (regra da fase 1 + trava de CPF).
-- "faixa" = indicacao_desconto_percentual (funcionário → 0), a mesma que
-- as Edge Functions vão usar ao gerar o PIX.
-- =====================================================================
WITH universo AS (
SELECT c.user_id FROM public.indicacao_codigos c
UNION
SELECT i.indicador_id FROM public.indicacoes i
),
por_conta AS (
SELECT u.user_id,
(SELECT count(*) FROM public.indicacoes i
WHERE i.indicador_id = u.user_id AND public.indicacao_indicado_ativo(i.indicado_id))::int AS ativos,
public.indicacao_desconto_percentual(u.user_id) AS faixa
FROM universo u
),
cortados AS (
SELECT count(*)::int AS q FROM public.indicacoes i
WHERE public.indicacao_mesmo_cpf(i.indicado_id, i.indicador_id)
)
SELECT categoria, quantidade FROM (
SELECT 1 AS n, 'contas_no_universo' AS categoria, count(*)::int AS quantidade FROM por_conta
UNION ALL SELECT 2, 'com_0_indicados_ativos', count(*) FILTER (WHERE ativos = 0)::int FROM por_conta
UNION ALL SELECT 3, 'com_1_indicado_ativo', count(*) FILTER (WHERE ativos = 1)::int FROM por_conta
UNION ALL SELECT 4, 'com_2_indicados_ativos', count(*) FILTER (WHERE ativos = 2)::int FROM por_conta
UNION ALL SELECT 5, 'com_3_ou_mais_indicados_ativos', count(*) FILTER (WHERE ativos >= 3)::int FROM por_conta
UNION ALL SELECT 6, 'faixa_0', count(*) FILTER (WHERE faixa = 0)::int FROM por_conta
UNION ALL SELECT 7, 'faixa_10', count(*) FILTER (WHERE faixa = 10)::int FROM por_conta
UNION ALL SELECT 8, 'faixa_15', count(*) FILTER (WHERE faixa = 15)::int FROM por_conta
UNION ALL SELECT 9, 'faixa_20', count(*) FILTER (WHERE faixa = 20)::int FROM por_conta
UNION ALL SELECT 10, 'vinculos_cortados_pela_trava_de_cpf', q FROM cortados
UNION ALL SELECT 11, 'cpfs_registrados', (SELECT count(*)::int FROM public.indicacao_cpf)
UNION ALL SELECT 12, 'cpfs_de_renovacao_ainda_nao_pagos', (SELECT count(*)::int FROM public.indicacao_cpf c
WHERE c.origem = 'pix_renovacao' AND NOT EXISTS (SELECT 1 FROM public.pagamentos_pix p
WHERE p.pagarme_order_id = c.pagarme_order_id AND p.user_id = c.user_id AND p.status = 'paid'))
) v
ORDER BY n
LIMIT 20;
