-- =====================================================================
-- Fiscal: opção "SEM LIMITE" de notas por mês (padrão e por loja).
--
-- Aplicar NÃO muda nada: as duas colunas nascem false, o padrão continua o
-- número que estiver no banco (50) e nenhuma loja fica sem limite.
--
--   fiscal_liberacao_global.sem_limite_padrao  true = lojas sem limite próprio não têm limite
--   fiscal_lojas_liberadas.sem_limite          true = esta loja não tem limite
--
-- Qual regra vale, nesta ordem:
--   1. loja com sem_limite            sem limite
--   2. loja com limite_notas_mes      esse número (0 = nenhuma nota); VENCE o padrão
--   3. sem_limite_padrao              sem limite
--   4. limite_padrao_notas_mes        esse número
--
-- Trocadas, com a mesma assinatura, a partir da ÚLTIMA definição de cada uma:
--   fiscal_limite_da_loja               de 20261229130000 (D6)
--   fiscal_admin_definir_limite         de 20261229140000 (D7)
--   fiscal_admin_definir_limite_padrao  de 20261229140000 (D7)
--   fiscal_liberacao_registrar_evento   de 20261230120000 (D3)
-- Novas, só service_role:  fiscal_loja_sem_limite, fiscal_uso_e_limite_v2
-- Nova, dono logado:       fiscal_meu_uso_v2
-- Novas, só admin:         fiscal_admin_estado_v2, fiscal_admin_lojas_v2,
--   fiscal_admin_uso_mes_v2, fiscal_admin_definir_sem_limite,
--   fiscal_admin_definir_sem_limite_padrao
--
-- As leituras antigas continuam para telas e funções ainda não atualizadas: para
-- quem está sem limite elas devolvem 100000 (nunca bloqueia nem avisa). O código
-- novo lê o campo sem_limite; nas v2, limite é NULL quando sem_limite é true.
--
-- Voltar atrás: desmarcar no painel, ou no SQL Editor:
--   UPDATE public.fiscal_liberacao_global SET sem_limite_padrao = false WHERE id;
--   UPDATE public.fiscal_lojas_liberadas  SET sem_limite = false WHERE sem_limite;
--
-- Depois desta, NÃO reaplicar 20261229130000, 20261229140000 nem 20261230120000.
-- Depende de 20261230120000 e 20261230130000. Idempotente.
-- Aplicar À MÃO no SQL Editor. NUNCA `supabase db push`.
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

-- ---------------------------------------------------------------------
-- 1) Colunas
-- ---------------------------------------------------------------------
ALTER TABLE public.fiscal_liberacao_global
  ADD COLUMN IF NOT EXISTS sem_limite_padrao boolean NOT NULL DEFAULT false;
ALTER TABLE public.fiscal_lojas_liberadas
  ADD COLUMN IF NOT EXISTS sem_limite boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fiscal_lojas_liberadas_sem_limite_check') THEN
    ALTER TABLE public.fiscal_lojas_liberadas ADD CONSTRAINT fiscal_lojas_liberadas_sem_limite_check
      CHECK (NOT (sem_limite AND limite_notas_mes IS NOT NULL));
  END IF;
END
$$;

COMMENT ON COLUMN public.fiscal_liberacao_global.sem_limite_padrao IS
  'true = loja sem limite próprio não tem limite de notas por mês (limite_padrao_notas_mes fica guardado, sem uso). Só admin altera.';
COMMENT ON COLUMN public.fiscal_lojas_liberadas.sem_limite IS
  'true = esta loja não tem limite de notas por mês. Nunca junto com limite_notas_mes. Só admin altera.';

-- ---------------------------------------------------------------------
-- 2) A regra (único lugar): esta loja está sem limite? Leitura leve, não conta notas.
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
    (SELECT g.sem_limite_padrao FROM public.fiscal_liberacao_global g WHERE g.id),
    false
  )
$$;

