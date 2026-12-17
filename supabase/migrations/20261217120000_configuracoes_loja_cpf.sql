-- Perfil da loja com CPF (loja sem CNPJ / pessoa física).
--
-- Só ADICIONA colunas; nada é apagado, renomeado nem preenchido:
--   * tipo_documento: 'cnpj' (padrão: todas as linhas existentes continuam CNPJ,
--     comportamento de hoje) ou 'cpf' (só se o usuário escolher na tela).
--   * cpf: só dígitos, usado quando tipo_documento = 'cpf'. A coluna cnpj NUNCA
--     recebe CPF.
--
-- O DEFAULT constante do ADD COLUMN não reescreve a tabela (Postgres 11+).
-- RLS: configuracoes_loja já tem RLS por linha; colunas novas herdam as policies.
-- Fiscal (fiscal-empresa-criar) continua exigindo CNPJ e recusa perfil em CPF.
--
-- APLICAR MANUALMENTE no SQL Editor. NUNCA `supabase db push` (o histórico de
-- migrations da produção para em 20260606000001; o push reaplicaria tudo).
-- Pode rodar de novo sem erro (IF NOT EXISTS / checagem da constraint).

ALTER TABLE public.configuracoes_loja
  ADD COLUMN IF NOT EXISTS tipo_documento text NOT NULL DEFAULT 'cnpj';

ALTER TABLE public.configuracoes_loja
  ADD COLUMN IF NOT EXISTS cpf text NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'configuracoes_loja_tipo_documento_check'
      AND conrelid = 'public.configuracoes_loja'::regclass
  ) THEN
    ALTER TABLE public.configuracoes_loja
      ADD CONSTRAINT configuracoes_loja_tipo_documento_check
      CHECK (tipo_documento IN ('cnpj', 'cpf'));
  END IF;
END $$;

COMMENT ON COLUMN public.configuracoes_loja.tipo_documento IS
  'Documento do perfil da loja: cnpj (padrão) ou cpf. Decide qual coluna aparece nas impressões.';
COMMENT ON COLUMN public.configuracoes_loja.cpf IS
  'CPF da loja (só dígitos) quando tipo_documento = cpf. Nunca usado pelo módulo fiscal.';
