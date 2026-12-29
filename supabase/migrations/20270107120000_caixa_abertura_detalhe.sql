-- =====================================================================
-- Abertura do caixa: valor inicial separado em Pix, notas e moedas.
--
-- 100% ADITIVA: uma coluna nova, NULA, em public.caixas, e um CHECK. Nenhum
-- dado existente muda. Reexecutavel. Pode ser aplicada ANTES do front.
--
-- saldo_inicial continua sendo o TOTAL e o unico valor usado nas contas.
-- saldo_inicial_detalhe e so informacao: {"pix":0,"notas":0,"moedas":0}.
-- NULL = caixa antigo ou aberto so com o total.
--
-- CHECK: se o detalhe existir, tem que ser um objeto com os tres numeros, sem
-- negativo, somando saldo_inicial (tolerancia de 1 centavo). O CASE garante que
-- a conversao para numero so roda depois de conferir o tipo, e cada caminho
-- devolve true ou false (um CHECK com resultado NULL deixaria passar).
--
-- RLS: coberta pelas policies atuais de caixas (nenhuma tabela nova).
-- _zerar_catalogo: nao muda (classifica tabelas, e caixas ja esta nele).
-- Aplicar manualmente no SQL Editor (NUNCA `supabase db push`).
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.caixas
  ADD COLUMN IF NOT EXISTS saldo_inicial_detalhe jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.caixas'::regclass
      AND conname = 'caixas_saldo_inicial_detalhe_soma'
  ) THEN
    ALTER TABLE public.caixas
      ADD CONSTRAINT caixas_saldo_inicial_detalhe_soma CHECK (
        CASE
          WHEN saldo_inicial_detalhe IS NULL THEN true
          WHEN jsonb_typeof(saldo_inicial_detalhe) IS DISTINCT FROM 'object'
            OR jsonb_typeof(saldo_inicial_detalhe -> 'pix') IS DISTINCT FROM 'number'
            OR jsonb_typeof(saldo_inicial_detalhe -> 'notas') IS DISTINCT FROM 'number'
            OR jsonb_typeof(saldo_inicial_detalhe -> 'moedas') IS DISTINCT FROM 'number'
          THEN false
          ELSE (saldo_inicial_detalhe ->> 'pix')::numeric >= 0
            AND (saldo_inicial_detalhe ->> 'notas')::numeric >= 0
            AND (saldo_inicial_detalhe ->> 'moedas')::numeric >= 0
            AND abs(
              (saldo_inicial_detalhe ->> 'pix')::numeric
              + (saldo_inicial_detalhe ->> 'notas')::numeric
              + (saldo_inicial_detalhe ->> 'moedas')::numeric
              - saldo_inicial
            ) <= 0.01
        END
      );
  END IF;
END $$;

COMMENT ON COLUMN public.caixas.saldo_inicial_detalhe IS
  'Separacao do saldo_inicial em pix, notas e moedas (so informacao; as contas usam saldo_inicial). NULL = sem separacao.';

NOTIFY pgrst, 'reload schema';

COMMIT;
