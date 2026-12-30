-- Conferencia da migration 20270109120000 (so leitura). Esperado: ok = true em todas as linhas.
SELECT * FROM (
  SELECT 1 AS n, 'coluna autorizada_em nula' AS item, count(*) = 1 AS ok FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'notas_fiscais' AND column_name = 'autorizada_em' AND is_nullable = 'YES' AND data_type = 'timestamp with time zone'
  UNION ALL
  SELECT 2, 'nfce 30 minutos', count(*) = 1 FROM public.fiscal_prazos_cancelamento WHERE tipo = 'nfce' AND uf IS NULL AND minutos = 30
  UNION ALL
  SELECT 3, 'nfe 1440 minutos', count(*) = 1 FROM public.fiscal_prazos_cancelamento WHERE tipo = 'nfe' AND uf IS NULL AND minutos = 1440
  UNION ALL
  SELECT 4, 'nfse sem prazo numerico', count(*) = 1 FROM public.fiscal_prazos_cancelamento WHERE tipo = 'nfse' AND uf IS NULL AND minutos IS NULL
  UNION ALL
  SELECT 5, 'rls ligada', relrowsecurity FROM pg_class WHERE oid = 'public.fiscal_prazos_cancelamento'::regclass
  UNION ALL
  SELECT 6, 'duas policies', count(*) = 2 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'fiscal_prazos_cancelamento'
  UNION ALL
  SELECT 7, 'anon sem acesso', NOT has_table_privilege('anon', 'public.fiscal_prazos_cancelamento', 'SELECT') AND NOT has_function_privilege('anon', 'public.fiscal_prazo_cancelamento(uuid)', 'EXECUTE')
  UNION ALL
  SELECT 8, 'logado executa a funcao', has_function_privilege('authenticated', 'public.fiscal_prazo_cancelamento(uuid)', 'EXECUTE')
  UNION ALL
  SELECT 9, 'comecar do zero mantem a tabela', count(*) = 1 FROM public._zerar_catalogo() WHERE tabela = 'public.fiscal_prazos_cancelamento' AND lista = 'GLOBAL'
) c ORDER BY n LIMIT 20;
