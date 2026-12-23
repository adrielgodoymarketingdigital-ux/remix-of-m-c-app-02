-- =====================================================================
-- Fiscal — FASE 5A (nota de produtos na OS): só leitura, nada é emitido.
--
-- 1) produtos.tem_nota_entrada / pecas.tem_nota_entrada (boolean, NULLABLE,
--    SEM DEFAULT): "este item tem nota fiscal de entrada". NULL = não
--    informado. Operação só de catálogo: nenhuma linha é reescrita.
--    O app também considera "tem nota" quando o item entrou por XML de
--    compra importado (compras_xml_itens).
-- 2) fiscal_config.exigir_nota_entrada boolean NOT NULL DEFAULT false: liga a
--    regra "sem nota de entrada, não emite" (ainda não confirmada pelo
--    contador). Nesta fase só se liga por SQL; sem tela. Desligada, a falta de
--    nota aparece só como aviso. DEFAULT constante: no Postgres 11+ é só
--    catálogo (sem reescrever a tabela).
-- 3) RPC fiscal_csc_configurado(): devolve SÓ true/false — se a loja de quem
--    chama (matriz: fiscal_config.user_id = auth.uid(), empresa_id NULL) tem
--    CSC (id + token) em fiscal_segredos. Nunca devolve o CSC nem parte dele.
--    A loja consultada é SEMPRE a do próprio chamador (o dono da loja; o admin
--    do MecApp consulta a dele): não há parâmetro, então ninguém pergunta pela
--    loja de outro. SECURITY DEFINER porque fiscal_segredos não é lida pelo
--    navegador (RLS sem políticas + REVOKE ALL). Sem RAISE NOTICE nem log.
--
-- Sem tabela nova, sem UPDATE em massa, sem mudança de RLS/políticas.
-- Edge Functions fiscais: leem fiscal_config com select('*') e gravam só
-- campos validados; a coluna nova (NOT NULL DEFAULT false) entra sozinha no
-- INSERT da fiscal-config-salvar. Nenhuma precisa de redeploy.
--
-- Idempotente: ADD COLUMN IF NOT EXISTS / CREATE OR REPLACE.
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.produtos ADD COLUMN IF NOT EXISTS tem_nota_entrada boolean;
ALTER TABLE public.pecas    ADD COLUMN IF NOT EXISTS tem_nota_entrada boolean;

COMMENT ON COLUMN public.produtos.tem_nota_entrada IS
  'Item tem nota fiscal de entrada (compra). NULL = não informado. Opcional; responsabilidade do lojista e do contador dele.';
COMMENT ON COLUMN public.pecas.tem_nota_entrada IS
  'Item tem nota fiscal de entrada (compra). NULL = não informado. Opcional; responsabilidade do lojista e do contador dele.';

ALTER TABLE public.fiscal_config ADD COLUMN IF NOT EXISTS exigir_nota_entrada boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.fiscal_config.exigir_nota_entrada IS
  'true = a nota de produtos exige nota de entrada em todos os itens (regra ainda não confirmada pelo contador). false = só aviso.';

CREATE OR REPLACE FUNCTION public.fiscal_csc_configurado()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'fiscal_csc:nao_autenticado' USING ERRCODE = '42501';
  END IF;
  RETURN EXISTS (
    SELECT 1
      FROM public.fiscal_config c
      JOIN public.fiscal_segredos s ON s.config_id = c.id
     WHERE c.user_id = v_uid
       AND c.empresa_id IS NULL
       AND NULLIF(btrim(s.csc_id), '') IS NOT NULL
       AND NULLIF(btrim(s.csc_token_cifrado), '') IS NOT NULL
  );
END;
$$;

COMMENT ON FUNCTION public.fiscal_csc_configurado() IS
  'A loja (matriz) de quem chama tem CSC da NFC-e cadastrado? Só true/false; nunca o valor.';

REVOKE ALL ON FUNCTION public.fiscal_csc_configurado() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_csc_configurado() TO authenticated;

COMMIT;
