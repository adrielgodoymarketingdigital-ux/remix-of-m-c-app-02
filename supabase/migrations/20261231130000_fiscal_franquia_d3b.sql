-- =====================================================================
-- Fiscal, Parte D, D3 (Entrega B): nota REJEITADA deixa de contar na franquia.
--
-- A Spedy confirmou por escrito (12/2026) que nota rejeitada não conta. Troca só a
-- regra (fiscal_nota_conta_franquia), o único lugar que decide; o contador, o limite
-- da loja e o painel usam esta função e passam a valer na hora, inclusive para o
-- mês corrente. Contam as notas de PRODUÇÃO:
--   autorizada, cancelada, processando   sempre
--   erro                                 só se chegou a receber id na Spedy
--   rejeitada                            não conta
-- Nenhuma nota é alterada. Os totais só podem DIMINUIR.
--
-- Voltar à regra antiga (conta toda nota de produção), no SQL Editor:
--   CREATE OR REPLACE FUNCTION public.fiscal_nota_conta_franquia(n public.notas_fiscais)
--   RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public
--   AS $$ SELECT n.ambiente = 'producao' $$;
--
-- Depende de 20261229130000. Idempotente. Aplicar À MÃO, separado e por último.
-- NUNCA `supabase db push`.
-- =====================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.fiscal_nota_conta_franquia(n public.notas_fiscais)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT n.ambiente = 'producao'
     AND (n.status IN ('autorizada', 'cancelada', 'processando')
          OR (n.status = 'erro' AND n.spedy_id IS NOT NULL))
$$;

REVOKE ALL ON FUNCTION public.fiscal_nota_conta_franquia(public.notas_fiscais) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiscal_nota_conta_franquia(public.notas_fiscais) TO service_role;

COMMIT;
