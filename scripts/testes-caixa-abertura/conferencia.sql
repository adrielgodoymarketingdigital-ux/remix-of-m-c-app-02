SELECT ordem, item, situacao, detalhe FROM (
SELECT 1 AS ordem, 'coluna' AS item, CASE WHEN count(*) = 1 THEN 'OK' ELSE 'FALTA' END AS situacao, coalesce(max(data_type || ' nula=' || is_nullable), 'ausente') AS detalhe FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'caixas' AND column_name = 'saldo_inicial_detalhe'
UNION ALL
SELECT 2, 'check da soma', CASE WHEN count(*) = 1 AND bool_and(convalidated) THEN 'OK' ELSE 'FALTA' END, coalesce(max(conname::text), 'ausente') FROM pg_constraint WHERE conrelid = 'public.caixas'::regclass AND conname = 'caixas_saldo_inicial_detalhe_soma'
UNION ALL
SELECT 3, 'app pode gravar', CASE WHEN has_table_privilege('authenticated', 'public.caixas', 'INSERT') THEN 'OK' ELSE 'FALTA' END, 'permissao da tabela inteira'
UNION ALL
SELECT 4, 'app pode ler', CASE WHEN has_table_privilege('authenticated', 'public.caixas', 'SELECT') THEN 'OK' ELSE 'FALTA' END, 'permissao da tabela inteira'
UNION ALL
SELECT 5, 'rls ligada', CASE WHEN relrowsecurity THEN 'OK' ELSE 'FALTA' END, 'caixas' FROM pg_class WHERE oid = 'public.caixas'::regclass
UNION ALL
SELECT 6, 'policy', 'INFO', policyname || ' (' || cmd || ')' FROM pg_policies WHERE schemaname = 'public' AND tablename = 'caixas'
UNION ALL
SELECT 7, 'gatilho', 'INFO', tgname::text FROM pg_trigger WHERE tgrelid = 'public.caixas'::regclass AND NOT tgisinternal
UNION ALL
SELECT 8, 'funcao que cita caixas', 'INFO', p.proname::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.prokind = 'f' AND p.prosrc ~* '\mcaixas\M'
) q ORDER BY ordem, detalhe LIMIT 50;
