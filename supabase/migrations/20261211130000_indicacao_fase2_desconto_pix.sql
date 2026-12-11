-- =====================================================================
-- PROGRAMA DE INDICAÇÃO — FASE 2 (base do desconto no PIX + trava de CPF).
-- Esta migração NÃO aplica desconto sozinha: quem aplica são as Edge
-- Functions create-pix-order e create-pix-order-renovacao (deploy DEPOIS
-- desta migração). 100% ADITIVA, reexecutável, numa transação só. NUNCA
-- aplicar com `supabase db push`: colar no SQL Editor.
-- Depende da fase 1 (20261210120000) já aplicada.
--
-- 1) pagamentos_pix ganha 4 colunas NULLABLE, sem default, sem backfill
--    (pagamento antigo = NULL = "antes da fase 2"):
--      valor_original_centavos      valor-base (pós pro-rata, antes dos descontos)
--      desconto_origem              'indicacao' | 'cupom' | 'nenhum'
--      desconto_indicacao_percent   faixa aplicável no momento (0/10/15/20)
--      desconto_indicacao_centavos  desconto de indicação aplicado (0 se o cupom ganhou)
--    + CHECK de coerência: valor_original_centavos IS NULL OR
--      valor_centavos BETWEEN 100 AND valor_original_centavos.
--    Nenhuma linha antiga pode violar: todas têm as colunas novas NULL.
-- 2) indicacao_cpf: HMAC-SHA256 do CPF (chave secreta só nas Edge
--    Functions; o CPF nunca chega ao banco). RLS ligada, sem policy, sem
--    acesso para anon/authenticated. Várias linhas por conta.
--    CPF CONFIÁVEL = origem 'pix' ou 'cartao' (conta logada gravando na
--    própria conta), ou 'pix_renovacao' SÓ depois que o PIX daquele
--    pagarme_order_id foi pago pela mesma conta (a rota /renovar é pública).
-- 3) Funções novas:
--      indicacao_faixa(int)                         0→0, 1→10, 2→15, 3+→20 (interna)
--      indicacao_mesmo_cpf(uuid, uuid)              CPF confiável em comum (interna)
--      indicacao_registrar_cpf(uuid,text,text,text) grava o HMAC (só service_role)
--      indicacao_desconto_percentual(uuid)          faixa do indicador (só service_role;
--                                                   funcionário → 0; ser indicado não conta)
-- 4) CREATE OR REPLACE, mesma assinatura/colunas:
--      indicacao_indicado_ativo  = regra da fase 1 intacta + "o indicado não
--                                  tem CPF confiável em comum com o seu indicador"
--      indicacao_meu_resumo      = fase 1 intacta, faixa via indicacao_faixa
--
-- Todas as funções: SET search_path = '' (nomes sempre qualificados).
-- Rollback: scripts/indicacao-fase2/rollback.sql (leia o cabeçalho antes).
-- =====================================================================

BEGIN;

-- ---------- 1. pagamentos_pix: colunas do desconto ---------------------
ALTER TABLE public.pagamentos_pix
  ADD COLUMN IF NOT EXISTS valor_original_centavos     integer,
  ADD COLUMN IF NOT EXISTS desconto_origem             text,
  ADD COLUMN IF NOT EXISTS desconto_indicacao_percent  smallint,
  ADD COLUMN IF NOT EXISTS desconto_indicacao_centavos integer;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = 'public.pagamentos_pix'::regclass
                   AND conname = 'pagamentos_pix_desconto_origem_chk') THEN
    ALTER TABLE public.pagamentos_pix ADD CONSTRAINT pagamentos_pix_desconto_origem_chk
      CHECK (desconto_origem IS NULL OR desconto_origem IN ('indicacao', 'cupom', 'nenhum'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = 'public.pagamentos_pix'::regclass
                   AND conname = 'pagamentos_pix_desconto_indicacao_percent_chk') THEN
    ALTER TABLE public.pagamentos_pix ADD CONSTRAINT pagamentos_pix_desconto_indicacao_percent_chk
      CHECK (desconto_indicacao_percent IS NULL OR desconto_indicacao_percent IN (0, 10, 15, 20));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = 'public.pagamentos_pix'::regclass
                   AND conname = 'pagamentos_pix_desconto_indicacao_centavos_chk') THEN
    ALTER TABLE public.pagamentos_pix ADD CONSTRAINT pagamentos_pix_desconto_indicacao_centavos_chk
      CHECK (desconto_indicacao_centavos IS NULL OR desconto_indicacao_centavos >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = 'public.pagamentos_pix'::regclass
                   AND conname = 'pagamentos_pix_valor_original_coerente_chk') THEN
    ALTER TABLE public.pagamentos_pix ADD CONSTRAINT pagamentos_pix_valor_original_coerente_chk
      CHECK (valor_original_centavos IS NULL
             OR valor_centavos BETWEEN 100 AND valor_original_centavos);
  END IF;