REVOKE ALL ON FUNCTION public.fiscal_loja_sem_limite(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_loja_sem_limite(uuid) TO service_role;

-- Limite efetivo em número: como no D6. Sem limite = 100000 (só para o código antigo).
CREATE OR REPLACE FUNCTION public.fiscal_limite_da_loja(p_user_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE WHEN public.fiscal_loja_sem_limite(p_user_id) THEN 100000 ELSE coalesce(
    (SELECT l.limite_notas_mes FROM public.fiscal_lojas_liberadas l WHERE l.user_id = p_user_id),
    (SELECT g.limite_padrao_notas_mes FROM public.fiscal_liberacao_global g WHERE g.id),
    50
  ) END
$$;

REVOKE ALL ON FUNCTION public.fiscal_limite_da_loja(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_limite_da_loja(uuid) TO service_role;

-- ---------------------------------------------------------------------
-- 3) Leitura do uso com sem_limite (limite NULL quando sem limite)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiscal_uso_e_limite_v2(p_user_id uuid)
RETURNS TABLE (usadas integer, limite integer, sem_limite boolean, mes date)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.usadas, CASE WHEN s.sem THEN NULL ELSE u.limite END, s.sem, u.mes
  FROM public.fiscal_uso_e_limite(p_user_id) u
  CROSS JOIN (SELECT public.fiscal_loja_sem_limite(p_user_id) AS sem) s
$$;

REVOKE ALL ON FUNCTION public.fiscal_uso_e_limite_v2(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_uso_e_limite_v2(uuid) TO service_role;

-- Para a tela: uso e limite de quem está logado (nunca de outro usuário).
CREATE OR REPLACE FUNCTION public.fiscal_meu_uso_v2()
RETURNS TABLE (usadas integer, limite integer, sem_limite boolean, mes date)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN;
  END IF;
  RETURN QUERY SELECT * FROM public.fiscal_uso_e_limite_v2(auth.uid());
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_meu_uso_v2() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_meu_uso_v2() TO authenticated;

-- ---------------------------------------------------------------------
-- 4) Histórico: a função do gatilho, como na D3, mais o "sem limite"
--    (tipo limite_padrao ou limite_loja, limite NULL, detalhe 'sem limite').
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
           AND NEW.producao_decisao IS NOT DISTINCT FROM OLD.producao_decisao)
       OR NEW.liberada IS DISTINCT FROM OLD.liberada
       OR NEW.observacao IS DISTINCT FROM OLD.observacao THEN
      INSERT INTO public.fiscal_liberacao_eventos (tipo, loja_id, ligada, observacao, feito_por)
      VALUES ('loja', NEW.user_id, NEW.liberada, NEW.observacao, v_quem);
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
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_liberacao_registrar_evento() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- 5) Leitura do painel: as RPCs do D7 (que já exigem admin) mais sem_limite
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiscal_admin_estado_v2()
RETURNS TABLE (ligada boolean, alterado_em timestamptz, alterado_por_email text, limite_padrao integer, sem_limite_padrao boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fiscal_exigir_admin();
  RETURN QUERY
    SELECT e.ligada, e.alterado_em, e.alterado_por_email, e.limite_padrao, g.sem_limite_padrao
    FROM public.fiscal_admin_estado() e
    CROSS JOIN public.fiscal_liberacao_global g
    WHERE g.id;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_estado_v2() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_estado_v2() TO authenticated;

-- sem_limite = marcado na loja; sem_limite_efetivo = o que vale (loja ou padrão).
CREATE OR REPLACE FUNCTION public.fiscal_admin_lojas_v2()
RETURNS TABLE (
  user_id uuid, nome_loja text, liberada boolean, observacao text,
  limite_notas_mes integer, sem_limite boolean, limite_efetivo integer, sem_limite_efetivo boolean,
  usadas_mes integer, alterado_em timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fiscal_exigir_admin();
  RETURN QUERY
    SELECT a.user_id, a.nome_loja, a.liberada, a.observacao, a.limite_notas_mes, l.sem_limite,
           CASE WHEN s.sem THEN NULL ELSE a.limite_efetivo END, s.sem, a.usadas_mes, a.alterado_em
    FROM public.fiscal_admin_lojas() a
    JOIN public.fiscal_lojas_liberadas l ON l.user_id = a.user_id
    CROSS JOIN LATERAL (SELECT public.fiscal_loja_sem_limite(a.user_id) AS sem) s
    ORDER BY a.liberada DESC, a.alterado_em DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_lojas_v2() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_lojas_v2() TO authenticated;

CREATE OR REPLACE FUNCTION public.fiscal_admin_uso_mes_v2(p_mes date DEFAULT NULL)
RETURNS TABLE (user_id uuid, nome_loja text, usadas integer, limite integer, sem_limite boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fiscal_exigir_admin();
  RETURN QUERY
    SELECT u.user_id, u.nome_loja, u.usadas, CASE WHEN s.sem THEN NULL ELSE u.limite END, s.sem
    FROM public.fiscal_admin_uso_mes(p_mes) u
    CROSS JOIN LATERAL (SELECT public.fiscal_loja_sem_limite(u.user_id) AS sem) s
    ORDER BY u.usadas DESC, u.user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_uso_mes_v2(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_uso_mes_v2(date) TO authenticated;

-- ---------------------------------------------------------------------
-- 6) Gravação (só admin). Salvar um número (ou NULL, na loja) tira o "sem limite".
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
        sem_limite = false,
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
     SET limite_padrao_notas_mes = p_limite,
         sem_limite_padrao = false
   WHERE id;
  RETURN p_limite;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_definir_limite_padrao(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_definir_limite_padrao(integer) TO authenticated;

-- Marca a loja como sem limite (apaga o número próprio). Já marcada = não grava de novo.
CREATE OR REPLACE FUNCTION public.fiscal_admin_definir_sem_limite(p_user_id uuid)
RETURNS boolean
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
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_user_id) THEN
    RAISE EXCEPTION 'Usuário não encontrado' USING ERRCODE = '23503';
  END IF;

  INSERT INTO public.fiscal_lojas_liberadas AS l (user_id, liberada, sem_limite, alterado_por, alterado_em)
  VALUES (p_user_id, false, true, auth.uid(), now())
  ON CONFLICT (user_id) DO UPDATE
    SET sem_limite = true,
        limite_notas_mes = NULL,
        alterado_por = EXCLUDED.alterado_por,
        alterado_em = EXCLUDED.alterado_em
    WHERE NOT l.sem_limite;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_definir_sem_limite(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_definir_sem_limite(uuid) TO authenticated;

-- Padrão sem limite. O número padrão fica guardado; loja com limite próprio continua limitada.
CREATE OR REPLACE FUNCTION public.fiscal_admin_definir_sem_limite_padrao()
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fiscal_exigir_admin();
  UPDATE public.fiscal_liberacao_global SET sem_limite_padrao = true WHERE id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_definir_sem_limite_padrao() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_definir_sem_limite_padrao() TO authenticated;

COMMIT;
