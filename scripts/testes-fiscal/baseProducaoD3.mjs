// Complemento da base dos testes da Parte D para a fase D3: fiscal_config,
// fiscal_segredos e as colunas de notas_fiscais que as funções da D3 leem.
// Só dados fictícios; nenhum acesso ao Supabase.
import { A, ADMIN, B, C } from "./baseFiscalPglite.mjs";

export const MIGRATIONS_ANTES = [
  "20261229120000_fiscal_termos_d4.sql",
  "20261229130000_fiscal_uso_d6.sql",
  "20261229140000_fiscal_admin_d7.sql",
];
export const D3_BASE = "20261230120000_fiscal_producao_d3.sql";
export const D3_PAINEL = "20261230130000_fiscal_producao_painel_d3.sql";
export const D3B_ATIVACAO = "20261231120000_fiscal_producao_ativacao_d3b.sql";

export const CFG = {
  [ADMIN]: "00000000-0000-0000-0001-0000000000ad",
  [A]: "00000000-0000-0000-0001-00000000000a",
  [B]: "00000000-0000-0000-0001-00000000000b",
  [C]: "00000000-0000-0000-0001-00000000000c",
};
export const CFG_FILIAL_A = "00000000-0000-0000-0001-0000000000fa";
export const CNPJ = { [A]: "11222333000181", [B]: "44555666000181", [C]: "77888999000181" };

export const TABELAS_FISCAIS = `
CREATE TABLE public.fiscal_config (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  empresa_id uuid, spedy_company_id text,
  ambiente text NOT NULL DEFAULT 'homologacao' CHECK (ambiente IN ('homologacao', 'producao')));
CREATE TABLE public.fiscal_segredos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  config_id uuid NOT NULL UNIQUE REFERENCES public.fiscal_config(id) ON DELETE CASCADE,
  api_key_cifrada text);
ALTER TABLE public.fiscal_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fiscal_segredos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fiscal_segredos FROM anon, authenticated;
ALTER TABLE public.notas_fiscais ADD COLUMN ambiente_emissor text, ADD COLUMN emitida_em timestamptz, ADD COLUMN numero text;
INSERT INTO public.fiscal_config (id, user_id, empresa_id, spedy_company_id, ambiente) VALUES
  ('${CFG[ADMIN]}', '${ADMIN}', NULL, 'titular', 'producao'),
  ('${CFG[A]}', '${A}', NULL, 'teste-a', 'homologacao'),
  ('${CFG_FILIAL_A}', '${A}', gen_random_uuid(), NULL, 'homologacao'),
  ('${CFG[B]}', '${B}', NULL, 'teste-b', 'homologacao'),
  ('${CFG[C]}', '${C}', NULL, 'teste-c', 'homologacao');
INSERT INTO public.fiscal_segredos (config_id, api_key_cifrada) VALUES
  ('${CFG[ADMIN]}', 'titular:v1'), ('${CFG[A]}', 'v1:ficticia');
-- As duas notas reais da titular (números fictícios de teste, só para provar que não mudam).
INSERT INTO public.notas_fiscais (user_id, tipo, status, ambiente, ambiente_emissor, emitida_em, numero, created_at) VALUES
  ('${ADMIN}', 'nfse', 'autorizada', 'producao', 'production', '2026-12-01', '1', '2026-12-01'),
  ('${ADMIN}', 'nfse', 'autorizada', 'producao', 'production', '2026-12-02', '2', '2026-12-02');
`;

/** CNPJ no cadastro da matriz, que a Entrega B confere (a filial de A tem outro, de propósito). */
export const CADASTRO = `
ALTER TABLE public.configuracoes_loja ADD COLUMN cnpj text, ADD COLUMN tipo_documento text;
UPDATE public.configuracoes_loja SET cnpj = '11.222.333/0001-81' WHERE user_id = '${A}' AND empresa_id IS NULL;
UPDATE public.configuracoes_loja SET cnpj = '11222333000262' WHERE user_id = '${A}' AND empresa_id IS NOT NULL;
UPDATE public.configuracoes_loja SET cnpj = '44.555.666/0001-81' WHERE user_id = '${B}';
UPDATE public.configuracoes_loja SET cnpj = '77888999000181' WHERE user_id = '${C}';
UPDATE public.configuracoes_loja SET cnpj = '99888777000181' WHERE user_id = '${ADMIN}';
`;
