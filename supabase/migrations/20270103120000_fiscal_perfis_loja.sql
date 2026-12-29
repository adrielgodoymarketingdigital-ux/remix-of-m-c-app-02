-- =====================================================================
-- Fiscal 6: perfis fiscais DA LOJA (o lojista preenche com o contador dele)
-- =====================================================================
-- Aplicar à mão no SQL Editor, ANTES do deploy das funções e do front.
-- Idempotente: pode rodar duas vezes. Nada é apagado; só os 4 modelos globais da
-- 5c, e só enquanto não validados, recebem os valores do contador (item 5).
-- NUNCA `supabase db push`.
--
-- Reaproveita fiscal_perfis_tributarios (as FKs de produtos, peças, serviços e
-- dispositivos já apontam para ela):
--   user_id NULL       = modelo global (como hoje; validado_em continua mandando)
--   user_id preenchido = perfil da loja (o dono da matriz); vale quando está
--                        ativo, confirmado (confirmado_em) e completo.
--
-- 1) Colunas user_id, confirmado_em, confirmado_por, aliquota_credito_sn.
-- 2) CHECKs só para perfil DE LOJA: modelo global pode ter CST de outro regime.
--    Confirmar exige perfil completo; perfil de loja nunca tem validado_em.
-- 3) Gatilho: a data e o autor da confirmação são do servidor, e perfil
--    alterado depois de confirmado volta a pendente.
-- 4) RLS e privilégios por coluna. Sem DELETE para ninguém no navegador:
--    perfil só é desativado (pode já ter ido numa nota).
-- 5) Modelos globais: PIS/COFINS 49 em todos, CSOSN 202 no de CFOP 6403 e o
--    quinto modelo (CSOSN 101). Continuam sem validação: servem só para copiar.
-- 6) os_item_avulso_dados_fiscais passa a aceitar o perfil da própria loja.
-- 7) os_item_icms_st: ICMS-ST informado no item da OS (perfil CSOSN 201/202).
-- 8) "Começar do zero": a tabela deixa de ser GLOBAL e vira MANTER.
--
-- ROLLBACK (só DEPOIS de voltar o front e as funções; rodar à mão):
--   O caminho seguro é deixar tudo como está: o código antigo exige validado_em,
--   que perfil de loja nunca tem, então ele só ignora esses perfis. Para também
--   esconder do lojista:
--     REVOKE INSERT, UPDATE ON public.fiscal_perfis_tributarios FROM authenticated;
--   (Na tabela inteira, o REVOKE derruba também os privilégios por coluna.)
--   NÃO volte a policy "autenticados veem perfis tributarios ativos" para
--   USING (ativo = true) com perfis de loja na tabela: uma loja leria os da outra.
--   Não remova as colunas: elas guardam o que o lojista preencheu.
--   ICMS-ST: DROP FUNCTION public.os_item_icms_st(uuid, text, jsonb);
--   Os modelos globais podem ficar com os valores novos: sem validado_em não são usados.
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- 1) Colunas
-- ---------------------------------------------------------------------
ALTER TABLE public.fiscal_perfis_tributarios
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS confirmado_em timestamptz,
  ADD COLUMN IF NOT EXISTS confirmado_por uuid,
  ADD COLUMN IF NOT EXISTS aliquota_credito_sn numeric(7,4);

COMMENT ON COLUMN public.fiscal_perfis_tributarios.user_id IS
  'NULL = modelo global. Preenchido = perfil da loja (dono da matriz); só ela lê e usa.';
COMMENT ON COLUMN public.fiscal_perfis_tributarios.confirmado_em IS
  'Quando o dono marcou "Confirmei estes dados com meu contador". Data do servidor. NULL = pendente: não é oferecido nem aceito na emissão.';
COMMENT ON COLUMN public.fiscal_perfis_tributarios.confirmado_por IS
  'auth.uid() de quem confirmou. Preenchido só pelo gatilho.';
COMMENT ON COLUMN public.fiscal_perfis_tributarios.aliquota_credito_sn IS
  'Alíquota (%) do crédito de ICMS do Simples Nacional (pCredSN), informada pelo contador. Só CSOSN 101 e 201.';

CREATE INDEX IF NOT EXISTS idx_fiscal_perfis_tributarios_user
  ON public.fiscal_perfis_tributarios (user_id) WHERE user_id IS NOT NULL;

