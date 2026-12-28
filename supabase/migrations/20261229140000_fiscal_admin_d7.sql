-- =====================================================================
-- Fiscal — Parte D, fase D7: painel de liberação no admin do MecApp.
--
-- Só RPCs de LEITURA para o painel e duas de gravação de limite. Nada aqui
-- liga a chave geral, libera loja ou muda valor padrão: o estado continua o
-- que estiver no banco (chave desligada, nenhuma loja liberada, padrão 50).
--
--   fiscal_admin_estado()                      chave geral + quem mudou + limite padrão
--   fiscal_admin_lojas()                       lojas da tabela de liberação + uso do mês
--   fiscal_admin_buscar_loja(texto)            busca dono por e-mail ou nome da loja;
--                                              devolve SÓ user_id e nome_loja, máx. 10
--   fiscal_admin_definir_limite(uuid, int)     limite da loja (NULL = volta ao padrão)
--   fiscal_admin_definir_limite_padrao(int)    limite padrão de todas as lojas
--   fiscal_admin_historico()                   últimos 20 eventos
--   fiscal_admin_uso_mes(date)                 uso do mês por loja (total = soma no painel)
-- Todas: só admin (has_role), senão 42501. No SQL Editor auth.uid() é nulo e elas recusam.
--
-- Histórico: o gatilho do D1 passa a registrar também as mudanças de limite
-- (tipos 'limite_padrao' e 'limite_loja', coluna limite).
--
-- Depende de 20261228120000 (D1) e 20261229130000 (D6).
-- Idempotente. Aplicar À MÃO no SQL Editor. NUNCA `supabase db push`.
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- 1) Histórico também das mudanças de limite
-- ---------------------------------------------------------------------
ALTER TABLE public.fiscal_liberacao_eventos ADD COLUMN IF NOT EXISTS limite integer;

DO $$
DECLARE r record;
BEGIN
  -- Troca o CHECK de tipo (nome gerado pelo Postgres no D1) pelo novo, com nome fixo.
  FOR r IN
    SELECT c.conname FROM pg_constraint c
    WHERE c.conrelid = 'public.fiscal_liberacao_eventos'::regclass AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) LIKE '%tipo%'
      AND c.conname <> 'fiscal_liberacao_eventos_tipo_d7'
  LOOP
    EXECUTE format('ALTER TABLE public.fiscal_liberacao_eventos DROP CONSTRAINT %I', r.conname);
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fiscal_liberacao_eventos_tipo_d7') THEN
    ALTER TABLE public.fiscal_liberacao_eventos ADD CONSTRAINT fiscal_liberacao_eventos_tipo_d7
      CHECK (tipo IN ('global', 'loja', 'limite_padrao', 'limite_loja'));
  END IF;
