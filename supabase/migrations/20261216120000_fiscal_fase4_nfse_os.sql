-- =====================================================================
-- Fiscal — FASE 4: NFS-e da Ordem de Serviço (somente HOMOLOGAÇÃO).
--
-- Aditiva e idempotente (para colar no SQL Editor):
--   1) fiscal_config: códigos da NFS-e, alíquota do Simples e o
--      "revisado pelo contador". Tudo NULL ou com DEFAULT constante
--      (sem reescrever linhas).
--   2) notas_fiscais: só o que faltava para a NFS-e da OS. O que já existia
--      é reaproveitado:
--        origem = 'os' + origem_id  -> a ordem de serviço
--        tipo = 'nfse'
--        motivo_erro                -> motivo em português mostrado na tela
--                                      (o texto bruto do emissor fica só em
--                                      notas_fiscais_eventos)
--        xml_url / pdf_url          -> CAMINHO no bucket privado notas-fiscais
--                                      (não é URL pública; a tela gera URL
--                                      assinada de validade curta)
--        numero, protocolo          -> número e protocolo da nota autorizada
--   3) Índice único parcial: no máximo UMA NFS-e ativa (processando ou
--      autorizada) por OS. Rejeitada, cancelada e erro não contam, então
--      "Tentar de novo" cria uma linha nova.
--   4) Bucket PRIVADO notas-fiscais (XML e PDF de toda nota autorizada).
--      Escrita só pela service role (Edge Functions). Leitura herda o acesso
--      de notas_fiscais: quem vê a linha da nota (dono, funcionário, gerente
--      da filial, admin — políticas da etapa 1) baixa os arquivos dela.
--
-- Nenhum DROP de tabela/coluna, nenhum ALTER de tipo, nenhuma política
-- existente alterada. Os DROP POLICY IF EXISTS atingem só as políticas
-- novas deste arquivo (padrão do projeto, para poder rodar de novo).
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

-- ---------------------------------------------------------------------
-- 1) fiscal_config
-- ---------------------------------------------------------------------
ALTER TABLE public.fiscal_config ADD COLUMN IF NOT EXISTS nfse_codigo_tributacao_nacional text;
ALTER TABLE public.fiscal_config ADD COLUMN IF NOT EXISTS nfse_codigo_servico_municipal text;
ALTER TABLE public.fiscal_config ADD COLUMN IF NOT EXISTS nfse_codigo_nbs text;
ALTER TABLE public.fiscal_config ADD COLUMN IF NOT EXISTS nfse_item_lista_servico text;
ALTER TABLE public.fiscal_config ADD COLUMN IF NOT EXISTS nfse_aliquota_simples numeric(5,2);
ALTER TABLE public.fiscal_config ADD COLUMN IF NOT EXISTS nfse_revisado_contador boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fiscal_config_nfse_aliquota_simples_faixa') THEN
    ALTER TABLE public.fiscal_config
      ADD CONSTRAINT fiscal_config_nfse_aliquota_simples_faixa
      CHECK (nfse_aliquota_simples IS NULL OR (nfse_aliquota_simples > 0 AND nfse_aliquota_simples <= 100));
  END IF;
END $$;

COMMENT ON COLUMN public.fiscal_config.nfse_codigo_tributacao_nacional IS
  'NFS-e (Emissor Nacional): código de tributação nacional, como a loja informou (texto, sem reformatar). Confirmar com o contador.';
COMMENT ON COLUMN public.fiscal_config.nfse_codigo_servico_municipal IS
  'NFS-e: código do serviço no município (opcional). Texto como informado.';
COMMENT ON COLUMN public.fiscal_config.nfse_codigo_nbs IS
  'NFS-e: código NBS (opcional; só tem efeito se o provedor do município usar). Texto como informado.';
COMMENT ON COLUMN public.fiscal_config.nfse_item_lista_servico IS
  'NFS-e: item da lista de serviços LC 116/03 (opcional; só tem efeito se o provedor usar). Texto como informado.';
