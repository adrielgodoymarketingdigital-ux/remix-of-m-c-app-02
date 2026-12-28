-- =====================================================================
-- Fiscal — Parte D, fase D6: contador de notas por loja/mês e limite.
--
-- REGRA DE CONTAGEM (ÚNICO lugar: fiscal_nota_conta_franquia): ainda não está
-- confirmado o que a Spedy conta na franquia (rejeitada? cancelada?). Por isso
-- a contagem é CONSERVADORA: conta TODA nota de PRODUÇÃO registrada em
-- notas_fiscais, de qualquer tipo (NFS-e, NF-e, NFC-e, devolução) e qualquer
-- status. Hoje toda linha nasce imediatamente antes do envio ao emissor (não
-- existe rascunho), então "registrada" = "enviada". Cada tentativa é uma linha
-- e conta. Para afrouxar quando a Spedy confirmar, mude SÓ essa função (ex.:
-- excluir status = 'erro' AND spedy_id IS NULL AND NOT incerto).
--
-- Mês = mês civil no horário de Brasília (America/Sao_Paulo), pelo created_at.
--
-- Limite: fiscal_liberacao_global.limite_padrao_notas_mes (padrão 50) ou o
-- limite próprio da loja (fiscal_lojas_liberadas.limite_notas_mes, opcional).
-- A 100% a Edge Function fiscal-nfse-emitir recusa o DONO liberado (429). O
-- admin do MecApp nunca é bloqueado.
--
-- fiscal_uso_mensal (etapa 1, nunca alimentada) NÃO é usada.
--
-- Idempotente. Aplicar À MÃO no SQL Editor, DEPOIS da D1 (20261228120000).
-- NUNCA `supabase db push`.
-- =====================================================================

BEGIN;

ALTER TABLE public.fiscal_liberacao_global
  ADD COLUMN IF NOT EXISTS limite_padrao_notas_mes integer NOT NULL DEFAULT 50;
ALTER TABLE public.fiscal_lojas_liberadas
  ADD COLUMN IF NOT EXISTS limite_notas_mes integer;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fiscal_liberacao_global_limite_padrao_check') THEN
    ALTER TABLE public.fiscal_liberacao_global
      ADD CONSTRAINT fiscal_liberacao_global_limite_padrao_check CHECK (limite_padrao_notas_mes BETWEEN 0 AND 100000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fiscal_lojas_liberadas_limite_check') THEN
    ALTER TABLE public.fiscal_lojas_liberadas
      ADD CONSTRAINT fiscal_lojas_liberadas_limite_check CHECK (limite_notas_mes IS NULL OR limite_notas_mes BETWEEN 0 AND 100000);
  END IF;
END
$$;

COMMENT ON COLUMN public.fiscal_liberacao_global.limite_padrao_notas_mes IS
  'Limite padrão de notas de produção por loja por mês (Brasília). Só admin altera.';
COMMENT ON COLUMN public.fiscal_lojas_liberadas.limite_notas_mes IS
  'Limite próprio da loja (nulo = usa o padrão global). Só admin altera.';

CREATE INDEX IF NOT EXISTS idx_notas_fiscais_user_ambiente_criada
  ON public.notas_fiscais (user_id, ambiente, created_at);

-- ---------------------------------------------------------------------
-- A regra de contagem (único lugar)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiscal_nota_conta_franquia(n public.notas_fiscais)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  -- Conservadora: toda nota de produção registrada (= enviada ao emissor).
  SELECT n.ambiente = 'producao'
$$;

REVOKE ALL ON FUNCTION public.fiscal_nota_conta_franquia(public.notas_fiscais) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_nota_conta_franquia(public.notas_fiscais) TO service_role;

-- 1º dia do mês, no horário de Brasília, de um instante (padrão: agora).
CREATE OR REPLACE FUNCTION public.fiscal_mes_brasilia(p_quando timestamptz DEFAULT now())
RETURNS date
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT date_trunc('month', p_quando AT TIME ZONE 'America/Sao_Paulo')::date
$$;

GRANT EXECUTE ON FUNCTION public.fiscal_mes_brasilia(timestamptz) TO authenticated, service_role;

-- Notas que contam, de um dono, num mês (padrão: mês atual de Brasília).
CREATE OR REPLACE FUNCTION public.fiscal_uso_mes(p_user_id uuid, p_mes date DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mes date := coalesce(date_trunc('month', p_mes)::date, public.fiscal_mes_brasilia(now()));
  v_ini timestamptz := (v_mes::timestamp) AT TIME ZONE 'America/Sao_Paulo';
  v_fim timestamptz := ((v_mes + interval '1 month')::timestamp) AT TIME ZONE 'America/Sao_Paulo';
  v_n   integer;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN 0;
  END IF;
  SELECT count(*)::int INTO v_n
  FROM public.notas_fiscais n
  WHERE n.user_id = p_user_id
    AND n.created_at >= v_ini AND n.created_at < v_fim
    AND public.fiscal_nota_conta_franquia(n);
  RETURN v_n;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_uso_mes(uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_uso_mes(uuid, date) TO service_role;

-- Limite efetivo da loja: o próprio, senão o padrão global (senão 50).
CREATE OR REPLACE FUNCTION public.fiscal_limite_da_loja(p_user_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    (SELECT l.limite_notas_mes FROM public.fiscal_lojas_liberadas l WHERE l.user_id = p_user_id),
    (SELECT g.limite_padrao_notas_mes FROM public.fiscal_liberacao_global g WHERE g.id),
    50
  )
$$;

REVOKE ALL ON FUNCTION public.fiscal_limite_da_loja(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_limite_da_loja(uuid) TO service_role;

-- Uso e limite do mês atual, numa chamada (Edge Function fiscal-nfse-emitir).
CREATE OR REPLACE FUNCTION public.fiscal_uso_e_limite(p_user_id uuid)
RETURNS TABLE (usadas integer, limite integer, mes date)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.fiscal_uso_mes(p_user_id, NULL), public.fiscal_limite_da_loja(p_user_id), public.fiscal_mes_brasilia(now())
$$;

REVOKE ALL ON FUNCTION public.fiscal_uso_e_limite(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_uso_e_limite(uuid) TO service_role;

-- Para a tela: uso e limite de quem está logado (nunca de outro usuário).
CREATE OR REPLACE FUNCTION public.fiscal_meu_uso()
RETURNS TABLE (usadas integer, limite integer, mes date)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN;
  END IF;
  RETURN QUERY SELECT * FROM public.fiscal_uso_e_limite(auth.uid());
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_meu_uso() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_meu_uso() TO authenticated;

COMMIT;
