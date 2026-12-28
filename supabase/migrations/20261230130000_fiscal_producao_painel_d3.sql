-- =====================================================================
-- Fiscal — Parte D, fase D3 (Entrega A): RPCs da liberação de PRODUÇÃO.
--
-- Usadas pelo painel e pelo assistente da Entrega B. Até lá ninguém as chama.
-- Aplicar NÃO liga nem libera nada.
--
-- Só admin do MecApp (fiscal_exigir_admin, senão 42501):
--   fiscal_admin_producao_estado()                       automática, vagas, lojas afetadas
--   fiscal_admin_producao_lojas()                        decisão, situação e empresa por loja
--   fiscal_admin_definir_producao_loja(uuid, text, text) nao_decidida|liberada|bloqueada
--   fiscal_admin_definir_producao_automatica(bool, text) ligar exige 'LIGAR' (conferido AQUI)
--   fiscal_admin_definir_vagas(int, int)                 teto e vagas externas
--   fiscal_admin_devolver_vaga(uuid, text)               reserva presa; exige 'DEVOLVER'
--   fiscal_admin_historico_v2()                          histórico com a produção
-- Dono logado:
--   fiscal_minha_producao()                              a própria situação
-- NENHUMA devolve chave, cifra ou código de reserva.
--
-- fiscal_admin_historico() (painel atual) mantém as colunas e passa a mostrar só
-- o que já mostrava, para o painel de hoje não ler evento de produção errado.
--
-- Emergência no SQL Editor (as RPCs recusam lá, auth.uid() é nulo):
--   UPDATE public.fiscal_liberacao_global SET producao_automatica = false;
--   UPDATE public.fiscal_lojas_liberadas  SET producao_decisao = 'bloqueada' WHERE user_id = '...';
--
-- Depende de 20261230120000. Idempotente. Aplicar À MÃO. NUNCA `supabase db push`.
-- =====================================================================

BEGIN;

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
    WHERE e.assunto = 'homologacao'
    ORDER BY e.feito_em DESC, e.id DESC
    LIMIT 20;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_historico() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_historico() TO authenticated;

