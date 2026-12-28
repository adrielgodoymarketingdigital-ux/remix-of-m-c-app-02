-- =====================================================================
-- Fiscal — Parte D, fase D3 (Entrega B): ATIVAÇÃO da produção por loja.
--
-- Aplicar NÃO liga nem libera nada: a produção automática continua como está
-- (desligada) e nenhuma loja muda de estado. A titular não usa nada daqui.
--
--   fiscal_lojas_liberadas    + producao_cnpj: CNPJ congelado quando o admin libera
--   fiscal_empresas_producao  + criacao_iniciada_em: marcado ANTES de chamar a Spedy
--                             + tentativa_ate: uma ativação por vez por loja
--
-- Funções novas (só service_role):
--   fiscal_cnpj_da_matriz(user)              CNPJ do cadastro da matriz, hoje
--   fiscal_producao_iniciar(user,cfg,cnpj)   começa, retoma ou renova; código novo a cada vez
--   fiscal_producao_criacao_iniciada(id,tok) "vou criar a empresa agora"
--   fiscal_producao_encerrar(id,tok)         fim da tentativa (com ou sem sucesso)
-- Só admin: fiscal_admin_producao_lojas_v2()
-- Trocadas, com a mesma assinatura:
--   fiscal_reservar_vaga               confere liberação e CNPJ dentro da trava
--   fiscal_ativar_empresa_producao     confere liberação e CNPJ de novo
--   fiscal_admin_definir_producao_loja congela o CNPJ ao liberar
--   fiscal_admin_devolver_vaga         grava histórico; recusa com ativação em andamento
--
-- VAGA INCERTA (a criação foi pedida e a resposta não chegou, ou a chave não foi
-- salva). O MecApp NUNCA exclui empresa na Spedy. O admin resolve à mão:
--   1. abre o painel da Spedy e procura a empresa pelo CNPJ;
--   2. não existe: digita DEVOLVER no painel do MecApp;
--   3. existe, sem chave no MecApp e SEM NENHUMA nota emitida: exclui a empresa à
--      mão no painel da Spedy e só então digita DEVOLVER;
--   4. existe e tem nota emitida: NÃO excluir (as notas deixam de ser consultáveis).
--
-- Depende de 20261230120000 e 20261230130000. Idempotente.
-- Aplicar À MÃO no SQL Editor. NUNCA `supabase db push`.
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.fiscal_lojas_liberadas
  ADD COLUMN IF NOT EXISTS producao_cnpj text;
ALTER TABLE public.fiscal_empresas_producao
  ADD COLUMN IF NOT EXISTS criacao_iniciada_em timestamptz,
  ADD COLUMN IF NOT EXISTS tentativa_ate timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fiscal_lojas_liberadas_producao_cnpj_check') THEN
    ALTER TABLE public.fiscal_lojas_liberadas ADD CONSTRAINT fiscal_lojas_liberadas_producao_cnpj_check
      CHECK (producao_cnpj IS NULL OR producao_cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$');
  END IF;
END
$$;

COMMENT ON COLUMN public.fiscal_lojas_liberadas.producao_cnpj IS
  'CNPJ do cadastro no momento em que o admin liberou a produção. Só ele pode ser ativado; para trocar, o admin libera de novo.';
COMMENT ON COLUMN public.fiscal_empresas_producao.criacao_iniciada_em IS
  'Marcado antes de pedir a criação à Spedy. Preenchido e sem spedy_company_id = a empresa PODE existir: nunca criar de novo sozinho.';
COMMENT ON COLUMN public.fiscal_empresas_producao.tentativa_ate IS
  'Há uma ativação em andamento até este horário. Nulo = nenhuma.';

-- ---------------------------------------------------------------------
-- 1) CNPJ do cadastro da matriz (mesma linha que a criação da empresa lê)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiscal_cnpj_da_matriz(p_user_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_loja jsonb;
  v_cnpj text;
BEGIN
  SELECT to_jsonb(c) INTO v_loja FROM public.configuracoes_loja c
   WHERE c.user_id = p_user_id AND c.empresa_id IS NULL
   ORDER BY c.created_at DESC LIMIT 1;
  -- Perfil em CPF: um CNPJ antigo que tenha ficado na linha não vale.
  IF v_loja IS NULL OR btrim(coalesce(v_loja->>'tipo_documento', '')) = 'cpf' THEN
    RETURN NULL;
  END IF;
  v_cnpj := upper(regexp_replace(coalesce(v_loja->>'cnpj', ''), '[^0-9A-Za-z]', '', 'g'));
  RETURN CASE WHEN v_cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$' THEN v_cnpj END;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_cnpj_da_matriz(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_cnpj_da_matriz(uuid) TO service_role;

-- ---------------------------------------------------------------------
-- 2) Reserva: além do que já conferia, liberação e CNPJ, dentro da trava.
--    resultado novo: nao_liberada | cnpj_diferente
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiscal_reservar_vaga(p_user_id uuid, p_config_id uuid, p_cnpj text)
RETURNS TABLE (resultado text, empresa_id uuid, token uuid)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_teto integer;
  v_id   uuid;
  v_tok  uuid;
  v_sit  text;
