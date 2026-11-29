-- BLOCO 5 — CONFERÊNCIA (só leitura). Esperado: 6 colunas, 4 CHECKs, 4 índices
-- (pkey + 3), rls = true, 6 policies, anon sem grant, catálogo com a linha 1580.
SELECT 'coluna' AS item, column_name || ' ' || data_type || ' ' || is_nullable AS detalhe
  FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'os_defeitos_sugeridos'
UNION ALL
SELECT 'check', conname || ': ' || pg_get_constraintdef(oid)
  FROM pg_constraint WHERE conrelid = 'public.os_defeitos_sugeridos'::regclass AND contype = 'c'
UNION ALL
SELECT 'indice', indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'os_defeitos_sugeridos'
UNION ALL
SELECT 'rls', relrowsecurity::text FROM pg_class WHERE oid = 'public.os_defeitos_sugeridos'::regclass
UNION ALL
SELECT 'policy', policyname || ' | ' || cmd || ' | ' || roles::text
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'os_defeitos_sugeridos'
UNION ALL
SELECT 'grant', grantee || ' ' || string_agg(privilege_type, ',' ORDER BY privilege_type)
  FROM information_schema.role_table_grants
 WHERE table_schema = 'public' AND table_name = 'os_defeitos_sugeridos'
 GROUP BY grantee
UNION ALL
SELECT 'trigger', tgname FROM pg_trigger WHERE tgrelid = 'public.os_defeitos_sugeridos'::regclass AND NOT tgisinternal
UNION ALL
SELECT 'catalogo', ordem || ' ' || lista || ' ' || tabela FROM public._zerar_catalogo() WHERE tabela = 'public.os_defeitos_sugeridos'
ORDER BY 1, 2;
