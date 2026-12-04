-- Compatibilidade por loja — 1) DIAGNÓSTICO ANTES (SÓ LEITURA; não grava nada)
-- Rode sozinho no SQL Editor. Devolve UMA linha, só contagens e true/false
-- (nenhum dado de cliente). Esperado: todas as colunas ok_* = true.
--   ok_grupos_loja_nao_existe / ok_modelos_loja_nao_existe : tabelas novas ainda não existem
--   ok_is_funcionario_of : função de funcionário igual à que a migration reutiliza
--                          (SECURITY DEFINER, lê loja_funcionarios com ativo = true)
--   ok_zerar_ancora      : _zerar_catalogo() tem a linha 1530 (catalogo_dispositivos_custom) 1 vez
--   ok_zerar_ordens_livres : ordens 1600 e 1610 livres no _zerar_catalogo()
--   ok_oficiais_existem  : tabelas oficiais estão lá (não são alteradas)
-- Se ok_zerar_* vier false, NÃO aplique: me mande a linha.
SELECT
  to_regclass('public.compatibilidade_grupos_loja')  IS NULL AS ok_grupos_loja_nao_existe,
  to_regclass('public.compatibilidade_modelos_loja') IS NULL AS ok_modelos_loja_nao_existe,
  EXISTS (
    SELECT 1
      FROM pg_proc p
     WHERE p.oid = to_regprocedure('public.is_funcionario_of(uuid)')
       AND p.prosecdef
       AND p.prorettype = 'boolean'::regtype
       AND pg_get_functiondef(p.oid) ~ 'loja_funcionarios'
       AND pg_get_functiondef(p.oid) ~ 'funcionario_user_id\s*=\s*auth\.uid\(\)'
       AND pg_get_functiondef(p.oid) ~ 'loja_user_id\s*=\s*owner_user_id'
       AND pg_get_functiondef(p.oid) ~ 'ativo\s*=\s*true'
  ) AS ok_is_funcionario_of,
  coalesce((
    SELECT count(*) = 1
      FROM regexp_matches(
        pg_get_functiondef(to_regprocedure('public._zerar_catalogo()')),
        '\(1530,\s*''MANTER'',\s*NULL,\s*''public\.catalogo_dispositivos_custom'',\s*''user_id = \$1''\),', 'g')
  ), false) AS ok_zerar_ancora,
  coalesce(pg_get_functiondef(to_regprocedure('public._zerar_catalogo()')) !~ '\(16[01]0,', false) AS ok_zerar_ordens_livres,
  to_regclass('public.grupos_compatibilidade_pelicula') IS NOT NULL
    AND to_regclass('public.grupo_compatibilidade_modelos') IS NOT NULL AS ok_oficiais_existem,
  (SELECT count(*) FROM public.grupos_compatibilidade_pelicula) AS grupos_oficiais,
  (SELECT count(*) FROM public.grupo_compatibilidade_modelos)   AS modelos_oficiais,
  (SELECT count(*) FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('grupos_compatibilidade_pelicula', 'grupo_compatibilidade_modelos')) AS policies_oficiais;
