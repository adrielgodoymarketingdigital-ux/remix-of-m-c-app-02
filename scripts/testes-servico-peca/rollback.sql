-- Desfaz 20270112120000_servico_peca_estoque_qualidade.sql. PERDE os vínculos de serviço
-- com peça do estoque e as qualidades já preenchidos (as OS não mudam: o item fica nelas).
-- Volte o front ANTES de rodar isto.
BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE public.servicos
  DROP CONSTRAINT IF EXISTS servicos_um_item_estoque_check,
  DROP COLUMN IF EXISTS peca_estoque_id,
  DROP COLUMN IF EXISTS produto_estoque_id;
ALTER TABLE public.produtos DROP COLUMN IF EXISTS qualidade;
ALTER TABLE public.pecas    DROP COLUMN IF EXISTS qualidade;
NOTIFY pgrst, 'reload schema';
COMMIT;
