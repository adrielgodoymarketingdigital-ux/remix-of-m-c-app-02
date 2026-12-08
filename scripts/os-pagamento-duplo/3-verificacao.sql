-- OS pagamento duplo — FASE 1 — 3) VERIFICAÇÃO DEPOIS (SÓ LEITURA).
-- Uma linha; esperado: TODOS os ok_* = true.
WITH col AS (
  SELECT column_name, udt_name, is_nullable
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'ordens_servico'
    AND column_name IN ('segunda_forma_pagamento', 'valor_segunda_forma')
),
fn AS (
  SELECT p.oid, md5(p.prosrc) AS md5_corpo, p.prosecdef, p.proconfig
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'fn_extrato_eventos_raw'
)
SELECT
  EXISTS (SELECT 1 FROM col WHERE column_name = 'segunda_forma_pagamento' AND udt_name = 'forma_pagamento' AND is_nullable = 'YES') AS ok_coluna_segunda_forma,
  EXISTS (SELECT 1 FROM col WHERE column_name = 'valor_segunda_forma' AND udt_name = 'numeric' AND is_nullable = 'YES')            AS ok_coluna_valor_segunda,
  (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.ordens_servico'::regclass AND contype = 'c' AND convalidated
     AND conname IN ('ordens_servico_segunda_forma_par_chk',
                     'ordens_servico_valor_segunda_forma_positivo_chk',
                     'ordens_servico_segunda_forma_diferente_chk')) = 3                     AS ok_tres_constraints_validas,
  (SELECT count(*) FROM fn) = 1                                                             AS ok_fn_extrato_unica,
  (SELECT md5_corpo FROM fn) = 'd19a676635055d22d59a3abf25fe9181'                            AS ok_fn_extrato_corpo_novo,
  (SELECT prosecdef FROM fn)                                                                AS ok_fn_security_definer,
  (SELECT proconfig FROM fn) = ARRAY['search_path=public']                                  AS ok_fn_search_path,
  NOT has_function_privilege('anon', (SELECT oid FROM fn), 'EXECUTE')                       AS ok_anon_sem_execute,
  has_function_privilege('authenticated', (SELECT oid FROM fn), 'EXECUTE')                  AS ok_authenticated_com_execute,
  -- Fase 1: nenhuma tela grava a 2ª forma, então nenhuma OS pode ter.
  NOT EXISTS (SELECT 1 FROM public.ordens_servico
              WHERE segunda_forma_pagamento IS NOT NULL OR valor_segunda_forma IS NOT NULL) AS ok_fase1_nenhuma_os_com_segunda_forma;
