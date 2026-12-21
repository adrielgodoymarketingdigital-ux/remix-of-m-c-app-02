-- =====================================================================
-- Fiscal — Reforma tributária: atividade do Simples Nacional da NFS-e.
--
-- A partir de 25/12/2026 a NFS-e de ME/EPP pelo Emissor Nacional exige
-- simplesNacionalActivity (sem ela a nota é rejeitada). A Spedy não tem valor
-- padrão e o MecApp NÃO sugere nenhum: qual vale para a loja é decisão do
-- contador. Esta coluna guarda a escolha da loja (matriz) e é enviada pela
-- Edge Function fiscal-nfse-emitir quando o regime é simples_nacional.
-- MEI e lucro presumido/real não usam.
--
-- Aditiva e idempotente (para colar no SQL Editor):
--   - 1 coluna NULLABLE, sem DEFAULT (nenhuma linha reescrita);
--   - CHECK com os 9 valores aceitos pela Spedy na NFS-e (ou NULL);
--   - sem tabela nova: RLS e GRANTs de fiscal_config (etapa 1) já cobrem a
--     coluna (leitura do dono/funcionário/gerente/admin; escrita só service
--     role, via fiscal-config-salvar).
--
-- NÃO rodar com `supabase db push` (o histórico de migrations da produção não
-- está registrado depois de 20260606000001): colar este arquivo no SQL Editor.
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.fiscal_config ADD COLUMN IF NOT EXISTS nfse_atividade_simples text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fiscal_config_nfse_atividade_simples_valida') THEN
    ALTER TABLE public.fiscal_config
      ADD CONSTRAINT fiscal_config_nfse_atividade_simples_valida
      CHECK (
        nfse_atividade_simples IS NULL OR nfse_atividade_simples IN (
          'servicesAnnexIII',
          'accountingServicesWithFixedIss',
          'servicesSubjectToFactorR',
          'municipalPassengerTransport',
          'movableGoodsRentalAndServicesWithoutIss',
          'civilConstructionAnnexIII',
          'civilConstructionAnnexIV',
          'servicesAnnexIV',
          'nonTaxedOperations'
        )
      );
  END IF;
END $$;

COMMENT ON COLUMN public.fiscal_config.nfse_atividade_simples IS
  'NFS-e (Emissor Nacional, ME/EPP): atividade do Simples Nacional enviada como simplesNacionalActivity. Obrigatória a partir de 25/12/2026 para simples_nacional. Escolha do contador; sem valor padrão.';

COMMIT;