-- ---------------------------------------------------------------------
-- 2) CHECKs (perfil de loja). Rascunho pode ter campo vazio; confirmado, não.
-- ---------------------------------------------------------------------
DO $checks$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fiscal_perfis_loja_formato'
                 AND conrelid = 'public.fiscal_perfis_tributarios'::regclass) THEN
    ALTER TABLE public.fiscal_perfis_tributarios ADD CONSTRAINT fiscal_perfis_loja_formato CHECK (
      user_id IS NULL OR (
        (cfop IS NULL OR cfop ~ '^[0-9]{4}$')
        AND (csosn_cst IS NULL OR csosn_cst IN ('101', '102', '103', '201', '202', '203', '300', '400', '500', '900'))
        AND (origem IS NULL OR origem ~ '^[0-8]$')
        AND (pis_cofins IS NULL OR pis_cofins ~ '^[0-9]{2}$')
        AND validado_em IS NULL AND validado_por IS NULL
      ));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fiscal_perfis_aliquota_credito'
                 AND conrelid = 'public.fiscal_perfis_tributarios'::regclass) THEN
    ALTER TABLE public.fiscal_perfis_tributarios ADD CONSTRAINT fiscal_perfis_aliquota_credito CHECK (
      aliquota_credito_sn IS NULL OR (aliquota_credito_sn > 0 AND aliquota_credito_sn <= 100));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fiscal_perfis_loja_confirmado_completo'
                 AND conrelid = 'public.fiscal_perfis_tributarios'::regclass) THEN
    ALTER TABLE public.fiscal_perfis_tributarios ADD CONSTRAINT fiscal_perfis_loja_confirmado_completo CHECK (
      user_id IS NULL OR confirmado_em IS NULL OR (
        cfop IS NOT NULL AND csosn_cst IS NOT NULL AND origem IS NOT NULL AND pis_cofins IS NOT NULL
        AND (csosn_cst NOT IN ('101', '201') OR aliquota_credito_sn IS NOT NULL)
      ));
  END IF;
END
$checks$;

-- ---------------------------------------------------------------------
-- 3) Confirmação: data e autor do servidor; alterou, volta a pendente
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiscal_perfil_loja_confirmacao()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'O dono do perfil fiscal não pode ser trocado' USING ERRCODE = '42501';
    END IF;
    -- Mesmo valor de antes = a confirmação antiga, não uma nova.
    IF NEW.confirmado_em IS NOT DISTINCT FROM OLD.confirmado_em THEN
      IF (NEW.nome, NEW.descricao, NEW.cfop, NEW.csosn_cst, NEW.origem, NEW.pis_cofins, NEW.aliquota_credito_sn,
          NEW.regime_tributario, NEW.uf, NEW.tipo_item)
         IS DISTINCT FROM
         (OLD.nome, OLD.descricao, OLD.cfop, OLD.csosn_cst, OLD.origem, OLD.pis_cofins, OLD.aliquota_credito_sn,
          OLD.regime_tributario, OLD.uf, OLD.tipo_item) THEN
        NEW.confirmado_em := NULL;
        NEW.confirmado_por := NULL;
      ELSE
        NEW.confirmado_por := OLD.confirmado_por;
      END IF;
      RETURN NEW;
    END IF;
  END IF;

  IF NEW.confirmado_em IS NULL THEN
    NEW.confirmado_por := NULL;
  ELSE
    NEW.confirmado_em := now();
    NEW.confirmado_por := auth.uid();
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_perfil_loja_confirmacao() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER fiscal_perfil_loja_confirmacao_iu
  BEFORE INSERT OR UPDATE ON public.fiscal_perfis_tributarios
  FOR EACH ROW WHEN (NEW.user_id IS NOT NULL)
  EXECUTE FUNCTION public.fiscal_perfil_loja_confirmacao();

-- ---------------------------------------------------------------------
-- 4) RLS e privilégios
-- ---------------------------------------------------------------------
-- A policy antiga mostrava todo perfil ativo a todos: agora só os globais.
ALTER POLICY "autenticados veem perfis tributarios ativos" ON public.fiscal_perfis_tributarios
  USING (ativo = true AND user_id IS NULL);