END;
$$;

COMMENT ON COLUMN public.pagamentos_pix.valor_original_centavos IS
  'Valor-base do PIX (pós pro-rata, antes de cupom/indicação). NULL = pagamento anterior à fase 2 da indicação.';
COMMENT ON COLUMN public.pagamentos_pix.desconto_origem IS
  'Desconto aplicado: indicacao, cupom ou nenhum (não somam: vale o maior; empate = cupom). NULL = anterior à fase 2.';
COMMENT ON COLUMN public.pagamentos_pix.desconto_indicacao_percent IS
  'Faixa de indicação aplicável quando o PIX foi gerado (0/10/15/20; 0 em plano anual). Gravada mesmo se o cupom ganhou.';
COMMENT ON COLUMN public.pagamentos_pix.desconto_indicacao_centavos IS
  'Desconto de indicação efetivamente aplicado, em centavos (0 se o cupom ganhou ou não havia faixa).';

-- ---------- 2. indicacao_cpf ----------------------------------------------
CREATE TABLE IF NOT EXISTS public.indicacao_cpf (
  user_id          uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cpf_hmac         text NOT NULL CHECK (cpf_hmac ~ '^[0-9a-f]{64}$'),
  origem           text NOT NULL CHECK (origem IN ('pix', 'pix_renovacao', 'cartao')),
  pagarme_order_id text,
  criado_em        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, cpf_hmac),
  CONSTRAINT indicacao_cpf_renovacao_com_pedido_chk
    CHECK (origem <> 'pix_renovacao' OR pagarme_order_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS indicacao_cpf_hmac_idx ON public.indicacao_cpf (cpf_hmac);

COMMENT ON TABLE public.indicacao_cpf IS
  'HMAC-SHA256 do CPF usado em pagamentos (chave só nas Edge Functions; nunca o CPF). Trava de indicação: indicado com CPF confiável em comum com o indicador não conta. Gravada só por indicacao_registrar_cpf().';

ALTER TABLE public.indicacao_cpf ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.indicacao_cpf FROM PUBLIC, anon, authenticated;
-- Sem policy: invisível a anon/authenticated; só service_role (bypass) e funções SECURITY DEFINER.

-- ---------- 3. funções internas novas --------------------------------------
CREATE OR REPLACE FUNCTION public.indicacao_faixa(p_ativos integer)
RETURNS integer
LANGUAGE sql IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE WHEN p_ativos >= 3 THEN 20
              WHEN p_ativos = 2  THEN 15
              WHEN p_ativos = 1  THEN 10
              ELSE 0 END;
$$;

-- true quando as duas contas têm algum CPF CONFIÁVEL em comum.
-- Sem CPF conhecido de um dos lados → false (não bloqueia).
CREATE OR REPLACE FUNCTION public.indicacao_mesmo_cpf(p_a uuid, p_b uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  WITH confiaveis AS (
    SELECT c.user_id, c.cpf_hmac
    FROM public.indicacao_cpf c
    WHERE c.user_id IN (p_a, p_b)
      AND (
        c.origem IN ('pix', 'cartao')
        OR (c.origem = 'pix_renovacao'
            AND EXISTS (
              SELECT 1 FROM public.pagamentos_pix p
              WHERE p.pagarme_order_id = c.pagarme_order_id
                AND p.user_id = c.user_id
                AND p.status = 'paid'))
      )
  )
  SELECT p_a IS NOT NULL AND p_b IS NOT NULL AND p_a <> p_b
     AND EXISTS (
       SELECT 1 FROM confiaveis x JOIN confiaveis y ON y.cpf_hmac = x.cpf_hmac
       WHERE x.user_id = p_a AND y.user_id = p_b);
$$;

-- Grava (ou atualiza) o HMAC do CPF de uma conta. Chamada SÓ pelas Edge
-- Functions (service_role). Entrada inválida → erro dos CHECKs da tabela.
-- Uma origem confiável ('pix'/'cartao') nunca é rebaixada; 'pix_renovacao'
-- vira 'pix' quando a própria conta logada usa o mesmo CPF; entre dois
-- 'pix_renovacao', o pedido já pago é preservado.
CREATE OR REPLACE FUNCTION public.indicacao_registrar_cpf(
  p_user_id uuid, p_cpf_hmac text, p_origem text, p_pagarme_order_id text DEFAULT NULL)
RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO public.indicacao_cpf AS c (user_id, cpf_hmac, origem, pagarme_order_id)
  VALUES (p_user_id, p_cpf_hmac, p_origem, p_pagarme_order_id)
  ON CONFLICT (user_id, cpf_hmac) DO UPDATE SET
    origem = CASE WHEN c.origem IN ('pix', 'cartao') THEN c.origem
                  ELSE EXCLUDED.origem END,
    pagarme_order_id = CASE
      WHEN c.origem IN ('pix', 'cartao') THEN c.pagarme_order_id
      WHEN EXCLUDED.origem IN ('pix', 'cartao') THEN EXCLUDED.pagarme_order_id
      WHEN EXISTS (SELECT 1 FROM public.pagamentos_pix p
                   WHERE p.pagarme_order_id = c.pagarme_order_id
                     AND p.user_id = c.user_id
                     AND p.status = 'paid') THEN c.pagarme_order_id
      ELSE EXCLUDED.pagarme_order_id END;
$$;

-- ---------- 4. regra de ativo (fase 1 intacta + trava de CPF) -------------
-- "Assinatura PAGA e em dia hoje" (decisões do dono, 2026-12-10).
-- Fase 2 (2026-12-11): o indicado também deixa de contar quando tem CPF
-- confiável em comum com o seu indicador (indicado_id é UNIQUE, então há
-- no máximo um indicador). O resto é o corpo da fase 1, sem mudança.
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
      AND NOT EXISTS (
        SELECT 1 FROM public.indicacoes i
        WHERE i.indicado_id = a.user_id
          AND public.indicacao_mesmo_cpf(i.indicado_id, i.indicador_id))
  );
$$;

-- ---------- 5. faixa do indicador (para as Edge Functions) -----------------
-- Conta só os indicados DESTA conta (indicador_id = p_user_id). Ter sido
-- indicado não dá desconto; quem foi indicado e indica outras lojas ganha
-- pelos próprios indicados. Funcionário → 0. Não olha o plano: a regra
-- "só plano mensal" fica na função pura _shared/valorPix.ts.
CREATE OR REPLACE FUNCTION public.indicacao_desconto_percentual(p_user_id uuid)
RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_user_id IS NULL OR public.indicacao_eh_funcionario(p_user_id) THEN 0
    ELSE public.indicacao_faixa((
      SELECT count(*)::int
      FROM public.indicacoes i
      WHERE i.indicador_id = p_user_id
        AND public.indicacao_indicado_ativo(i.indicado_id)))
  END;
$$;

-- ---------- 6. resumo do dono logado (fase 1 intacta; faixa centralizada) --
-- Cria o código na 1ª chamada. Funcionário recebe linha vazia (sem código).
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
    public.indicacao_faixa(v_ativos),
    v_lista;
END;
$$;

-- ---------- 7. privilégios ----------------------------------------------------
-- Internas: ninguém do lado do cliente executa.
REVOKE EXECUTE ON FUNCTION public.indicacao_faixa(integer)               FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.indicacao_mesmo_cpf(uuid, uuid)        FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.indicacao_indicado_ativo(uuid)         FROM PUBLIC, anon, authenticated;
-- Chamadas pelas Edge Functions: só service_role.
REVOKE EXECUTE ON FUNCTION public.indicacao_registrar_cpf(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.indicacao_desconto_percentual(uuid)             FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.indicacao_registrar_cpf(uuid, text, text, text) TO service_role;
GRANT  EXECUTE ON FUNCTION public.indicacao_desconto_percentual(uuid)             TO service_role;
-- RPC do dono logado: igual à fase 1.
REVOKE EXECUTE ON FUNCTION public.indicacao_meu_resumo() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.indicacao_meu_resumo() TO authenticated;

COMMIT;
