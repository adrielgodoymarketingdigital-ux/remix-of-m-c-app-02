-- =====================================================================
-- Fiscal — FASE 5B (dados fiscais da peça separada), 2026-12-27
-- Nada é emitido. Sem tabela nova, sem coluna nova, sem UPDATE em massa,
-- sem mudança de RLS/políticas.
--
-- 1) os_separar_peca_servico: MESMA função de 20261222130000 (assinatura,
--    SECURITY INVOKER, FOR UPDATE, validações, nome ≤80, erros os_separar:*,
--    idempotência, total/custo/lucro), com UMA novidade: quando a linha de
--    serviço tinha peca_id, o item avulso criado ganha "peca_origem_id" (o
--    id da peça do cadastro). Linha sem peca_id: item igual ao de antes.
--    OS já separadas não são tocadas.
--
-- 2) os_item_avulso_dados_fiscais(p_ordem_id, p_item_id, p_dados): grava os
--    dados fiscais de UM item avulso de avarias.produtos_utilizados. Mesma
--    regra de dono da os_separar_peca_servico (o.user_id = auth.uid(),
--    deleted_at IS NULL, FOR UPDATE, SECURITY INVOKER = RLS vale). Altera só
--    as chaves daquele item; o resto do item e da OS fica igual.
--      p_dados = {"modo":"vincular","peca_id":"<uuid>"}
--        -> grava peca_origem_id (só peça não apagada da MESMA loja: mesmo
--           dono e, se a OS é de filial, mesma filial; OS da matriz só aceita
--           peça que não seja de filial) e remove "fiscal" do item.
--      p_dados = {"modo":"linha","ncm":"85171300","unidade":"UN",
--                 "perfil_tributario_id":"<uuid>"|null,
--                 "tem_nota_entrada":true|false|null}
--        -> grava "fiscal" no item (NCM 8 dígitos; unidade 1-6 letras/números;
--           perfil, se vier, ativo + validado_em + tipo_item 'produto').
--    Recusa OS com NFC-e/NF-e processando/autorizada (os_item_fiscal:nota_existente).
--    Erros: os_item_fiscal:* (o front traduz).
--
-- Idempotente: só CREATE OR REPLACE (sem DROP).
-- APLICAR À MÃO no SQL Editor. NUNCA `supabase db push`.
-- Ordem de deploy: esta migration ANTES do front.
-- Rollback (só em emergência): reaplicar 20261222130000_os_separar_peca_nome.sql
-- (volta a separar sem peca_origem_id) e
--   DROP FUNCTION IF EXISTS public.os_item_avulso_dados_fiscais(uuid, text, jsonb);
-- Os itens que já ganharam peca_origem_id/fiscal ficam como estão (chaves extras
-- são ignoradas pelo resto do app).
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.os_separar_peca_servico(p_ordem_id uuid, p_separacoes jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid       uuid := auth.uid();
  v_avarias   jsonb;
  v_servicos  jsonb;
  v_produtos  jsonb;
  v_sep       jsonb;
  v_linha     jsonb;
  v_idx       integer;
  v_chave     text;
  v_qtd       numeric;
  v_preco     numeric;
  v_custo     numeric;
  v_venda     numeric;
  v_mao       numeric;
  v_nome_peca text;
  v_nome_info text;
  v_peca_origem text;
  v_vistos    text[] := ARRAY[]::text[];
  v_aplicadas integer := 0;
  v_puladas   integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'os_separar:nao_autenticado' USING ERRCODE = '42501';
  END IF;
  IF p_separacoes IS NULL OR jsonb_typeof(p_separacoes) <> 'array' OR jsonb_array_length(p_separacoes) = 0 THEN
    RAISE EXCEPTION 'os_separar:separacoes_vazias' USING ERRCODE = '22023';
  END IF;

  -- Trava a linha da OS até o fim da transação (duas abas ao mesmo tempo: a
  -- segunda espera e depois cai no "já separada").
  SELECT o.avarias INTO v_avarias
    FROM public.ordens_servico o
   WHERE o.id = p_ordem_id
     AND o.user_id = v_uid
     AND o.deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'os_separar:os_nao_encontrada' USING ERRCODE = 'P0002';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.notas_fiscais n
     WHERE n.origem = 'os' AND n.origem_id = p_ordem_id
       AND n.tipo = 'nfse' AND n.status IN ('processando', 'autorizada')
  ) THEN
    RAISE EXCEPTION 'os_separar:nfse_existente' USING ERRCODE = '22023';
  END IF;

  v_avarias  := COALESCE(v_avarias, '{}'::jsonb);
  v_servicos := CASE WHEN jsonb_typeof(v_avarias -> 'servicos_realizados') = 'array'
                     THEN v_avarias -> 'servicos_realizados' ELSE '[]'::jsonb END;
  v_produtos := CASE WHEN jsonb_typeof(v_avarias -> 'produtos_utilizados') = 'array'
                     THEN v_avarias -> 'produtos_utilizados' ELSE '[]'::jsonb END;

  FOR v_sep IN SELECT * FROM jsonb_array_elements(p_separacoes) LOOP
    IF jsonb_typeof(v_sep -> 'indice') <> 'number' OR jsonb_typeof(v_sep -> 'chave') <> 'string' THEN
      RAISE EXCEPTION 'os_separar:linha_mudou' USING ERRCODE = '22023';
    END IF;
    v_idx   := (v_sep ->> 'indice')::integer;
    v_chave := v_sep ->> 'chave';

    IF v_chave = ANY (v_vistos) THEN
      RAISE EXCEPTION 'os_separar:linha_repetida' USING ERRCODE = '22023';
    END IF;
    v_vistos := v_vistos || v_chave;

    -- Nome da peça digitado no diálogo (opcional). Sem quebra de linha, sem
    -- espaços nas pontas; vazio = nome padrão (o de antes); mais de 80 = recusa.
    -- Validado antes do "já separada": entrada ruim é sempre recusada.
    IF (v_sep ? 'nome') AND jsonb_typeof(v_sep -> 'nome') NOT IN ('string', 'null') THEN
      RAISE EXCEPTION 'os_separar:nome_invalido' USING ERRCODE = '22023';
    END IF;
    v_nome_info := btrim(regexp_replace(COALESCE(v_sep ->> 'nome', ''), '[\r\n\t]+', ' ', 'g'));
    IF char_length(v_nome_info) > 80 THEN
      RAISE EXCEPTION 'os_separar:nome_invalido' USING ERRCODE = '22023';
    END IF;

    v_linha := v_servicos -> v_idx;
    IF v_idx < 0 OR v_linha IS NULL OR jsonb_typeof(v_linha) <> 'object'
       OR COALESCE(NULLIF(v_linha ->> 'linha_id', ''), v_idx::text) <> v_chave THEN
      RAISE EXCEPTION 'os_separar:linha_mudou' USING ERRCODE = '22023';
    END IF;

    -- Idempotência: esta linha já foi separada antes (o item existe).
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_produtos) p WHERE p ->> 'separado_da_linha' = v_chave) THEN
      IF (COALESCE(NULLIF(v_linha ->> 'peca_id', ''), '') = '')
         AND COALESCE(public.os_separar_num(v_linha -> 'peca_valor'), 0) <= 0 THEN
        v_puladas := v_puladas + 1;
        CONTINUE;
      END IF;
      RAISE EXCEPTION 'os_separar:linha_mudou' USING ERRCODE = '22023';
    END IF;

    -- Mesma regra de maoDeObraDaOS: só linha com peça embutida.
    IF NOT ((COALESCE(NULLIF(v_linha ->> 'peca_id', ''), '') <> ''
             OR COALESCE(public.os_separar_num(v_linha -> 'peca_valor'), 0) > 0)
            AND (v_linha -> 'peca_repassada') IS DISTINCT FROM 'true'::jsonb) THEN
      RAISE EXCEPTION 'os_separar:linha_sem_peca' USING ERRCODE = '22023';
    END IF;

    v_qtd := public.os_separar_num(v_linha -> 'quantidade');
    IF v_qtd IS NOT NULL AND v_qtd > 1 THEN
      RAISE EXCEPTION 'os_separar:linha_com_quantidade' USING ERRCODE = '22023';
    END IF;

    v_preco := round(COALESCE(public.os_separar_num(v_linha -> 'preco'), 0), 2);
    v_custo := round(COALESCE(public.os_separar_num(v_linha -> 'peca_valor'),
                              public.os_separar_num(v_linha -> 'custo'), 0), 2);
    -- custo e peca_valor divergentes (dado antigo): relatórios que leem um ou
    -- outro dariam lucros diferentes depois. Recusa em vez de escolher.
    IF public.os_separar_num(v_linha -> 'peca_valor') IS NOT NULL
       AND abs(COALESCE(public.os_separar_num(v_linha -> 'custo'), 0) - v_custo) > 0.005 THEN
      RAISE EXCEPTION 'os_separar:custo_divergente' USING ERRCODE = '22023';
    END IF;

    -- O que a tela mostrou tem de ser o que está gravado.
    IF public.os_separar_num(v_sep -> 'preco') IS NULL OR public.os_separar_num(v_sep -> 'custo') IS NULL
       OR abs(public.os_separar_num(v_sep -> 'preco') - v_preco) > 0.005
       OR abs(public.os_separar_num(v_sep -> 'custo') - v_custo) > 0.005 THEN
      RAISE EXCEPTION 'os_separar:linha_mudou' USING ERRCODE = '22023';
    END IF;

    v_venda := public.os_separar_num(v_sep -> 'venda');
    IF v_venda IS NULL OR v_venda < 0 OR round(v_venda, 2) <> v_venda OR round(v_preco - v_venda, 2) <= 0 THEN
      RAISE EXCEPTION 'os_separar:venda_invalida' USING ERRCODE = '22023';
    END IF;
    v_mao := round(v_preco - v_venda, 2);

    -- 5b: guarda a peça do cadastro de onde a peça separada veio (para herdar
    -- NCM, unidade, perfil e nota de entrada). Lido ANTES de limpar a linha.
    v_peca_origem := NULLIF(btrim(COALESCE(v_linha ->> 'peca_id', '')), '');

    v_nome_peca := COALESCE(NULLIF(v_nome_info, ''),
                            NULLIF(btrim(v_linha ->> 'peca_nome'), ''),
                            'Peça - ' || COALESCE(NULLIF(btrim(v_linha ->> 'nome'), ''), 'serviço'));

    v_linha := (v_linha
                 - 'peca_id' - 'peca_nome' - 'peca_fornecedor_id' - 'peca_fornecedor_nome'
                 - 'peca_status_pagamento' - 'peca_data_pagamento')
               || jsonb_build_object(
                    'preco', v_mao,
                    'custo', 0,
                    'peca_valor', 0,
                    'lucro', v_mao,
                    'custo_confirmado', true);
    IF v_linha ? 'preco_unitario' THEN v_linha := v_linha || jsonb_build_object('preco_unitario', v_mao); END IF;
    IF v_linha ? 'custo_unitario' THEN v_linha := v_linha || jsonb_build_object('custo_unitario', 0); END IF;

    v_servicos := jsonb_set(v_servicos, ARRAY[v_idx::text], v_linha);
    v_produtos := v_produtos || jsonb_build_array(jsonb_build_object(
      'id', 'avulso-' || gen_random_uuid()::text,
      'nome', v_nome_peca,
      'tipo', 'peca',
      'quantidade', 1,
      'preco_unitario', v_venda,
      'custo_unitario', v_custo,
      'preco_total', v_venda,
      'avulso', true,
      'separado_da_linha', v_chave
    ) || CASE WHEN v_peca_origem IS NULL THEN '{}'::jsonb
              ELSE jsonb_build_object('peca_origem_id', v_peca_origem) END);
    v_aplicadas := v_aplicadas + 1;
  END LOOP;

  IF v_aplicadas > 0 THEN
    UPDATE public.ordens_servico
       SET avarias = v_avarias
                     || jsonb_build_object('servicos_realizados', v_servicos, 'produtos_utilizados', v_produtos)
     WHERE id = p_ordem_id
       AND user_id = v_uid;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'os_separar:os_nao_encontrada' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  RETURN jsonb_build_object('separadas', v_aplicadas, 'ja_separadas', v_puladas);
