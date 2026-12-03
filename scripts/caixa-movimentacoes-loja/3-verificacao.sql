-- PASSO 3: verificação DEPOIS de aplicar. SÓ LEITURA (catálogo do banco).
-- Devolve UMA linha. Tudo certo = todas as colunas "ok_*" true e
-- policies_em_caixa_movimentacoes = 2.
WITH nova AS (
  SELECT * FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'caixa_movimentacoes'
    AND policyname = 'loja le movimentacoes dos seus caixas'
),
antiga AS (
  SELECT * FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'caixa_movimentacoes'
    AND policyname = 'usuarios podem gerenciar suas movimentacoes'
),
fn AS (
  SELECT p.prosecdef, p.proconfig, p.provolatile
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'caixa_e_da_loja_do_usuario'
)
SELECT
  (SELECT count(*) FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'caixa_movimentacoes')            AS policies_em_caixa_movimentacoes,
  -- nova: existe, só SELECT, permissiva, só authenticated, usa a função
  (SELECT count(*) = 1 FROM nova)                                                 AS ok_nova_existe,
  (SELECT bool_and(cmd = 'SELECT' AND permissive = 'PERMISSIVE'
                   AND roles = '{authenticated}'::name[]
                   AND qual ILIKE '%caixa_e_da_loja_do_usuario(caixa_id)%'
                   AND with_check IS NULL) FROM nova)                             AS ok_nova_formato,
  -- antiga: intacta (FOR ALL, public, user_id nas duas cláusulas)
  (SELECT count(*) = 1 FROM antiga)                                               AS ok_antiga_existe,
  (SELECT bool_and(cmd = 'ALL' AND permissive = 'PERMISSIVE'
                   AND roles = '{public}'::name[]
                   AND replace(qual, ' ', '')       = '(auth.uid()=user_id)'
                   AND replace(with_check, ' ', '') = '(auth.uid()=user_id)') FROM antiga) AS ok_antiga_intacta,
  -- função: SECURITY DEFINER, STABLE, search_path fixo
  (SELECT bool_and(prosecdef AND provolatile = 's'
                   AND proconfig @> ARRAY['search_path=public']) FROM fn)         AS ok_funcao,
  (SELECT relrowsecurity FROM pg_class
    WHERE oid = 'public.caixa_movimentacoes'::regclass)                           AS ok_rls_ligada,
  (SELECT NOT has_function_privilege('anon',
     'public.caixa_e_da_loja_do_usuario(uuid)', 'EXECUTE'))                       AS ok_anon_sem_execute;