COMMENT ON COLUMN public.fiscal_config.nfse_aliquota_simples IS
  'Alíquota do Simples Nacional sobre serviços (%), informada pela loja. Obrigatória no regime Simples Nacional. Sem valor sugerido.';
COMMENT ON COLUMN public.fiscal_config.nfse_revisado_contador IS
  'A loja declarou que o contador revisou os dados da NFS-e. Pré-requisito para emitir.';

-- ---------------------------------------------------------------------
-- 2) notas_fiscais
-- ---------------------------------------------------------------------
ALTER TABLE public.notas_fiscais ADD COLUMN IF NOT EXISTS spedy_id text;
ALTER TABLE public.notas_fiscais ADD COLUMN IF NOT EXISTS spedy_status text;
ALTER TABLE public.notas_fiscais ADD COLUMN IF NOT EXISTS ambiente_emissor text;
ALTER TABLE public.notas_fiscais ADD COLUMN IF NOT EXISTS tentativa integer NOT NULL DEFAULT 1;
ALTER TABLE public.notas_fiscais ADD COLUMN IF NOT EXISTS incerto boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.notas_fiscais.spedy_id IS
  'Id da nota no emissor (Spedy). Nulo enquanto o envio não foi confirmado.';
COMMENT ON COLUMN public.notas_fiscais.spedy_status IS
  'Status bruto do emissor (created, enqueued, received, authorized, rejected, ...).';
COMMENT ON COLUMN public.notas_fiscais.ambiente_emissor IS
  'environmentType que o emissor devolveu na nota (development = homologação). Diferente de development = ambiente inesperado.';
COMMENT ON COLUMN public.notas_fiscais.tentativa IS
  'Número da tentativa de emissão para a mesma origem (1, 2, ...). Toda tentativa usa o mesmo integrationId (id da OS).';
COMMENT ON COLUMN public.notas_fiscais.incerto IS
  'true quando o envio teve resultado incerto (tempo esgotado, rede, 5xx): a linha fica para conferência e nunca é reenviada às cegas.';
COMMENT ON COLUMN public.notas_fiscais.xml_url IS
  'Caminho do XML no bucket privado notas-fiscais (<user_id>/<nota_id>.xml). Não é URL pública.';
COMMENT ON COLUMN public.notas_fiscais.pdf_url IS
  'Caminho do PDF no bucket privado notas-fiscais (<user_id>/<nota_id>.pdf). Não é URL pública.';

-- ---------------------------------------------------------------------
-- 3) No máximo uma NFS-e ativa por OS (idempotência no banco)
-- ---------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS uq_notas_fiscais_nfse_os_ativa
  ON public.notas_fiscais (origem_id)
  WHERE tipo = 'nfse' AND origem = 'os' AND status IN ('processando', 'autorizada');

-- ---------------------------------------------------------------------
-- 4) Bucket privado notas-fiscais
-- ---------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'notas-fiscais',
  'notas-fiscais',
  false,
  10485760,
  ARRAY['application/xml', 'text/xml', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

-- Caminho: <user_id do dono>/<id da nota>.xml|.pdf, gravado só pela service
-- role. Sem política de INSERT/UPDATE/DELETE para o navegador e nada para anon.
-- Leitura: o objeto precisa ser o xml_url ou pdf_url de uma linha de
-- notas_fiscais que o usuário consegue ver (a subconsulta respeita o RLS de
-- notas_fiscais: dono, funcionário, gerente da filial e admin).
DROP POLICY IF EXISTS "quem ve a nota le xml e pdf da nota" ON storage.objects;
CREATE POLICY "quem ve a nota le xml e pdf da nota"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'notas-fiscais'
    AND EXISTS (SELECT 1 FROM public.notas_fiscais nf
                WHERE nf.xml_url = objects.name OR nf.pdf_url = objects.name)
  );

COMMIT;
