-- =====================================================================
-- Fiscal simples (2/3): fila de pedidos de NOTA REAL.
--
-- O dono testa sozinho e PEDE a nota real; quem decide é o admin. Nenhuma loja
-- liberada, ativa ou bloqueada muda com esta migration.
--
--   fiscal_pedidos_producao   um pedido pendente por loja; o resto é histórico
--
-- Pedir (fiscal_producao_pedir) só pela Edge fiscal-producao-pedir, que confere
-- termos, certificado, dados da nota e CSC. Aqui o banco confere de novo o que é
-- dele: acesso, bloqueio, CNPJ, nota de teste e "já tem pedido".
-- Decidir (fiscal_admin_decidir_pedido) usa as MESMAS funções do painel de hoje
-- (fiscal_admin_definir_producao_loja e _produtos_producao), na mesma transação.
--
-- Produção AUTOMÁTICA acaba: a situação deixa de olhar a chave e ligar é recusado.
-- Se ela estiver ligada, esta migration ABORTA: desligue antes no painel.
--
-- Trocadas, com a mesma assinatura, a partir da ÚLTIMA definição de cada uma:
--   fiscal_tem_nota_teste_autorizada          de 20261230120000 (aceita NFC-e e NF-e)
--   fiscal_producao_situacao                  de 20261230120000 (sem automática)
--   fiscal_admin_definir_producao_automatica  de 20261230130000 (só desliga)
--   _zerar_catalogo                           remendo: + 1 linha MANTER (1076)
--
-- Depois desta, NÃO reaplicar 20261230120000 nem 20261230130000.
-- Depende de 20270110120000. Idempotente.
-- Aplicar À MÃO no SQL Editor. NUNCA `supabase db push`.
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.fiscal_liberacao_global g WHERE g.id AND g.producao_automatica) THEN
    RAISE EXCEPTION 'A produção automática está LIGADA. Desligue em Admin > Fiscal, confira as lojas e aplique de novo.';
  END IF;
END
$$;

-- ---------------------------------------------------------------------
-- 1) Tabela
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fiscal_pedidos_producao (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cnpj               text NOT NULL,
  tipos              text[] NOT NULL,
  status             text NOT NULL DEFAULT 'pendente',
  solicitado_em      timestamptz NOT NULL DEFAULT now(),
  decidido_por       uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  decidido_em        timestamptz,
  motivo             text,
  aprovado_servico   boolean NOT NULL DEFAULT false,
  aprovado_produtos  boolean NOT NULL DEFAULT false,
  CONSTRAINT fiscal_pedidos_producao_status_check CHECK (status IN ('pendente', 'aprovado', 'recusado', 'cancelado')),
  CONSTRAINT fiscal_pedidos_producao_tipos_check CHECK (cardinality(tipos) > 0 AND tipos <@ ARRAY['nfse', 'nfce', 'nfe']),
  CONSTRAINT fiscal_pedidos_producao_motivo_check CHECK (char_length(motivo) <= 500)
);

COMMENT ON TABLE public.fiscal_pedidos_producao IS
  'Pedidos de nota fiscal real. Escrita só por fiscal_producao_pedir (servidor) e fiscal_admin_decidir_pedido (admin).';

CREATE UNIQUE INDEX IF NOT EXISTS fiscal_pedidos_producao_um_pendente
  ON public.fiscal_pedidos_producao (user_id) WHERE status = 'pendente';
CREATE INDEX IF NOT EXISTS fiscal_pedidos_producao_loja
  ON public.fiscal_pedidos_producao (user_id, solicitado_em DESC);

ALTER TABLE public.fiscal_pedidos_producao ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fiscal_pedidos_producao FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.fiscal_pedidos_producao TO authenticated;
GRANT ALL ON public.fiscal_pedidos_producao TO service_role;
DROP POLICY IF EXISTS "dono ve os proprios pedidos" ON public.fiscal_pedidos_producao;
CREATE POLICY "dono ve os proprios pedidos"
  ON public.fiscal_pedidos_producao FOR SELECT TO authenticated
  USING (user_id = auth.uid());
DROP POLICY IF EXISTS "admin ve pedidos de producao" ON public.fiscal_pedidos_producao;
CREATE POLICY "admin ve pedidos de producao"
  ON public.fiscal_pedidos_producao FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- ---------------------------------------------------------------------
