-- CONFERENCIA 1: RODAR ANTES DA MIGRATION. Guarde o resultado.
-- SO LEITURA. Troque o email uma vez. Sem acentos e sem alinhamento.
-- A data de corte e fixa para o movimento de hoje nao mudar o resultado.
WITH loja AS (
SELECT id FROM auth.users WHERE email = 'TROQUE_PELO_EMAIL_DA_LOJA_DE_TESTE'
),
ate AS (
SELECT DATE '2026-12-28' AS dia
),
eventos AS (
SELECT e.* FROM loja, ate, LATERAL public.fn_extrato_eventos_raw(loja.id, NULL, false, NULL, ate.dia) e
),
resumo AS (
SELECT r.* FROM loja, ate, LATERAL public.fn_extrato_resumo(loja.id, NULL, false, DATE '2026-12-01', ate.dia) r
),
manuais AS (
SELECT m.* FROM public.extrato_lancamentos_manuais m, loja, ate WHERE m.user_id = loja.id AND m.data <= ate.dia
),
linhas AS (
SELECT 1 AS ordem, 'loja encontrada' AS item, (SELECT count(*) FROM loja)::text AS valor
UNION ALL
SELECT 2, 'saldo ate a data de corte', COALESCE(sum(CASE WHEN tipo = 'entrada' THEN valor ELSE -valor END) FILTER (WHERE conta_no_saldo), 0)::text FROM eventos
UNION ALL
SELECT 3, 'entradas de dezembro no card', COALESCE(max(entradas_periodo), 0)::text FROM resumo
UNION ALL
SELECT 4, 'saidas de dezembro no card', COALESCE(max(saidas_periodo), 0)::text FROM resumo
UNION ALL
SELECT 5, 'linhas do extrato', count(*)::text FROM eventos
UNION ALL
SELECT 6, 'linhas fora do saldo', count(*)::text FROM eventos WHERE NOT conta_no_saldo
UNION ALL
SELECT 7, 'impressao digital de todas as linhas', md5(COALESCE(string_agg(concat_ws('|', data, tipo, origem, valor, descricao, referencia_id, conta_no_saldo), '#' ORDER BY data, origem, referencia_id, tipo, valor), '')) FROM eventos
UNION ALL
SELECT 8, 'lancamentos manuais gravados', count(*)::text FROM manuais
UNION ALL
SELECT 9, 'soma dos lancamentos manuais', COALESCE(sum(valor), 0)::text FROM manuais
UNION ALL
SELECT 10, 'origem ' || origem || ' ' || tipo, count(*)::text || ' linhas, total ' || sum(valor)::text FROM eventos GROUP BY origem, tipo
UNION ALL
SELECT 11, 'impressao digital das policies da tabela', md5(COALESCE(string_agg(concat_ws('|', policyname, cmd, roles::text, qual, with_check), '#' ORDER BY policyname), '')) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'extrato_lancamentos_manuais'
)
SELECT ordem, item, valor FROM linhas ORDER BY ordem, item LIMIT 60;
