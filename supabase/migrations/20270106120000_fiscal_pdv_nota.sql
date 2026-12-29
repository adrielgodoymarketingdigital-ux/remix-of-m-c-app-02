-- =====================================================================
-- Fiscal 9: nota de PRODUTOS (NFC-e / NF-e) direto na VENDA DO PDV.
--
-- Aplicar NÃO libera nada e não muda nenhuma linha existente. Quem pode emitir
-- continua sendo decidido pelas mesmas travas (chave geral, loja, produção, termos).
--
--   notas_fiscais: origem 'venda' JÁ é aceita desde 20261022120000. origem_id guarda
--     o vendas.grupo_venda, que toda venda do PDV recebe (inclusive a de um item só).
--   uq_notas_fiscais_produtos_venda_ativa: no máximo UMA nota ativa (NFC-e ou NF-e,
--     processando ou autorizada) por venda. Cancelada, rejeitada e erro liberam outra.
--   fiscal_config.pdv_ao_fechar: 'perguntar' (padrão) | 'emitir' | 'so_fechar'.
--     Só escolhe o cartão que já vem marcado no fechamento. Quem grava é a função
--     fiscal-config-salvar; o navegador continua sem escrita em fiscal_config.
--
-- _zerar_catalogo ("Começar do zero"): nenhuma tabela nova. fiscal_config e
-- notas_fiscais já estão lá como MANTER, e o catálogo é por tabela; o bloco 3 confere.
--
-- ROLLBACK (só com o front e as funções já voltados; nada se perde se ficar):
--   DROP INDEX public.uq_notas_fiscais_produtos_venda_ativa;
--   ALTER TABLE public.fiscal_config DROP CONSTRAINT fiscal_config_pdv_ao_fechar_check;
--   ALTER TABLE public.fiscal_config DROP COLUMN pdv_ao_fechar;
--   As notas com origem 'venda' ficam: são documento fiscal.
--
-- Depende de 20261022120000 e 20270102120000. Idempotente.
-- Aplicar À MÃO no SQL Editor. NUNCA `supabase db push`.
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

-- 1) Idempotência no banco: uma nota ativa por venda
CREATE UNIQUE INDEX IF NOT EXISTS uq_notas_fiscais_produtos_venda_ativa
  ON public.notas_fiscais (origem_id)
  WHERE tipo IN ('nfce', 'nfe') AND origem = 'venda' AND status IN ('processando', 'autorizada');

-- 2) Escolha do PDV
ALTER TABLE public.fiscal_config
  ADD COLUMN IF NOT EXISTS pdv_ao_fechar text NOT NULL DEFAULT 'perguntar';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'fiscal_config_pdv_ao_fechar_check' AND conrelid = 'public.fiscal_config'::regclass
  ) THEN
    ALTER TABLE public.fiscal_config
      ADD CONSTRAINT fiscal_config_pdv_ao_fechar_check CHECK (pdv_ao_fechar IN ('perguntar', 'emitir', 'so_fechar'));
  END IF;
END $$;

COMMENT ON COLUMN public.fiscal_config.pdv_ao_fechar IS
  'Ao fechar a venda no PDV: perguntar (padrão), emitir ou so_fechar. Só define o cartão pré-marcado.';

-- 3) Conferência: se algo não estiver como esperado, nada é aplicado
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.notas_fiscais'::regclass AND contype = 'c'
       AND pg_get_constraintdef(oid) LIKE '%origem%' AND pg_get_constraintdef(oid) LIKE '%venda%'
  ) THEN
    RAISE EXCEPTION 'notas_fiscais.origem não aceita ''venda'': confira 20261022120000 antes de continuar';
  END IF;
  IF (SELECT count(*) FROM public._zerar_catalogo()
       WHERE tabela IN ('public.fiscal_config', 'public.notas_fiscais') AND lista = 'MANTER') <> 2 THEN
    RAISE EXCEPTION '_zerar_catalogo não mantém fiscal_config e notas_fiscais: confira antes de continuar';
  END IF;
END $$;

COMMIT;
