-- =====================================================================
-- Fiscal simples (1/3): acesso e limite de notas pelo PLANO da loja.
--
-- Aplicar NÃO muda nada: a chave acesso_por_plano nasce DESLIGADA e nenhuma loja
-- nasce bloqueada. Com a chave desligada, acesso e limites são exatamente os de hoje.
--
--   fiscal_liberacao_global  + acesso_por_plano (false)
--   fiscal_lojas_liberadas   + acesso_bloqueado (false): o admin nega o fiscal a esta loja
--   fiscal_limites_plano     profissional = 100 (provisório), ultra = sem limite (NULL)
--
-- Quem usa o fiscal, nesta ordem (fiscal_acesso_dono, os mesmos 4 valores de antes):
--   1. funcionário e gerente de filial: nunca
--   2. acesso_bloqueado: não
--   3. chave geral ligada OU loja liberada à mão: sim (como hoje)
--   4. acesso_por_plano ligada E plano Profissional ou Ultra em dia: sim
-- O admin do MecApp continua passando antes disto (has_role), inclusive a titular.
--
-- Limite do mês, nesta ordem: da loja (sem limite ou número) > do plano > padrão.
-- O do plano só entra com acesso_por_plano ligada.
--
-- "Em dia" copia src/lib/carenciaAssinatura.ts: active até data_fim + 3 dias (sem
-- data = vale); past_due/unpaid até min(data_fim, updated_at + 2 dias) + 3 dias.
-- Cancelada perde na hora, como no resto do app. trialing = teste: não dá fiscal.
--
-- Trocadas, com a mesma assinatura, a partir da ÚLTIMA definição de cada uma:
--   fiscal_acesso_dono                 de 20261228120000
--   fiscal_loja_sem_limite             de 20270101120000
--   fiscal_limite_da_loja              de 20270101120000
--   fiscal_liberacao_registrar_evento  de 20270105120000
-- Novas, só service_role: fiscal_plano_da_loja, fiscal_plano_valendo, fiscal_limite_origem
-- Novas, só admin: fiscal_admin_definir_acesso_por_plano, fiscal_admin_bloquear_loja,
--   fiscal_admin_planos, fiscal_admin_definir_limite_plano
--
-- ROLLBACK na hora, sem deploy:
--   UPDATE public.fiscal_liberacao_global SET acesso_por_plano = false WHERE id;
--
-- Depois desta, NÃO reaplicar 20261228120000, 20270101120000 nem 20270105120000.
-- Depende de 20270105120000. Idempotente.
-- Aplicar À MÃO no SQL Editor. NUNCA `supabase db push`.
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

-- ---------------------------------------------------------------------
-- 1) Colunas e tabela de limites
-- ---------------------------------------------------------------------
ALTER TABLE public.fiscal_liberacao_global
  ADD COLUMN IF NOT EXISTS acesso_por_plano boolean NOT NULL DEFAULT false;
ALTER TABLE public.fiscal_lojas_liberadas
  ADD COLUMN IF NOT EXISTS acesso_bloqueado boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.fiscal_liberacao_global.acesso_por_plano IS
  'true = dono com plano Profissional ou Ultra em dia usa o fiscal sem liberação manual, com o limite do plano. Desligada por padrão.';
COMMENT ON COLUMN public.fiscal_lojas_liberadas.acesso_bloqueado IS
  'true = o admin negou o fiscal a esta loja. Vence plano, liberação manual e chave geral. Diferente de liberada = false, que só quer dizer "sem liberação manual".';

CREATE TABLE IF NOT EXISTS public.fiscal_limites_plano (
  plano             text PRIMARY KEY CHECK (plano IN ('profissional', 'ultra')),
  limite_notas_mes  integer CHECK (limite_notas_mes BETWEEN 0 AND 100000),
  alterado_por      uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  alterado_em       timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.fiscal_limites_plano IS
  'Notas reais por mês em cada plano. limite_notas_mes NULL = sem limite. Só admin grava, via fiscal_admin_definir_limite_plano.';

INSERT INTO public.fiscal_limites_plano (plano, limite_notas_mes) VALUES ('profissional', 100), ('ultra', NULL)
ON CONFLICT (plano) DO NOTHING;

ALTER TABLE public.fiscal_limites_plano ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fiscal_limites_plano FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.fiscal_limites_plano TO authenticated;
GRANT ALL ON public.fiscal_limites_plano TO service_role;
DROP POLICY IF EXISTS "admin ve limites por plano" ON public.fiscal_limites_plano;
CREATE POLICY "admin ve limites por plano"
  ON public.fiscal_limites_plano FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- ---------------------------------------------------------------------
-- 2) O plano da loja (único lugar da regra)
-- ---------------------------------------------------------------------
-- plano: profissional | ultra | NULL. motivo (quando NULL):
--   fora_do_brasil | sem_assinatura | bloqueado | teste | gratuito | plano_menor | vencido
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