BEGIN
  SELECT g.teto_vagas_producao INTO v_teto FROM public.fiscal_liberacao_global g WHERE g.id FOR UPDATE;
  IF v_teto IS NULL THEN
    RAISE EXCEPTION 'Chave geral do fiscal não encontrada' USING ERRCODE = 'P0002';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.fiscal_config c
                 WHERE c.id = p_config_id AND c.user_id = p_user_id AND c.empresa_id IS NULL) THEN
    RAISE EXCEPTION 'Configuração fiscal não é da matriz desta loja' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.fiscal_segredos s
             WHERE s.config_id = p_config_id AND s.api_key_cifrada LIKE 'titular:%') THEN
    RAISE EXCEPTION 'A loja titular não ocupa vaga por aqui' USING ERRCODE = '42501';
  END IF;

  SELECT e.id INTO v_id FROM public.fiscal_empresas_producao e
  WHERE e.config_id = p_config_id AND e.estado <> 'liberada';
  IF FOUND THEN
    -- Sem token: quem não fez a reserva não pode alterá-la.
    RETURN QUERY SELECT 'ja_existe'::text, v_id, NULL::uuid;
    RETURN;
  END IF;

  v_sit := public.fiscal_producao_situacao(p_user_id);
  IF v_sit IS NULL OR v_sit NOT IN ('liberada_admin', 'liberada_automatica') THEN
    RETURN QUERY SELECT 'nao_liberada'::text, NULL::uuid, NULL::uuid;
    RETURN;
  END IF;
  -- Liberada pelo admin: só o CNPJ congelado na liberação. Automática: congela agora.
  IF p_cnpj IS DISTINCT FROM public.fiscal_cnpj_da_matriz(p_user_id)
     OR (v_sit = 'liberada_admin' AND p_cnpj IS DISTINCT FROM
         (SELECT l.producao_cnpj FROM public.fiscal_lojas_liberadas l WHERE l.user_id = p_user_id)) THEN
    RETURN QUERY SELECT 'cnpj_diferente'::text, NULL::uuid, NULL::uuid;
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM public.fiscal_empresas_producao e WHERE e.cnpj = p_cnpj AND e.estado <> 'liberada') THEN
    RETURN QUERY SELECT 'cnpj_em_uso'::text, NULL::uuid, NULL::uuid;
    RETURN;
  END IF;
  IF public.fiscal_vagas_usadas() >= v_teto THEN
    RETURN QUERY SELECT 'sem_vaga'::text, NULL::uuid, NULL::uuid;
    RETURN;
  END IF;

  INSERT INTO public.fiscal_empresas_producao (config_id, user_id, cnpj)
  VALUES (p_config_id, p_user_id, p_cnpj)
  RETURNING id, reserva_token INTO v_id, v_tok;
  RETURN QUERY SELECT 'reservada'::text, v_id, v_tok;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_reservar_vaga(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_reservar_vaga(uuid, uuid, text) TO service_role;

-- ---------------------------------------------------------------------
-- 3) Começar, retomar ou renovar. p_cnpj = CNPJ lido de dentro do certificado.
--    O FOR UPDATE da chave geral faz os cliques entrarem um de cada vez; quem
--    entra recebe um código NOVO e 5 minutos, então uma resposta atrasada da
--    tentativa anterior não consegue mais gravar nada. resultado:
--      criar      vaga desta loja, empresa ainda não pedida à Spedy
--      continuar  empresa já criada e salva: faltam configuração e certificado
--      renovar    loja já ativa: só trocar o certificado (não gasta vaga)
--      em_andamento | incerta | nao_liberada | cnpj_diferente | cnpj_em_uso | sem_vaga
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiscal_producao_iniciar(p_user_id uuid, p_config_id uuid, p_cnpj text)
RETURNS TABLE (resultado text, empresa_id uuid, token uuid, company_id text)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_agora timestamptz;
  e       public.fiscal_empresas_producao%ROWTYPE;
  r       record;
  v_tok   uuid := gen_random_uuid();
  v_nome  text;
