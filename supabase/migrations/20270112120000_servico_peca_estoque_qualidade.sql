-- =====================================================================
-- Serviço com peça do estoque vinculada + qualidade de produtos e peças
-- =====================================================================
-- Aplicar à mão no SQL Editor, ANTES de publicar o front. NUNCA `supabase db push`.
-- Idempotente: pode rodar duas vezes. Nenhuma linha existente é alterada ou apagada.
--
-- 1) servicos.peca_estoque_id / servicos.produto_estoque_id: a peça (ou produto) do
--    estoque que o serviço usa. Na OS ela entra como item normal: preço e custo do dia,
--    com baixa de estoque. No máximo uma das duas preenchida.
--    servicos.peca_id é OUTRA coisa e não muda: é o vínculo antigo, que repassa a peça
--    pelo custo e não mexe no estoque. Nenhum serviço é convertido.
--    ON DELETE SET NULL: apagar a peça ("Começar do zero", conversão peça/produto) só
--    desfaz o vínculo.
-- 2) produtos.qualidade / pecas.qualidade: texto livre opcional ("Original", "Premium"),
--    usado para reconhecer a mesma peça no cadastro. NULL = não informada.
--
-- Não toca em RLS, policies, gatilhos, funções nem grants: colunas novas seguem as regras
-- que já valem para a linha inteira.
--
-- CONFERIR DEPOIS: scripts/testes-servico-peca/verificacao.sql (somente leitura).
-- VOLTAR ATRÁS: não precisa. O código antigo não usa estas colunas. Para remover mesmo
-- assim (perde os vínculos e as qualidades já preenchidos):
--   scripts/testes-servico-peca/rollback.sql
-- =====================================================================

BEGIN;

-- OS, PDV e Produtos leem estas tabelas o tempo todo: se algo segurar uma delas,
-- desiste rápido em vez de enfileirar o app.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- ---------------------------------------------------------------------
-- 1) Peça do estoque usada pelo serviço
-- ---------------------------------------------------------------------
ALTER TABLE public.servicos
  ADD COLUMN IF NOT EXISTS peca_estoque_id uuid
    CONSTRAINT servicos_peca_estoque_id_fkey REFERENCES public.pecas (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS produto_estoque_id uuid
    CONSTRAINT servicos_produto_estoque_id_fkey REFERENCES public.produtos (id) ON DELETE SET NULL;

COMMENT ON COLUMN public.servicos.peca_estoque_id IS
  'Peça do estoque usada pelo serviço: entra na OS como item (preço e custo do dia, com baixa). Diferente de peca_id, o vínculo antigo que repassa pelo custo sem baixar estoque.';
COMMENT ON COLUMN public.servicos.produto_estoque_id IS
  'Como peca_estoque_id, quando o item do estoque é um produto. No máximo uma das duas preenchida.';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'public.servicos'::regclass AND conname = 'servicos_um_item_estoque_check') THEN
    -- NOT VALID: vale para toda gravação nova sem varrer a tabela (as colunas nascem nulas).
    ALTER TABLE public.servicos ADD CONSTRAINT servicos_um_item_estoque_check
      CHECK (peca_estoque_id IS NULL OR produto_estoque_id IS NULL) NOT VALID;
  END IF;
END;
$$;

-- Só as linhas com vínculo: apagar uma peça não varre a tabela de serviços.
CREATE INDEX IF NOT EXISTS idx_servicos_peca_estoque_id
  ON public.servicos (peca_estoque_id) WHERE peca_estoque_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_servicos_produto_estoque_id
  ON public.servicos (produto_estoque_id) WHERE produto_estoque_id IS NOT NULL;

-- ---------------------------------------------------------------------
-- 2) Qualidade
-- ---------------------------------------------------------------------
ALTER TABLE public.produtos ADD COLUMN IF NOT EXISTS qualidade text;
ALTER TABLE public.pecas    ADD COLUMN IF NOT EXISTS qualidade text;

COMMENT ON COLUMN public.produtos.qualidade IS
  'Qualidade ou classificação ("Original", "Premium"). Junto do nome, identifica o item no aviso de duplicado. NULL = não informada.';
COMMENT ON COLUMN public.pecas.qualidade IS
  'Qualidade ou classificação ("Original", "Premium"). Junto do nome, identifica o item no aviso de duplicado. NULL = não informada.';

-- ---------------------------------------------------------------------
-- 3) Autoverificação: qualquer divergência desfaz tudo.
-- ---------------------------------------------------------------------
DO $$
DECLARE
  v_falta text;
BEGIN
  SELECT string_agg(e.tabela || '.' || e.coluna, ', ') INTO v_falta
    FROM (VALUES ('servicos', 'peca_estoque_id', 'uuid'), ('servicos', 'produto_estoque_id', 'uuid'),
                 ('produtos', 'qualidade', 'text'), ('pecas', 'qualidade', 'text')) AS e(tabela, coluna, tipo)
   WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns c
                      WHERE c.table_schema = 'public' AND c.table_name = e.tabela AND c.column_name = e.coluna
                        AND c.data_type = e.tipo AND c.is_nullable = 'YES' AND c.column_default IS NULL);
  IF v_falta IS NOT NULL THEN
    RAISE EXCEPTION 'SPE001: coluna ausente ou com outra definição: %', v_falta;
  END IF;

  -- confdeltype 'n' = SET NULL
  IF (SELECT count(*) FROM pg_constraint
       WHERE conrelid = 'public.servicos'::regclass AND contype = 'f' AND confdeltype = 'n'
         AND conname IN ('servicos_peca_estoque_id_fkey', 'servicos_produto_estoque_id_fkey')) <> 2 THEN
    RAISE EXCEPTION 'SPE002: vínculo do serviço com o estoque sem ON DELETE SET NULL';
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