DO $policies$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'fiscal_perfis_tributarios'
                 AND policyname = 'dono e funcionarios veem perfis da loja') THEN
    CREATE POLICY "dono e funcionarios veem perfis da loja"
      ON public.fiscal_perfis_tributarios FOR SELECT TO authenticated
      USING (user_id IS NOT NULL AND (user_id = auth.uid() OR public.is_funcionario_of(user_id)));
  END IF;

  -- fiscal_meu_acesso(): admin do MecApp ou dono liberado; funcionário e gerente nunca.
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'fiscal_perfis_tributarios'
                 AND policyname = 'dono cria perfis da propria loja') THEN
    CREATE POLICY "dono cria perfis da propria loja"
      ON public.fiscal_perfis_tributarios FOR INSERT TO authenticated
      WITH CHECK (user_id = auth.uid() AND public.fiscal_meu_acesso());
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'fiscal_perfis_tributarios'
                 AND policyname = 'dono altera perfis da propria loja') THEN
    CREATE POLICY "dono altera perfis da propria loja"
      ON public.fiscal_perfis_tributarios FOR UPDATE TO authenticated
      USING (user_id = auth.uid() AND public.fiscal_meu_acesso())
      WITH CHECK (user_id = auth.uid() AND public.fiscal_meu_acesso());
  END IF;
END
$policies$;

-- validado_em/validado_por, confirmado_por, versao, regime e uf ficam fora: o navegador não grava.
GRANT INSERT (user_id, nome, descricao, cfop, csosn_cst, origem, pis_cofins, aliquota_credito_sn, tipo_item, ativo, confirmado_em)
  ON public.fiscal_perfis_tributarios TO authenticated;
GRANT UPDATE (nome, descricao, cfop, csosn_cst, origem, pis_cofins, aliquota_credito_sn, ativo, confirmado_em)
  ON public.fiscal_perfis_tributarios TO authenticated;

-- ---------------------------------------------------------------------
-- 5) Modelos globais com os valores do contador (só para copiar: validado_em fica
--    NULL). Origem continua vazia: é a da nota de entrada de cada peça.
-- ---------------------------------------------------------------------
UPDATE public.fiscal_perfis_tributarios
   SET csosn_cst = '202',
       descricao = 'Venda para outro estado com ICMS-ST a recolher. Os valores da ST são informados em cada item, com o contador.'
 WHERE user_id IS NULL AND validado_em IS NULL
   AND nome = 'Peça — ST, fora do estado (recolher ST)' AND cfop = '6403' AND csosn_cst = '500';

UPDATE public.fiscal_perfis_tributarios
   SET pis_cofins = '49'
 WHERE user_id IS NULL AND validado_em IS NULL AND pis_cofins IS NULL
   AND nome IN ('Peça — venda normal, dentro do estado', 'Peça — venda normal, fora do estado',
                'Peça — ST já retida, dentro do estado', 'Peça — ST, fora do estado (recolher ST)');

INSERT INTO public.fiscal_perfis_tributarios
  (nome, descricao, regime_tributario, cfop, csosn_cst, pis_cofins, uf, tipo_item, ativo)
SELECT 'Peça — cliente empresa com crédito (CSOSN 101)',
       'Venda para empresa que aproveita o crédito de ICMS do Simples. O contador informa a alíquota de crédito.',
       'simples_nacional', '5102', '101', '49', 'SP', 'produto', true
 WHERE NOT EXISTS (
   SELECT 1 FROM public.fiscal_perfis_tributarios p
    WHERE p.user_id IS NULL AND p.nome = 'Peça — cliente empresa com crédito (CSOSN 101)');

-- ---------------------------------------------------------------------
-- 6) "Informar dados fiscais" na linha da OS: aceita o perfil da própria loja.
--    REMENDO de uma condição na função EM VIGOR (5b). Completo já está garantido
--    pelo CHECK fiscal_perfis_loja_confirmado_completo.
-- ---------------------------------------------------------------------
DO $remendo_os$
DECLARE
  v_def    text := pg_get_functiondef('public.os_item_avulso_dados_fiscais(uuid, text, jsonb)'::regprocedure);
  c_antes  constant text := 'WHERE f.id = v_perfil AND f.ativo AND f.validado_em IS NOT NULL AND f.tipo_item = ''produto''';
  c_depois constant text := 'WHERE f.id = v_perfil AND f.ativo AND f.tipo_item = ''produto'''
    || E'\n           AND ((f.user_id IS NULL AND f.validado_em IS NOT NULL) OR (f.user_id = v_uid AND f.confirmado_em IS NOT NULL))';
  v_vezes  int;
