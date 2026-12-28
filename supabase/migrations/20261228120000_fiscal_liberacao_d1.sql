-- =====================================================================
-- Fiscal — Parte D, fase D1: liberação do módulo fiscal para lojistas.
--
-- Três níveis (decisão do Adriel, 2026-12-27):
--   1) CHAVE GERAL (fiscal_liberacao_global.ligada), DESLIGADA por padrão:
--      ligada = todo DONO de loja vê e usa o fiscal em homologação.
--   2) LIBERAÇÃO POR LOJA (fiscal_lojas_liberadas), para o piloto.
--   3) Emissão em produção: INALTERADA (FISCAL_PRODUCAO_USER_IDS +
--      confirmarNotaReal + secrets). Nada aqui libera produção.
-- Só o admin do MecApp grava os níveis 1 e 2, e só pelas RPCs abaixo.
-- O admin do MecApp continua sempre com acesso (não depende destas tabelas).
--
-- Funções:
--   fiscal_acesso_dono(uuid)  -> 'liberado' | 'nao_liberado' | 'funcionario' | 'gerente'
--                                SÓ service_role (Edge Functions). Não olha admin.
--   fiscal_meu_acesso()       -> boolean para o navegador (auth.uid()).
--   fiscal_admin_definir_global(boolean)               só admin
--   fiscal_admin_liberar_loja(uuid, boolean, text)     só admin
--
-- Emergência (SQL Editor, onde auth.uid() é nulo e as RPCs recusam):
--   UPDATE public.fiscal_liberacao_global SET ligada = false, alterado_em = now();
--   UPDATE public.fiscal_lojas_liberadas  SET liberada = false, alterado_em = now();
-- Para recusar TODOS os donos na hora, sem depender do banco: secret
-- FISCAL_ATIVACAO_DESLIGADA=1 nas Edge Functions (o admin continua).
-- Toda mudança (RPC ou SQL direto) vai para fiscal_liberacao_eventos (gatilho).
--
-- Idempotente. Aplicar À MÃO no SQL Editor. NUNCA `supabase db push`
-- (schema_migrations da produção para em 20260606000001).
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- 1) Chave geral: uma única linha (id = true)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fiscal_liberacao_global (
  id            boolean PRIMARY KEY DEFAULT true CHECK (id),
  ligada        boolean NOT NULL DEFAULT false,
  alterado_por  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  alterado_em   timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.fiscal_liberacao_global IS
  'Chave geral do módulo fiscal para lojistas (linha única). ligada=false por padrão. Só admin grava, via fiscal_admin_definir_global.';

-- ---------------------------------------------------------------------
-- 2) Liberação por loja (user_id = dono da loja)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fiscal_lojas_liberadas (
  user_id       uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  liberada      boolean NOT NULL DEFAULT true,
  observacao    text,
  alterado_por  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  alterado_em   timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.fiscal_lojas_liberadas IS
  'Lojas (dono) liberadas no módulo fiscal antes da chave geral (piloto). Só admin grava, via fiscal_admin_liberar_loja.';

-- ---------------------------------------------------------------------
-- 3) Histórico das mudanças (quem ligou/desligou o quê, e quando)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fiscal_liberacao_eventos (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tipo        text NOT NULL CHECK (tipo IN ('global', 'loja')),
  loja_id     uuid,
  ligada      boolean NOT NULL,
  observacao  text,
  feito_por   uuid,
  feito_em    timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.fiscal_liberacao_eventos IS
  'Histórico das RPCs fiscal_admin_* (só leitura do admin).';

-- Histórico por gatilho: vale para as RPCs E para UPDATE/INSERT direto no SQL
-- Editor (caminho de emergência, onde auth.uid() é nulo).
CREATE OR REPLACE FUNCTION public.fiscal_liberacao_registrar_evento()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_TABLE_NAME = 'fiscal_liberacao_global' THEN
    IF TG_OP = 'INSERT' OR NEW.ligada IS DISTINCT FROM OLD.ligada THEN
      INSERT INTO public.fiscal_liberacao_eventos (tipo, loja_id, ligada, feito_por)
      VALUES ('global', NULL, NEW.ligada, coalesce(auth.uid(), NEW.alterado_por));
    END IF;
  ELSE
    INSERT INTO public.fiscal_liberacao_eventos (tipo, loja_id, ligada, observacao, feito_por)
    VALUES ('loja', NEW.user_id, NEW.liberada, NEW.observacao, coalesce(auth.uid(), NEW.alterado_por));
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_liberacao_registrar_evento() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS fiscal_liberacao_global_evento ON public.fiscal_liberacao_global;
CREATE TRIGGER fiscal_liberacao_global_evento
  AFTER INSERT OR UPDATE ON public.fiscal_liberacao_global
  FOR EACH ROW EXECUTE FUNCTION public.fiscal_liberacao_registrar_evento();

DROP TRIGGER IF EXISTS fiscal_lojas_liberadas_evento ON public.fiscal_lojas_liberadas;
CREATE TRIGGER fiscal_lojas_liberadas_evento
  AFTER INSERT OR UPDATE ON public.fiscal_lojas_liberadas
  FOR EACH ROW EXECUTE FUNCTION public.fiscal_liberacao_registrar_evento();

-- Linha da chave geral criada só agora (o gatilho registra a criação, desligada).
INSERT INTO public.fiscal_liberacao_global (id, ligada) VALUES (true, false)
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------
-- 4) RLS e privilégios: o navegador não grava nada; só o admin lê
-- ---------------------------------------------------------------------
ALTER TABLE public.fiscal_liberacao_global  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fiscal_lojas_liberadas   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fiscal_liberacao_eventos ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.fiscal_liberacao_global  FROM anon, authenticated;
REVOKE ALL ON public.fiscal_lojas_liberadas   FROM anon, authenticated;
REVOKE ALL ON public.fiscal_liberacao_eventos FROM anon, authenticated;

