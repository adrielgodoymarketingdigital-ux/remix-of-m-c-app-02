-- DEPOIS de aplicar (SOMENTE LEITURA). Todas as linhas "confere" devem dar OK.
WITH f AS (
  SELECT p.proname, p.prosrc, p.prosecdef AND p.proconfig = ARRAY['search_path=public'] AS seguro,
         NOT has_function_privilege('anon', p.oid, 'EXECUTE')
           AND has_function_privilege('authenticated', p.oid, 'EXECUTE') = (p.proname = 'fiscal_admin_planos') AS permissoes
  FROM pg_proc p
  WHERE p.oid IN ('public.fiscal_plano_da_loja(uuid)'::regprocedure, 'public.fiscal_plano_valendo(uuid)'::regprocedure, 'public.fiscal_admin_planos()'::regprocedure)
), planos AS (
  SELECT a.plano_tipo::text AS tipo, a.status::text AS status, p.plano, public.fiscal_plano_valendo(a.user_id) AS valendo
  FROM public.assinaturas a CROSS JOIN LATERAL public.fiscal_plano_da_loja(a.user_id) p
  WHERE a.plano_tipo::text LIKE 'profissional%'
), saida AS (
  SELECT 1 AS ordem, 'confere: só o Ultra vale' AS item, CASE WHEN prosrc LIKE '%= ''ultra''%' AND seguro AND permissoes THEN 'OK' ELSE 'ERRO' END AS resultado FROM f WHERE proname = 'fiscal_plano_valendo'
  UNION ALL
  SELECT 2, 'confere: Ultra cancelado até o fim do período', CASE WHEN prosrc LIKE '%canceled%' AND seguro AND permissoes THEN 'OK' ELSE 'ERRO' END FROM f WHERE proname = 'fiscal_plano_da_loja'
  UNION ALL
  SELECT 3, 'confere: contagens do painel', CASE WHEN prosrc LIKE '%liberada_a_mao%' AND seguro AND permissoes THEN 'OK' ELSE 'ERRO' END FROM f WHERE proname = 'fiscal_admin_planos'
  UNION ALL
  SELECT 4, 'confere: nenhum Profissional com fiscal pelo plano', CASE WHEN count(*) FILTER (WHERE valendo IS NOT NULL AND tipo NOT LIKE '%ultra%') = 0 THEN 'OK' ELSE 'ERRO' END FROM planos
  UNION ALL
  SELECT 5, 'confere: linha profissional do limite guardada', CASE WHEN count(*) = 2 THEN 'OK' ELSE 'ERRO' END FROM public.fiscal_limites_plano
  UNION ALL
  SELECT 6, 'chave acesso_por_plano (deve estar como antes)', CASE WHEN g.acesso_por_plano THEN 'LIGADA' ELSE 'desligada' END FROM public.fiscal_liberacao_global g WHERE g.id
  UNION ALL
  SELECT 7, 'Ultra em dia', count(*) FILTER (WHERE plano = 'ultra' AND status <> 'canceled')::text FROM planos
  UNION ALL
  SELECT 8, 'Ultra cancelado, ainda no período pago', count(*) FILTER (WHERE plano = 'ultra' AND status = 'canceled')::text FROM planos
  UNION ALL
  SELECT 9, 'Profissional em dia', count(*) FILTER (WHERE plano = 'profissional')::text FROM planos
)
SELECT item, resultado FROM saida ORDER BY ordem LIMIT 20;