BEGIN
  IF position('f.confirmado_em IS NOT NULL' IN v_def) > 0 THEN
    RAISE NOTICE 'os_item_avulso_dados_fiscais já aceita perfil da loja; remendo ignorado';
    RETURN;
  END IF;
  v_vezes := (length(v_def) - length(replace(v_def, c_antes, ''))) / length(c_antes);
  IF v_vezes <> 1 THEN
    RAISE EXCEPTION 'os_item_avulso_dados_fiscais: condição do perfil encontrada % vezes (esperado 1)', v_vezes;
  END IF;
  EXECUTE replace(v_def, c_antes, c_depois);
END
$remendo_os$;

-- ---------------------------------------------------------------------
-- 7) ICMS-ST informado no item. Grava só a chave "icms_st" daquela linha; nada é
--    calculado. Mesmas regras da 5b: só o dono, OS não apagada e sem nota de
--    produtos ativa. Vale para item avulso e de estoque. p_dados NULL = limpar.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.os_item_icms_st(p_ordem_id uuid, p_item_id text, p_dados jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid      uuid := auth.uid();
  v_avarias  jsonb;
  v_produtos jsonb;
  v_item     jsonb;
  v_idx      integer;
  v_campo    text;
  v_mod      numeric;
  v_base     numeric;
  v_aliquota numeric;
  v_valor    numeric;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'os_item_fiscal:nao_autenticado' USING ERRCODE = '42501';
  END IF;

  IF p_dados IS NOT NULL AND jsonb_typeof(p_dados) <> 'null' THEN
    IF jsonb_typeof(p_dados) <> 'object' THEN
      RAISE EXCEPTION 'os_item_fiscal:st_invalido' USING ERRCODE = '22023';
    END IF;
    FOREACH v_campo IN ARRAY ARRAY['modalidade', 'base', 'aliquota', 'valor'] LOOP
      IF jsonb_typeof(p_dados -> v_campo) IS DISTINCT FROM 'number' THEN
        RAISE EXCEPTION 'os_item_fiscal:st_invalido' USING ERRCODE = '22023';
      END IF;
    END LOOP;
    v_mod      := (p_dados ->> 'modalidade')::numeric;
    v_base     := (p_dados ->> 'base')::numeric;
    v_aliquota := (p_dados ->> 'aliquota')::numeric;
    v_valor    := (p_dados ->> 'valor')::numeric;
    IF v_mod NOT IN (0, 1, 2, 3, 4, 5, 6)
       OR v_base <= 0 OR v_base <> round(v_base, 2)
       OR v_aliquota <= 0 OR v_aliquota > 100 OR v_aliquota <> round(v_aliquota, 4)
       OR v_valor <= 0 OR v_valor <> round(v_valor, 2)
       -- ST = base x alíquota MENOS o ICMS próprio: base x alíquota é só o teto.
       OR v_valor > v_base * v_aliquota / 100 + 0.05 THEN
      RAISE EXCEPTION 'os_item_fiscal:st_invalido' USING ERRCODE = '22023';
    END IF;
  END IF;

  SELECT o.avarias INTO v_avarias
    FROM public.ordens_servico o
   WHERE o.id = p_ordem_id AND o.user_id = v_uid AND o.deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'os_item_fiscal:os_nao_encontrada' USING ERRCODE = 'P0002';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.notas_fiscais n
     WHERE n.origem = 'os' AND n.origem_id = p_ordem_id
       AND n.tipo IN ('nfce', 'nfe') AND n.status IN ('processando', 'autorizada')
  ) THEN
    RAISE EXCEPTION 'os_item_fiscal:nota_existente' USING ERRCODE = '22023';
  END IF;

  v_avarias  := COALESCE(v_avarias, '{}'::jsonb);
  v_produtos := CASE WHEN jsonb_typeof(v_avarias -> 'produtos_utilizados') = 'array'
                     THEN v_avarias -> 'produtos_utilizados' ELSE '[]'::jsonb END;
  SELECT (t.ord - 1)::integer, t.p INTO v_idx, v_item
    FROM jsonb_array_elements(v_produtos) WITH ORDINALITY AS t(p, ord)
   WHERE jsonb_typeof(t.p) = 'object' AND t.p ->> 'id' = p_item_id
   ORDER BY t.ord
   LIMIT 1;
  IF v_idx IS NULL THEN
    RAISE EXCEPTION 'os_item_fiscal:item_nao_encontrado' USING ERRCODE = 'P0002';
  END IF;

  v_item := v_item - 'icms_st';
  IF v_valor IS NOT NULL THEN
    v_item := v_item || jsonb_build_object('icms_st', jsonb_build_object(
      'modalidade', v_mod, 'base', v_base, 'aliquota', v_aliquota, 'valor', v_valor));
  END IF;

  UPDATE public.ordens_servico
     SET avarias = v_avarias || jsonb_build_object('produtos_utilizados', jsonb_set(v_produtos, ARRAY[v_idx::text], v_item))
   WHERE id = p_ordem_id AND user_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'os_item_fiscal:os_nao_encontrada' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.os_item_icms_st(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.os_item_icms_st(uuid, text, jsonb) TO authenticated;

COMMENT ON FUNCTION public.os_item_icms_st(uuid, text, jsonb) IS
  'Grava na linha da OS o ICMS-ST informado pelo lojista (modalidade, base, alíquota e valor). Não calcula nada. Só o dono, só aquele item.';

-- ---------------------------------------------------------------------
-- 8) "Começar do zero": a tabela agora tem dono. A linha 2080 (GLOBAL) vira
--    MANTER com filtro, como fiscal_config: a configuração fiscal da loja fica.
--    Mesma forma de remendo das D3/D4, sobre a função EM VIGOR.
-- ---------------------------------------------------------------------
DO $remendo$
DECLARE
  v_def     text;
  v_antes   int;
  v_depois  int;
  v_ancoras int;
  c_ancora  constant text :=
    '\(2080,\s*''GLOBAL'',\s*NULL,\s*''public\.fiscal_perfis_tributarios'',\s*NULL\),';
  c_nova    constant text :=
    E'-- fiscal (6): perfis fiscais da loja ficam sempre (user_id nulo = modelo global)'
    || E'\n    (1075, ''MANTER'', NULL, ''public.fiscal_perfis_tributarios'', ''user_id = $1''),';
