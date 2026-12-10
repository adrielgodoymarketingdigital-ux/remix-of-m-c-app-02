-- =====================================================================
-- VERIFICAÇÃO SÓ DE LEITURA — depois de aplicar 20261210120000.
-- Cada linha: item | ok (true/false). Tudo deve vir true.
-- =====================================================================

SELECT item, ok FROM (
  SELECT 1 AS n, 'coluna assinaturas.concedido_admin_em' AS item,
         EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'assinaturas'
                   AND column_name = 'concedido_admin_em') AS ok
  UNION ALL
  SELECT 2, 'RLS ligado nas 3 tabelas',
         (SELECT count(*) = 3 FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
          WHERE s.nspname = 'public' AND c.relrowsecurity
            AND c.relname IN ('indicacao_codigos', 'indicacoes', 'indicacao_tentativas'))
  UNION ALL
  SELECT 3, 'authenticated NÃO lê indicacoes.indicado_id',
         NOT has_column_privilege('authenticated', 'public.indicacoes', 'indicado_id', 'SELECT')
  UNION ALL
  SELECT 4, 'authenticated NÃO grava nas tabelas',
         NOT (has_table_privilege('authenticated', 'public.indicacoes', 'INSERT,UPDATE,DELETE')
           OR has_table_privilege('authenticated', 'public.indicacao_codigos', 'INSERT,UPDATE,DELETE')
           OR has_table_privilege('authenticated', 'public.indicacao_tentativas', 'SELECT,INSERT,UPDATE,DELETE'))
  UNION ALL
  SELECT 5, 'anon sem acesso às tabelas',
         NOT (has_table_privilege('anon', 'public.indicacoes', 'SELECT')
           OR has_table_privilege('anon', 'public.indicacao_codigos', 'SELECT'))
  UNION ALL
  SELECT 6, 'funções internas sem EXECUTE para anon/authenticated',
         NOT (has_function_privilege('authenticated', 'public.indicacao_indicado_ativo(uuid)', 'EXECUTE')
           OR has_function_privilege('authenticated', 'public.indicacao_mesma_pessoa(uuid,uuid)', 'EXECUTE')
           OR has_function_privilege('authenticated', 'public.indicacao_eh_funcionario(uuid)', 'EXECUTE')
           OR has_function_privilege('authenticated', 'public.indicacao_email_normalizado(text)', 'EXECUTE')
           OR has_function_privilege('anon', 'public.indicacao_indicado_ativo(uuid)', 'EXECUTE'))
  UNION ALL
  SELECT 7, 'RPCs: authenticated executa, anon não',
         has_function_privilege('authenticated', 'public.indicacao_vincular(text)', 'EXECUTE')
     AND has_function_privilege('authenticated', 'public.indicacao_meu_resumo()', 'EXECUTE')
     AND NOT has_function_privilege('anon', 'public.indicacao_vincular(text)', 'EXECUTE')
     AND NOT has_function_privilege('anon', 'public.indicacao_meu_resumo()', 'EXECUTE')
  UNION ALL
  SELECT 8, 'as 6 funções com search_path fixo vazio',
         (SELECT count(*) = 6 FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace
          WHERE s.nspname = 'public' AND p.proname LIKE 'indicacao\_%'
            AND p.proconfig @> ARRAY['search_path=""'])
) v
ORDER BY n;
