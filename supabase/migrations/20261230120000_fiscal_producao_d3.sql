-- =====================================================================
-- Fiscal — Parte D, fase D3 (Entrega A): NFS-e em PRODUÇÃO por loja. BASE.
--
-- Nada aqui liga nada: a produção automática nasce DESLIGADA, nenhuma loja
-- nasce liberada e nenhuma empresa é criada. A loja titular (admin) não usa
-- nenhuma destas tabelas: a emissão dela continua como está.
--
--   fiscal_liberacao_global   + producao_automatica (false), teto_vagas_producao
--                               (30) e vagas_externas_producao (1 = a titular,
--                               que ocupa vaga na Spedy e não tem linha aqui)
--   fiscal_lojas_liberadas    + producao_decisao (nao_decidida|liberada|bloqueada)
--   fiscal_liberacao_eventos  + assunto e detalhe (histórico da produção)
--   fiscal_empresas_producao  empresa REAL de cada loja + a vaga que ela ocupa
--   fiscal_certificado_tentativas  anti força bruta da senha do certificado
--   _zerar_catalogo()         + 2 linhas MANTER ("Começar do zero")
--
-- fiscal_config e fiscal_segredos continuam sendo a empresa de TESTE (ou a
-- titular). Nenhuma linha existente é alterada.
--
-- Funções (todas SÓ service_role):
--   fiscal_producao_situacao(user)       a loja pode emitir nota real?
--   fiscal_reservar_vaga(...)            reserva atômica (trava a linha global)
--   fiscal_gravar_empresa_producao(...)  id + chave cifrada na reserva
--   fiscal_marcar_vaga_incerta(...)      resultado incerto: segura a vaga
--   fiscal_devolver_vaga(...)            emissor recusou com certeza
--   fiscal_ativar_empresa_producao(...)  fim da ativação (loja vai a produção)
--   fiscal_certificado_tentar/_concluir  5 senhas erradas por hora, 10 por dia
--
-- Depende de D1, D4, D6 e D7 (20261228120000, 20261229120000/130000/140000).
-- Idempotente. Aplicar À MÃO no SQL Editor. NUNCA `supabase db push`.
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

-- ---------------------------------------------------------------------
-- 1) Chaves e decisões
-- ---------------------------------------------------------------------
ALTER TABLE public.fiscal_liberacao_global
  ADD COLUMN IF NOT EXISTS producao_automatica boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS teto_vagas_producao integer NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS vagas_externas_producao integer NOT NULL DEFAULT 1;
ALTER TABLE public.fiscal_lojas_liberadas
  ADD COLUMN IF NOT EXISTS producao_decisao text NOT NULL DEFAULT 'nao_decidida';
