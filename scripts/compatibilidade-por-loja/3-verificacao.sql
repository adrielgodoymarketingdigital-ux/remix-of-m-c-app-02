-- Compatibilidade por loja — 3) VERIFICAÇÃO DEPOIS (SÓ LEITURA; não grava nada)
-- Rode sozinho no SQL Editor, depois do 2-aplicar.sql. Devolve UMA linha.
-- Esperado: TODAS as colunas ok_* = true. Qualquer false: me mande a linha.
WITH
pol AS (
  SELECT tablename, policyname, cmd, roles::text[] AS roles
    FROM pg_policies
   WHERE schemaname = 'public'
     AND tablename IN ('compatibilidade_grupos_loja', 'compatibilidade_modelos_loja')
),
fn AS (
  SELECT p.oid, p.proname, p.prosecdef, p.proconfig
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname IN ('compat_loja_pode_ler_grupo', 'compat_loja_pode_gravar_grupo',
                       'compat_loja_grupos_validar', 'compat_loja_modelos_validar')
),
zc AS (
  SELECT pg_get_functiondef(to_regprocedure('public._zerar_catalogo()')) AS def
)
SELECT
  -- tabelas
  to_regclass('public.compatibilidade_grupos_loja')  IS NOT NULL
    AND to_regclass('public.compatibilidade_modelos_loja') IS NOT NULL AS ok_tabelas,
  (SELECT bool_and(c.relrowsecurity) AND count(*) = 2
     FROM pg_class c
    WHERE c.oid IN (to_regclass('public.compatibilidade_grupos_loja'),
                    to_regclass('public.compatibilidade_modelos_loja'))) AS ok_rls_ligada,
  EXISTS (SELECT 1 FROM pg_constraint
           WHERE conrelid = to_regclass('public.compatibilidade_modelos_loja')
             AND contype = 'u' AND conname = 'compat_modelos_loja_unico') AS ok_unique,
  EXISTS (SELECT 1 FROM pg_constraint
           WHERE conrelid = to_regclass('public.compatibilidade_modelos_loja')
             AND contype = 'f' AND confdeltype = 'c'
             AND confrelid = to_regclass('public.compatibilidade_grupos_loja')) AS ok_fk_cascade,

  -- policies: 4 por tabela, exatamente as esperadas, só para authenticated
  (SELECT count(*) = 8
          AND bool_and(roles = ARRAY['authenticated'])
     FROM pol) AS ok_policies_total,
  (SELECT array_agg(policyname || ':' || cmd ORDER BY policyname) = ARRAY[
            'compat_grupos_loja_delete:DELETE', 'compat_grupos_loja_insert:INSERT',
            'compat_grupos_loja_select:SELECT', 'compat_grupos_loja_update:UPDATE']
     FROM pol WHERE tablename = 'compatibilidade_grupos_loja') AS ok_policies_grupos,
  (SELECT array_agg(policyname || ':' || cmd ORDER BY policyname) = ARRAY[
            'compat_modelos_loja_delete:DELETE', 'compat_modelos_loja_insert:INSERT',
            'compat_modelos_loja_select:SELECT', 'compat_modelos_loja_update:UPDATE']
     FROM pol WHERE tablename = 'compatibilidade_modelos_loja') AS ok_policies_modelos,
  (SELECT pg_get_expr(polqual, polrelid) ~ 'is_funcionario_of\(loja_user_id\)'
     FROM pg_policy
    WHERE polrelid = to_regclass('public.compatibilidade_grupos_loja')
      AND polname = 'compat_grupos_loja_select') AS ok_select_usa_is_funcionario_of,

  -- funções: 4, todas SECURITY DEFINER com search_path=public
  (SELECT count(*) = 4
          AND bool_and(prosecdef)
          AND bool_and(proconfig @> ARRAY['search_path=public'])
     FROM fn) AS ok_funcoes,
  -- anon sem EXECUTE em nenhuma; authenticated executa só as de checagem
  (SELECT bool_and(NOT has_function_privilege('anon', oid, 'EXECUTE')) FROM fn) AS ok_anon_sem_execute,
  (SELECT bool_and(has_function_privilege('authenticated', oid, 'EXECUTE'))
     FROM fn WHERE proname IN ('compat_loja_pode_ler_grupo', 'compat_loja_pode_gravar_grupo')) AS ok_authenticated_execute,

  -- triggers de limite/texto ligados
  (SELECT count(*) = 2 AND bool_and(tgenabled = 'O')
     FROM pg_trigger
    WHERE NOT tgisinternal
      AND tgname IN ('compat_loja_grupos_validar', 'compat_loja_modelos_validar')
      AND tgrelid IN (to_regclass('public.compatibilidade_grupos_loja'),
                      to_regclass('public.compatibilidade_modelos_loja'))) AS ok_triggers,

  -- anon sem acesso às tabelas
  NOT has_table_privilege('anon', 'public.compatibilidade_grupos_loja', 'SELECT,INSERT,UPDATE,DELETE')
    AND NOT has_table_privilege('anon', 'public.compatibilidade_modelos_loja', 'SELECT,INSERT,UPDATE,DELETE') AS ok_anon_sem_tabela,

  -- "Começar do zero": as 2 linhas MANTER no catálogo
  coalesce((SELECT def ~ '\(1600,\s*''MANTER'',\s*NULL,\s*''public\.compatibilidade_grupos_loja'''
               AND def ~ '\(1610,\s*''MANTER'',\s*NULL,\s*''public\.compatibilidade_modelos_loja'''
              FROM zc), false) AS ok_zerar_catalogo,

  -- oficiais intocadas: continuam sem coluna de loja
  NOT EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public'
                 AND table_name IN ('grupos_compatibilidade_pelicula', 'grupo_compatibilidade_modelos')
                 AND column_name = 'loja_user_id') AS ok_oficiais_sem_coluna_loja,

  -- informativos (não são ok_*): policies das oficiais = o mesmo número do
  -- 1-diagnostico-antes.sql; quantas lojas já cadastraram algo
  (SELECT count(*) FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('grupos_compatibilidade_pelicula', 'grupo_compatibilidade_modelos')) AS policies_oficiais,
  (SELECT count(DISTINCT loja_user_id) FROM public.compatibilidade_grupos_loja) AS lojas_com_grupo;
