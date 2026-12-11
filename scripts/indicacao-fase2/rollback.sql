-- =====================================================================
-- ROLLBACK da migração 20261211130000_indicacao_fase2_desconto_pix.sql.
-- NÃO RODE, só em emergência.
--
-- O JEITO SEGURO DE DESFAZER A FASE 2 É OUTRO: publicar de volta as
-- versões anteriores das Edge Functions create-pix-order e
-- create-pix-order-renovacao e DEIXAR as colunas, a tabela e as funções
-- desta migração no banco. Elas não atrapalham nada: colunas NULLABLE
-- sem default, tabela invisível ao cliente, funções sem EXECUTE para o
-- cliente.
--
-- Este script só é necessário se for mesmo preciso apagar tudo, e SÓ
-- DEPOIS de reverter as Edge Functions (as novas gravam nas colunas e
-- chamam as funções; sem elas, a gravação do PIX falharia).
--
-- O que faz (reexecutável, uma transação):
--   1. restaura indicacao_indicado_ativo e indicacao_meu_resumo da fase 1
--      (texto idêntico ao de 20261210120000);
--   2. apaga indicacao_desconto_percentual, indicacao_registrar_cpf,
--      indicacao_mesmo_cpf e indicacao_faixa;
--   3. apaga a tabela indicacao_cpf (perde os HMACs de CPF, definitivo);
--   4. apaga as 4 constraints e as 4 colunas novas de pagamentos_pix
--      (perde o histórico de desconto dos PIX gerados, definitivo).
-- Não toca em nenhuma tabela/função da fase 1 além das 2 restauradas.
-- =====================================================================

BEGIN;

-- ---------- 1. funções da fase 1 (texto original) ---------------------
CREATE OR REPLACE FUNCTION public.indicacao_indicado_ativo(p_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.assinaturas a
    WHERE a.user_id = p_user_id
      AND a.plano_tipo::text IN (
        'basico_mensal', 'basico_anual',
        'intermediario_mensal', 'intermediario_anual',
        'profissional_mensal', 'profissional_anual',
        'profissional_ultra_mensal', 'profissional_ultra_anual')
      AND a.status::text = 'active'
      AND a.data_fim IS NOT NULL
      AND a.data_fim + interval '3 days' > now()
      AND coalesce(a.bloqueado_admin, false) = false
      AND a.liberacao_temp_id IS NULL
      AND NOT (
        a.concedido_admin_em IS NOT NULL
        AND a.concedido_admin_em >= coalesce(a.data_inicio, a.concedido_admin_em) - interval '1 minute')
      AND NOT (
        a.concedido_admin_em IS NULL
        AND a.data_inicio IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.historico_bloqueios h
          WHERE h.user_id = a.user_id
            AND h.acao = 'desbloqueio'
            AND h.motivo IS DISTINCT FROM 'Desbloqueado pelo administrador'
            AND h.created_at BETWEEN a.data_inicio - interval '5 minutes'
                                 AND a.data_inicio + interval '5 minutes'))
      AND (
        EXISTS (
          SELECT 1 FROM public.pagamentos_pix p
          WHERE p.user_id = a.user_id
            AND p.status = 'paid'
            AND p.paid_at IS NOT NULL
            AND p.paid_at
                + CASE WHEN p.plano_tipo LIKE '%anual' THEN interval '365 days'
                       ELSE interval '30 days' END
                + interval '3 days' > now())
        OR (a.payment_provider = 'pagarme' AND a.pagarme_subscription_id IS NOT NULL)
        OR a.payment_provider IN ('ticto', 'hotmart')
        OR a.stripe_subscription_id IS NOT NULL
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.indicacao_meu_resumo()
RETURNS TABLE (
  codigo           text,
  total            integer,
  ativos           integer,
  faixa_percentual integer,
  indicados        jsonb
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_eu       uuid := auth.uid();
  v_codigo   text;
  v_alfabeto constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; -- 31, sem 0/O/1/I/L
  v_tent     integer := 0;
  v_total    integer;
  v_ativos   integer;
  v_lista    jsonb;
BEGIN
  IF v_eu IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501';
  END IF;

  IF public.indicacao_eh_funcionario(v_eu) THEN
    RETURN QUERY SELECT NULL::text, 0, 0, 0, '[]'::jsonb;
    RETURN;
  END IF;

  SELECT c.codigo INTO v_codigo FROM public.indicacao_codigos c WHERE c.user_id = v_eu;

  WHILE v_codigo IS NULL LOOP
    v_tent := v_tent + 1;
    IF v_tent > 20 THEN
      RAISE EXCEPTION 'falha_ao_gerar_codigo';
    END IF;
    SELECT string_agg(substr(v_alfabeto, 1 + floor(random() * 31)::int, 1), '')
      INTO v_codigo FROM generate_series(1, 6);
    BEGIN
      INSERT INTO public.indicacao_codigos (user_id, codigo) VALUES (v_eu, v_codigo);
    EXCEPTION WHEN unique_violation THEN
      -- código repetido (tenta outro) ou corrida com outra aba (lê o salvo)
      SELECT c.codigo INTO v_codigo FROM public.indicacao_codigos c WHERE c.user_id = v_eu;
    END;
  END LOOP;

  WITH lista AS (
    SELECT row_number() OVER (ORDER BY i.criada_em, i.id)::int AS ordem,
           public.indicacao_indicado_ativo(i.indicado_id)       AS ativo
    FROM public.indicacoes i
    WHERE i.indicador_id = v_eu
  )
  SELECT count(*)::int,
         (count(*) FILTER (WHERE l.ativo))::int,
         coalesce(jsonb_agg(jsonb_build_object('ordem', l.ordem, 'ativo', l.ativo) ORDER BY l.ordem), '[]'::jsonb)
    INTO v_total, v_ativos, v_lista
  FROM lista l;

  RETURN QUERY SELECT
    v_codigo,
    v_total,
    v_ativos,
    CASE WHEN v_ativos >= 3 THEN 20
         WHEN v_ativos = 2  THEN 15
         WHEN v_ativos = 1  THEN 10
         ELSE 0 END,
    v_lista;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.indicacao_indicado_ativo(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.indicacao_meu_resumo()         FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.indicacao_meu_resumo()         TO authenticated;

-- ---------- 2. funções novas -------------------------------------------
DROP FUNCTION IF EXISTS public.indicacao_desconto_percentual(uuid);
DROP FUNCTION IF EXISTS public.indicacao_registrar_cpf(uuid, text, text, text);
DROP FUNCTION IF EXISTS public.indicacao_mesmo_cpf(uuid, uuid);
DROP FUNCTION IF EXISTS public.indicacao_faixa(integer);

-- ---------- 3. tabela ----------------------------------------------------
DROP TABLE IF EXISTS public.indicacao_cpf;

-- ---------- 4. pagamentos_pix ---------------------------------------------
ALTER TABLE public.pagamentos_pix
  DROP CONSTRAINT IF EXISTS pagamentos_pix_valor_original_coerente_chk,
  DROP CONSTRAINT IF EXISTS pagamentos_pix_desconto_indicacao_centavos_chk,
  DROP CONSTRAINT IF EXISTS pagamentos_pix_desconto_indicacao_percent_chk,
  DROP CONSTRAINT IF EXISTS pagamentos_pix_desconto_origem_chk,
  DROP COLUMN IF EXISTS desconto_indicacao_centavos,
  DROP COLUMN IF EXISTS desconto_indicacao_percent,
  DROP COLUMN IF EXISTS desconto_origem,
  DROP COLUMN IF EXISTS valor_original_centavos;

COMMIT;
