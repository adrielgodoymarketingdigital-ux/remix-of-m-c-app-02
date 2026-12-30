-- =====================================================================
-- Fiscal simples (3/3): vagas de TESTE na Spedy e avisos de capacidade.
--
-- Com o fiscal aberto por plano, muitas lojas vão conectar a empresa de teste, e a
-- conta de testes da Spedy tem um teto de empresas. Agora o MecApp conta as vagas e
-- para ANTES de pedir uma empresa que seria recusada.
--
--   fiscal_liberacao_global  + teto_vagas_homologacao (30), vagas_externas_homologacao (1,
--                              a própria titular), franquia_notas_mes (1000)
--   fiscal_alertas_enviados    um aviso por limite cruzado (80%, 95%, 100%)
--
-- Passar da franquia de notas NÃO bloqueia ninguém: só avisa o admin.
--
-- Novas, só service_role: fiscal_vagas_homologacao_usadas, fiscal_vaga_homologacao_livre,
--   fiscal_notas_mes_total, fiscal_alertas_novos
-- Novas, só admin: fiscal_admin_capacidade, fiscal_admin_definir_capacidade
--
-- Depende de 20270110130000. Idempotente.
-- Aplicar À MÃO no SQL Editor. NUNCA `supabase db push`.
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.fiscal_liberacao_global
  ADD COLUMN IF NOT EXISTS teto_vagas_homologacao integer NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS vagas_externas_homologacao integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS franquia_notas_mes integer NOT NULL DEFAULT 1000;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fiscal_liberacao_global_capacidade_check') THEN
    ALTER TABLE public.fiscal_liberacao_global ADD CONSTRAINT fiscal_liberacao_global_capacidade_check
      CHECK (teto_vagas_homologacao BETWEEN 0 AND 100000 AND vagas_externas_homologacao BETWEEN 0 AND 100000
             AND franquia_notas_mes BETWEEN 1 AND 10000000);
  END IF;
END
$$;

COMMENT ON COLUMN public.fiscal_liberacao_global.teto_vagas_homologacao IS 'Empresas que a conta de TESTES da Spedy aceita.';
COMMENT ON COLUMN public.fiscal_liberacao_global.vagas_externas_homologacao IS 'Vagas de teste usadas fora do MecApp (a titular conta 1).';
COMMENT ON COLUMN public.fiscal_liberacao_global.franquia_notas_mes IS 'Notas reais por mês incluídas no plano da Spedy, somando todas as lojas.';

