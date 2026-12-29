-- =====================================================================
-- Fiscal 5c: emissão de NFC-e / NF-e (nota de PRODUTOS da OS), SÓ homologação
-- =====================================================================
-- Aplicar à mão, ANTES do deploy das funções (fiscal-csc-salvar,
-- fiscal-produtos-emitir, fiscal-produtos-consultar) e do front. Idempotente:
-- pode rodar duas vezes. Nada é apagado nem alterado em linha existente.
--
-- 1) No máximo UMA nota de produtos (NFC-e ou NF-e) ativa por OS. O índice é um
--    só para os dois modelos: trocar o documento do cliente no meio do caminho
--    não pode gerar uma NFC-e e uma NF-e da mesma venda. Não mexe no índice da
--    NFS-e (uq_notas_fiscais_nfse_os_ativa): serviço e peça são notas separadas.
-- 2) fiscal_segredos.csc_enviado_em: quando o CSC guardado foi enviado à empresa
--    no emissor. NULL = ainda não enviado (a emissão reenvia).
-- 3) Quatro perfis tributários do contador, SEM validação.
--
-- Rollback (só se nada mais usar; rodar à mão):
--   DROP INDEX public.uq_notas_fiscais_produtos_os_ativa;
--   A coluna e os perfis podem ficar: sem validado_em os perfis não são
--   oferecidos nem aceitos. Para escondê-los: UPDATE ... SET ativo = false.
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- 1) Idempotência no banco
-- ---------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS uq_notas_fiscais_produtos_os_ativa
  ON public.notas_fiscais (origem_id)
  WHERE tipo IN ('nfce', 'nfe') AND origem = 'os' AND status IN ('processando', 'autorizada');

-- ---------------------------------------------------------------------
-- 2) Envio do CSC ao emissor
-- ---------------------------------------------------------------------
ALTER TABLE public.fiscal_segredos ADD COLUMN IF NOT EXISTS csc_enviado_em timestamptz;
COMMENT ON COLUMN public.fiscal_segredos.csc_enviado_em IS
  'Quando o CSC guardado foi enviado às configurações da empresa no emissor. NULL = não enviado (a emissão da NFC-e reenvia).';

-- ---------------------------------------------------------------------
-- 3) Perfis tributários (contador, dezembro/2026)
-- ---------------------------------------------------------------------
-- validado_em e validado_por ficam NULL de propósito: perfil sem validado_em
-- nunca é oferecido nem aceito na emissão. Quem valida é o Adriel, por SQL.
--
-- PRECISA DE VALIDAÇÃO DO CONTADOR antes de preencher validado_em:
--   * CSOSN 500 nas duas linhas de ST é INFERÊNCIA (o contador não informou).
--   * Na linha "ST, fora do estado (recolher ST)": CSOSN 500 quer dizer "ST já
--     cobrada anteriormente"; CFOP 6403 é venda em que a loja é a responsável
--     por RECOLHER a ST. Os dois juntos parecem se contradizer (recolher ST
--     costuma pedir CSOSN 201/202/203 com base e valor da ST, que o MecApp ainda
--     não calcula). Não validar esta linha sem o contador confirmar.
--   * origem (0 a 8: origem da mercadoria, nacional/importada) e pis_cofins (CST
--     de 2 dígitos do PIS/COFINS) ficam NULL: ninguém informou. A nota exige os
--     dois, então a emissão bloqueia ("perfil incompleto") até serem preenchidos.
--     Item nacional e item importado precisam de perfis diferentes.
--   * CSOSN 101 (cliente empresa que aproveita o crédito) não foi criado: exige a
--     alíquota de crédito da loja, que ainda não existe no cadastro.
INSERT INTO public.fiscal_perfis_tributarios
  (nome, descricao, regime_tributario, cfop, csosn_cst, uf, tipo_item, ativo)
SELECT v.nome, v.descricao, 'simples_nacional', v.cfop, v.csosn, 'SP', 'produto', true
  FROM (VALUES
    ('Peça — venda normal, dentro do estado',
     'Venda sem substituição tributária para cliente do mesmo estado. CSOSN 102 (sem crédito).',
     '5102', '102'),
    ('Peça — venda normal, fora do estado',
     'Venda sem substituição tributária para cliente de outro estado. CSOSN 102 (sem crédito).',
     '6102', '102'),
    ('Peça — ST já retida, dentro do estado',
     'ICMS já recolhido antes por substituição tributária. CSOSN 500 a confirmar com o contador.',
     '5405', '500'),
    ('Peça — ST, fora do estado (recolher ST)',
     'Venda para outro estado com ST a recolher. CSOSN 500 a confirmar com o contador.',
     '6403', '500')
  ) AS v(nome, descricao, cfop, csosn)
 WHERE NOT EXISTS (
   SELECT 1 FROM public.fiscal_perfis_tributarios p WHERE p.nome = v.nome
 );

COMMIT;