-- O plano que VALE para acesso e limite: NULL com a chave desligada.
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

-- ---------------------------------------------------------------------
-- 3) Acesso: como na D1, mais o bloqueio e o plano. Só estes 4 valores: as Edge
--    Functions tratam qualquer outro como erro.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiscal_acesso_dono(p_user_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_user_id IS NULL THEN
    RETURN 'nao_liberado';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.loja_funcionarios f
    WHERE f.funcionario_user_id = p_user_id
      AND f.ativo IS DISTINCT FROM false
      AND f.loja_user_id IS DISTINCT FROM p_user_id
      AND coalesce(f.eh_dono, false) = false
  ) THEN
    RETURN 'funcionario';
  END IF;

  IF EXISTS (SELECT 1 FROM public.empresa_usuarios eu WHERE eu.gerente_id = p_user_id) THEN
    RETURN 'gerente';
  END IF;

  IF EXISTS (SELECT 1 FROM public.fiscal_lojas_liberadas l WHERE l.user_id = p_user_id AND l.acesso_bloqueado) THEN
    RETURN 'nao_liberado';
  END IF;

  IF EXISTS (SELECT 1 FROM public.fiscal_liberacao_global g WHERE g.id AND g.ligada)
     OR EXISTS (SELECT 1 FROM public.fiscal_lojas_liberadas l WHERE l.user_id = p_user_id AND l.liberada)
     OR public.fiscal_plano_valendo(p_user_id) IS NOT NULL THEN
    RETURN 'liberado';
  END IF;

  RETURN 'nao_liberado';
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_acesso_dono(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_acesso_dono(uuid) TO service_role;

-- ---------------------------------------------------------------------
-- 4) Limite: loja > plano > padrão
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiscal_loja_sem_limite(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_user_id IS NOT NULL AND coalesce(
    (SELECT CASE WHEN l.sem_limite THEN true
                 WHEN l.limite_notas_mes IS NOT NULL THEN false
            END
       FROM public.fiscal_lojas_liberadas l WHERE l.user_id = p_user_id),
    (SELECT p.limite_notas_mes IS NULL FROM public.fiscal_limites_plano p
      WHERE p.plano = public.fiscal_plano_valendo(p_user_id)),
    (SELECT g.sem_limite_padrao FROM public.fiscal_liberacao_global g WHERE g.id),
    false
  )
$$;

REVOKE ALL ON FUNCTION public.fiscal_loja_sem_limite(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_loja_sem_limite(uuid) TO service_role;

-- Limite efetivo em número. Sem limite = 100000 (só para o código antigo).
CREATE OR REPLACE FUNCTION public.fiscal_limite_da_loja(p_user_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE WHEN public.fiscal_loja_sem_limite(p_user_id) THEN 100000 ELSE coalesce(
    (SELECT l.limite_notas_mes FROM public.fiscal_lojas_liberadas l WHERE l.user_id = p_user_id),
    (SELECT p.limite_notas_mes FROM public.fiscal_limites_plano p
      WHERE p.plano = public.fiscal_plano_valendo(p_user_id)),
    (SELECT g.limite_padrao_notas_mes FROM public.fiscal_liberacao_global g WHERE g.id),
    50
  ) END
$$;

REVOKE ALL ON FUNCTION public.fiscal_limite_da_loja(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_limite_da_loja(uuid) TO service_role;

-- De onde vem o limite: loja | profissional | ultra | padrao. Só para escolher a mensagem.
CREATE OR REPLACE FUNCTION public.fiscal_limite_origem(p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    (SELECT 'loja'::text FROM public.fiscal_lojas_liberadas l
      WHERE l.user_id = p_user_id AND (l.sem_limite OR l.limite_notas_mes IS NOT NULL)),
    public.fiscal_plano_valendo(p_user_id),
    'padrao')
$$;

REVOKE ALL ON FUNCTION public.fiscal_limite_origem(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_limite_origem(uuid) TO service_role;

-- ---------------------------------------------------------------------
-- 5) Histórico: a função do gatilho, como em 20270105120000, mais a chave por
--    plano (detalhe 'acesso por plano') e o bloqueio da loja.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiscal_liberacao_registrar_evento()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_quem uuid := coalesce(auth.uid(), NEW.alterado_por);
BEGIN
  IF TG_TABLE_NAME = 'fiscal_liberacao_global' THEN
    IF TG_OP = 'INSERT' OR NEW.ligada IS DISTINCT FROM OLD.ligada THEN
      INSERT INTO public.fiscal_liberacao_eventos (tipo, loja_id, ligada, feito_por)
      VALUES ('global', NULL, NEW.ligada, v_quem);
    END IF;
    IF TG_OP = 'UPDATE' AND (NEW.limite_padrao_notas_mes IS DISTINCT FROM OLD.limite_padrao_notas_mes
                             OR NEW.sem_limite_padrao IS DISTINCT FROM OLD.sem_limite_padrao) THEN
      INSERT INTO public.fiscal_liberacao_eventos (tipo, loja_id, ligada, limite, detalhe, feito_por)
      VALUES ('limite_padrao', NULL, NEW.ligada,
              CASE WHEN NEW.sem_limite_padrao THEN NULL ELSE NEW.limite_padrao_notas_mes END,
              CASE WHEN NEW.sem_limite_padrao THEN 'sem limite' END, v_quem);
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.acesso_por_plano IS DISTINCT FROM OLD.acesso_por_plano THEN
      INSERT INTO public.fiscal_liberacao_eventos (tipo, loja_id, ligada, detalhe, feito_por)
      VALUES ('global', NULL, NEW.acesso_por_plano, 'acesso por plano', v_quem);
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.producao_automatica IS DISTINCT FROM OLD.producao_automatica THEN
      INSERT INTO public.fiscal_liberacao_eventos (tipo, assunto, loja_id, ligada, feito_por)
      VALUES ('global', 'producao_automatica', NULL, NEW.producao_automatica, v_quem);
    END IF;
    IF TG_OP = 'UPDATE' AND (NEW.teto_vagas_producao IS DISTINCT FROM OLD.teto_vagas_producao
                             OR NEW.vagas_externas_producao IS DISTINCT FROM OLD.vagas_externas_producao) THEN
      INSERT INTO public.fiscal_liberacao_eventos (tipo, assunto, loja_id, ligada, limite, detalhe, feito_por)
      VALUES ('global', 'producao_vagas', NULL, NEW.producao_automatica, NEW.teto_vagas_producao,
              'externas: ' || NEW.vagas_externas_producao, v_quem);
    END IF;
  ELSE
    -- Toda gravação na loja vira evento 'loja', menos a que só mexe no limite ou na produção.
    IF TG_OP = 'INSERT'
       OR (NEW.limite_notas_mes IS NOT DISTINCT FROM OLD.limite_notas_mes
           AND NEW.sem_limite IS NOT DISTINCT FROM OLD.sem_limite
           AND NEW.producao_decisao IS NOT DISTINCT FROM OLD.producao_decisao
           AND NEW.produtos_producao_decisao IS NOT DISTINCT FROM OLD.produtos_producao_decisao
           AND NEW.acesso_bloqueado IS NOT DISTINCT FROM OLD.acesso_bloqueado)
       OR NEW.liberada IS DISTINCT FROM OLD.liberada
       OR NEW.observacao IS DISTINCT FROM OLD.observacao THEN
      INSERT INTO public.fiscal_liberacao_eventos (tipo, loja_id, ligada, observacao, feito_por)
      VALUES ('loja', NEW.user_id, NEW.liberada, NEW.observacao, v_quem);
    END IF;
    IF (TG_OP = 'INSERT' AND NEW.acesso_bloqueado)
       OR (TG_OP = 'UPDATE' AND NEW.acesso_bloqueado IS DISTINCT FROM OLD.acesso_bloqueado) THEN
      INSERT INTO public.fiscal_liberacao_eventos (tipo, loja_id, ligada, detalhe, feito_por)
      VALUES ('loja', NEW.user_id, NOT NEW.acesso_bloqueado,
              CASE WHEN NEW.acesso_bloqueado THEN 'fiscal bloqueado' ELSE 'fiscal desbloqueado' END, v_quem);
    END IF;
    IF (TG_OP = 'INSERT' AND (NEW.limite_notas_mes IS NOT NULL OR NEW.sem_limite))
       OR (TG_OP = 'UPDATE' AND (NEW.limite_notas_mes IS DISTINCT FROM OLD.limite_notas_mes
                                 OR NEW.sem_limite IS DISTINCT FROM OLD.sem_limite)) THEN
      INSERT INTO public.fiscal_liberacao_eventos (tipo, loja_id, ligada, limite, detalhe, feito_por)
      VALUES ('limite_loja', NEW.user_id, NEW.liberada, NEW.limite_notas_mes,
              CASE WHEN NEW.sem_limite THEN 'sem limite' END, v_quem);
    END IF;
    IF (TG_OP = 'INSERT' AND NEW.producao_decisao <> 'nao_decidida')
       OR (TG_OP = 'UPDATE' AND NEW.producao_decisao IS DISTINCT FROM OLD.producao_decisao) THEN
      INSERT INTO public.fiscal_liberacao_eventos (tipo, assunto, loja_id, ligada, detalhe, feito_por)
      VALUES ('loja', 'producao_loja', NEW.user_id, NEW.producao_decisao = 'liberada', NEW.producao_decisao, v_quem);
    END IF;
    IF (TG_OP = 'INSERT' AND NEW.produtos_producao_decisao <> 'nao_decidida')
       OR (TG_OP = 'UPDATE' AND NEW.produtos_producao_decisao IS DISTINCT FROM OLD.produtos_producao_decisao) THEN
      INSERT INTO public.fiscal_liberacao_eventos (tipo, assunto, loja_id, ligada, detalhe, feito_por)
      VALUES ('loja', 'producao_loja', NEW.user_id, NEW.produtos_producao_decisao = 'liberada', 'produtos: ' || NEW.produtos_producao_decisao, v_quem);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_liberacao_registrar_evento() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- 6) Admin
-- ---------------------------------------------------------------------
-- Não mexe em alterado_por/alterado_em (são de quem ligou/desligou a chave geral).
CREATE OR REPLACE FUNCTION public.fiscal_admin_definir_acesso_por_plano(p_ligada boolean)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fiscal_exigir_admin();
  IF p_ligada IS NULL THEN
    RAISE EXCEPTION 'Informe true ou false' USING ERRCODE = '22004';
  END IF;
  UPDATE public.fiscal_liberacao_global SET acesso_por_plano = p_ligada WHERE id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chave geral do fiscal não encontrada' USING ERRCODE = 'P0002';
  END IF;
  RETURN p_ligada;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_definir_acesso_por_plano(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_definir_acesso_por_plano(boolean) TO authenticated;

-- Bloquear não apaga a liberação manual nem o limite: desbloquear volta ao que era.
CREATE OR REPLACE FUNCTION public.fiscal_admin_bloquear_loja(p_user_id uuid, p_bloqueada boolean)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fiscal_exigir_admin();
  IF p_user_id IS NULL OR p_bloqueada IS NULL THEN
    RAISE EXCEPTION 'Informe a loja e true ou false' USING ERRCODE = '22004';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_user_id) THEN
    RAISE EXCEPTION 'Usuário não encontrado' USING ERRCODE = '23503';
  END IF;
  INSERT INTO public.fiscal_lojas_liberadas AS l (user_id, liberada, acesso_bloqueado, alterado_por, alterado_em)
  VALUES (p_user_id, false, p_bloqueada, auth.uid(), now())
  ON CONFLICT (user_id) DO UPDATE
    SET acesso_bloqueado = EXCLUDED.acesso_bloqueado,
        alterado_por = EXCLUDED.alterado_por,
        alterado_em = EXCLUDED.alterado_em
    WHERE l.acesso_bloqueado IS DISTINCT FROM EXCLUDED.acesso_bloqueado;
  RETURN p_bloqueada;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_bloquear_loja(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_bloquear_loja(uuid, boolean) TO authenticated;

-- Tudo o que o painel precisa da regra de plano. Só contagens, nenhum dado de loja.
-- lojas_*: donos com o plano em dia (contam mesmo com a chave desligada).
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

-- p_limite NULL = sem limite.
CREATE OR REPLACE FUNCTION public.fiscal_admin_definir_limite_plano(p_plano text, p_limite integer)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_antes integer;
BEGIN
  PERFORM public.fiscal_exigir_admin();
  IF p_plano IS NULL OR p_plano NOT IN ('profissional', 'ultra') THEN
    RAISE EXCEPTION 'Informe profissional ou ultra' USING ERRCODE = '22023';
  END IF;
  IF p_limite IS NOT NULL AND (p_limite < 0 OR p_limite > 100000) THEN
    RAISE EXCEPTION 'Limite fora do intervalo (0 a 100000)' USING ERRCODE = '22003';
  END IF;
  SELECT l.limite_notas_mes INTO v_antes FROM public.fiscal_limites_plano l WHERE l.plano = p_plano FOR UPDATE;
  IF NOT FOUND OR v_antes IS DISTINCT FROM p_limite THEN
    INSERT INTO public.fiscal_limites_plano (plano, limite_notas_mes, alterado_por, alterado_em)
    VALUES (p_plano, p_limite, auth.uid(), now())
    ON CONFLICT (plano) DO UPDATE
      SET limite_notas_mes = EXCLUDED.limite_notas_mes, alterado_por = EXCLUDED.alterado_por, alterado_em = EXCLUDED.alterado_em;
    INSERT INTO public.fiscal_liberacao_eventos (tipo, loja_id, ligada, limite, detalhe, feito_por)
    VALUES ('limite_padrao', NULL, true, p_limite,
            'plano ' || p_plano || CASE WHEN p_limite IS NULL THEN ': sem limite' ELSE '' END, auth.uid());
  END IF;
  RETURN p_limite;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_definir_limite_plano(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_definir_limite_plano(text, integer) TO authenticated;

COMMIT;