ALTER TABLE public.fiscal_liberacao_eventos
  ADD COLUMN IF NOT EXISTS assunto text NOT NULL DEFAULT 'homologacao',
  ADD COLUMN IF NOT EXISTS detalhe text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fiscal_liberacao_global_vagas_check') THEN
    ALTER TABLE public.fiscal_liberacao_global ADD CONSTRAINT fiscal_liberacao_global_vagas_check
      CHECK (teto_vagas_producao BETWEEN 0 AND 100000 AND vagas_externas_producao BETWEEN 0 AND 100000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fiscal_lojas_liberadas_producao_check') THEN
    ALTER TABLE public.fiscal_lojas_liberadas ADD CONSTRAINT fiscal_lojas_liberadas_producao_check
      CHECK (producao_decisao IN ('nao_decidida', 'liberada', 'bloqueada'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fiscal_liberacao_eventos_assunto_check') THEN
    ALTER TABLE public.fiscal_liberacao_eventos ADD CONSTRAINT fiscal_liberacao_eventos_assunto_check
      CHECK (assunto IN ('homologacao', 'producao_loja', 'producao_automatica', 'producao_vagas'));
  END IF;
END
$$;

COMMENT ON COLUMN public.fiscal_liberacao_global.producao_automatica IS
  'Liberação de produção automática. Desligada por padrão. Ligada: loja não decidida com 1 nota de teste autorizada pode emitir nota real.';
COMMENT ON COLUMN public.fiscal_liberacao_global.teto_vagas_producao IS
  'Empresas de produção que o plano da Spedy permite (inclui as externas).';
COMMENT ON COLUMN public.fiscal_liberacao_global.vagas_externas_producao IS
  'Vagas ocupadas na Spedy fora de fiscal_empresas_producao. 1 = a empresa titular.';
COMMENT ON COLUMN public.fiscal_lojas_liberadas.producao_decisao IS
  'Decisão do admin sobre nota REAL. bloqueada sempre vence, mesmo com a produção automática ligada.';

-- ---------------------------------------------------------------------
-- 2) Histórico: a função do gatilho (D7) passa a registrar a produção.
--    Os eventos de antes (chave geral, loja, limites) continuam iguais.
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
    IF TG_OP = 'UPDATE' AND NEW.limite_padrao_notas_mes IS DISTINCT FROM OLD.limite_padrao_notas_mes THEN
      INSERT INTO public.fiscal_liberacao_eventos (tipo, loja_id, ligada, limite, feito_por)
      VALUES ('limite_padrao', NULL, NEW.ligada, NEW.limite_padrao_notas_mes, v_quem);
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
    -- Como no D7: toda gravação na loja vira evento 'loja', menos a que só mexe no limite ou na produção.
    IF TG_OP = 'INSERT'
       OR (NEW.limite_notas_mes IS NOT DISTINCT FROM OLD.limite_notas_mes
           AND NEW.producao_decisao IS NOT DISTINCT FROM OLD.producao_decisao)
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
-- 3) Empresa de produção da loja + a vaga que ela ocupa
-- ---------------------------------------------------------------------
-- Sem chave estrangeira DE PROPÓSITO: se a conta for excluída, a empresa
-- continua ocupando vaga na Spedy, e a linha é a única prova disso.
CREATE TABLE IF NOT EXISTS public.fiscal_empresas_producao (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  config_id             uuid NOT NULL,
  user_id               uuid NOT NULL,
  cnpj                  text NOT NULL,
  estado                text NOT NULL DEFAULT 'reservada',
  reserva_token         uuid NOT NULL DEFAULT gen_random_uuid(),
  spedy_company_id      text,
  api_key_cifrada       text,
  certificado_validade  date,
  certificado_status    text,
  motivo_devolucao      text,
  ativada_em            timestamptz,
  devolvida_em          timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fiscal_empresas_producao_estado_check CHECK (estado IN ('reservada', 'incerta', 'ativa', 'liberada')),
  CONSTRAINT fiscal_empresas_producao_cnpj_check CHECK (cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$'),
  -- Chave de teste (v1) ou marcador da titular nunca entram aqui.
  CONSTRAINT fiscal_empresas_producao_chave_check CHECK (api_key_cifrada IS NULL OR api_key_cifrada LIKE 'v2:producao:%'),
  CONSTRAINT fiscal_empresas_producao_ativa_check
    CHECK (estado <> 'ativa' OR (spedy_company_id IS NOT NULL AND api_key_cifrada IS NOT NULL))
);

COMMENT ON TABLE public.fiscal_empresas_producao IS
  'Empresa REAL da loja no emissor e a vaga que ocupa. estado liberada = vaga devolvida; os outros ocupam vaga. Só service_role; a chave nunca sai por RPC.';
COMMENT ON COLUMN public.fiscal_empresas_producao.cnpj IS
  'CNPJ congelado na reserva. Se o cadastro da loja mudar, a emissão real é recusada.';
COMMENT ON COLUMN public.fiscal_empresas_producao.reserva_token IS
  'Código da reserva: uma resposta atrasada do emissor só altera a reserva que a originou.';

CREATE UNIQUE INDEX IF NOT EXISTS uq_fiscal_empresas_producao_config
  ON public.fiscal_empresas_producao (config_id) WHERE estado <> 'liberada';
CREATE UNIQUE INDEX IF NOT EXISTS uq_fiscal_empresas_producao_cnpj
  ON public.fiscal_empresas_producao (cnpj) WHERE estado <> 'liberada';
CREATE UNIQUE INDEX IF NOT EXISTS uq_fiscal_empresas_producao_company
  ON public.fiscal_empresas_producao (spedy_company_id) WHERE estado <> 'liberada' AND spedy_company_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_fiscal_empresas_producao_user
  ON public.fiscal_empresas_producao (user_id);

ALTER TABLE public.fiscal_empresas_producao ENABLE ROW LEVEL SECURITY;
-- Sem política nenhuma. As Edge Functions leem e atualizam SÓ o certificado;
-- o resto (vaga, chave, estado) muda apenas pelas funções abaixo.
REVOKE ALL ON public.fiscal_empresas_producao FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.fiscal_empresas_producao TO service_role;
GRANT UPDATE (certificado_validade, certificado_status) ON public.fiscal_empresas_producao TO service_role;

-- ---------------------------------------------------------------------
-- 4) A loja pode emitir nota REAL? (só a liberação; as outras travas ficam
--    na Edge Function). Falha fechada: a função só aceita os dois 'liberada_*'.
-- ---------------------------------------------------------------------
-- Nota de teste autorizada = homologação REAL do emissor (development, nunca
-- simulação), com emitida_em. Só a service role grava notas_fiscais.
CREATE OR REPLACE FUNCTION public.fiscal_tem_nota_teste_autorizada(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.notas_fiscais n
    WHERE n.user_id = p_user_id
      AND n.tipo = 'nfse'
      AND n.ambiente = 'homologacao'
      AND n.ambiente_emissor = 'development'
      AND n.emitida_em IS NOT NULL
      AND n.status IN ('autorizada', 'cancelada')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_tem_nota_teste_autorizada(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_tem_nota_teste_autorizada(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.fiscal_producao_situacao(p_user_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_decisao text;
  v_auto    boolean;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN 'nao_liberada';
  END IF;
  SELECT l.producao_decisao INTO v_decisao FROM public.fiscal_lojas_liberadas l WHERE l.user_id = p_user_id;
  IF v_decisao = 'bloqueada' THEN
    RETURN 'bloqueada';
  ELSIF v_decisao = 'liberada' THEN
    RETURN 'liberada_admin';
  END IF;
  SELECT g.producao_automatica INTO v_auto FROM public.fiscal_liberacao_global g WHERE g.id;
  IF v_auto IS NOT TRUE THEN
    RETURN 'nao_liberada';
  END IF;
  RETURN CASE WHEN public.fiscal_tem_nota_teste_autorizada(p_user_id) THEN 'liberada_automatica' ELSE 'aguardando_teste' END;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_producao_situacao(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_producao_situacao(uuid) TO service_role;

-- ---------------------------------------------------------------------
-- 5) Vagas
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiscal_vagas_usadas()
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN (SELECT count(*)::int FROM public.fiscal_empresas_producao e WHERE e.estado <> 'liberada')
       + (SELECT g.vagas_externas_producao FROM public.fiscal_liberacao_global g WHERE g.id);
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_vagas_usadas() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_vagas_usadas() TO service_role;

-- Reserva ANTES de criar a empresa no emissor. O FOR UPDATE na linha única da
-- chave geral faz as reservas entrarem uma de cada vez: contar e gravar
-- acontecem na mesma transação. resultado:
--   reservada | ja_existe (a loja já tem vaga; devolve a linha) | cnpj_em_uso | sem_vaga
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
BEGIN
  SELECT g.teto_vagas_producao INTO v_teto FROM public.fiscal_liberacao_global g WHERE g.id FOR UPDATE;
  IF v_teto IS NULL THEN
    RAISE EXCEPTION 'Chave geral do fiscal não encontrada' USING ERRCODE = 'P0002';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.fiscal_config c
                 WHERE c.id = p_config_id AND c.user_id = p_user_id AND c.empresa_id IS NULL) THEN
    RAISE EXCEPTION 'Configuração fiscal não é da matriz desta loja' USING ERRCODE = '42501';
  END IF;

  SELECT e.id INTO v_id FROM public.fiscal_empresas_producao e
  WHERE e.config_id = p_config_id AND e.estado <> 'liberada';
  IF FOUND THEN
    -- Sem token: quem não fez a reserva não pode alterá-la.
    RETURN QUERY SELECT 'ja_existe'::text, v_id, NULL::uuid;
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

-- Empresa criada no emissor: id + chave cifrada, uma única vez (nunca sobrescreve).
CREATE OR REPLACE FUNCTION public.fiscal_gravar_empresa_producao(p_id uuid, p_token uuid, p_company_id text, p_chave_cifrada text)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF coalesce(btrim(p_company_id), '') = '' OR p_chave_cifrada IS NULL THEN
    RETURN false;
  END IF;
  UPDATE public.fiscal_empresas_producao
     SET spedy_company_id = p_company_id, api_key_cifrada = p_chave_cifrada, estado = 'reservada', updated_at = now()
   WHERE id = p_id AND reserva_token = p_token AND estado IN ('reservada', 'incerta') AND spedy_company_id IS NULL;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_gravar_empresa_producao(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_gravar_empresa_producao(uuid, uuid, text, text) TO service_role;

-- Tempo esgotado, rede, 5xx: a empresa PODE existir. A vaga fica presa.
CREATE OR REPLACE FUNCTION public.fiscal_marcar_vaga_incerta(p_id uuid, p_token uuid)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.fiscal_empresas_producao SET estado = 'incerta', updated_at = now()
   WHERE id = p_id AND reserva_token = p_token AND estado = 'reservada' AND spedy_company_id IS NULL;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_marcar_vaga_incerta(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_marcar_vaga_incerta(uuid, uuid) TO service_role;

-- O emissor recusou COM CERTEZA: a vaga volta. Nunca depois de a empresa existir,
-- nem em reserva incerta (essa só o admin devolve, depois de conferir na Spedy).
CREATE OR REPLACE FUNCTION public.fiscal_devolver_vaga(p_id uuid, p_token uuid, p_motivo text)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.fiscal_empresas_producao
     SET estado = 'liberada', motivo_devolucao = left(p_motivo, 60), devolvida_em = now(), updated_at = now()
   WHERE id = p_id AND reserva_token = p_token AND estado = 'reservada' AND spedy_company_id IS NULL;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_devolver_vaga(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_devolver_vaga(uuid, uuid, text) TO service_role;

-- Fim da ativação: empresa ativa E a loja em produção, na mesma transação. Exige
-- certificado válido já gravado. O UPDATE em fiscal_config recusa a loja ligada
-- à titular (marcador): por aqui a titular nunca é alterada.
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
-- 6) Anti força bruta da senha do certificado (por loja)
-- ---------------------------------------------------------------------
-- Nunca guarda senha, arquivo nem CNPJ: só quem, onde, resultado e quando.
CREATE TABLE IF NOT EXISTS public.fiscal_certificado_tentativas (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    uuid NOT NULL,
  ambiente   text NOT NULL,
  resultado  text NOT NULL DEFAULT 'pendente',
  criada_em  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fiscal_certificado_tentativas_ambiente_check CHECK (ambiente IN ('homologacao', 'producao')),
  CONSTRAINT fiscal_certificado_tentativas_resultado_check CHECK (resultado IN ('pendente', 'senha_errada', 'ok', 'outro'))
);

COMMENT ON TABLE public.fiscal_certificado_tentativas IS
  'Tentativas de senha do certificado A1 por loja. pendente e senha_errada contam no limite (5 por hora, 10 em 24 horas). Só service_role, pelas funções fiscal_certificado_*.';

CREATE INDEX IF NOT EXISTS idx_fiscal_certificado_tentativas_user
  ON public.fiscal_certificado_tentativas (user_id, criada_em DESC);

ALTER TABLE public.fiscal_certificado_tentativas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fiscal_certificado_tentativas FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.fiscal_certificado_tentativas TO service_role;

-- Registra a tentativa ANTES de conferir a senha. O lock por loja faz cliques
-- paralelos entrarem um de cada vez; 'pendente' já conta, então não dá para
-- furar o limite com várias requisições ao mesmo tempo.
CREATE OR REPLACE FUNCTION public.fiscal_certificado_tentar(p_user_id uuid, p_ambiente text)
RETURNS TABLE (permitido boolean, tentativa_id bigint, tentar_em timestamptz)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_agora timestamptz;
  v_hora  timestamptz;
  v_dia   timestamptz;
  v_id    bigint;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Informe a loja' USING ERRCODE = '22004';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('fiscal_certificado:' || p_user_id::text, 0));
  -- Relógio DEPOIS do lock (now() é o início da transação).
  v_agora := clock_timestamp();

  -- A 5ª mais recente na última hora e a 10ª nas últimas 24 h: quando saírem da janela, libera.
  SELECT t.criada_em INTO v_hora FROM public.fiscal_certificado_tentativas t
   WHERE t.user_id = p_user_id AND t.resultado IN ('pendente', 'senha_errada')
     AND t.criada_em > v_agora - interval '1 hour'
   ORDER BY t.criada_em DESC OFFSET 4 LIMIT 1;
  SELECT t.criada_em INTO v_dia FROM public.fiscal_certificado_tentativas t
   WHERE t.user_id = p_user_id AND t.resultado IN ('pendente', 'senha_errada')
     AND t.criada_em > v_agora - interval '24 hours'
   ORDER BY t.criada_em DESC OFFSET 9 LIMIT 1;

  IF v_hora IS NOT NULL OR v_dia IS NOT NULL THEN
    RETURN QUERY SELECT false, NULL::bigint, greatest(v_hora + interval '1 hour', v_dia + interval '24 hours');
    RETURN;
  END IF;

  INSERT INTO public.fiscal_certificado_tentativas (user_id, ambiente, criada_em)
  VALUES (p_user_id, p_ambiente, v_agora) RETURNING id INTO v_id;
  RETURN QUERY SELECT true, v_id, NULL::timestamptz;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_certificado_tentar(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_certificado_tentar(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.fiscal_certificado_concluir(p_id bigint, p_resultado text)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_resultado IS NULL OR p_resultado NOT IN ('senha_errada', 'ok', 'outro') THEN
    RAISE EXCEPTION 'Resultado inválido' USING ERRCODE = '22023';
  END IF;
  UPDATE public.fiscal_certificado_tentativas SET resultado = p_resultado
   WHERE id = p_id AND resultado = 'pendente';
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_certificado_concluir(bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_certificado_concluir(bigint, text) TO service_role;

-- ---------------------------------------------------------------------
-- 7) "Começar do zero": as duas tabelas novas como MANTER. Mesmo REMENDO da D4
--    sobre a função EM VIGOR, ancorado na linha 1072 (fiscal_aceites). Âncora
--    ausente ou repetida: aborta a migration inteira.
-- ---------------------------------------------------------------------
DO $remendo$
DECLARE
  v_def     text;
  v_antes   int;
  v_depois  int;
  v_ancoras int;
  c_ancora  constant text :=
    '(\(1072,\s*''MANTER'',\s*NULL,\s*''public\.fiscal_aceites'',\s*''user_id = \$1''\),)';
  c_inserir constant text :=
    E'\\1\n    -- fiscal (D3): empresa real (ocupa vaga na Spedy) e tentativas de senha ficam sempre'
    || E'\n    (1073, ''MANTER'', NULL, ''public.fiscal_empresas_producao'',      ''user_id = $1''),'
    || E'\n    (1074, ''MANTER'', NULL, ''public.fiscal_certificado_tentativas'', ''user_id = $1''),';
BEGIN
  IF to_regprocedure('public._zerar_catalogo()') IS NULL THEN
    RAISE NOTICE '_zerar_catalogo() não existe neste banco; remendo ignorado';
    RETURN;
  END IF;

  IF (SELECT count(*) FROM public._zerar_catalogo() c
       WHERE c.tabela IN ('public.fiscal_empresas_producao', 'public.fiscal_certificado_tentativas')) = 2 THEN
    RAISE NOTICE '_zerar_catalogo já tem as tabelas da D3; remendo ignorado';
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM public._zerar_catalogo() c WHERE c.ordem IN (1073, 1074)) THEN
    RAISE EXCEPTION '_zerar_catalogo já usa a ordem 1073 ou 1074: conferir antes de aplicar';
  END IF;

  SELECT count(*) INTO v_antes FROM public._zerar_catalogo();
  v_def := pg_get_functiondef('public._zerar_catalogo()'::regprocedure);
  SELECT count(*) INTO v_ancoras FROM regexp_matches(v_def, c_ancora, 'g');
  IF v_ancoras <> 1 THEN
    RAISE EXCEPTION '_zerar_catalogo: linha 1072 (fiscal_aceites) encontrada % vezes (esperado 1)', v_ancoras;
  END IF;

  EXECUTE regexp_replace(v_def, c_ancora, c_inserir);

  SELECT count(*) INTO v_depois FROM public._zerar_catalogo();
  IF v_depois <> v_antes + 2 THEN
    RAISE EXCEPTION '_zerar_catalogo: % linhas depois (esperado %)', v_depois, v_antes + 2;
  END IF;
  IF (SELECT count(DISTINCT ordem) FROM public._zerar_catalogo()) <> v_depois THEN
    RAISE EXCEPTION '_zerar_catalogo: ordem repetida depois do remendo';
  END IF;

  EXECUTE 'REVOKE ALL ON FUNCTION public._zerar_catalogo() FROM PUBLIC, anon, authenticated';
END
$remendo$;

COMMIT;