CREATE OR REPLACE FUNCTION public.fiscal_admin_historico_v2()
RETURNS TABLE (
  id bigint, tipo text, assunto text, loja_id uuid, nome_loja text, ligada boolean,
  limite integer, detalhe text, observacao text, feito_por_email text, feito_em timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fiscal_exigir_admin();
  RETURN QUERY
    SELECT e.id, e.tipo, e.assunto, e.loja_id,
           CASE WHEN e.loja_id IS NULL THEN NULL ELSE public.fiscal_nome_loja(e.loja_id) END,
           e.ligada, e.limite, e.detalhe, e.observacao, u.email::text, e.feito_em
    FROM public.fiscal_liberacao_eventos e
    LEFT JOIN auth.users u ON u.id = e.feito_por
    ORDER BY e.feito_em DESC, e.id DESC
    LIMIT 40;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_historico_v2() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_historico_v2() TO authenticated;

-- lojas_pela_automatica: quantas param de emitir na hora se a chave for desligada.
CREATE OR REPLACE FUNCTION public.fiscal_admin_producao_estado()
RETURNS TABLE (automatica boolean, teto integer, externas integer, usadas integer, livres integer,
               incertas integer, lojas_pela_automatica integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_usadas integer;
BEGIN
  PERFORM public.fiscal_exigir_admin();
  v_usadas := public.fiscal_vagas_usadas();
  RETURN QUERY
    SELECT g.producao_automatica, g.teto_vagas_producao, g.vagas_externas_producao, v_usadas,
           greatest(g.teto_vagas_producao - v_usadas, 0),
           (SELECT count(*)::int FROM public.fiscal_empresas_producao e WHERE e.estado = 'incerta'),
           (SELECT count(*)::int FROM public.fiscal_empresas_producao e
             WHERE e.estado = 'ativa' AND public.fiscal_producao_situacao(e.user_id) = 'liberada_automatica')
    FROM public.fiscal_liberacao_global g WHERE g.id;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_producao_estado() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_producao_estado() TO authenticated;

CREATE OR REPLACE FUNCTION public.fiscal_admin_producao_lojas()
RETURNS TABLE (
  user_id uuid, nome_loja text, decisao text, situacao text, teste_autorizado boolean,
  vaga_id uuid, vaga_estado text, empresa_criada boolean, certificado_status text, certificado_validade date, desde timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fiscal_exigir_admin();
  RETURN QUERY
    WITH lojas AS (
      SELECT l.user_id AS uid FROM public.fiscal_lojas_liberadas l
      UNION
      SELECT e.user_id FROM public.fiscal_empresas_producao e WHERE e.estado <> 'liberada'
    )
    SELECT j.uid, public.fiscal_nome_loja(j.uid), coalesce(l.producao_decisao, 'nao_decidida'),
           public.fiscal_producao_situacao(j.uid), public.fiscal_tem_nota_teste_autorizada(j.uid),
           e.id, e.estado, e.spedy_company_id IS NOT NULL, e.certificado_status, e.certificado_validade,
           coalesce(e.ativada_em, e.created_at)
    FROM lojas j
    LEFT JOIN public.fiscal_lojas_liberadas l ON l.user_id = j.uid
    LEFT JOIN public.fiscal_empresas_producao e ON e.user_id = j.uid AND e.estado <> 'liberada'
    ORDER BY (e.id IS NOT NULL) DESC, j.uid;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_producao_lojas() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_producao_lojas() TO authenticated;

-- Loja fora da tabela entra com liberada = false: decidir a produção não libera o fiscal.
CREATE OR REPLACE FUNCTION public.fiscal_admin_definir_producao_loja(p_user_id uuid, p_decisao text, p_observacao text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fiscal_exigir_admin();
  IF p_user_id IS NULL OR p_decisao IS NULL OR p_decisao NOT IN ('nao_decidida', 'liberada', 'bloqueada') THEN
    RAISE EXCEPTION 'Informe a loja e nao_decidida, liberada ou bloqueada' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_user_id) THEN
    RAISE EXCEPTION 'Usuário não encontrado' USING ERRCODE = '23503';
  END IF;

  INSERT INTO public.fiscal_lojas_liberadas (user_id, liberada, observacao, producao_decisao, alterado_por, alterado_em)
  VALUES (p_user_id, false, nullif(btrim(p_observacao), ''), p_decisao, auth.uid(), now())
  ON CONFLICT (user_id) DO UPDATE
    SET producao_decisao = EXCLUDED.producao_decisao,
        observacao = coalesce(EXCLUDED.observacao, public.fiscal_lojas_liberadas.observacao),
        alterado_por = EXCLUDED.alterado_por,
        alterado_em = EXCLUDED.alterado_em;
  RETURN p_decisao;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_definir_producao_loja(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_definir_producao_loja(uuid, text, text) TO authenticated;

-- A palavra é conferida no BANCO, não só na tela. Desligar não pede palavra.
CREATE OR REPLACE FUNCTION public.fiscal_admin_definir_producao_automatica(p_ligada boolean, p_confirmacao text DEFAULT NULL)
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
  IF p_ligada AND btrim(coalesce(p_confirmacao, '')) <> 'LIGAR' THEN
    RAISE EXCEPTION 'Para ligar a produção automática, digite LIGAR' USING ERRCODE = '22023';
  END IF;
  UPDATE public.fiscal_liberacao_global SET producao_automatica = p_ligada WHERE id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chave geral do fiscal não encontrada' USING ERRCODE = 'P0002';
  END IF;
  RETURN p_ligada;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_definir_producao_automatica(boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_definir_producao_automatica(boolean, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.fiscal_admin_definir_vagas(p_teto integer, p_externas integer)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fiscal_exigir_admin();
  IF p_teto IS NULL OR p_externas IS NULL OR p_teto NOT BETWEEN 0 AND 100000 OR p_externas NOT BETWEEN 0 AND 100000 THEN
    RAISE EXCEPTION 'Vagas fora do intervalo (0 a 100000)' USING ERRCODE = '22003';
  END IF;
  UPDATE public.fiscal_liberacao_global
     SET teto_vagas_producao = p_teto, vagas_externas_producao = p_externas WHERE id;
  RETURN p_teto;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_definir_vagas(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_definir_vagas(integer, integer) TO authenticated;

-- Para reserva presa (incerta, ou a função caiu no meio), DEPOIS de conferir no
-- painel da Spedy que a empresa não existe. Nunca devolve empresa já criada ou ativa.
CREATE OR REPLACE FUNCTION public.fiscal_admin_devolver_vaga(p_vaga_id uuid, p_confirmacao text)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fiscal_exigir_admin();
  IF btrim(coalesce(p_confirmacao, '')) <> 'DEVOLVER' THEN
    RAISE EXCEPTION 'Para devolver a vaga, digite DEVOLVER' USING ERRCODE = '22023';
  END IF;
  UPDATE public.fiscal_empresas_producao
     SET estado = 'liberada', motivo_devolucao = 'admin', devolvida_em = now(), updated_at = now()
   WHERE id = p_vaga_id AND estado IN ('reservada', 'incerta') AND spedy_company_id IS NULL;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_devolver_vaga(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_devolver_vaga(uuid, text) TO authenticated;

-- Só sobre quem está logado; sem empresa, estado nulo.
CREATE OR REPLACE FUNCTION public.fiscal_minha_producao()
RETURNS TABLE (situacao text, estado text, certificado_status text, certificado_validade date, ativada_em timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT public.fiscal_producao_situacao(auth.uid()), e.estado, e.certificado_status, e.certificado_validade, e.ativada_em
    FROM (SELECT 1) base
    LEFT JOIN public.fiscal_empresas_producao e ON e.user_id = auth.uid() AND e.estado <> 'liberada';
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_minha_producao() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_minha_producao() TO authenticated;

COMMIT;