BEGIN
  IF to_regprocedure('public._zerar_catalogo()') IS NULL THEN
    RAISE NOTICE '_zerar_catalogo() não existe neste banco; remendo ignorado';
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM public._zerar_catalogo() c
              WHERE c.tabela = 'public.fiscal_perfis_tributarios' AND c.lista = 'MANTER') THEN
    RAISE NOTICE '_zerar_catalogo já trata os perfis da loja; remendo ignorado';
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM public._zerar_catalogo() c WHERE c.ordem = 1075) THEN
    RAISE EXCEPTION '_zerar_catalogo já usa a ordem 1075: conferir antes de aplicar';
  END IF;

  SELECT count(*) INTO v_antes FROM public._zerar_catalogo();
  v_def := pg_get_functiondef('public._zerar_catalogo()'::regprocedure);
  SELECT count(*) INTO v_ancoras FROM regexp_matches(v_def, c_ancora, 'g');
  IF v_ancoras <> 1 THEN
    RAISE EXCEPTION '_zerar_catalogo: linha 2080 (fiscal_perfis_tributarios) encontrada % vezes (esperado 1)', v_ancoras;
  END IF;

  EXECUTE regexp_replace(v_def, c_ancora, c_nova);

  SELECT count(*) INTO v_depois FROM public._zerar_catalogo();
  IF v_depois <> v_antes OR (SELECT count(DISTINCT ordem) FROM public._zerar_catalogo()) <> v_depois THEN
    RAISE EXCEPTION '_zerar_catalogo: % linhas depois (esperado %) ou ordem repetida', v_depois, v_antes;
  END IF;

  EXECUTE 'REVOKE ALL ON FUNCTION public._zerar_catalogo() FROM PUBLIC, anon, authenticated';
END
$remendo$;

COMMIT;