CREATE TABLE IF NOT EXISTS public.fiscal_alertas_enviados (
  chave      text PRIMARY KEY,
  criado_em  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.fiscal_alertas_enviados IS 'Avisos de capacidade já enviados ao admin. Só service_role.';
ALTER TABLE public.fiscal_alertas_enviados ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fiscal_alertas_enviados FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.fiscal_alertas_enviados TO service_role;

-- Ocupa vaga: empresa criada, criação em andamento ou chave salva sem vínculo. A titular entra nas externas.
CREATE OR REPLACE FUNCTION public.fiscal_vagas_homologacao_usadas()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (SELECT count(*)::int FROM public.fiscal_config c
            LEFT JOIN public.fiscal_segredos s ON s.config_id = c.id
           WHERE coalesce(s.api_key_cifrada, '') NOT LIKE 'titular:%'
             AND (c.spedy_company_id IS NOT NULL OR s.api_key_cifrada IS NOT NULL))
       + (SELECT g.vagas_externas_homologacao FROM public.fiscal_liberacao_global g WHERE g.id)
$$;
REVOKE ALL ON FUNCTION public.fiscal_vagas_homologacao_usadas() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_vagas_homologacao_usadas() TO service_role;

CREATE OR REPLACE FUNCTION public.fiscal_vaga_homologacao_livre()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.fiscal_vagas_homologacao_usadas() < (SELECT g.teto_vagas_homologacao FROM public.fiscal_liberacao_global g WHERE g.id)
$$;
REVOKE ALL ON FUNCTION public.fiscal_vaga_homologacao_livre() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_vaga_homologacao_livre() TO service_role;

-- Notas reais do mês (Brasília), de todas as contas, pela mesma regra do contador de cada loja.
CREATE OR REPLACE FUNCTION public.fiscal_notas_mes_total()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT count(*)::int FROM public.notas_fiscais n
   WHERE n.ambiente = 'producao'
     AND n.created_at >= (public.fiscal_mes_brasilia(now())::timestamp AT TIME ZONE 'America/Sao_Paulo')
     AND public.fiscal_nota_conta_franquia(n)
$$;
REVOKE ALL ON FUNCTION public.fiscal_notas_mes_total() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_notas_mes_total() TO service_role;

-- Limites cruzados e ainda não avisados. Marca na hora: cada um sai uma vez só (as notas,
-- uma vez por mês). Pulou de 70% para 96%: sai só o de 95%.
CREATE OR REPLACE FUNCTION public.fiscal_alertas_novos()
RETURNS TABLE (assunto text, percentual integer, usadas integer, total integer)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  g       public.fiscal_liberacao_global%ROWTYPE;
  r       record;
  v_n     integer;
  v_nivel integer;
  v_novo  integer;
BEGIN
  SELECT x.* INTO g FROM public.fiscal_liberacao_global x WHERE x.id;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  FOR r IN
    SELECT 'notas'::text AS a, public.fiscal_notas_mes_total() AS u, g.franquia_notas_mes AS t,
           to_char(public.fiscal_mes_brasilia(now()), 'YYYY-MM') || ':notas:' || g.franquia_notas_mes AS k
    UNION ALL
    SELECT 'vagas_teste', public.fiscal_vagas_homologacao_usadas(), g.teto_vagas_homologacao, 'vagas_teste:' || g.teto_vagas_homologacao
    UNION ALL
    SELECT 'vagas_reais', public.fiscal_vagas_usadas(), g.teto_vagas_producao, 'vagas_reais:' || g.teto_vagas_producao
  LOOP
    CONTINUE WHEN r.t <= 0;
    v_novo := NULL;
    FOREACH v_nivel IN ARRAY ARRAY[80, 95, 100] LOOP
      IF r.u::bigint * 100 >= r.t::bigint * v_nivel THEN
        INSERT INTO public.fiscal_alertas_enviados (chave) VALUES (r.k || ':' || v_nivel) ON CONFLICT (chave) DO NOTHING;
        GET DIAGNOSTICS v_n = ROW_COUNT;
        IF v_n = 1 THEN
          v_novo := v_nivel;
        END IF;
      END IF;
    END LOOP;
    IF v_novo IS NOT NULL THEN
      RETURN QUERY SELECT r.a, v_novo, r.u, r.t;
    END IF;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.fiscal_alertas_novos() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_alertas_novos() TO service_role;

CREATE OR REPLACE FUNCTION public.fiscal_admin_capacidade()
RETURNS TABLE (teto_homologacao integer, externas_homologacao integer, usadas_homologacao integer, franquia integer, notas_mes integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fiscal_exigir_admin();
  RETURN QUERY
    SELECT g.teto_vagas_homologacao, g.vagas_externas_homologacao, public.fiscal_vagas_homologacao_usadas(),
           g.franquia_notas_mes, public.fiscal_notas_mes_total()
    FROM public.fiscal_liberacao_global g WHERE g.id;
END;
$$;
REVOKE ALL ON FUNCTION public.fiscal_admin_capacidade() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_capacidade() TO authenticated;

CREATE OR REPLACE FUNCTION public.fiscal_admin_definir_capacidade(p_teto_homologacao integer, p_externas_homologacao integer, p_franquia integer)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  g public.fiscal_liberacao_global%ROWTYPE;
BEGIN
  PERFORM public.fiscal_exigir_admin();
  IF p_teto_homologacao IS NULL OR p_externas_homologacao IS NULL OR p_franquia IS NULL
     OR p_teto_homologacao NOT BETWEEN 0 AND 100000 OR p_externas_homologacao NOT BETWEEN 0 AND 100000
     OR p_franquia NOT BETWEEN 1 AND 10000000 THEN
    RAISE EXCEPTION 'Números fora do intervalo' USING ERRCODE = '22003';
  END IF;
  SELECT x.* INTO g FROM public.fiscal_liberacao_global x WHERE x.id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chave geral do fiscal não encontrada' USING ERRCODE = 'P0002';
  END IF;
  IF (g.teto_vagas_homologacao, g.vagas_externas_homologacao, g.franquia_notas_mes)
     IS DISTINCT FROM (p_teto_homologacao, p_externas_homologacao, p_franquia) THEN
    UPDATE public.fiscal_liberacao_global
       SET teto_vagas_homologacao = p_teto_homologacao, vagas_externas_homologacao = p_externas_homologacao, franquia_notas_mes = p_franquia
     WHERE id;
    INSERT INTO public.fiscal_liberacao_eventos (tipo, assunto, loja_id, ligada, limite, detalhe, feito_por)
    VALUES ('global', 'producao_vagas', NULL, true, p_teto_homologacao,
            'teste, externas: ' || p_externas_homologacao || ', franquia: ' || p_franquia || ' notas', auth.uid());
  END IF;
  RETURN p_teto_homologacao;
END;
$$;
REVOKE ALL ON FUNCTION public.fiscal_admin_definir_capacidade(integer, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_definir_capacidade(integer, integer, integer) TO authenticated;

COMMIT;
