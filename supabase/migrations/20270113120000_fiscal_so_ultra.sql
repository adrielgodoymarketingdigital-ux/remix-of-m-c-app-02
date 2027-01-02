-- =====================================================================
-- Fiscal só no Ultra: o plano Profissional deixa de dar acesso ao fiscal.
--
-- >>> DEPOIS DESTA, NUNCA REAPLICAR 20270110120000_fiscal_simples_acesso_plano.sql: ela
-- >>> devolveria o fiscal ao Profissional e desfaria a correção do Ultra cancelado.
--
-- Com a chave acesso_por_plano DESLIGADA, aplicar não muda o acesso de nenhuma loja. A
-- chave, os limites, a fila, a capacidade e as liberações à mão não são tocados. A linha
-- 'profissional' de fiscal_limites_plano fica guardada, sem uso.
--
-- Trocadas, com a mesma assinatura e as mesmas permissões, a partir de 20270110120000:
--   fiscal_plano_valendo   só 'ultra' vale para acesso e limite (era Profissional ou Ultra)
--   fiscal_admin_planos    lojas_ultra = Ultra em dia e não bloqueado;
--                          lojas_profissional = Profissional em dia SEM liberação à mão
--   fiscal_plano_da_loja   Ultra CANCELADO vale até data_fim, sem os 3 dias de carência
--
-- Correção do cabeçalho de 20270110120000: lá está "Cancelada perde na hora, como no resto
-- do app". O resto do app NÃO faz isso: mantém o acesso até o fim do período pago
-- (src/hooks/useAssinatura.ts, "Status cancelado = verificar data_fim").
--
-- Ultra cancelado NÃO mantém o fiscal: sem data_fim; teste cancelado (trial_canceled);
-- cortesia do admin; conta bloqueada; sem pagamento confirmado. Reembolso pela Ticto ou
-- Hotmart já troca o plano para 'demonstracao'. Estorno na Pagar.me não é registrado no
-- banco, então não há como reconhecê-lo aqui.
--
-- ROLLBACK: scripts/fiscal-so-ultra/rollback.sql (sem deploy)
-- Depende de 20270110140000. Idempotente.
-- Aplicar À MÃO no SQL Editor. NUNCA `supabase db push`.
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

-- O corpo das funções só é conferido quando elas rodam: melhor falhar aqui.
DO $$
DECLARE
  v_falta text;
BEGIN
  SELECT string_agg(c, ', ' ORDER BY c) INTO v_falta
    FROM unnest(ARRAY['data_inicio', 'payment_provider', 'payment_method', 'trial_canceled', 'liberacao_temp_id', 'concedido_admin_em']) c
   WHERE NOT EXISTS (SELECT 1 FROM pg_attribute t WHERE t.attrelid = 'public.assinaturas'::regclass AND t.attname = c AND NOT t.attisdropped);
  IF v_falta IS NOT NULL OR to_regclass('public.historico_bloqueios') IS NULL
     OR to_regprocedure('public.fiscal_admin_capacidade()') IS NULL THEN
    RAISE EXCEPTION 'Falta no banco: %', coalesce('assinaturas.' || v_falta, 'historico_bloqueios ou a migration 20270110140000');
  END IF;
END
$$;

