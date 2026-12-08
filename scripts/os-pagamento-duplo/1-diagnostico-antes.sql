-- OS pagamento duplo — FASE 1 — 1) DIAGNÓSTICO ANTES (SÓ LEITURA).
-- Uma linha só, só contagens; nenhum dado de cliente; não imprime corpo de função.
-- Rodar no SQL Editor ANTES do 2-aplicar.sql. Esperado: todos os ok_* = true.
-- forma_efetiva = avarias.dados_pagamento.forma (se preenchida) senão
-- ordens_servico.forma_pagamento (a mesma regra do app).
WITH os AS (
  SELECT COALESCE(NULLIF(o.avarias -> 'dados_pagamento' ->> 'forma', ''), o.forma_pagamento::text) AS forma_efetiva,
         o.forma_pagamento::text AS forma_coluna,
         o.status
  FROM public.ordens_servico o
  WHERE o.deleted_at IS NULL
),
fn AS (
  SELECT md5(p.prosrc) AS md5_corpo, md5(pg_get_functiondef(p.oid)) AS md5_def
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'fn_extrato_eventos_raw'
)
SELECT
  -- colunas e constraints ainda não existem
  NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ordens_servico'
              AND column_name IN ('segunda_forma_pagamento', 'valor_segunda_forma'))            AS ok_colunas_ainda_nao_existem,
  NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.ordens_servico'::regclass
              AND conname LIKE 'ordens_servico_%segunda_forma%')                              AS ok_constraints_ainda_nao_existem,
  -- enum usado pela coluna nova tem os 8 valores conhecidos
  (SELECT count(*) FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'forma_pagamento') = 8                                                  AS ok_enum_forma_pagamento_8_valores,
  -- função do Extrato: uma só, com o texto de 20261007120000 (corpo e definição inteira)
  (SELECT count(*) FROM fn) = 1                                                               AS ok_fn_extrato_unica,
  (SELECT md5_corpo FROM fn) = '0d97bae1a77e12b509a53a2452ab4597'                              AS ok_fn_extrato_corpo_igual_20261007,
  (SELECT md5_def FROM fn) = '80cb900352bcb3e362c0a6d05ec6c39e'                                AS ok_fn_extrato_definicao_igual_20261007,
  (SELECT md5_corpo FROM fn) = 'd19a676635055d22d59a3abf25fe9181'                              AS info_fn_ja_tem_pagamento_duplo,
  -- OS hoje por forma de pagamento (sem as apagadas)
  (SELECT count(*) FROM os)                                                                   AS os_total,
  (SELECT count(*) FROM os WHERE forma_efetiva = 'dinheiro')                                  AS os_dinheiro,
  (SELECT count(*) FROM os WHERE forma_efetiva = 'pix')                                       AS os_pix,
  (SELECT count(*) FROM os WHERE forma_efetiva = 'debito')                                    AS os_debito,
  (SELECT count(*) FROM os WHERE forma_efetiva = 'credito')                                   AS os_credito,
  (SELECT count(*) FROM os WHERE forma_efetiva = 'credito_parcelado')                         AS os_credito_parcelado,
  (SELECT count(*) FROM os WHERE forma_efetiva = 'a_receber')                                 AS os_a_receber,
  (SELECT count(*) FROM os WHERE forma_efetiva = 'a_prazo')                                   AS os_a_prazo,
  (SELECT count(*) FROM os WHERE forma_efetiva = 'outro')                                     AS os_outro,
  (SELECT count(*) FROM os WHERE forma_efetiva IS NULL)                                       AS os_sem_forma,
  (SELECT count(*) FROM os WHERE forma_efetiva NOT IN ('dinheiro','pix','debito','credito','credito_parcelado','a_receber','a_prazo','outro')) AS os_forma_fora_do_enum,
  (SELECT count(*) FROM os WHERE forma_coluna IS DISTINCT FROM forma_efetiva)                 AS os_json_difere_da_coluna,
  (SELECT count(*) FROM os WHERE status = 'entregue')                                         AS os_entregues;
