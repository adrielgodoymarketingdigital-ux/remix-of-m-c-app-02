-- =====================================================================
-- CRM — REATIVAÇÃO DE EX-ASSINANTES — VERIFICAÇÃO depois da migration
-- 20261206120000_crm_reativacao_ex_assinantes.sql. SOMENTE LEITURA.
-- UMA linha. Esperado: todas as colunas ok_* = true.
-- As colunas info_* são só CONTAGENS (anotar e me mandar). Elas chamam a
-- função com uma campanha que não existe ("conferencia_reativacao"), na
-- janela padrão (3 a 120 dias) e pausa 120: não gravam nada.
-- info_total_elegiveis deve ser igual ou um pouco menor que
-- elegiveis_telefones do diagnóstico (a pausa e o opt-out por vínculo de
-- outra conta do mesmo telefone tiram mais alguns).
-- =====================================================================
WITH f AS (
  SELECT p.oid, p.proname, md5(regexp_replace(p.prosrc, '\s+', ' ', 'g')) AS h,
         p.prosecdef AND p.proconfig @> ARRAY['search_path=public'] AS definer_fixo,
         p.proacl IS NULL OR EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0) AS public_executa
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname IN ('_crm_pagantes', '_crm_profile_elegivel', 'crm_normalizar_telefone',
                       'crm_contato_registrar', 'crm_reativacao_contato')
),
nova AS (SELECT * FROM f WHERE proname = 'crm_reativacao_contato'),
r AS (
  SELECT CASE WHEN (SELECT count(*) FROM nova) = 1
              THEN public.crm_reativacao_contato('conferencia_reativacao', 1, 120, 3, 120) END AS j
)
SELECT
  coalesce((SELECT string_agg(h, ' / ' ORDER BY proname) FROM f WHERE proname IN ('_crm_pagantes', '_crm_profile_elegivel', 'crm_normalizar_telefone'))
    = '83436d28276fb79cf60bef2da5fd0890 / 62d97936d613da5e272e0e70cacc4047 / 743b00cfd292a0196daded7f16ef5e4c', false) AS ok_dependencias_intactas,
  coalesce((SELECT h FROM f WHERE proname = 'crm_contato_registrar') = 'f2f3e2383f4f54ebd7482afd4c699f44', false) AS ok_registro_intacto,
  coalesce((SELECT h FROM nova) = 'b782c1437dc091bf315811944d0427b7', false) AS ok_funcao_repositorio,
  coalesce((SELECT count(*) = 1 FROM nova
             WHERE pg_get_function_identity_arguments(oid) = 'p_campanha text, p_limite integer, p_pausa_dias integer, p_dias_vencido_min integer, p_dias_vencido_max integer, p_segundo_contato boolean, p_campanha_anterior text, p_dias_apos_anterior integer, p_exclui_respondeu_apos_dias integer, p_user_ids uuid[]'
               AND pg_get_function_result(oid) = 'jsonb'), false) AS ok_assinatura,
  coalesce((SELECT bool_and(definer_fixo AND NOT public_executa) FROM nova), false) AS ok_definer_search_path,
  coalesce((SELECT bool_and(has_function_privilege('service_role', oid, 'EXECUTE')
                            AND NOT has_function_privilege('anon', oid, 'EXECUTE')
                            AND NOT has_function_privilege('authenticated', oid, 'EXECUTE')) FROM nova), false) AS ok_so_service_role,
  coalesce((SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass('public.crm_contato_campanha'))
    AND NOT has_table_privilege('anon', 'public.crm_contato_campanha', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.crm_contato_campanha', 'SELECT'), false) AS ok_tabela_contato_fechada,
  coalesce((SELECT jsonb_typeof(j->'itens') = 'array' FROM r), false) AS ok_funcao_responde,
  (SELECT (j->>'total_elegiveis')::int FROM r) AS info_total_elegiveis,
  (SELECT (j->>'excluidos_por_pausa')::int FROM r) AS info_excluidos_por_pausa;
