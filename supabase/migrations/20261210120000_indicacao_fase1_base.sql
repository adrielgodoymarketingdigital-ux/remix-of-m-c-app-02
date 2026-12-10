-- =====================================================================
-- PROGRAMA DE INDICAÇÃO — FASE 1 (só base: código, vínculo, contagem).
-- NÃO aplica desconto em nenhum pagamento. 100% ADITIVA, reexecutável,
-- numa transação só. NUNCA aplicar com `supabase db push` (produção não
-- registra as migrations depois de 20260606000001): colar no SQL Editor.
--
-- 1) assinaturas.concedido_admin_em (NULLABLE, nada lê nem grava hoje):
--    a admin-grant-access passa a gravar = data_inicio ao conceder plano.
--    ORDEM: aplicar ESTA migração ANTES do deploy da admin-grant-access
--    nova (a nova grava a coluna; sem ela o UPDATE falharia). A versão
--    atual da função segue funcionando com a coluna nova (não a cita).
-- 2) indicacao_codigos: 1 código por dono (6 caracteres, sem 0/O/1/I/L).
-- 3) indicacoes: indicador → indicado. indicado_id UNIQUE.
-- 4) indicacao_tentativas: contador por conta (limite de 10 chamadas de
--    vínculo por conta — ninguém varre códigos).
-- 5) Funções internas (sem EXECUTE para o cliente):
--    indicacao_email_normalizado, indicacao_indicado_ativo,
--    indicacao_eh_funcionario, indicacao_mesma_pessoa.
-- 6) RPCs (authenticated): indicacao_vincular(codigo) — o indicado é SEMPRE
--    auth.uid(); indicacao_meu_resumo() — código, total, ativos, faixa e
--    [{ordem, ativo}], NUNCA nome/e-mail/telefone/id do indicado.
--
-- Todas as funções: SET search_path = '' (nomes sempre qualificados).
-- Rollback: scripts/indicacao-fase1/rollback.sql (NÃO rodar sem decidir).
-- =====================================================================

BEGIN;

-- ---------- 1. marca da concessão manual -------------------------------
ALTER TABLE public.assinaturas
  ADD COLUMN IF NOT EXISTS concedido_admin_em timestamptz;

COMMENT ON COLUMN public.assinaturas.concedido_admin_em IS
  'Quando o admin concedeu o plano atual (admin-grant-access grava = data_inicio). Ciclo começou na concessão (concedido_admin_em >= data_inicio - 1 min) = cortesia; um pagamento depois reescreve data_inicio e desfaz isso.';

-- ---------- 2. tabelas -------------------------------------------------
CREATE TABLE IF NOT EXISTS public.indicacao_codigos (
  user_id   uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  codigo    text NOT NULL UNIQUE
            CHECK (codigo ~ '^[2-9A-HJKMNP-Z]{6}$'),
  criado_em timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.indicacao_codigos IS
  'Código de indicação do dono (link https://www.appmec.in/?ref=CODIGO). Alfabeto sem 0/O/1/I/L. Gravado só por indicacao_meu_resumo().';

CREATE TABLE IF NOT EXISTS public.indicacoes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  indicador_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  indicado_id  uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  codigo       text NOT NULL,
  criada_em    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT indicacoes_sem_auto_chk CHECK (indicador_id <> indicado_id)
);

CREATE INDEX IF NOT EXISTS indicacoes_indicador_idx
  ON public.indicacoes (indicador_id, criada_em);

COMMENT ON TABLE public.indicacoes IS
  'Vínculo indicador → indicado. indicado_id é UNIQUE (uma indicação por conta). Gravado só por indicacao_vincular().';