BEGIN
  PERFORM 1 FROM public.fiscal_liberacao_global g WHERE g.id FOR UPDATE;
  -- Relógio DEPOIS da trava (now() é o início da transação).
  v_agora := clock_timestamp();

  SELECT x.* INTO e FROM public.fiscal_empresas_producao x
   WHERE x.config_id = p_config_id AND x.user_id = p_user_id AND x.estado <> 'liberada' FOR UPDATE;
  IF NOT FOUND THEN
    SELECT v.* INTO r FROM public.fiscal_reservar_vaga(p_user_id, p_config_id, p_cnpj) v;
    IF r.resultado <> 'reservada' THEN
      RETURN QUERY SELECT r.resultado::text, NULL::uuid, NULL::uuid, NULL::text;
      RETURN;
    END IF;
    UPDATE public.fiscal_empresas_producao x SET tentativa_ate = v_agora + interval '5 minutes' WHERE x.id = r.empresa_id;
    RETURN QUERY SELECT 'criar'::text, r.empresa_id::uuid, r.token::uuid, NULL::text;
    RETURN;
  END IF;

  IF e.tentativa_ate > v_agora THEN
    RETURN QUERY SELECT 'em_andamento'::text, NULL::uuid, NULL::uuid, NULL::text;
    RETURN;
  END IF;
  -- A criação foi pedida e a tentativa acabou sem gravar a empresa: pode existir na Spedy.
  IF e.estado = 'reservada' AND e.spedy_company_id IS NULL AND e.criacao_iniciada_em IS NOT NULL THEN
    UPDATE public.fiscal_empresas_producao x SET estado = 'incerta', updated_at = v_agora WHERE x.id = e.id;
    e.estado := 'incerta';
  END IF;
  IF e.estado = 'incerta' THEN
    RETURN QUERY SELECT 'incerta'::text, NULL::uuid, NULL::uuid, NULL::text;
    RETURN;
  END IF;
  IF p_cnpj IS DISTINCT FROM e.cnpj THEN
    RETURN QUERY SELECT 'cnpj_diferente'::text, NULL::uuid, NULL::uuid, NULL::text;
    RETURN;
  END IF;

  IF e.estado = 'ativa' THEN
    v_nome := 'renovar';
  ELSE
    IF coalesce(public.fiscal_producao_situacao(p_user_id), '') NOT IN ('liberada_admin', 'liberada_automatica') THEN
      RETURN QUERY SELECT 'nao_liberada'::text, NULL::uuid, NULL::uuid, NULL::text;
      RETURN;
    END IF;
    IF public.fiscal_cnpj_da_matriz(p_user_id) IS DISTINCT FROM e.cnpj THEN
      RETURN QUERY SELECT 'cnpj_diferente'::text, NULL::uuid, NULL::uuid, NULL::text;
      RETURN;
    END IF;
    v_nome := CASE WHEN e.spedy_company_id IS NULL THEN 'criar' ELSE 'continuar' END;
  END IF;

  UPDATE public.fiscal_empresas_producao x
     SET reserva_token = v_tok, tentativa_ate = v_agora + interval '5 minutes', updated_at = v_agora
   WHERE x.id = e.id;
  RETURN QUERY SELECT v_nome, e.id, v_tok, e.spedy_company_id;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_producao_iniciar(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_producao_iniciar(uuid, uuid, text) TO service_role;

-- Uma vez só por reserva: sem este true, a função não pode chamar a Spedy.
CREATE OR REPLACE FUNCTION public.fiscal_producao_criacao_iniciada(p_id uuid, p_token uuid)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.fiscal_empresas_producao
     SET criacao_iniciada_em = clock_timestamp(), updated_at = clock_timestamp()
   WHERE id = p_id AND reserva_token = p_token AND estado = 'reservada'
     AND spedy_company_id IS NULL AND criacao_iniciada_em IS NULL;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_producao_criacao_iniciada(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_producao_criacao_iniciada(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.fiscal_producao_encerrar(p_id uuid, p_token uuid)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.fiscal_empresas_producao SET tentativa_ate = NULL
   WHERE id = p_id AND reserva_token = p_token;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_producao_encerrar(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_producao_encerrar(uuid, uuid) TO service_role;

-- ---------------------------------------------------------------------
-- 4) Ativar: a liberação e o CNPJ podem ter mudado durante a ativação.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiscal_ativar_empresa_producao(p_id uuid, p_token uuid)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_config uuid;
BEGIN
  UPDATE public.fiscal_empresas_producao
     SET estado = 'ativa', ativada_em = now(), updated_at = now()
   WHERE id = p_id AND reserva_token = p_token AND estado = 'reservada'
     AND spedy_company_id IS NOT NULL AND api_key_cifrada IS NOT NULL
     AND certificado_status = 'valido'
     AND certificado_validade >= (now() AT TIME ZONE 'America/Sao_Paulo')::date
     AND cnpj = public.fiscal_cnpj_da_matriz(user_id)
     AND public.fiscal_producao_situacao(user_id) IN ('liberada_admin', 'liberada_automatica')
  RETURNING config_id INTO v_config;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  UPDATE public.fiscal_config c SET ambiente = 'producao'
   WHERE c.id = v_config AND c.ambiente = 'homologacao'
     AND NOT EXISTS (SELECT 1 FROM public.fiscal_segredos s
                     WHERE s.config_id = c.id AND s.api_key_cifrada LIKE 'titular:%');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A configuração fiscal da loja não pode ir para produção' USING ERRCODE = '42501';
  END IF;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_ativar_empresa_producao(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_ativar_empresa_producao(uuid, uuid) TO service_role;

-- ---------------------------------------------------------------------
-- 5) Admin: liberar congela o CNPJ. Liberar de novo com outro CNPJ passa por
--    nao_decidida, para o histórico mostrar as duas mudanças.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiscal_admin_definir_producao_loja(p_user_id uuid, p_decisao text, p_observacao text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cnpj text;
BEGIN
  PERFORM public.fiscal_exigir_admin();
  IF p_user_id IS NULL OR p_decisao IS NULL OR p_decisao NOT IN ('nao_decidida', 'liberada', 'bloqueada') THEN
    RAISE EXCEPTION 'Informe a loja e nao_decidida, liberada ou bloqueada' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_user_id) THEN
    RAISE EXCEPTION 'Usuário não encontrado' USING ERRCODE = '23503';
  END IF;
  IF p_decisao = 'liberada' THEN
    v_cnpj := public.fiscal_cnpj_da_matriz(p_user_id);
    IF v_cnpj IS NULL THEN
      RAISE EXCEPTION 'A loja não tem um CNPJ válido no cadastro. Peça ao dono para corrigir antes de liberar.' USING ERRCODE = '22023';
    END IF;
    UPDATE public.fiscal_lojas_liberadas
       SET producao_decisao = 'nao_decidida', producao_cnpj = NULL, alterado_por = auth.uid(), alterado_em = now()
     WHERE user_id = p_user_id AND producao_decisao = 'liberada' AND producao_cnpj IS DISTINCT FROM v_cnpj;
  END IF;

  INSERT INTO public.fiscal_lojas_liberadas (user_id, liberada, observacao, producao_decisao, producao_cnpj, alterado_por, alterado_em)
  VALUES (p_user_id, false, nullif(btrim(p_observacao), ''), p_decisao, v_cnpj, auth.uid(), now())
  ON CONFLICT (user_id) DO UPDATE
    SET producao_decisao = EXCLUDED.producao_decisao,
        producao_cnpj = EXCLUDED.producao_cnpj,
        observacao = coalesce(EXCLUDED.observacao, public.fiscal_lojas_liberadas.observacao),
        alterado_por = EXCLUDED.alterado_por,
        alterado_em = EXCLUDED.alterado_em;
  RETURN p_decisao;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_definir_producao_loja(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_definir_producao_loja(uuid, text, text) TO authenticated;

-- Só DEPOIS do procedimento do cabeçalho (conferir no painel da Spedy). Nunca
-- devolve empresa já salva ou ativa, nem com uma ativação em andamento.
CREATE OR REPLACE FUNCTION public.fiscal_admin_devolver_vaga(p_vaga_id uuid, p_confirmacao text)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  e public.fiscal_empresas_producao%ROWTYPE;
BEGIN
  PERFORM public.fiscal_exigir_admin();
  IF btrim(coalesce(p_confirmacao, '')) <> 'DEVOLVER' THEN
    RAISE EXCEPTION 'Para devolver a vaga, digite DEVOLVER' USING ERRCODE = '22023';
  END IF;
  SELECT x.* INTO e FROM public.fiscal_empresas_producao x
   WHERE x.id = p_vaga_id AND x.estado IN ('reservada', 'incerta') AND x.spedy_company_id IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF e.tentativa_ate > clock_timestamp() THEN
    RAISE EXCEPTION 'Há uma ativação em andamento nesta loja. Espere alguns minutos.' USING ERRCODE = '55006';
  END IF;
  UPDATE public.fiscal_empresas_producao x
     SET estado = 'liberada', motivo_devolucao = 'admin', devolvida_em = now(), updated_at = now()
   WHERE x.id = e.id;
  INSERT INTO public.fiscal_liberacao_eventos (tipo, assunto, loja_id, ligada, detalhe, feito_por)
  VALUES ('loja', 'producao_vagas', e.user_id, false, 'vaga devolvida (estava ' || e.estado || ')', auth.uid());
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_devolver_vaga(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_devolver_vaga(uuid, text) TO authenticated;

-- A lista do painel, com os CNPJs para o admin conferir antes de liberar.
CREATE OR REPLACE FUNCTION public.fiscal_admin_producao_lojas_v2()
RETURNS TABLE (
  user_id uuid, nome_loja text, decisao text, situacao text, teste_autorizado boolean,
  cnpj_cadastro text, cnpj_congelado text,
  vaga_id uuid, vaga_estado text, empresa_criada boolean, em_andamento boolean,
  certificado_status text, certificado_validade date, desde timestamptz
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
           public.fiscal_cnpj_da_matriz(j.uid), coalesce(e.cnpj, l.producao_cnpj),
           e.id, e.estado, e.spedy_company_id IS NOT NULL, coalesce(e.tentativa_ate > now(), false),
           e.certificado_status, e.certificado_validade, coalesce(e.ativada_em, e.created_at)
    FROM lojas j
    LEFT JOIN public.fiscal_lojas_liberadas l ON l.user_id = j.uid
    LEFT JOIN public.fiscal_empresas_producao e ON e.user_id = j.uid AND e.estado <> 'liberada'
    ORDER BY (e.estado = 'incerta') DESC NULLS LAST, (e.id IS NOT NULL) DESC, 2 NULLS LAST, j.uid;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_producao_lojas_v2() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_producao_lojas_v2() TO authenticated;

COMMIT;
