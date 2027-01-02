-- =====================================================================
-- ROLLBACK de 20270113120000_fiscal_so_ultra.sql: as três funções voltam a ser,
-- letra por letra, as de 20270110120000 (Profissional com fiscal de novo; Ultra
-- cancelado perde o fiscal na hora). Não mexe em nenhum dado.
-- Só o SQL, sem deploy. Rodar À MÃO no SQL Editor. Idempotente.
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.fiscal_plano_da_loja(p_user_id uuid)
RETURNS TABLE (plano text, motivo text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  a        record;
  v_plano  text;
  v_status text;
BEGIN
  -- Nota fiscal brasileira: loja de outro país não entra pelo plano, e a tela não mostra nem o aviso.
  IF EXISTS (SELECT 1 FROM public.profiles pr
              WHERE pr.user_id = p_user_id
                AND coalesce(nullif(to_jsonb(pr) ->> 'mercado', ''), 'BR') <> 'BR') THEN
    RETURN QUERY SELECT NULL::text, 'fora_do_brasil'::text;
    RETURN;
  END IF;

  SELECT s.plano_tipo::text AS tipo, s.status::text AS status, s.data_fim, s.updated_at,
         s.bloqueado_admin, s.bloqueado_tipo
    INTO a FROM public.assinaturas s WHERE s.user_id = p_user_id LIMIT 1;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::text, 'sem_assinatura'::text;
    RETURN;
  END IF;

  v_status := a.status;
  v_plano := CASE
    WHEN a.tipo IN ('profissional_ultra_mensal', 'profissional_ultra_anual') THEN 'ultra'
    WHEN a.tipo IN ('profissional_mensal', 'profissional_anual') THEN 'profissional'
  END;

  -- Conta bloqueada pelo admin; "ate_assinar" deixa de valer com plano pago ativo.
  IF a.bloqueado_admin IS TRUE
     AND NOT (a.bloqueado_tipo IS NOT DISTINCT FROM 'ate_assinar' AND v_plano IS NOT NULL AND v_status = 'active') THEN
    RETURN QUERY SELECT NULL::text, 'bloqueado'::text;
    RETURN;
  END IF;

  IF v_plano IS NULL THEN
    RETURN QUERY SELECT NULL::text, CASE
      WHEN a.tipo IN ('trial', 'demonstracao') THEN 'teste'
      WHEN a.tipo = 'free' THEN 'gratuito'
      ELSE 'plano_menor' END;
    RETURN;
  END IF;

  IF v_status = 'trialing' THEN
    RETURN QUERY SELECT NULL::text, 'teste'::text;
  ELSIF (v_status = 'active' AND (a.data_fim IS NULL OR now() < a.data_fim + interval '3 days'))
     OR (v_status IN ('past_due', 'unpaid') AND a.data_fim IS NOT NULL
         AND now() < least(a.data_fim, a.updated_at + interval '2 days') + interval '3 days') THEN
    RETURN QUERY SELECT v_plano, 'ok'::text;
  ELSE
    RETURN QUERY SELECT NULL::text, 'vencido'::text;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_plano_da_loja(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_plano_da_loja(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.fiscal_plano_valendo(p_user_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.fiscal_liberacao_global g WHERE g.id AND g.acesso_por_plano) THEN
    RETURN NULL;
  END IF;
  RETURN (SELECT p.plano FROM public.fiscal_plano_da_loja(p_user_id) p);
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_plano_valendo(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_plano_valendo(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.fiscal_admin_planos()
RETURNS TABLE (acesso_por_plano boolean, limite_profissional integer, limite_ultra integer,
               lojas_profissional integer, lojas_ultra integer, bloqueadas uuid[])
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fiscal_exigir_admin();
  RETURN QUERY
    WITH planos AS (
      SELECT p.plano FROM public.assinaturas a
      CROSS JOIN LATERAL public.fiscal_plano_da_loja(a.user_id) p
      WHERE a.plano_tipo::text LIKE 'profissional%' AND p.plano IS NOT NULL
    )
    SELECT g.acesso_por_plano,
           (SELECT l.limite_notas_mes FROM public.fiscal_limites_plano l WHERE l.plano = 'profissional'),
           (SELECT l.limite_notas_mes FROM public.fiscal_limites_plano l WHERE l.plano = 'ultra'),
           (SELECT count(*)::int FROM planos WHERE planos.plano = 'profissional'),
           (SELECT count(*)::int FROM planos WHERE planos.plano = 'ultra'),
           coalesce((SELECT array_agg(b.user_id) FROM public.fiscal_lojas_liberadas b WHERE b.acesso_bloqueado), '{}')
    FROM public.fiscal_liberacao_global g WHERE g.id;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_planos() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_planos() TO authenticated;

COMMENT ON COLUMN public.fiscal_liberacao_global.acesso_por_plano IS
  'true = dono com plano Profissional ou Ultra em dia usa o fiscal sem liberação manual, com o limite do plano. Desligada por padrão.';

COMMIT;

-- Conferência (somente leitura): as três linhas devem dar ok = true.
SELECT p.proname AS funcao,
       CASE p.proname
         WHEN 'fiscal_plano_valendo' THEN p.prosrc NOT LIKE '%= ''ultra''%'
         WHEN 'fiscal_admin_planos'  THEN p.prosrc NOT LIKE '%l.liberada%'
         ELSE p.prosrc NOT LIKE '%canceled%' END AS ok
FROM pg_proc p
WHERE p.oid IN ('public.fiscal_plano_da_loja(uuid)'::regprocedure, 'public.fiscal_plano_valendo(uuid)'::regprocedure,
                'public.fiscal_admin_planos()'::regprocedure)
ORDER BY 1 LIMIT 3;
