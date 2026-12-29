-- =====================================================================
-- Fiscal 7 (D): cópia privada do XML e do PDF das notas, por loja
-- =====================================================================
-- Aplicar à mão no SQL Editor, ANTES do deploy das funções e do front.
-- Idempotente: pode rodar duas vezes. Nada é apagado nem alterado no que existe.
-- NUNCA `supabase db push`.
--
-- 1) Bucket PRIVADO notas-fiscais-arquivos (10 MB; só XML e PDF).
--    Caminho: <user_id da loja>/<nota_id>/<tipo>.xml|pdf
-- 2) Tabela notas_fiscais_arquivos: um registro por arquivo guardado, com tamanho
--    e SHA-256. UNIQUE (nota_id, tipo).
-- 3) RLS: dono e funcionários leem só os da própria loja; escrita só pela service
--    role (Edge Functions). anon não acessa nada.
-- 4) storage.objects: leitura só do dono/funcionário da loja do prefixo do caminho;
--    nenhuma escrita, atualização ou remoção pelo navegador.
-- 5) "Começar do zero" (_zerar_catalogo): MANTER, igual a notas_fiscais.
--
-- O bucket notas-fiscais e as colunas xml_url/pdf_url da fase 4 continuam como estão.
--
-- ROLLBACK (só DEPOIS de voltar o front e as funções; rodar à mão):
--   O caminho seguro é deixar tudo como está: o código antigo não usa nada daqui.
--   Para também fechar a leitura pelo navegador:
--     DROP POLICY IF EXISTS "loja le os arquivos das proprias notas" ON storage.objects;
--     REVOKE SELECT ON public.notas_fiscais_arquivos FROM authenticated;
--   NÃO apague o bucket nem a tabela: são a cópia fiscal da loja. A linha do
--   _zerar_catalogo pode ficar enquanto a tabela existir.
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

-- ---------------------------------------------------------------------
-- 1) Bucket privado
-- ---------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'notas-fiscais-arquivos',
  'notas-fiscais-arquivos',
  false,
  10485760,
  ARRAY['application/xml', 'text/xml', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

DO $privado$
BEGIN
  IF EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'notas-fiscais-arquivos' AND public) THEN
    RAISE EXCEPTION 'bucket notas-fiscais-arquivos já existe e está PÚBLICO: conferir antes de aplicar';
  END IF;
END
$privado$;

-- ---------------------------------------------------------------------
-- 2) Tabela
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notas_fiscais_arquivos (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nota_id        uuid NOT NULL REFERENCES public.notas_fiscais(id) ON DELETE CASCADE,
  user_id        uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tipo           text NOT NULL CHECK (tipo IN ('xml', 'pdf', 'xml_cancelamento')),
  caminho        text NOT NULL,
  tamanho_bytes  integer NOT NULL CHECK (tamanho_bytes > 0 AND tamanho_bytes <= 10485760),
  sha256         text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  criado_em      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_notas_fiscais_arquivos_nota_tipo UNIQUE (nota_id, tipo),
  CONSTRAINT notas_fiscais_arquivos_caminho CHECK (
    caminho = user_id::text || '/' || nota_id::text || '/' || tipo || CASE WHEN tipo = 'pdf' THEN '.pdf' ELSE '.xml' END
  )
);

COMMENT ON TABLE public.notas_fiscais_arquivos IS
  'Cópia privada do XML/PDF das notas autorizadas e canceladas (bucket notas-fiscais-arquivos). Escrita só pela service role.';
COMMENT ON COLUMN public.notas_fiscais_arquivos.caminho IS
  'Caminho no bucket privado: <user_id>/<nota_id>/<tipo>.xml|pdf. Não é URL.';
COMMENT ON COLUMN public.notas_fiscais_arquivos.sha256 IS
  'SHA-256 (hex) do arquivo guardado, calculado no servidor.';

