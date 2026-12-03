-- PASSO 1: diagnóstico ANTES de aplicar. SÓ LEITURA, sem dados de cliente:
-- devolve UMA linha só com contagens (nenhum id, e-mail ou nome).
-- Janela: caixas ABERTOS + caixas FECHADOS nos últimos 30 dias.
--
-- "lancada por outra pessoa" = movimentação cujo user_id não é o dono do caixa
-- (coalesce(proprietario_id, user_id)), ou seja, lançada por funcionário.
WITH janela AS (
  SELECT c.id, c.status, c.proprietario_id, c.user_id
  FROM public.caixas c
  WHERE c.status = 'aberto'
     OR (c.status = 'fechado' AND c.data_fechamento >= now() - interval '30 days')
),
por_caixa AS (
  SELECT
    j.id,
    j.status,
    count(m.id)                AS n_mov,
    count(DISTINCT m.user_id)  AS n_usuarios
  FROM janela j
  LEFT JOIN public.caixa_movimentacoes m ON m.caixa_id = j.id
  GROUP BY j.id, j.status
)
SELECT
  (SELECT count(*) FROM janela WHERE status = 'aberto')                        AS caixas_abertos,
  (SELECT count(*) FROM janela WHERE status = 'fechado')                       AS caixas_fechados_30d,
  (SELECT count(*) FROM por_caixa WHERE n_mov > 0)                             AS caixas_com_movimentacao,
  (SELECT count(*) FROM por_caixa WHERE n_usuarios > 1 AND status = 'aberto')  AS abertos_mov_de_mais_de_um_usuario,
  (SELECT count(*) FROM por_caixa WHERE n_usuarios > 1 AND status = 'fechado') AS fechados_30d_mov_de_mais_de_um_usuario,
  (SELECT count(*)
     FROM public.caixa_movimentacoes m
     JOIN janela j ON j.id = m.caixa_id
    WHERE m.user_id <> coalesce(j.proprietario_id, j.user_id))                 AS movs_lancadas_por_quem_nao_e_dono,
  (SELECT count(*) FROM janela WHERE proprietario_id IS NULL)                  AS caixas_janela_proprietario_nulo,
  (SELECT count(*) FROM janela WHERE proprietario_id IS NULL AND status = 'aberto') AS abertos_proprietario_nulo,
  (SELECT count(*) FROM public.caixas WHERE proprietario_id IS NULL)           AS caixas_total_proprietario_nulo,
  (SELECT count(*) FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'caixa_movimentacoes')         AS policies_em_caixa_movimentacoes,
  (SELECT count(*) FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'caixa_movimentacoes'
      AND policyname = 'loja le movimentacoes dos seus caixas')                AS policy_nova_ja_existe,
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'is_funcionario_of'
      AND p.prosecdef
      AND p.prosrc ILIKE '%loja_funcionarios%'
      AND p.prosrc ILIKE '%ativo%')                                            AS is_funcionario_of_ok;
