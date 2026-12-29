-- =====================================================================
-- Fiscal 8: nota de PRODUTOS (NFC-e / NF-e) em PRODUÇÃO, controlada.
--
-- Aplicar NÃO libera nada: toda loja, inclusive a titular, nasce
-- 'nao_decidida' e a emissão real de produtos continua recusada. A NFS-e não
-- muda: esta liberação é outra coluna, com outra decisão.
--
--   fiscal_lojas_liberadas + produtos_producao_decisao (nao_decidida|liberada|bloqueada)
--   fiscal_segredos        + csc_producao_id, csc_producao_token_cifrado,
--                            csc_producao_enviado_em: CSC REAL, separado do de teste
--                          + numeracao_producao: série e próximo número que o dono
--                            informou, por modelo. Gravados no emissor UMA única vez;
--                            depois disso o número é só do emissor.
--
-- Funções novas:
--   só service_role: fiscal_produtos_producao_decisao(user)
--                    fiscal_empresa_real(user)
--                    fiscal_produtos_numeracao_iniciar(...) / _encerrar(...)
--   dono logado:     fiscal_minha_producao_produtos()   (nunca devolve o CSC)
--   só admin:        fiscal_admin_produtos_producao()
--                    fiscal_admin_definir_produtos_producao(uuid, text)
-- Trocada, com a mesma assinatura, a partir da ÚLTIMA definição (20270101120000):
--   fiscal_liberacao_registrar_evento  (+ histórico da nota de produtos)
--
-- Sem ajuste no índice uq_notas_fiscais_produtos_os_ativa (20270102120000): ele só
-- conta 'processando' e 'autorizada', então OS com nota cancelada pode emitir outra.
--
-- ROLLBACK
--   Parar a emissão na hora (basta isto; nada se perde):
--     UPDATE public.fiscal_lojas_liberadas SET produtos_producao_decisao = 'nao_decidida'
--      WHERE produtos_producao_decisao <> 'nao_decidida';
--   Desfazer a migration (só com o front e as funções já voltados):
--     1. rodar de novo o bloco 4 de 20270101120000 (fiscal_liberacao_registrar_evento);
--     2. remover com DROP FUNCTION as funções novas acima.
--     As colunas podem ficar: sem as funções ninguém as lê. NÃO apagar
--     numeracao_producao se alguma nota real já saiu: é a prova de que o número foi gravado.
--
-- Depois desta, NÃO reaplicar 20261230120000 nem 20270101120000.
-- Depende de 20261231120000, 20270101120000 e 20270102120000. Idempotente.
-- Aplicar À MÃO no SQL Editor. NUNCA `supabase db push`.
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

-- ---------------------------------------------------------------------
-- 1) Colunas
-- ---------------------------------------------------------------------
ALTER TABLE public.fiscal_lojas_liberadas
  ADD COLUMN IF NOT EXISTS produtos_producao_decisao text NOT NULL DEFAULT 'nao_decidida';
ALTER TABLE public.fiscal_segredos
  ADD COLUMN IF NOT EXISTS csc_producao_id text,
  ADD COLUMN IF NOT EXISTS csc_producao_token_cifrado text,
  ADD COLUMN IF NOT EXISTS csc_producao_enviado_em timestamptz,
  ADD COLUMN IF NOT EXISTS numeracao_producao jsonb NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fiscal_lojas_liberadas_produtos_producao_check') THEN
    ALTER TABLE public.fiscal_lojas_liberadas ADD CONSTRAINT fiscal_lojas_liberadas_produtos_producao_check
      CHECK (produtos_producao_decisao IN ('nao_decidida', 'liberada', 'bloqueada'));
  END IF;
END
$$;

COMMENT ON COLUMN public.fiscal_lojas_liberadas.produtos_producao_decisao IS
  'Decisão do admin sobre NFC-e/NF-e REAL. Separada da NFS-e (producao_decisao). Só ''liberada'' permite emitir, e as outras travas continuam valendo.';