GRANT SELECT ON public.fiscal_liberacao_global  TO authenticated;
GRANT SELECT ON public.fiscal_lojas_liberadas   TO authenticated;
GRANT SELECT ON public.fiscal_liberacao_eventos TO authenticated;

GRANT ALL ON public.fiscal_liberacao_global  TO service_role;
GRANT ALL ON public.fiscal_lojas_liberadas   TO service_role;
GRANT ALL ON public.fiscal_liberacao_eventos TO service_role;

DROP POLICY IF EXISTS "admin ve chave geral fiscal" ON public.fiscal_liberacao_global;
CREATE POLICY "admin ve chave geral fiscal"
  ON public.fiscal_liberacao_global FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "admin ve lojas liberadas fiscal" ON public.fiscal_lojas_liberadas;
CREATE POLICY "admin ve lojas liberadas fiscal"
  ON public.fiscal_lojas_liberadas FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "admin ve eventos de liberacao fiscal" ON public.fiscal_liberacao_eventos;
CREATE POLICY "admin ve eventos de liberacao fiscal"
  ON public.fiscal_liberacao_eventos FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- ---------------------------------------------------------------------
-- 5) fiscal_acesso_dono: a decisão do banco, para as Edge Functions
-- ---------------------------------------------------------------------
-- Falha fechada: funcionário (login vinculado em loja_funcionarios, ativo ou
-- sem valor) e gerente de filial (qualquer linha em empresa_usuarios) nunca
-- passam, nem com a chave geral ligada. NÃO olha admin (a Edge Function confere
-- has_role antes, e o admin passa sem depender disto).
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

  IF EXISTS (SELECT 1 FROM public.fiscal_liberacao_global g WHERE g.id AND g.ligada)
     OR EXISTS (SELECT 1 FROM public.fiscal_lojas_liberadas l WHERE l.user_id = p_user_id AND l.liberada) THEN
    RETURN 'liberado';
  END IF;

  RETURN 'nao_liberado';
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_acesso_dono(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_acesso_dono(uuid) TO service_role;

-- ---------------------------------------------------------------------
-- 6) fiscal_meu_acesso: o que o navegador lê (só sobre quem está logado)
-- ---------------------------------------------------------------------
-- Só visibilidade da tela: quem decide é a Edge Function.
CREATE OR REPLACE FUNCTION public.fiscal_meu_acesso()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;
  RETURN public.has_role(auth.uid(), 'admin') OR public.fiscal_acesso_dono(auth.uid()) = 'liberado';
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_meu_acesso() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_meu_acesso() TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- 7) RPCs do admin do MecApp
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiscal_admin_definir_global(p_ligada boolean)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;
  IF p_ligada IS NULL THEN
    RAISE EXCEPTION 'Informe true ou false' USING ERRCODE = '22004';
  END IF;

  INSERT INTO public.fiscal_liberacao_global (id, ligada, alterado_por, alterado_em)
  VALUES (true, p_ligada, auth.uid(), now())
  ON CONFLICT (id) DO UPDATE
    SET ligada = EXCLUDED.ligada, alterado_por = EXCLUDED.alterado_por, alterado_em = EXCLUDED.alterado_em;

  RETURN p_ligada;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_definir_global(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_definir_global(boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.fiscal_admin_liberar_loja(p_user_id uuid, p_liberada boolean, p_observacao text DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR p_liberada IS NULL THEN
    RAISE EXCEPTION 'Informe a loja e true ou false' USING ERRCODE = '22004';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_user_id) THEN
    RAISE EXCEPTION 'Usuário não encontrado' USING ERRCODE = '23503';
  END IF;

  INSERT INTO public.fiscal_lojas_liberadas (user_id, liberada, observacao, alterado_por, alterado_em)
  VALUES (p_user_id, p_liberada, nullif(btrim(p_observacao), ''), auth.uid(), now())
  ON CONFLICT (user_id) DO UPDATE
    SET liberada = EXCLUDED.liberada,
        observacao = coalesce(EXCLUDED.observacao, public.fiscal_lojas_liberadas.observacao),
        alterado_por = EXCLUDED.alterado_por,
        alterado_em = EXCLUDED.alterado_em;

  RETURN p_liberada;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_liberar_loja(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_liberar_loja(uuid, boolean, text) TO authenticated;

COMMIT;