END;
$$;

REVOKE ALL ON FUNCTION public.os_separar_peca_servico(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.os_separar_peca_servico(uuid, jsonb) TO authenticated;

COMMENT ON FUNCTION public.os_separar_peca_servico(uuid, jsonb) IS
  'Separa a peça embutida no preço de linhas de serviço da OS em peça avulsa (sem estoque), mantendo total e lucro. Nome da peça opcional por item (até 80 caracteres). Guarda peca_origem_id quando a linha tinha peça do cadastro. Atômica, idempotente, só o dono, recusa OS com NFS-e ativa.';

CREATE OR REPLACE FUNCTION public.os_item_avulso_dados_fiscais(p_ordem_id uuid, p_item_id text, p_dados jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid        uuid := auth.uid();
  v_avarias    jsonb;
  v_empresa_os uuid;
  v_os_filial  boolean;
  v_produtos   jsonb;
  v_item       jsonb;
  v_idx        integer;
  v_modo       text;
  v_peca_id    uuid;
  v_ncm        text;
  v_unidade    text;
  v_perfil     uuid;
  v_nota       jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'os_item_fiscal:nao_autenticado' USING ERRCODE = '42501';
  END IF;
  IF p_item_id IS NULL OR btrim(p_item_id) = '' THEN
    RAISE EXCEPTION 'os_item_fiscal:item_nao_encontrado' USING ERRCODE = 'P0002';
  END IF;
  IF p_dados IS NULL OR jsonb_typeof(p_dados) <> 'object' THEN
    RAISE EXCEPTION 'os_item_fiscal:dados_invalidos' USING ERRCODE = '22023';
  END IF;
  v_modo := p_dados ->> 'modo';
  IF v_modo IS NULL OR v_modo NOT IN ('vincular', 'linha') THEN
    RAISE EXCEPTION 'os_item_fiscal:dados_invalidos' USING ERRCODE = '22023';
  END IF;

  -- Mesma regra de dono da os_separar_peca_servico; trava a linha da OS.
  SELECT o.avarias, o.empresa_id INTO v_avarias, v_empresa_os
    FROM public.ordens_servico o
   WHERE o.id = p_ordem_id
     AND o.user_id = v_uid
     AND o.deleted_at IS NULL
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
  IF NOT ((v_item -> 'avulso') IS NOT DISTINCT FROM 'true'::jsonb OR p_item_id LIKE 'avulso-%') THEN
    RAISE EXCEPTION 'os_item_fiscal:item_nao_avulso' USING ERRCODE = '22023';
  END IF;

  IF v_modo = 'vincular' THEN
    BEGIN
      v_peca_id := (p_dados ->> 'peca_id')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'os_item_fiscal:peca_invalida' USING ERRCODE = '22023';
    END;
    IF v_peca_id IS NULL THEN
      RAISE EXCEPTION 'os_item_fiscal:peca_invalida' USING ERRCODE = '22023';
    END IF;

    -- Mesma loja: mesmo dono; OS de filial = peça da mesma filial; OS da
    -- matriz = peça sem filial (empresa_id nulo ou empresa que não é filial).
    v_os_filial := v_empresa_os IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.empresas e WHERE e.id = v_empresa_os AND e.tipo = 'filial');
    IF NOT EXISTS (
      SELECT 1 FROM public.pecas pc
       WHERE pc.id = v_peca_id
         AND pc.user_id = v_uid
         AND pc.deleted_at IS NULL
         AND CASE WHEN v_os_filial THEN pc.empresa_id = v_empresa_os
                  ELSE (pc.empresa_id IS NULL OR NOT EXISTS (
                          SELECT 1 FROM public.empresas e2 WHERE e2.id = pc.empresa_id AND e2.tipo = 'filial'))
             END
    ) THEN
      RAISE EXCEPTION 'os_item_fiscal:peca_invalida' USING ERRCODE = '22023';
    END IF;

    v_item := (v_item - 'fiscal') || jsonb_build_object('peca_origem_id', v_peca_id::text);
  ELSE
    v_ncm := regexp_replace(COALESCE(p_dados ->> 'ncm', ''), '[.\s-]', '', 'g');
    IF v_ncm !~ '^[0-9]{8}$' THEN
      RAISE EXCEPTION 'os_item_fiscal:ncm_invalido' USING ERRCODE = '22023';
    END IF;
    v_unidade := upper(btrim(COALESCE(p_dados ->> 'unidade', '')));
    IF v_unidade !~ '^[A-Z0-9]{1,6}$' THEN
      RAISE EXCEPTION 'os_item_fiscal:unidade_invalida' USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(p_dados -> 'perfil_tributario_id') = 'string' AND btrim(p_dados ->> 'perfil_tributario_id') <> '' THEN
      BEGIN
        v_perfil := (p_dados ->> 'perfil_tributario_id')::uuid;
      EXCEPTION WHEN invalid_text_representation THEN
        RAISE EXCEPTION 'os_item_fiscal:perfil_invalido' USING ERRCODE = '22023';
      END;
      IF NOT EXISTS (
        SELECT 1 FROM public.fiscal_perfis_tributarios f
         WHERE f.id = v_perfil AND f.ativo AND f.validado_em IS NOT NULL AND f.tipo_item = 'produto'
      ) THEN
        RAISE EXCEPTION 'os_item_fiscal:perfil_invalido' USING ERRCODE = '22023';
      END IF;
    ELSIF (p_dados ? 'perfil_tributario_id') AND jsonb_typeof(p_dados -> 'perfil_tributario_id') NOT IN ('null', 'string') THEN
      RAISE EXCEPTION 'os_item_fiscal:perfil_invalido' USING ERRCODE = '22023';
    END IF;
    v_nota := COALESCE(p_dados -> 'tem_nota_entrada', 'null'::jsonb);
    IF jsonb_typeof(v_nota) NOT IN ('boolean', 'null') THEN
      RAISE EXCEPTION 'os_item_fiscal:dados_invalidos' USING ERRCODE = '22023';
    END IF;

    v_item := v_item || jsonb_build_object('fiscal', jsonb_build_object(
      'ncm', v_ncm,
      'unidade', v_unidade,
      'perfil_tributario_id', v_perfil::text,
      'tem_nota_entrada', v_nota));
  END IF;

  v_produtos := jsonb_set(v_produtos, ARRAY[v_idx::text], v_item);
  UPDATE public.ordens_servico
     SET avarias = v_avarias || jsonb_build_object('produtos_utilizados', v_produtos)
   WHERE id = p_ordem_id
     AND user_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'os_item_fiscal:os_nao_encontrada' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.os_item_avulso_dados_fiscais(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.os_item_avulso_dados_fiscais(uuid, text, jsonb) TO authenticated;

COMMENT ON FUNCTION public.os_item_avulso_dados_fiscais(uuid, text, jsonb) IS
  'Dados fiscais de um item avulso da OS (peça separada): vincula a peça do cadastro da mesma loja ou grava NCM/unidade/perfil/nota de entrada na própria linha. Só o dono, só aquele item.';

COMMIT;