COMMENT ON COLUMN public.fiscal_segredos.csc_producao_id IS
  'ID do CSC de PRODUÇÃO, como a loja digitou. O de teste é csc_id.';
COMMENT ON COLUMN public.fiscal_segredos.csc_producao_token_cifrado IS
  'CSC de PRODUÇÃO cifrado, com contexto próprio (não abre como o de teste). Nunca sai por RPC.';
COMMENT ON COLUMN public.fiscal_segredos.csc_producao_enviado_em IS
  'Quando o CSC de produção guardado foi gravado na empresa real do emissor. NULL = a NFC-e real não sai.';
COMMENT ON COLUMN public.fiscal_segredos.numeracao_producao IS
  'Por modelo (nfce, nfe): {empresa, serie, proximo, gravada_em, token, tentativa_ate}. Com gravada_em, a numeração nunca mais é regravada naquela empresa.';

-- ---------------------------------------------------------------------
-- 2) Leituras do servidor
-- ---------------------------------------------------------------------
-- Falha fechada: a função só aceita 'liberada'.
CREATE OR REPLACE FUNCTION public.fiscal_produtos_producao_decisao(p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce((SELECT l.produtos_producao_decisao FROM public.fiscal_lojas_liberadas l WHERE l.user_id = p_user_id), 'nao_decidida')
$$;

REVOKE ALL ON FUNCTION public.fiscal_produtos_producao_decisao(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_produtos_producao_decisao(uuid) TO service_role;

-- Empresa REAL no emissor: a ativada pela loja; na titular, a da própria configuração.
CREATE OR REPLACE FUNCTION public.fiscal_empresa_real(p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    (SELECT e.spedy_company_id FROM public.fiscal_empresas_producao e
      WHERE e.user_id = p_user_id AND e.estado = 'ativa' LIMIT 1),
    (SELECT c.spedy_company_id FROM public.fiscal_config c
       JOIN public.fiscal_segredos s ON s.config_id = c.id
      WHERE c.user_id = p_user_id AND c.empresa_id IS NULL AND c.ambiente = 'producao'
        AND s.api_key_cifrada LIKE 'titular:%' LIMIT 1)
  )
$$;

REVOKE ALL ON FUNCTION public.fiscal_empresa_real(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_empresa_real(uuid) TO service_role;

-- ---------------------------------------------------------------------
-- 3) Numeração: uma gravação por vez e, depois de confirmada, nunca mais.
--    Enquanto a tentativa está aberta a emissão real deste modelo fica parada, para
--    o emissor não avançar o número no meio da gravação. resultado:
--      ok | em_andamento | ja_gravada (p_operacao = numerar) | sem_numeracao (csc) | sem_config
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiscal_produtos_numeracao_iniciar(p_config_id uuid, p_empresa text, p_modelo text, p_operacao text)
RETURNS TABLE (resultado text, token uuid)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_agora timestamptz;
  v_todas jsonb;
  v       jsonb;
  v_tok   uuid := gen_random_uuid();
BEGIN
  IF p_modelo IS NULL OR p_modelo NOT IN ('nfce', 'nfe') OR p_operacao IS NULL OR p_operacao NOT IN ('numerar', 'csc')
     OR coalesce(btrim(p_empresa), '') = '' THEN
    RAISE EXCEPTION 'Parâmetros inválidos' USING ERRCODE = '22023';
  END IF;
  SELECT s.numeracao_producao INTO v_todas FROM public.fiscal_segredos s WHERE s.config_id = p_config_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'sem_config'::text, NULL::uuid;
    RETURN;
  END IF;
  -- Relógio DEPOIS da trava (now() é o início da transação).
  v_agora := clock_timestamp();
  v := coalesce(v_todas->p_modelo, '{}'::jsonb);
  IF (v->>'tentativa_ate')::timestamptz > v_agora THEN
    RETURN QUERY SELECT 'em_andamento'::text, NULL::uuid;
    RETURN;
  END IF;
  -- Numeração gravada em OUTRA empresa do emissor não vale para esta.
  IF v->>'empresa' IS DISTINCT FROM p_empresa THEN
    v := jsonb_build_object('empresa', p_empresa);
  END IF;
  IF p_operacao = 'numerar' AND v->>'gravada_em' IS NOT NULL THEN
    RETURN QUERY SELECT 'ja_gravada'::text, NULL::uuid;
    RETURN;
  END IF;
  IF p_operacao = 'csc' AND v->>'gravada_em' IS NULL THEN
    RETURN QUERY SELECT 'sem_numeracao'::text, NULL::uuid;
    RETURN;
  END IF;
  v := v || jsonb_build_object('token', v_tok, 'tentativa_ate', v_agora + interval '5 minutes');
  UPDATE public.fiscal_segredos s SET numeracao_producao = jsonb_set(v_todas, ARRAY[p_modelo], v) WHERE s.config_id = p_config_id;
  RETURN QUERY SELECT 'ok'::text, v_tok;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_produtos_numeracao_iniciar(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_produtos_numeracao_iniciar(uuid, text, text, text) TO service_role;

-- p_serie/p_proximo preenchidos = o emissor CONFIRMOU a numeração. Nulos = só fecha a tentativa.
CREATE OR REPLACE FUNCTION public.fiscal_produtos_numeracao_encerrar(p_config_id uuid, p_modelo text, p_token uuid, p_serie text DEFAULT NULL, p_proximo bigint DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_todas jsonb;
  v       jsonb;
BEGIN
  SELECT s.numeracao_producao INTO v_todas FROM public.fiscal_segredos s WHERE s.config_id = p_config_id FOR UPDATE;
  v := v_todas->p_modelo;
  IF v IS NULL OR p_token IS NULL OR v->>'token' IS DISTINCT FROM p_token::text THEN
    RETURN false;
  END IF;
  v := v - 'token' - 'tentativa_ate';
  IF p_serie IS NOT NULL AND p_proximo IS NOT NULL AND v->>'gravada_em' IS NULL THEN
    v := v || jsonb_build_object('serie', p_serie, 'proximo', p_proximo, 'gravada_em', clock_timestamp());
  END IF;
  UPDATE public.fiscal_segredos s SET numeracao_producao = jsonb_set(v_todas, ARRAY[p_modelo], v) WHERE s.config_id = p_config_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_produtos_numeracao_encerrar(uuid, text, uuid, text, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_produtos_numeracao_encerrar(uuid, text, uuid, text, bigint) TO service_role;

-- ---------------------------------------------------------------------
-- 4) Dono logado: só sobre a própria loja. Nunca o CSC, só se existe.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiscal_minha_producao_produtos()
RETURNS TABLE (decisao text, csc_salvo boolean, csc_enviado boolean, nfce_serie text, nfce_proximo bigint, nfe_serie text, nfe_proximo bigint)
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
    SELECT public.fiscal_produtos_producao_decisao(auth.uid()),
           coalesce(x.csc_producao_id IS NOT NULL AND x.csc_producao_token_cifrado IS NOT NULL, false),
           x.csc_producao_enviado_em IS NOT NULL,
           x.nfce->>'serie', (x.nfce->>'proximo')::bigint, x.nfe->>'serie', (x.nfe->>'proximo')::bigint
    FROM (SELECT 1) base
    LEFT JOIN LATERAL (
      SELECT s.csc_producao_id, s.csc_producao_token_cifrado, s.csc_producao_enviado_em,
             CASE WHEN s.numeracao_producao->'nfce'->>'empresa' = r.id AND s.numeracao_producao->'nfce'->>'gravada_em' IS NOT NULL
                  THEN s.numeracao_producao->'nfce' END AS nfce,
             CASE WHEN s.numeracao_producao->'nfe'->>'empresa' = r.id AND s.numeracao_producao->'nfe'->>'gravada_em' IS NOT NULL
                  THEN s.numeracao_producao->'nfe' END AS nfe
        FROM public.fiscal_config c
        JOIN public.fiscal_segredos s ON s.config_id = c.id
       CROSS JOIN (SELECT public.fiscal_empresa_real(auth.uid()) AS id) r
       WHERE c.user_id = auth.uid() AND c.empresa_id IS NULL
       LIMIT 1
    ) x ON true;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_minha_producao_produtos() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_minha_producao_produtos() TO authenticated;

-- ---------------------------------------------------------------------
-- 5) Admin: lista (com a titular, que não aparece na lista da NFS-e) e decisão
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiscal_admin_produtos_producao()
RETURNS TABLE (user_id uuid, nome_loja text, decisao text, titular boolean, empresa_ativa boolean,
               csc_enviado boolean, nfce_numerada boolean, nfe_numerada boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fiscal_exigir_admin();
  RETURN QUERY
    WITH titulares AS (
      SELECT c.user_id AS uid FROM public.fiscal_config c
        JOIN public.fiscal_segredos s ON s.config_id = c.id
       WHERE c.empresa_id IS NULL AND c.ambiente = 'producao' AND s.api_key_cifrada LIKE 'titular:%'
    ), lojas AS (
      SELECT l.user_id AS uid FROM public.fiscal_lojas_liberadas l
      UNION
      SELECT e.user_id FROM public.fiscal_empresas_producao e WHERE e.estado <> 'liberada'
      UNION
      SELECT t.uid FROM titulares t
    )
    SELECT j.uid, public.fiscal_nome_loja(j.uid), public.fiscal_produtos_producao_decisao(j.uid),
           EXISTS (SELECT 1 FROM titulares t WHERE t.uid = j.uid),
           r.id IS NOT NULL,
           coalesce(s.csc_producao_enviado_em IS NOT NULL, false),
           coalesce(s.numeracao_producao->'nfce'->>'empresa' = r.id AND s.numeracao_producao->'nfce'->>'gravada_em' IS NOT NULL, false),
           coalesce(s.numeracao_producao->'nfe'->>'empresa' = r.id AND s.numeracao_producao->'nfe'->>'gravada_em' IS NOT NULL, false)
    FROM lojas j
    CROSS JOIN LATERAL (SELECT public.fiscal_empresa_real(j.uid) AS id) r
    LEFT JOIN public.fiscal_config c ON c.user_id = j.uid AND c.empresa_id IS NULL
    LEFT JOIN public.fiscal_segredos s ON s.config_id = c.id
    ORDER BY 2 NULLS LAST, j.uid;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_produtos_producao() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_produtos_producao() TO authenticated;

-- Loja fora da tabela entra com liberada = false: decidir os produtos não libera o fiscal
-- nem a produção da NFS-e.
CREATE OR REPLACE FUNCTION public.fiscal_admin_definir_produtos_producao(p_user_id uuid, p_decisao text)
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

  INSERT INTO public.fiscal_lojas_liberadas (user_id, liberada, produtos_producao_decisao, alterado_por, alterado_em)
  VALUES (p_user_id, false, p_decisao, auth.uid(), now())
  ON CONFLICT (user_id) DO UPDATE
    SET produtos_producao_decisao = EXCLUDED.produtos_producao_decisao,
        alterado_por = EXCLUDED.alterado_por,
        alterado_em = EXCLUDED.alterado_em;
  RETURN p_decisao;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_definir_produtos_producao(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_definir_produtos_producao(uuid, text) TO authenticated;

-- ---------------------------------------------------------------------
-- 6) Histórico: a função do gatilho, como em 20270101120000, mais a nota de produtos
--    (tipo loja, assunto producao_loja, detalhe 'produtos: <decisão>').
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
           AND NEW.producao_decisao IS NOT DISTINCT FROM OLD.producao_decisao
           AND NEW.produtos_producao_decisao IS NOT DISTINCT FROM OLD.produtos_producao_decisao)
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

COMMIT;