-- 2) Nota de teste: agora vale qualquer tipo. E o fim da automática.
-- ---------------------------------------------------------------------
-- Quais tipos já tiveram nota de teste autorizada (cancelada depois também vale).
CREATE OR REPLACE FUNCTION public.fiscal_testes_autorizados(p_user_id uuid)
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(array_agg(DISTINCT n.tipo ORDER BY n.tipo), '{}')
  FROM public.notas_fiscais n
  WHERE n.user_id = p_user_id
    AND n.tipo IN ('nfse', 'nfce', 'nfe')
    AND n.ambiente = 'homologacao'
    AND n.ambiente_emissor = 'development'
    AND n.emitida_em IS NOT NULL
    AND n.status IN ('autorizada', 'cancelada')
$$;

REVOKE ALL ON FUNCTION public.fiscal_testes_autorizados(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_testes_autorizados(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.fiscal_tem_nota_teste_autorizada(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN cardinality(public.fiscal_testes_autorizados(p_user_id)) > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_tem_nota_teste_autorizada(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_tem_nota_teste_autorizada(uuid) TO service_role;

-- Só o admin libera. 'aguardando_teste' e 'liberada_automatica' não saem mais daqui.
CREATE OR REPLACE FUNCTION public.fiscal_producao_situacao(p_user_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_decisao text;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN 'nao_liberada';
  END IF;
  SELECT l.producao_decisao INTO v_decisao FROM public.fiscal_lojas_liberadas l WHERE l.user_id = p_user_id;
  RETURN CASE v_decisao WHEN 'bloqueada' THEN 'bloqueada' WHEN 'liberada' THEN 'liberada_admin' ELSE 'nao_liberada' END;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_producao_situacao(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_producao_situacao(uuid) TO service_role;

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
  IF p_ligada THEN
    RAISE EXCEPTION 'A produção automática foi desativada. Aprove cada loja na fila de pedidos.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.fiscal_liberacao_global SET producao_automatica = false WHERE id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chave geral do fiscal não encontrada' USING ERRCODE = 'P0002';
  END IF;
  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_definir_producao_automatica(boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_definir_producao_automatica(boolean, text) TO authenticated;

-- ---------------------------------------------------------------------
-- 3) Pedir (só o servidor)
-- ---------------------------------------------------------------------
-- resultado: criado | ja_pendente | sem_acesso | bloqueada | ja_liberada | sem_cnpj | falta_teste
CREATE OR REPLACE FUNCTION public.fiscal_producao_pedir(p_user_id uuid, p_tipos text[])
RETURNS TABLE (resultado text, pedido_id uuid)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tipos  text[];
  v_cnpj   text;
  v_sit    text;
  v_id     uuid;
  v_antigo text;
BEGIN
  SELECT array_agg(DISTINCT t ORDER BY t) INTO v_tipos FROM unnest(p_tipos) t;
  IF p_user_id IS NULL OR v_tipos IS NULL OR NOT v_tipos <@ ARRAY['nfse', 'nfce', 'nfe'] THEN
    RAISE EXCEPTION 'Informe a loja e os tipos nfse, nfce ou nfe' USING ERRCODE = '22023';
  END IF;
  -- Dois cliques ao mesmo tempo: um espera o outro.
  PERFORM pg_advisory_xact_lock(hashtextextended('fiscal_pedido:' || p_user_id::text, 0));

  IF public.fiscal_acesso_dono(p_user_id) IS DISTINCT FROM 'liberado' THEN
    RETURN QUERY SELECT 'sem_acesso'::text, NULL::uuid; RETURN;
  END IF;
  v_sit := public.fiscal_producao_situacao(p_user_id);
  IF v_sit = 'bloqueada' THEN
    RETURN QUERY SELECT 'bloqueada'::text, NULL::uuid; RETURN;
  END IF;
  IF v_sit = 'liberada_admin'
     AND (v_tipos = ARRAY['nfse'] OR public.fiscal_produtos_producao_decisao(p_user_id) = 'liberada') THEN
    RETURN QUERY SELECT 'ja_liberada'::text, NULL::uuid; RETURN;
  END IF;
  v_cnpj := public.fiscal_cnpj_da_matriz(p_user_id);
  IF v_cnpj IS NULL THEN
    RETURN QUERY SELECT 'sem_cnpj'::text, NULL::uuid; RETURN;
  END IF;
  IF NOT public.fiscal_tem_nota_teste_autorizada(p_user_id) THEN
    RETURN QUERY SELECT 'falta_teste'::text, NULL::uuid; RETURN;
  END IF;

  SELECT p.id, p.cnpj INTO v_id, v_antigo FROM public.fiscal_pedidos_producao p
   WHERE p.user_id = p_user_id AND p.status = 'pendente' FOR UPDATE;
  IF FOUND THEN
    IF v_antigo = v_cnpj THEN
      RETURN QUERY SELECT 'ja_pendente'::text, v_id; RETURN;
    END IF;
    -- O CNPJ mudou depois do pedido: o antigo não vale mais.
    UPDATE public.fiscal_pedidos_producao SET status = 'cancelado', decidido_em = now(), motivo = 'O CNPJ da loja mudou.'
     WHERE id = v_id;
  END IF;

  INSERT INTO public.fiscal_pedidos_producao (user_id, cnpj, tipos) VALUES (p_user_id, v_cnpj, v_tipos)
  RETURNING id INTO v_id;
  RETURN QUERY SELECT 'criado'::text, v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_producao_pedir(uuid, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_producao_pedir(uuid, text[]) TO service_role;

-- ---------------------------------------------------------------------
-- 4) Decidir (só admin)
-- ---------------------------------------------------------------------
-- Os dois falsos = recusado: nada muda na liberação da loja.
CREATE OR REPLACE FUNCTION public.fiscal_admin_decidir_pedido(p_pedido_id uuid, p_servico boolean, p_produtos boolean, p_motivo text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  p          public.fiscal_pedidos_producao%ROWTYPE;
  v_aprovou  boolean := coalesce(p_servico, false) OR coalesce(p_produtos, false);
  v_motivo   text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_status   text;
BEGIN
  PERFORM public.fiscal_exigir_admin();
  IF p_servico IS NULL OR p_produtos IS NULL THEN
    RAISE EXCEPTION 'Informe o que foi aprovado' USING ERRCODE = '22004';
  END IF;
  SELECT x.* INTO p FROM public.fiscal_pedidos_producao x WHERE x.id = p_pedido_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido não encontrado' USING ERRCODE = 'P0002';
  END IF;
  IF p.status <> 'pendente' THEN
    RAISE EXCEPTION 'Este pedido já foi decidido. Atualize a página.' USING ERRCODE = '22023';
  END IF;

  IF v_aprovou THEN
    IF public.fiscal_acesso_dono(p.user_id) IS DISTINCT FROM 'liberado' THEN
      RAISE EXCEPTION 'A loja não tem mais acesso ao fiscal (plano ou bloqueio). Recuse o pedido ou libere a loja antes.' USING ERRCODE = '22023';
    END IF;
    IF public.fiscal_cnpj_da_matriz(p.user_id) IS DISTINCT FROM p.cnpj THEN
      RAISE EXCEPTION 'O CNPJ da loja mudou depois do pedido. Recuse e peça um novo pedido.' USING ERRCODE = '22023';
    END IF;
    IF p_produtos AND NOT p_servico AND public.fiscal_producao_situacao(p.user_id) <> 'liberada_admin' THEN
      RAISE EXCEPTION 'A ativação da loja começa pela nota de serviço. Aprove também o serviço.' USING ERRCODE = '22023';
    END IF;
    IF p_servico THEN
      PERFORM public.fiscal_admin_definir_producao_loja(p.user_id, 'liberada');
    END IF;
    IF p_produtos THEN
      PERFORM public.fiscal_admin_definir_produtos_producao(p.user_id, 'liberada');
    END IF;
  ELSE
    INSERT INTO public.fiscal_liberacao_eventos (tipo, assunto, loja_id, ligada, detalhe, observacao, feito_por)
    VALUES ('loja', 'producao_loja', p.user_id, false, 'pedido recusado', v_motivo, auth.uid());
  END IF;

  v_status := CASE WHEN v_aprovou THEN 'aprovado' ELSE 'recusado' END;
  UPDATE public.fiscal_pedidos_producao
     SET status = v_status, aprovado_servico = p_servico, aprovado_produtos = p_produtos,
         motivo = v_motivo, decidido_por = auth.uid(), decidido_em = now()
   WHERE id = p.id;

  -- Aviso dentro do app. Falhar aqui nunca desfaz a decisão.
  BEGIN
    INSERT INTO public.notifications (user_id, title, body, url, type)
    VALUES (p.user_id,
            CASE WHEN v_aprovou THEN 'Nota fiscal real liberada' ELSE 'Pedido de nota real não aprovado' END,
            CASE WHEN v_aprovou THEN 'Falta só ativar. Abra Configurações, aba Fiscal.'
                 ELSE coalesce('Motivo: ' || v_motivo, 'Abra Configurações, aba Fiscal, e fale com o suporte se tiver dúvida.') END,
            '/configuracoes?aba=fiscal&secao=ativacao', 'FISCAL');
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'aviso do pedido fiscal não gravado: %', SQLERRM;
  END;
  RETURN v_status;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_decidir_pedido(uuid, boolean, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_decidir_pedido(uuid, boolean, boolean, text) TO authenticated;

-- Pendentes (mais antigo primeiro) e as últimas 30 decisões.
CREATE OR REPLACE FUNCTION public.fiscal_admin_pedidos()
RETURNS TABLE (id uuid, user_id uuid, nome_loja text, cnpj text, cnpj_mudou boolean, tipos text[], status text,
               solicitado_em timestamptz, decidido_em timestamptz, motivo text, aprovado_servico boolean, aprovado_produtos boolean,
               com_acesso boolean, plano text, testes text[], certificado_validade date, servico_liberado boolean, produtos_liberados boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fiscal_exigir_admin();
  RETURN QUERY
    WITH escolhidos AS (
      (SELECT x.* FROM public.fiscal_pedidos_producao x WHERE x.status = 'pendente')
      UNION ALL
      (SELECT x.* FROM public.fiscal_pedidos_producao x WHERE x.status <> 'pendente' ORDER BY x.decidido_em DESC NULLS LAST LIMIT 30)
    )
    SELECT e.id, e.user_id, public.fiscal_nome_loja(e.user_id), e.cnpj,
           e.status = 'pendente' AND public.fiscal_cnpj_da_matriz(e.user_id) IS DISTINCT FROM e.cnpj,
           e.tipos, e.status, e.solicitado_em, e.decidido_em, e.motivo, e.aprovado_servico, e.aprovado_produtos,
           public.fiscal_acesso_dono(e.user_id) = 'liberado',
           (SELECT pl.plano FROM public.fiscal_plano_da_loja(e.user_id) pl),
           public.fiscal_testes_autorizados(e.user_id),
           (SELECT c.certificado_validade FROM public.fiscal_config c WHERE c.user_id = e.user_id AND c.empresa_id IS NULL LIMIT 1),
           public.fiscal_producao_situacao(e.user_id) = 'liberada_admin',
           public.fiscal_produtos_producao_decisao(e.user_id) = 'liberada'
    FROM escolhidos e
    ORDER BY (e.status = 'pendente') DESC, CASE WHEN e.status = 'pendente' THEN e.solicitado_em END, e.decidido_em DESC NULLS LAST;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_admin_pedidos() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_admin_pedidos() TO authenticated;

-- ---------------------------------------------------------------------
-- 5) Tudo o que a tela do DONO precisa, em uma chamada leve. Só da própria conta.
--    por_plano = chave ligada (sem ela, a tela é a de antes).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiscal_meu_painel()
RETURNS TABLE (acesso text, por_plano boolean, bloqueado boolean, plano text, plano_motivo text,
               conectada boolean, ambiente text, certificado_status text, certificado_validade date,
               termos_versao text, termos_hash text, csc boolean, testes text[],
               producao_situacao text, empresa_real text, tem_nota_real boolean,
               pedido_status text, pedido_tipos text[], pedido_em timestamptz, pedido_decidido_em timestamptz, pedido_motivo text,
               pedido_servico boolean, pedido_produtos boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT public.fiscal_acesso_dono(v_uid),
           coalesce((SELECT g.acesso_por_plano FROM public.fiscal_liberacao_global g WHERE g.id), false),
           EXISTS (SELECT 1 FROM public.fiscal_lojas_liberadas l WHERE l.user_id = v_uid AND l.acesso_bloqueado),
           pl.plano, pl.motivo,
           c.spedy_company_id IS NOT NULL, c.ambiente, c.certificado_status, c.certificado_validade,
           t.versao, t.hash_sha256, public.fiscal_csc_configurado(), public.fiscal_testes_autorizados(v_uid),
           public.fiscal_producao_situacao(v_uid),
           (SELECT e.estado FROM public.fiscal_empresas_producao e WHERE e.user_id = v_uid AND e.estado <> 'liberada' LIMIT 1),
           EXISTS (SELECT 1 FROM public.notas_fiscais n WHERE n.user_id = v_uid AND n.ambiente = 'producao'
                     AND n.status IN ('autorizada', 'cancelada', 'processando')),
           p.status, p.tipos, p.solicitado_em, p.decidido_em, p.motivo, p.aprovado_servico, p.aprovado_produtos
    FROM (SELECT 1) base
    LEFT JOIN LATERAL public.fiscal_plano_da_loja(v_uid) pl ON true
    LEFT JOIN LATERAL (SELECT x.spedy_company_id, x.ambiente, x.certificado_status, x.certificado_validade
                         FROM public.fiscal_config x WHERE x.user_id = v_uid AND x.empresa_id IS NULL LIMIT 1) c ON true
    LEFT JOIN LATERAL (SELECT a.versao, a.hash_sha256 FROM public.fiscal_aceites a
                        WHERE a.user_id = v_uid ORDER BY a.aceito_em DESC LIMIT 1) t ON true
    LEFT JOIN LATERAL (SELECT x.* FROM public.fiscal_pedidos_producao x
                        WHERE x.user_id = v_uid ORDER BY x.solicitado_em DESC LIMIT 1) p ON true;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_meu_painel() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_meu_painel() TO authenticated;

-- ---------------------------------------------------------------------
-- 6) "Começar do zero": o pedido e a decisão ficam, como a empresa real (1073)
-- ---------------------------------------------------------------------
DO $remendo$
DECLARE
  v_def     text;
  v_antes   int;
  v_depois  int;
  v_ancoras int;
  c_ancora  constant text := '(\(1073,\s*''MANTER'',\s*NULL,\s*''public\.fiscal_empresas_producao'',\s*''user_id = \$1''\),)';
  c_inserir constant text := E'\\1\n    (1076, ''MANTER'', NULL, ''public.fiscal_pedidos_producao'',       ''user_id = $1''),';
BEGIN
  IF to_regprocedure('public._zerar_catalogo()') IS NULL THEN
    RAISE NOTICE '_zerar_catalogo() não existe neste banco; remendo ignorado';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM public._zerar_catalogo() c WHERE c.tabela = 'public.fiscal_pedidos_producao') THEN
    RAISE NOTICE '_zerar_catalogo já tem fiscal_pedidos_producao; remendo ignorado';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM public._zerar_catalogo() c WHERE c.ordem = 1076) THEN
    RAISE EXCEPTION '_zerar_catalogo já usa a ordem 1076: conferir antes de aplicar';
  END IF;

  SELECT count(*) INTO v_antes FROM public._zerar_catalogo();
  v_def := pg_get_functiondef('public._zerar_catalogo()'::regprocedure);
  SELECT count(*) INTO v_ancoras FROM regexp_matches(v_def, c_ancora, 'g');
  IF v_ancoras <> 1 THEN
    RAISE EXCEPTION '_zerar_catalogo: linha 1073 (fiscal_empresas_producao) encontrada % vezes (esperado 1)', v_ancoras;
  END IF;

  EXECUTE regexp_replace(v_def, c_ancora, c_inserir);

  SELECT count(*) INTO v_depois FROM public._zerar_catalogo();
  IF v_depois <> v_antes + 1 OR (SELECT count(DISTINCT ordem) FROM public._zerar_catalogo()) <> v_depois THEN
    RAISE EXCEPTION '_zerar_catalogo: % linhas depois (esperado %) ou ordem repetida', v_depois, v_antes + 1;
  END IF;

  EXECUTE 'REVOKE ALL ON FUNCTION public._zerar_catalogo() FROM PUBLIC, anon, authenticated';
END
$remendo$;

COMMIT;
