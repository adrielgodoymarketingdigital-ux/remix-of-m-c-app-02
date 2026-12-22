-- =====================================================================
-- "Separar a peça": nome da peça escolhido no diálogo (2026-12-22)
-- =====================================================================
-- Mesma função de 20261222120000 (mesma assinatura, SECURITY INVOKER, FOR
-- UPDATE, todas as validações), com UMA novidade: cada item de p_separacoes
-- pode trazer "nome" (texto). Quebras de linha viram espaço, pontas aparadas;
-- vazio/ausente = nome padrão de antes (peca_nome da linha, senão
-- "Peça - <serviço>"); mais de 80 caracteres ou tipo que não é texto =
-- RAISE 'os_separar:nome_invalido' (nada muda). Total, custo, lucro,
-- dados_pagamento, estoque: iguais à versão anterior.
--
-- Idempotente: só CREATE OR REPLACE (sem DROP); rodar duas vezes dá o mesmo.
-- Front antigo (sem "nome") continua funcionando igual.
--
-- APLICAR À MÃO no SQL Editor. NUNCA `supabase db push`.
-- Rollback (só em emergência): reaplicar o arquivo inteiro de
-- 20261222120000_os_separar_peca_servico.sql (também só CREATE OR REPLACE);
-- o "nome" enviado pelo front passa a ser ignorado (volta o nome padrão).
-- =====================================================================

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

REVOKE ALL ON FUNCTION public.os_separar_peca_servico(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.os_separar_peca_servico(uuid, jsonb) TO authenticated;

COMMENT ON FUNCTION public.os_separar_peca_servico(uuid, jsonb) IS
  'Separa a peça embutida no preço de linhas de serviço da OS em peça avulsa (sem estoque), mantendo total e lucro. Nome da peça opcional por item (até 80 caracteres). Atômica, idempotente, só o dono, recusa OS com NFS-e ativa.';