CREATE TABLE IF NOT EXISTS public.indicacao_tentativas (
  user_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  tentativas integer NOT NULL DEFAULT 0,
  ultima_em  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.indicacao_tentativas IS
  'Chamadas de indicacao_vincular por conta (limite 10). Só a própria função grava.';

-- ---------- 3. acesso (RLS + privilégios) ------------------------------
ALTER TABLE public.indicacao_codigos    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.indicacoes           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.indicacao_tentativas ENABLE ROW LEVEL SECURITY;

-- Ninguém do lado do cliente grava; anon não vê nada.
REVOKE ALL ON public.indicacao_codigos    FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.indicacoes           FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.indicacao_tentativas FROM PUBLIC, anon, authenticated;

-- Dono lê o próprio código.
GRANT SELECT ON public.indicacao_codigos TO authenticated;
DROP POLICY IF EXISTS "indicacao_codigos_ler_proprio" ON public.indicacao_codigos;
CREATE POLICY "indicacao_codigos_ler_proprio" ON public.indicacao_codigos
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- Indicador lê as próprias linhas, mas SEM a coluna indicado_id nem codigo
-- (privilégio por coluna): o id do indicado nunca chega ao navegador.
GRANT SELECT (id, indicador_id, criada_em) ON public.indicacoes TO authenticated;
DROP POLICY IF EXISTS "indicacoes_ler_proprias" ON public.indicacoes;
CREATE POLICY "indicacoes_ler_proprias" ON public.indicacoes
  FOR SELECT TO authenticated
  USING (indicador_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- indicacao_tentativas: RLS ligado e sem política nem GRANT = invisível.

-- ---------- 4. funções internas ----------------------------------------
-- E-mail normalizado: minúsculo, sem "+apelido"; Gmail também sem pontos.
CREATE OR REPLACE FUNCTION public.indicacao_email_normalizado(p_email text)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = ''
AS $$
  WITH e AS (
    SELECT lower(trim(coalesce(p_email, ''))) AS v
  ), partes AS (
    SELECT split_part(v, '@', 1) AS local, split_part(v, '@', 2) AS dominio FROM e
  )
  SELECT CASE
    WHEN dominio = '' THEN NULL
    WHEN dominio IN ('gmail.com', 'googlemail.com')
      THEN replace(split_part(local, '+', 1), '.', '') || '@gmail.com'
    ELSE split_part(local, '+', 1) || '@' || dominio
  END
  FROM partes;
$$;

-- "Assinatura PAGA e em dia hoje" (decisões do dono, 2026-12-10).
-- Conta: plano pago (8 tipos) + status 'active' + data_fim + 3 dias de
-- carência no futuro (mesma carência do app e do cron
-- cancelar-assinaturas-vencidas) + PROVA de dinheiro real:
--   PIX      → pagamentos_pix 'paid' cujo ciclo (30/365 d + 3) cobre hoje;
--   Cartão   → payment_provider 'pagarme' com pagarme_subscription_id;
--   Ticto/Hotmart → payment_provider 'ticto'/'hotmart' (só webhook ativa);
--   Stripe (legado) → stripe_subscription_id.
-- Não conta: free, trial, demonstracao, admin; past_due/unpaid/canceled
-- (mesmo dentro do prazo pago)/incomplete; bloqueado pelo admin; liberação
-- temporária; assinante manual; CORTESIA:
--   a) concedido_admin_em >= data_inicio - 1 min (concessão marcada); ou
--   b) legado (sem marca, concessões antes do deploy): desbloqueio no
--      historico_bloqueios a ±5 min de data_inicio, exceto o desbloqueio
--      puro da admin-block-user (motivo fixo 'Desbloqueado pelo
--      administrador'), que não mexe em data_inicio.
-- Todo fluxo de pagamento que ativa (check-pix-payment, pagarme-webhook,
-- create-pagarme-subscription, ticto/hotmart-webhook) reescreve
-- data_inicio, então pagar depois de uma cortesia desfaz a), e nenhum
-- deles grava em historico_bloqueios.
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

-- Funcionário (não dono) de alguma loja.
CREATE OR REPLACE FUNCTION public.indicacao_eh_funcionario(p_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.loja_funcionarios f
    WHERE f.funcionario_user_id = p_user_id
      AND coalesce(f.eh_dono, false) = false
      AND f.loja_user_id <> p_user_id
  );
$$;

