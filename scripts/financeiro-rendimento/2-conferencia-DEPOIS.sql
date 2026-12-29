-- CONFERENCIA 2: RODAR DEPOIS DA MIGRATION. Ordem 1 a 11 igual a antes; ordem 101 em diante tudo true.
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
UNION ALL
SELECT 101, 'ok: 3 colunas novas aceitam vazio', COALESCE(((SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'extrato_lancamentos_manuais' AND is_nullable = 'YES' AND column_name IN ('natureza', 'periodo_inicio', 'periodo_fim')) = 3), false)::text
UNION ALL
SELECT 102, 'ok: 2 checks novos validados', COALESCE(((SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.extrato_lancamentos_manuais'::regclass AND contype = 'c' AND convalidated AND conname IN ('extrato_lancamentos_natureza_chk', 'extrato_lancamentos_periodo_chk')) = 2), false)::text
UNION ALL
SELECT 103, 'ok: RLS ligada', COALESCE(((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.extrato_lancamentos_manuais'::regclass)), false)::text
UNION ALL
SELECT 104, 'ok: continuam 4 policies na tabela', COALESCE(((SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'extrato_lancamentos_manuais') = 4), false)::text
UNION ALL
SELECT 105, 'ok: funcao do extrato e a nova', COALESCE(((SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.fn_extrato_eventos_raw(uuid,uuid,boolean,date,date)')) = 'b00c16857ad92eb5f58deacfdcc7dbda'), false)::text
UNION ALL
SELECT 106, 'ok: anon sem acesso ao extrato', COALESCE((NOT has_function_privilege('anon', to_regprocedure('public.fn_extrato_eventos_raw(uuid,uuid,boolean,date,date)'), 'EXECUTE')), false)::text
UNION ALL
SELECT 107, 'ok: usuario logado com acesso ao extrato', COALESCE((has_function_privilege('authenticated', to_regprocedure('public.fn_extrato_eventos_raw(uuid,uuid,boolean,date,date)'), 'EXECUTE')), false)::text
UNION ALL
SELECT 108, 'ok: funcao de aplicacoes respeita a RLS', COALESCE(((SELECT NOT prosecdef FROM pg_proc WHERE oid = to_regprocedure('public.fn_aplicacoes_resumo(uuid,uuid,boolean,date,date)'))), false)::text
UNION ALL
SELECT 109, 'ok: anon sem acesso a aplicacoes', COALESCE((NOT has_function_privilege('anon', to_regprocedure('public.fn_aplicacoes_resumo(uuid,uuid,boolean,date,date)'), 'EXECUTE')), false)::text
UNION ALL
SELECT 110, 'ok: usuario logado com acesso a aplicacoes', COALESCE((has_function_privilege('authenticated', to_regprocedure('public.fn_aplicacoes_resumo(uuid,uuid,boolean,date,date)'), 'EXECUTE')), false)::text
UNION ALL
SELECT 111, 'ok: nenhum lancamento antigo ganhou natureza', COALESCE(((SELECT count(*) FROM manuais WHERE to_jsonb(manuais) ->> 'natureza' IS NOT NULL) = 0), false)::text
)
SELECT ordem, item, valor FROM linhas ORDER BY ordem, item LIMIT 60;
