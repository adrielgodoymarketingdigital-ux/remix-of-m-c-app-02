-- =====================================================================
-- VERIFICAÇÃO SÓ DE LEITURA — depois de aplicar 20261211130000.
-- Um único SELECT, não grava nada. Cada linha: item | ok. Tudo deve vir true.
-- =====================================================================
SELECT item, ok FROM (
SELECT 1 AS n, '01 pagamentos_pix: 4 colunas novas com o tipo certo e NULLABLE' AS item,
(SELECT count(*) = 4 FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'pagamentos_pix' AND is_nullable = 'YES' AND column_default IS NULL
AND (column_name, data_type) IN (('valor_original_centavos', 'integer'), ('desconto_origem', 'text'),
('desconto_indicacao_percent', 'smallint'), ('desconto_indicacao_centavos', 'integer'))) AS ok
UNION ALL
SELECT 2, '02 pagamentos_pix: 4 constraints novas criadas e validadas',
(SELECT count(*) = 4 FROM pg_constraint
WHERE conrelid = 'public.pagamentos_pix'::regclass AND convalidated
AND conname IN ('pagamentos_pix_desconto_origem_chk', 'pagamentos_pix_desconto_indicacao_percent_chk',
'pagamentos_pix_desconto_indicacao_centavos_chk', 'pagamentos_pix_valor_original_coerente_chk'))
UNION ALL
SELECT 3, '03 indicacao_cpf: existe, RLS ligada e nenhuma policy',
(SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = to_regclass('public.indicacao_cpf'))
AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = to_regclass('public.indicacao_cpf'))
UNION ALL
SELECT 4, '04 indicacao_cpf: PK (user_id, cpf_hmac) e índice em cpf_hmac',
EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = to_regclass('public.indicacao_cpf') AND i.indisprimary AND i.indnatts = 2)
AND EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'indicacao_cpf_hmac_idx')
UNION ALL
SELECT 5, '05 indicacao_cpf: anon e authenticated sem nenhum privilégio',
NOT (has_table_privilege('anon', 'public.indicacao_cpf', 'SELECT,INSERT,UPDATE,DELETE')
OR has_table_privilege('authenticated', 'public.indicacao_cpf', 'SELECT,INSERT,UPDATE,DELETE'))
UNION ALL
SELECT 6, '06 desconto_percentual e registrar_cpf: service_role executa',
has_function_privilege('service_role', 'public.indicacao_desconto_percentual(uuid)', 'EXECUTE')
AND has_function_privilege('service_role', 'public.indicacao_registrar_cpf(uuid,text,text,text)', 'EXECUTE')
UNION ALL
SELECT 7, '07 funções novas e indicado_ativo sem EXECUTE para anon/authenticated',
NOT (has_function_privilege('anon', 'public.indicacao_desconto_percentual(uuid)', 'EXECUTE')
OR has_function_privilege('authenticated', 'public.indicacao_desconto_percentual(uuid)', 'EXECUTE')
OR has_function_privilege('anon', 'public.indicacao_registrar_cpf(uuid,text,text,text)', 'EXECUTE')
OR has_function_privilege('authenticated', 'public.indicacao_registrar_cpf(uuid,text,text,text)', 'EXECUTE')
OR has_function_privilege('anon', 'public.indicacao_mesmo_cpf(uuid,uuid)', 'EXECUTE')
OR has_function_privilege('authenticated', 'public.indicacao_mesmo_cpf(uuid,uuid)', 'EXECUTE')
OR has_function_privilege('anon', 'public.indicacao_faixa(integer)', 'EXECUTE')
OR has_function_privilege('authenticated', 'public.indicacao_faixa(integer)', 'EXECUTE')
OR has_function_privilege('anon', 'public.indicacao_indicado_ativo(uuid)', 'EXECUTE')
OR has_function_privilege('authenticated', 'public.indicacao_indicado_ativo(uuid)', 'EXECUTE'))
UNION ALL
SELECT 8, '08 meu_resumo: authenticated executa, anon não',
has_function_privilege('authenticated', 'public.indicacao_meu_resumo()', 'EXECUTE')
AND NOT has_function_privilege('anon', 'public.indicacao_meu_resumo()', 'EXECUTE')
UNION ALL
SELECT 9, '09 meu_resumo: mesmas colunas de retorno da fase 1',
pg_get_function_result('public.indicacao_meu_resumo()'::regprocedure)
= 'TABLE(codigo text, total integer, ativos integer, faixa_percentual integer, indicados jsonb)'
UNION ALL
SELECT 10, '10 indicado_ativo: mesma assinatura e trava de CPF no corpo',
pg_get_function_result('public.indicacao_indicado_ativo(uuid)'::regprocedure) = 'boolean'
AND (SELECT p.prosrc LIKE '%public.indicacao_mesmo_cpf(i.indicado_id, i.indicador_id)%'
FROM pg_proc p WHERE p.oid = 'public.indicacao_indicado_ativo(uuid)'::regprocedure)
UNION ALL
SELECT 11, '11 meu_resumo: faixa via indicacao_faixa',
(SELECT p.prosrc LIKE '%public.indicacao_faixa(v_ativos)%'
FROM pg_proc p WHERE p.oid = 'public.indicacao_meu_resumo()'::regprocedure)
UNION ALL
SELECT 12, '12 indicacao_faixa: 0,1,2,3,5 dão 0,10,15,20,20',
(SELECT array_agg(public.indicacao_faixa(x) ORDER BY x) FROM unnest(ARRAY[0, 1, 2, 3, 5]) x)
= ARRAY[0, 10, 15, 20, 20]
UNION ALL
SELECT 13, '13 SECURITY DEFINER nas 5 funções que leem dados',
(SELECT count(*) = 5 FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace
WHERE s.nspname = 'public' AND p.prosecdef
AND p.proname IN ('indicacao_mesmo_cpf', 'indicacao_registrar_cpf', 'indicacao_desconto_percentual',
'indicacao_indicado_ativo', 'indicacao_meu_resumo'))
UNION ALL
SELECT 14, '14 as 10 funções indicacao_ com search_path fixo vazio',
(SELECT count(*) = 10 FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace
WHERE s.nspname = 'public' AND p.proname LIKE 'indicacao\_%'
AND p.proconfig @> ARRAY['search_path=""'])
) v
ORDER BY n
LIMIT 20;