-- Mesma pessoa? (e-mail normalizado, celular, CNPJ da loja). CPF só na
-- fase 2 (HMAC com chave secreta guardada como segredo da Edge Function).
CREATE OR REPLACE FUNCTION public.indicacao_mesma_pessoa(p_a uuid, p_b uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    EXISTS (
      SELECT 1 FROM auth.users ua, auth.users ub
      WHERE ua.id = p_a AND ub.id = p_b
        AND public.indicacao_email_normalizado(ua.email)
          = public.indicacao_email_normalizado(ub.email))
    OR EXISTS (
      SELECT 1 FROM public.profiles pa, public.profiles pb
      WHERE pa.user_id = p_a AND pb.user_id = p_b
        AND length(regexp_replace(coalesce(pa.celular, ''), '\D', '', 'g')) >= 10
        AND right(regexp_replace(pa.celular, '\D', '', 'g'), 11)
          = right(regexp_replace(coalesce(pb.celular, ''), '\D', '', 'g'), 11))
    OR EXISTS (
      SELECT 1 FROM public.configuracoes_loja la, public.configuracoes_loja lb
      WHERE la.user_id = p_a AND lb.user_id = p_b
        AND length(regexp_replace(coalesce(la.cnpj, ''), '\D', '', 'g')) >= 11
        AND regexp_replace(la.cnpj, '\D', '', 'g')
          = regexp_replace(coalesce(lb.cnpj, ''), '\D', '', 'g'));
$$;

REVOKE EXECUTE ON FUNCTION public.indicacao_email_normalizado(text)  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.indicacao_indicado_ativo(uuid)      FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.indicacao_eh_funcionario(uuid)      FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.indicacao_mesma_pessoa(uuid, uuid)  FROM PUBLIC, anon, authenticated;

-- ---------- 5. vínculo (chamado pelo indicado logado) ------------------
-- O indicado é SEMPRE auth.uid() (não há parâmetro de usuário).
-- Respostas:
--   'ok'              vinculou;
--   'ja_vinculado'    esta conta já tem indicador;
--   'nao_vinculado'   QUALQUER outro motivo (código inexistente, auto-
--                     indicação, cruzada, conta com mais de 7 dias,
--                     funcionário, limite de tentativas) — a mesma
--                     resposta para todos, então não dá para testar se um
--                     código existe;
--   'nao_autenticado' sem sessão.
-- Limite: 10 chamadas por conta (indicacao_tentativas), contadas antes de
-- olhar o código. Uma conta só vincula uma vez; achar um código válido
-- "consome" a conta. Os códigos são públicos (vão no link), então o
-- limite é contra abuso, não segredo.
CREATE OR REPLACE FUNCTION public.indicacao_vincular(p_codigo text)
RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_eu         uuid := auth.uid();
  v_codigo     text := upper(trim(coalesce(p_codigo, '')));
  v_indicador  uuid;
  v_criado_em  timestamptz;
  v_tentativas integer;
BEGIN
  IF v_eu IS NULL THEN
    RETURN 'nao_autenticado';
  END IF;

  IF EXISTS (SELECT 1 FROM public.indicacoes i WHERE i.indicado_id = v_eu) THEN
    RETURN 'ja_vinculado';
  END IF;

  INSERT INTO public.indicacao_tentativas AS t (user_id, tentativas, ultima_em)
  VALUES (v_eu, 1, now())
  ON CONFLICT (user_id) DO UPDATE
    SET tentativas = t.tentativas + 1, ultima_em = now()
  RETURNING t.tentativas INTO v_tentativas;

  IF v_tentativas > 10 THEN
    RETURN 'nao_vinculado';
  END IF;

  -- Só conta nova (cadastro há até 7 dias) e nunca funcionário.
  SELECT u.created_at INTO v_criado_em FROM auth.users u WHERE u.id = v_eu;
  IF v_criado_em IS NULL OR v_criado_em < now() - interval '7 days' THEN
    RETURN 'nao_vinculado';
  END IF;

  IF public.indicacao_eh_funcionario(v_eu) THEN
    RETURN 'nao_vinculado';
  END IF;

  IF v_codigo !~ '^[2-9A-HJKMNP-Z]{6}$' THEN
    RETURN 'nao_vinculado';
  END IF;

  SELECT c.user_id INTO v_indicador
  FROM public.indicacao_codigos c WHERE c.codigo = v_codigo;

  IF v_indicador IS NULL
     OR v_indicador = v_eu
     OR public.indicacao_mesma_pessoa(v_indicador, v_eu)
     OR EXISTS (SELECT 1 FROM public.indicacoes i
                WHERE i.indicador_id = v_eu AND i.indicado_id = v_indicador) THEN
    RETURN 'nao_vinculado';
  END IF;

  INSERT INTO public.indicacoes (indicador_id, indicado_id, codigo)
  VALUES (v_indicador, v_eu, v_codigo)
  ON CONFLICT (indicado_id) DO NOTHING;

  IF NOT FOUND THEN
    RETURN 'ja_vinculado';
  END IF;
  RETURN 'ok';
END;
$$;

-- ---------- 6. resumo do dono logado -----------------------------------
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
    CASE WHEN v_ativos >= 3 THEN 20
         WHEN v_ativos = 2  THEN 15
         WHEN v_ativos = 1  THEN 10
         ELSE 0 END,
    v_lista;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.indicacao_vincular(text)  FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.indicacao_meu_resumo()    FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.indicacao_vincular(text)  TO authenticated;
GRANT  EXECUTE ON FUNCTION public.indicacao_meu_resumo()    TO authenticated;

COMMIT;
