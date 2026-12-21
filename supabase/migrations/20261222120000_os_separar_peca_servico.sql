-- =====================================================================
-- "Separar a peça" de uma OS para a NFS-e (2026-12-22)
-- =====================================================================
-- A NFS-e só leva mão de obra. Linha de serviço com peça EMBUTIDA no preço
-- (peca_id ou peca_valor > 0, sem peca_repassada) trava a emissão com
-- motivo "peca_embutida" (nfseRegras.ts › maoDeObraDaOS, que NÃO muda).
--
-- os_separar_peca_servico(ordem, separacoes) transforma, para cada linha pedida:
--   linha: preco P -> P − V (mão de obra), custo = peca_valor = 0, lucro = P − V,
--          sem peca_id/peca_nome/fornecedor/status da peça
--   item:  peça AVULSA em avarias.produtos_utilizados (id 'avulso-<uuid>',
--          avulso = true, separado_da_linha = chave da linha), quantidade 1,
--          custo_unitario = custo antigo C, preco_unitario = preco_total = V
-- Total da OS (P − V + V) e custo (0 + C) ficam iguais => lucro igual.
-- ordens_servico.total e avarias.dados_pagamento NÃO são tocados.
-- Estoque: nada (peça avulsa não existe no cadastro; estoqueItensOS a ignora).
-- Conta a pagar da peça (já criada ao salvar a OS) fica como está.
--
-- Garantias:
--   * atômica: uma função = uma transação; qualquer RAISE desfaz tudo
--   * idempotente: linha já separada (item com separado_da_linha = chave) é pulada
--   * só o dono: SECURITY INVOKER (RLS vale) + user_id = auth.uid() explícito
--   * OS com NFS-e processando/autorizada: recusa (os_separar:nfse_existente)
--   * confere o que a tela viu (preço e custo): se a OS mudou, recusa
--
-- Erros: RAISE 'os_separar:<codigo>' (o front traduz; ver separarPecaOS.ts).
--
-- APLICAR À MÃO no SQL Editor. NUNCA `supabase db push` (schema_migrations da
-- produção para em 20260606000001; o push reaplicaria tudo).
-- Rollback: DROP FUNCTION IF EXISTS public.os_separar_peca_servico(uuid, jsonb);
-- =====================================================================

-- Número de um valor jsonb (number ou texto numérico); null quando não é número.
CREATE OR REPLACE FUNCTION public.os_separar_num(v jsonb)
RETURNS numeric
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
BEGIN
  IF v IS NULL OR jsonb_typeof(v) = 'null' THEN RETURN NULL; END IF;
  IF jsonb_typeof(v) = 'number' THEN RETURN (v #>> '{}')::numeric; END IF;
  IF jsonb_typeof(v) = 'string' AND (v #>> '{}') ~ '^\s*-?\d+(\.\d+)?\s*$' THEN
    RETURN btrim(v #>> '{}')::numeric;
  END IF;
  RETURN NULL;
END;
$$;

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

    v_nome_peca := COALESCE(NULLIF(btrim(v_linha ->> 'peca_nome'), ''),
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
    ));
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

REVOKE ALL ON FUNCTION public.os_separar_num(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.os_separar_num(jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.os_separar_peca_servico(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.os_separar_peca_servico(uuid, jsonb) TO authenticated;

COMMENT ON FUNCTION public.os_separar_peca_servico(uuid, jsonb) IS
  'Separa a peça embutida no preço de linhas de serviço da OS em peça avulsa (sem estoque), mantendo total e lucro. Atômica, idempotente, só o dono, recusa OS com NFS-e ativa.';
