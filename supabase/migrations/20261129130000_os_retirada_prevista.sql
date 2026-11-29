-- OS: horário marcado para o cliente retirar + avisos com antecedência.
-- NÃO aplicar via CLI (NUNCA `supabase db push`): o SQL é colado à mão no SQL
-- Editor de produção, em 2 blocos, um por vez.
-- Aditivo: colunas NULL por padrão, sem backfill, sem DROP/DELETE; RLS
-- inalterada (as políticas por linha de ordens_servico já valem).

-- Bloco 1 -------------------------------------------------------------------
ALTER TABLE public.ordens_servico
  ADD COLUMN IF NOT EXISTS retirada_prevista_em timestamptz,
  ADD COLUMN IF NOT EXISTS retirada_avisos_min integer[];

COMMENT ON COLUMN public.ordens_servico.retirada_prevista_em IS
  'Horário combinado para o cliente retirar (NULL = não marcado). Não é data_saida (saída real).';
COMMENT ON COLUMN public.ordens_servico.retirada_avisos_min IS
  'Minutos de antecedência dos avisos no app (0 = na hora). Máx. 5, cada 0–1440, sem repetidos.';

-- Bloco 2 -------------------------------------------------------------------
-- NOT VALID: não varre a tabela inteira (lock curtíssimo); vale para toda linha
-- nova ou alterada. As colunas nasceram NULL, então nenhuma linha antiga viola;
-- se quiser, depois: ALTER TABLE public.ordens_servico VALIDATE CONSTRAINT <nome>;
-- CHECK não aceita subconsulta: "sem repetidos" é comparado par a par (no máx. 5 itens).
-- Idempotente: rodar 2 vezes não dá erro.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ordens_servico_retirada_avisos_max5'
                 AND conrelid = 'public.ordens_servico'::regclass) THEN
    ALTER TABLE public.ordens_servico ADD CONSTRAINT ordens_servico_retirada_avisos_max5
      CHECK (retirada_avisos_min IS NULL OR cardinality(retirada_avisos_min) = 0 OR (
        array_ndims(retirada_avisos_min) = 1
        AND array_lower(retirada_avisos_min, 1) = 1
        AND cardinality(retirada_avisos_min) <= 5
      )) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ordens_servico_retirada_avisos_faixa'
                 AND conrelid = 'public.ordens_servico'::regclass) THEN
    ALTER TABLE public.ordens_servico ADD CONSTRAINT ordens_servico_retirada_avisos_faixa
      CHECK (retirada_avisos_min IS NULL OR (
        array_position(retirada_avisos_min, NULL) IS NULL
        AND 0 <= ALL (retirada_avisos_min)
        AND 1440 >= ALL (retirada_avisos_min)
      )) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ordens_servico_retirada_avisos_unicos'
                 AND conrelid = 'public.ordens_servico'::regclass) THEN
    ALTER TABLE public.ordens_servico ADD CONSTRAINT ordens_servico_retirada_avisos_unicos
      CHECK (retirada_avisos_min IS NULL OR (
        coalesce(retirada_avisos_min[1] <> retirada_avisos_min[2], true) AND
        coalesce(retirada_avisos_min[1] <> retirada_avisos_min[3], true) AND
        coalesce(retirada_avisos_min[1] <> retirada_avisos_min[4], true) AND
        coalesce(retirada_avisos_min[1] <> retirada_avisos_min[5], true) AND
        coalesce(retirada_avisos_min[2] <> retirada_avisos_min[3], true) AND
        coalesce(retirada_avisos_min[2] <> retirada_avisos_min[4], true) AND
        coalesce(retirada_avisos_min[2] <> retirada_avisos_min[5], true) AND
        coalesce(retirada_avisos_min[3] <> retirada_avisos_min[4], true) AND
        coalesce(retirada_avisos_min[3] <> retirada_avisos_min[5], true) AND
        coalesce(retirada_avisos_min[4] <> retirada_avisos_min[5], true)
      )) NOT VALID;
  END IF;
END $$;