-- ---------------------------------------------------------------------
-- 1) O plano da loja: Ultra cancelado vale até o fim do período pago
-- ---------------------------------------------------------------------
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
         s.bloqueado_admin, s.bloqueado_tipo, s.data_inicio, s.payment_provider, s.payment_method,
         s.trial_canceled, s.liberacao_temp_id, s.concedido_admin_em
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
  ELSIF v_plano = 'ultra' AND v_status = 'canceled'
     -- Dentro do período pago, sem carência: src/hooks/useAssinatura.ts, "Status cancelado = verificar data_fim".
     AND a.data_fim IS NOT NULL AND now() < a.data_fim
     AND a.trial_canceled IS NOT TRUE
     -- Cortesia do admin não é pagamento (mesma regra de indicacao_indicado_ativo, 20261210120000).
     AND a.liberacao_temp_id IS NULL
     AND NOT (a.concedido_admin_em IS NOT NULL
              AND a.concedido_admin_em >= coalesce(a.data_inicio, a.concedido_admin_em) - interval '1 minute')
     AND NOT (a.concedido_admin_em IS NULL AND a.data_inicio IS NOT NULL
              AND EXISTS (SELECT 1 FROM public.historico_bloqueios h
                           WHERE h.user_id = p_user_id AND h.acao = 'desbloqueio'
                             AND h.motivo IS DISTINCT FROM 'Desbloqueado pelo administrador'
                             AND h.created_at BETWEEN a.data_inicio - interval '5 minutes' AND a.data_inicio + interval '5 minutes'))
     -- Pagamento confirmado:
     AND coalesce(
           -- só o webhook da venda paga grava estes provedores
           a.payment_provider IN ('ticto', 'hotmart')
           OR (a.payment_provider = 'pagarme' AND (
                 -- PIX só é gravado na assinatura depois de pago
                 a.payment_method = 'pix'
                 -- Cartão nasce com data_fim = data_inicio + período exato, ainda sem confirmação.
                 -- O pagamento confirmado regrava data_fim a partir da data em que foi pago.
                 OR (a.payment_method = 'credit_card'
                     AND abs(extract(epoch FROM a.data_fim - a.data_inicio)
                             - CASE WHEN a.tipo LIKE '%anual' THEN 365 ELSE 30 END * 86400) > 0.1))),
           false) THEN
    RETURN QUERY SELECT v_plano, 'ok'::text;
  ELSE
    RETURN QUERY SELECT NULL::text, 'vencido'::text;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_plano_da_loja(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_plano_da_loja(uuid) TO service_role;

-- ---------------------------------------------------------------------
-- 2) O plano que VALE para acesso e limite: só o Ultra, e só com a chave ligada
-- ---------------------------------------------------------------------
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
  RETURN (SELECT p.plano FROM public.fiscal_plano_da_loja(p_user_id) p WHERE p.plano = 'ultra');
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_plano_valendo(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_plano_valendo(uuid) TO service_role;

-- ---------------------------------------------------------------------
-- 3) Contagens do painel do admin (contam mesmo com a chave desligada)
-- ---------------------------------------------------------------------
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
      SELECT p.plano,
             coalesce(l.acesso_bloqueado, false) AS bloqueada,
             coalesce(l.liberada AND NOT l.acesso_bloqueado, false) AS liberada_a_mao
      FROM public.assinaturas a
      CROSS JOIN LATERAL public.fiscal_plano_da_loja(a.user_id) p
      LEFT JOIN public.fiscal_lojas_liberadas l ON l.user_id = a.user_id
      WHERE a.plano_tipo::text LIKE 'profissional%' AND p.plano IS NOT NULL
    )
    SELECT g.acesso_por_plano,
           (SELECT l.limite_notas_mes FROM public.fiscal_limites_plano l WHERE l.plano = 'profissional'),
           (SELECT l.limite_notas_mes FROM public.fiscal_limites_plano l WHERE l.plano = 'ultra'),
           (SELECT count(*)::int FROM planos WHERE planos.plano = 'profissional' AND NOT planos.liberada_a_mao),
           (SELECT count(*)::int FROM planos WHERE planos.plano = 'ultra' AND NOT planos.bloqueada),
           coalesce((SELECT array_agg(b.user_id) FROM public.fiscal_lojas_liberadas b WHERE b.acesso_bloqueado), '{}')
    FROM public.fiscal_liberacao_global g WHERE g.id;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_planos() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_planos() TO authenticated;

COMMENT ON COLUMN public.fiscal_liberacao_global.acesso_por_plano IS
  'true = dono com plano Ultra em dia usa o fiscal sem liberação manual, com o limite do plano. Desligada por padrão.';

COMMIT;

-- Conferência (somente leitura): as três linhas devem dar tudo true.
SELECT p.proname AS funcao,
       CASE p.proname
         WHEN 'fiscal_plano_valendo' THEN p.prosrc LIKE '%= ''ultra''%'
         WHEN 'fiscal_admin_planos'  THEN p.prosrc LIKE '%liberada_a_mao%'
         ELSE p.prosrc LIKE '%canceled%' END AS versao_nova,
       p.prosecdef AND p.proconfig = ARRAY['search_path=public'] AS definer_e_search_path,
       NOT has_function_privilege('anon', p.oid, 'EXECUTE')
         AND has_function_privilege('authenticated', p.oid, 'EXECUTE') = (p.proname = 'fiscal_admin_planos') AS permissoes
FROM pg_proc p
WHERE p.oid IN ('public.fiscal_plano_da_loja(uuid)'::regprocedure, 'public.fiscal_plano_valendo(uuid)'::regprocedure,
                'public.fiscal_admin_planos()'::regprocedure)
ORDER BY 1 LIMIT 3;
