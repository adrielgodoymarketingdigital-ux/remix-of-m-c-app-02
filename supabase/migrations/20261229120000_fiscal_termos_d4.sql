-- =====================================================================
-- Fiscal — Parte D, fase D4: aceite dos termos de responsabilidade fiscal.
--
-- fiscal_aceites: um registro por (usuário, versão, hash do texto). Só INSERT:
-- ninguém pelo navegador grava; a Edge Function fiscal-termos-aceitar (service
-- role) só tem SELECT e INSERT — nem ela tem UPDATE/DELETE. O texto e a versão
-- vivem em UM arquivo (supabase/functions/_shared/fiscal/termosFiscais.ts):
-- mudar o texto muda o hash e exige novo aceite.
--
-- fiscal_meu_aceite_termos(): o último aceite de quem está logado (versão,
-- hash, data). A comparação com a versão atual fica no app/função, que são os
-- donos do texto (o banco não guarda o texto, só o hash aceito).
--
-- Ainda NÃO é exigido por nenhuma função (entra na D3/D5).
--
-- Também corrige a D1: o "Começar do zero" (zerar_meus_dados) recusa quem tem
-- linha em tabela com user_id fora de _zerar_catalogo(). fiscal_lojas_liberadas
-- (D1) e fiscal_aceites (aqui) entram como MANTER (ficam sempre). Sem isso, uma
-- loja liberada não conseguiria usar o "Começar do zero".
--
-- Idempotente. Aplicar À MÃO no SQL Editor. NUNCA `supabase db push`.
-- =====================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.fiscal_aceites (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  versao       text NOT NULL CHECK (length(versao) BETWEEN 1 AND 64),
  hash_sha256  text NOT NULL CHECK (hash_sha256 ~ '^[0-9a-f]{64}$'),
  aceito_em    timestamptz NOT NULL DEFAULT now(),
  user_agent   text CHECK (user_agent IS NULL OR length(user_agent) <= 512),
  CONSTRAINT uq_fiscal_aceites_usuario_versao UNIQUE (user_id, versao, hash_sha256)
);

COMMENT ON TABLE public.fiscal_aceites IS
  'Aceites dos termos de responsabilidade fiscal (Parte D). Só INSERT pela Edge Function fiscal-termos-aceitar; sem UPDATE/DELETE para ninguém além do dono do banco.';

CREATE INDEX IF NOT EXISTS idx_fiscal_aceites_user_aceito ON public.fiscal_aceites (user_id, aceito_em DESC);

ALTER TABLE public.fiscal_aceites ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.fiscal_aceites FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.fiscal_aceites TO authenticated;
GRANT SELECT, INSERT ON public.fiscal_aceites TO service_role;

DROP POLICY IF EXISTS "dono ve os proprios aceites fiscais" ON public.fiscal_aceites;
CREATE POLICY "dono ve os proprios aceites fiscais"
  ON public.fiscal_aceites FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "admin ve aceites fiscais" ON public.fiscal_aceites;
CREATE POLICY "admin ve aceites fiscais"
  ON public.fiscal_aceites FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- Último aceite de quem está logado (nunca de outro usuário).
CREATE OR REPLACE FUNCTION public.fiscal_meu_aceite_termos()
RETURNS TABLE (versao text, hash_sha256 text, aceito_em timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT a.versao, a.hash_sha256, a.aceito_em
    FROM public.fiscal_aceites a
    WHERE a.user_id = auth.uid()
    ORDER BY a.aceito_em DESC
    LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.fiscal_meu_aceite_termos() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_meu_aceite_termos() TO authenticated;

-- ---------------------------------------------------------------------
-- "Começar do zero": fiscal_lojas_liberadas (D1) e fiscal_aceites como MANTER.
-- REMENDO da função EM VIGOR (pg_get_functiondef), como em 20261204120000:
-- entram 2 linhas logo depois da de fiscal_uso_mensal (1070):
--   (1071, 'MANTER', NULL, 'public.fiscal_lojas_liberadas', 'user_id = $1'),
--   (1072, 'MANTER', NULL, 'public.fiscal_aceites',         'user_id = $1'),
-- Sem _zerar_catalogo() no banco: só avisa. Já remendado: só avisa.
-- ---------------------------------------------------------------------
DO $remendo$
DECLARE
  v_def     text;
  v_novo    text;
  v_antes   int;
  v_depois  int;
  v_ancoras int;
  c_ancora  constant text :=
    '(\(1070,\s*''MANTER'',\s*NULL,\s*''public\.fiscal_uso_mensal'',\s*''user_id = \$1''\),)';
  c_inserir constant text :=
    E'\\1\n    -- fiscal (Parte D): liberação pelo admin e aceite dos termos ficam sempre'
    || E'\n    (1071, ''MANTER'', NULL, ''public.fiscal_lojas_liberadas'', ''user_id = $1''),'
    || E'\n    (1072, ''MANTER'', NULL, ''public.fiscal_aceites'',         ''user_id = $1''),';
BEGIN
  IF to_regprocedure('public._zerar_catalogo()') IS NULL THEN
    RAISE NOTICE '_zerar_catalogo() não existe neste banco; remendo ignorado';
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM public._zerar_catalogo() c
              WHERE c.tabela IN ('public.fiscal_lojas_liberadas', 'public.fiscal_aceites')) THEN
    RAISE NOTICE '_zerar_catalogo já tem as tabelas fiscais da Parte D; remendo ignorado';
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM public._zerar_catalogo() c WHERE c.ordem IN (1071, 1072)) THEN
    RAISE EXCEPTION '_zerar_catalogo já usa a ordem 1071 ou 1072: conferir antes de aplicar';
  END IF;

  SELECT count(*) INTO v_antes FROM public._zerar_catalogo();

  v_def := pg_get_functiondef('public._zerar_catalogo()'::regprocedure);
  SELECT count(*) INTO v_ancoras FROM regexp_matches(v_def, c_ancora, 'g');
  IF v_ancoras <> 1 THEN
    RAISE EXCEPTION '_zerar_catalogo: linha 1070 (fiscal_uso_mensal) encontrada % vezes (esperado 1)', v_ancoras;
  END IF;

  v_novo := regexp_replace(v_def, c_ancora, c_inserir);
  EXECUTE v_novo;  -- CREATE OR REPLACE da própria definição + 2 linhas

  SELECT count(*) INTO v_depois FROM public._zerar_catalogo();
  IF v_depois <> v_antes + 2 THEN
    RAISE EXCEPTION '_zerar_catalogo: % linhas depois (esperado %)', v_depois, v_antes + 2;
  END IF;
  IF (SELECT count(DISTINCT ordem) FROM public._zerar_catalogo()) <> v_depois THEN
    RAISE EXCEPTION '_zerar_catalogo: ordem repetida depois do remendo';
  END IF;

  EXECUTE 'REVOKE ALL ON FUNCTION public._zerar_catalogo() FROM PUBLIC, anon, authenticated';
END
$remendo$;

COMMIT;