END;
$$;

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
    IF TG_OP = 'UPDATE' AND NEW.limite_padrao_notas_mes IS DISTINCT FROM OLD.limite_padrao_notas_mes THEN
      INSERT INTO public.fiscal_liberacao_eventos (tipo, loja_id, ligada, limite, feito_por)
      VALUES ('limite_padrao', NULL, NEW.ligada, NEW.limite_padrao_notas_mes, v_quem);
    END IF;
  ELSE
    -- Como no D1: toda gravação na loja vira evento 'loja', menos a que só mexe no limite.
    IF TG_OP = 'INSERT'
       OR NEW.limite_notas_mes IS NOT DISTINCT FROM OLD.limite_notas_mes
       OR NEW.liberada IS DISTINCT FROM OLD.liberada
       OR NEW.observacao IS DISTINCT FROM OLD.observacao THEN
      INSERT INTO public.fiscal_liberacao_eventos (tipo, loja_id, ligada, observacao, feito_por)
      VALUES ('loja', NEW.user_id, NEW.liberada, NEW.observacao, v_quem);
    END IF;
    IF (TG_OP = 'INSERT' AND NEW.limite_notas_mes IS NOT NULL)
       OR (TG_OP = 'UPDATE' AND NEW.limite_notas_mes IS DISTINCT FROM OLD.limite_notas_mes) THEN
      INSERT INTO public.fiscal_liberacao_eventos (tipo, loja_id, ligada, limite, feito_por)
      VALUES ('limite_loja', NEW.user_id, NEW.liberada, NEW.limite_notas_mes, v_quem);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_liberacao_registrar_evento() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2) Apoio: confere admin e nome da loja (matriz; senão qualquer linha)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiscal_exigir_admin()
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_exigir_admin() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fiscal_nome_loja(p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT c.nome_loja FROM public.configuracoes_loja c
  WHERE c.user_id = p_user_id
  ORDER BY (c.empresa_id IS NULL) DESC, (c.nome_loja IS NOT NULL) DESC, c.created_at
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION public.fiscal_nome_loja(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3) Leitura do painel
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiscal_admin_estado()
RETURNS TABLE (ligada boolean, alterado_em timestamptz, alterado_por_email text, limite_padrao integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fiscal_exigir_admin();
  RETURN QUERY
    SELECT g.ligada, g.alterado_em, u.email::text, g.limite_padrao_notas_mes
    FROM public.fiscal_liberacao_global g
    LEFT JOIN auth.users u ON u.id = g.alterado_por
    WHERE g.id;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_estado() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_estado() TO authenticated;

CREATE OR REPLACE FUNCTION public.fiscal_admin_lojas()
RETURNS TABLE (
  user_id uuid, nome_loja text, liberada boolean, observacao text,
  limite_notas_mes integer, limite_efetivo integer, usadas_mes integer, alterado_em timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fiscal_exigir_admin();
  RETURN QUERY
    SELECT l.user_id, public.fiscal_nome_loja(l.user_id), l.liberada, l.observacao,
           l.limite_notas_mes, public.fiscal_limite_da_loja(l.user_id),
           public.fiscal_uso_mes(l.user_id, NULL), l.alterado_em
    FROM public.fiscal_lojas_liberadas l
    ORDER BY l.liberada DESC, l.alterado_em DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_lojas() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_lojas() TO authenticated;

-- Busca: só DONOS de loja (funcionário e gerente de filial ficam de fora), por
-- e-mail ou nome da loja, no mínimo 3 letras, no máximo 10 resultados. Devolve
-- só user_id e nome_loja (o e-mail é usado no filtro e não sai daqui).
CREATE OR REPLACE FUNCTION public.fiscal_admin_buscar_loja(p_texto text)
RETURNS TABLE (user_id uuid, nome_loja text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_texto text := btrim(coalesce(p_texto, ''));
  v_padrao text;
BEGIN
  PERFORM public.fiscal_exigir_admin();
  IF char_length(v_texto) < 3 THEN
    RETURN;
  END IF;
  v_padrao := '%' || replace(replace(replace(left(v_texto, 100), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  RETURN QUERY
    SELECT u.id, public.fiscal_nome_loja(u.id)
    FROM auth.users u
    WHERE (u.email ILIKE v_padrao ESCAPE '\'
           OR EXISTS (SELECT 1 FROM public.configuracoes_loja c
                      WHERE c.user_id = u.id AND c.nome_loja ILIKE v_padrao ESCAPE '\'))
      AND public.fiscal_acesso_dono(u.id) NOT IN ('funcionario', 'gerente')
    ORDER BY public.fiscal_nome_loja(u.id) NULLS LAST, u.id
    LIMIT 10;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_buscar_loja(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_buscar_loja(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.fiscal_admin_historico()
RETURNS TABLE (
  id bigint, tipo text, loja_id uuid, nome_loja text, ligada boolean,
  limite integer, observacao text, feito_por_email text, feito_em timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fiscal_exigir_admin();
  RETURN QUERY
    SELECT e.id, e.tipo, e.loja_id,
           CASE WHEN e.loja_id IS NULL THEN NULL ELSE public.fiscal_nome_loja(e.loja_id) END,
           e.ligada, e.limite, e.observacao, u.email::text, e.feito_em
    FROM public.fiscal_liberacao_eventos e
    LEFT JOIN auth.users u ON u.id = e.feito_por
    ORDER BY e.feito_em DESC, e.id DESC
    LIMIT 20;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_historico() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_historico() TO authenticated;

-- Uso do mês por loja: toda loja com nota contada no mês, mais as da tabela de
-- liberação (mesmo com zero). A contagem usa a regra única do D6
-- (fiscal_nota_conta_franquia), no mês de Brasília.
CREATE OR REPLACE FUNCTION public.fiscal_admin_uso_mes(p_mes date DEFAULT NULL)
RETURNS TABLE (user_id uuid, nome_loja text, usadas integer, limite integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mes date := date_trunc('month', coalesce(p_mes, public.fiscal_mes_brasilia(now())))::date;
  v_ini timestamptz := (v_mes::timestamp) AT TIME ZONE 'America/Sao_Paulo';
  v_fim timestamptz := ((v_mes + interval '1 month')::timestamp) AT TIME ZONE 'America/Sao_Paulo';
BEGIN
  PERFORM public.fiscal_exigir_admin();
  RETURN QUERY
    WITH contadas AS (
      SELECT n.user_id AS uid, count(*)::int AS qtd
      FROM public.notas_fiscais n
      WHERE n.created_at >= v_ini AND n.created_at < v_fim
        AND public.fiscal_nota_conta_franquia(n)
      GROUP BY n.user_id
    ), lojas AS (
      SELECT c.uid FROM contadas c
      UNION
      SELECT l.user_id FROM public.fiscal_lojas_liberadas l
    )
    SELECT j.uid, public.fiscal_nome_loja(j.uid), coalesce(c.qtd, 0), public.fiscal_limite_da_loja(j.uid)
    FROM lojas j
    LEFT JOIN contadas c ON c.uid = j.uid
    ORDER BY coalesce(c.qtd, 0) DESC, j.uid;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_uso_mes(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_uso_mes(date) TO authenticated;

-- ---------------------------------------------------------------------
-- 4) Gravação de limites (só admin)
-- ---------------------------------------------------------------------
-- Loja que ainda não está na tabela entra com liberada = false (pôr limite não libera).
CREATE OR REPLACE FUNCTION public.fiscal_admin_definir_limite(p_user_id uuid, p_limite integer)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fiscal_exigir_admin();
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Informe a loja' USING ERRCODE = '22004';
  END IF;
  IF p_limite IS NOT NULL AND (p_limite < 0 OR p_limite > 100000) THEN
    RAISE EXCEPTION 'Limite fora do intervalo (0 a 100000)' USING ERRCODE = '22003';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_user_id) THEN
    RAISE EXCEPTION 'Usuário não encontrado' USING ERRCODE = '23503';
  END IF;

  INSERT INTO public.fiscal_lojas_liberadas (user_id, liberada, limite_notas_mes, alterado_por, alterado_em)
  VALUES (p_user_id, false, p_limite, auth.uid(), now())
  ON CONFLICT (user_id) DO UPDATE
    SET limite_notas_mes = EXCLUDED.limite_notas_mes,
        alterado_por = EXCLUDED.alterado_por,
        alterado_em = EXCLUDED.alterado_em;

  RETURN p_limite;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_definir_limite(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_definir_limite(uuid, integer) TO authenticated;

-- Não mexe em alterado_por/alterado_em (são de quem ligou/desligou a chave);
-- quem mudou o padrão fica no histórico (gatilho, auth.uid()).
CREATE OR REPLACE FUNCTION public.fiscal_admin_definir_limite_padrao(p_limite integer)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fiscal_exigir_admin();
  IF p_limite IS NULL OR p_limite < 0 OR p_limite > 100000 THEN
    RAISE EXCEPTION 'Limite fora do intervalo (0 a 100000)' USING ERRCODE = '22003';
  END IF;
  UPDATE public.fiscal_liberacao_global
     SET limite_padrao_notas_mes = p_limite
   WHERE id;
  RETURN p_limite;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_definir_limite_padrao(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_definir_limite_padrao(integer) TO authenticated;

COMMIT;
