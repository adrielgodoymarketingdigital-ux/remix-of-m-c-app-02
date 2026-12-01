-- CONFERÊNCIA de 20261130120000_catalogo_dispositivos_ocultos.sql (só leitura).
-- Esperado: 8 colunas; 4 CHECKs (nivel, hierarquia, nome_tamanho, nao_manual);
-- 3 índices (pkey, lookup, unico); rls = true; 5 policies (3 SELECT, 1 INSERT,
-- 1 DELETE), todas para {authenticated}; grant de authenticated = DELETE,INSERT,SELECT;
-- nenhum grant para anon; FK user_id → auth.users ON DELETE CASCADE.
-- Linha 'catalogo' só aparece se o zerar-catalogo-manter.sql (opcional) foi rodado.
SELECT 'coluna' AS item, column_name || ' ' || data_type || ' ' || is_nullable AS detalhe
  FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'catalogo_dispositivos_ocultos'
UNION ALL
SELECT 'constraint ' || contype::text, conname || ': ' || pg_get_constraintdef(oid)
  FROM pg_constraint WHERE conrelid = 'public.catalogo_dispositivos_ocultos'::regclass AND contype IN ('c', 'f')
UNION ALL
SELECT 'indice', indexname || ': ' || indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'catalogo_dispositivos_ocultos'
UNION ALL
SELECT 'rls', relrowsecurity::text FROM pg_class WHERE oid = 'public.catalogo_dispositivos_ocultos'::regclass
UNION ALL
SELECT 'policy', policyname || ' | ' || cmd || ' | ' || roles::text
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'catalogo_dispositivos_ocultos'
UNION ALL
SELECT 'grant', grantee || ' ' || string_agg(privilege_type, ',' ORDER BY privilege_type)
  FROM information_schema.role_table_grants
 WHERE table_schema = 'public' AND table_name = 'catalogo_dispositivos_ocultos'
 GROUP BY grantee
UNION ALL
SELECT 'catalogo', ordem || ' ' || lista || ' ' || tabela FROM public._zerar_catalogo() WHERE tabela = 'public.catalogo_dispositivos_ocultos'
ORDER BY 1, 2;