CREATE INDEX IF NOT EXISTS idx_notas_fiscais_arquivos_user ON public.notas_fiscais_arquivos (user_id);

-- ---------------------------------------------------------------------
-- 3) RLS e privilégios
-- ---------------------------------------------------------------------
ALTER TABLE public.notas_fiscais_arquivos ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.notas_fiscais_arquivos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.notas_fiscais_arquivos TO authenticated;
GRANT ALL ON public.notas_fiscais_arquivos TO service_role;

DROP POLICY IF EXISTS "dono e funcionarios veem arquivos das notas" ON public.notas_fiscais_arquivos;
CREATE POLICY "dono e funcionarios veem arquivos das notas"
  ON public.notas_fiscais_arquivos FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.is_funcionario_of(user_id));

-- ---------------------------------------------------------------------
-- 4) Storage: só leitura, pelo prefixo do caminho
-- ---------------------------------------------------------------------
-- O CASE evita converter para uuid um prefixo que não seja uuid (daria erro na consulta).
DROP POLICY IF EXISTS "loja le os arquivos das proprias notas" ON storage.objects;
CREATE POLICY "loja le os arquivos das proprias notas"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    CASE
      WHEN bucket_id = 'notas-fiscais-arquivos'
       AND split_part(name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN split_part(name, '/', 1)::uuid = auth.uid()
        OR public.is_funcionario_of(split_part(name, '/', 1)::uuid)
      ELSE false
    END
  );

-- ---------------------------------------------------------------------
-- 5) _zerar_catalogo: MANTER, logo depois de notas_fiscais (1540)
-- ---------------------------------------------------------------------
DO $remendo$
DECLARE
  v_def     text;
  v_antes   int;
  v_depois  int;
  v_ancoras int;
  c_ancora  constant text := '(\(1540,\s*''MANTER'',\s*NULL,\s*''public\.notas_fiscais'',\s*''user_id = \$1''\),)';
  c_inserir constant text :=
    E'\\1\n    (1541, ''MANTER'', NULL, ''public.notas_fiscais_arquivos'',       ''user_id = $1''),';
BEGIN
  IF to_regprocedure('public._zerar_catalogo()') IS NULL THEN
    RAISE NOTICE '_zerar_catalogo() não existe neste banco; remendo ignorado';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM public._zerar_catalogo() c WHERE c.tabela = 'public.notas_fiscais_arquivos') THEN
    RAISE NOTICE '_zerar_catalogo já tem notas_fiscais_arquivos; remendo ignorado';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM public._zerar_catalogo() c WHERE c.ordem = 1541) THEN
    RAISE EXCEPTION '_zerar_catalogo já usa a ordem 1541: conferir antes de aplicar';
  END IF;

  SELECT count(*) INTO v_antes FROM public._zerar_catalogo();
  v_def := pg_get_functiondef('public._zerar_catalogo()'::regprocedure);
  SELECT count(*) INTO v_ancoras FROM regexp_matches(v_def, c_ancora, 'g');
  IF v_ancoras <> 1 THEN
    RAISE EXCEPTION '_zerar_catalogo: linha 1540 (notas_fiscais) encontrada % vezes (esperado 1)', v_ancoras;
  END IF;

  EXECUTE regexp_replace(v_def, c_ancora, c_inserir);  -- CREATE OR REPLACE da própria definição + 1 linha

  SELECT count(*) INTO v_depois FROM public._zerar_catalogo();
  IF v_depois <> v_antes + 1 OR (SELECT count(DISTINCT ordem) FROM public._zerar_catalogo()) <> v_depois THEN
    RAISE EXCEPTION '_zerar_catalogo: % linhas depois (esperado %) ou ordem repetida', v_depois, v_antes + 1;
  END IF;

  EXECUTE 'REVOKE ALL ON FUNCTION public._zerar_catalogo() FROM PUBLIC, anon, authenticated';
END
$remendo$;

COMMIT;
