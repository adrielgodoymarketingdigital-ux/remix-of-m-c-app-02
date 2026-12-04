-- NÃO RODE, só em emergência.
--
-- Compatibilidade por loja — 4) ROLLBACK
-- Desfaz o 2-aplicar.sql: tira as 2 linhas do _zerar_catalogo(), as policies,
-- os triggers, as 4 funções e as 2 tabelas novas.
--
-- ATENÇÃO: apagar as tabelas APAGA DE VEZ todos os grupos e modelos que os
-- clientes cadastraram para a própria loja. Não há como recuperar depois.
-- Se o problema for só no app, prefira voltar o front (o app antigo ignora
-- estas tabelas) e deixar o banco como está.
--
-- As tabelas oficiais (grupos_compatibilidade_pelicula e
-- grupo_compatibilidade_modelos) não são tocadas.
-- Idempotente: pode rodar de novo sem erro.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- 1) "Começar do zero": tira as 2 linhas (e o comentário) do _zerar_catalogo()
--    ANTES de apagar as tabelas (o zerar não pode listar tabela inexistente).
DO $desfaz$
DECLARE
  v_def    text;
  v_novo   text;
  v_antes  int;
  v_depois int;
BEGIN
  IF to_regprocedure('public._zerar_catalogo()') IS NULL THEN
    RETURN;
  END IF;
  v_def := pg_get_functiondef('public._zerar_catalogo()'::regprocedure);
  IF v_def !~ 'public\.compatibilidade_(grupos|modelos)_loja' THEN
    RAISE NOTICE '_zerar_catalogo sem as tabelas de compatibilidade da loja; nada a tirar';
    RETURN;
  END IF;
  SELECT count(*) INTO v_antes FROM public._zerar_catalogo();

  v_novo := regexp_replace(v_def,
    E'\\n[ \\t]*-- compatibilidade de películas/vidros da própria loja: configuração, fica sempre', '', 'g');
  v_novo := regexp_replace(v_novo,
    E'\\n[ \\t]*\\(16[01]0, ''MANTER'', NULL, ''public\\.compatibilidade_(grupos|modelos)_loja''[^\\n]*', '', 'g');
  EXECUTE v_novo;

  SELECT count(*) INTO v_depois FROM public._zerar_catalogo();
  IF v_depois <> v_antes - 2 THEN
    RAISE EXCEPTION '_zerar_catalogo: % linhas depois (esperado %)', v_depois, v_antes - 2;
  END IF;
  EXECUTE 'REVOKE ALL ON FUNCTION public._zerar_catalogo() FROM PUBLIC, anon, authenticated';
END
$desfaz$;

-- 2) policies e triggers (só se a tabela existir)
DO $desfaz$
BEGIN
  IF to_regclass('public.compatibilidade_modelos_loja') IS NOT NULL THEN
    DROP POLICY IF EXISTS "compat_modelos_loja_select" ON public.compatibilidade_modelos_loja;
    DROP POLICY IF EXISTS "compat_modelos_loja_insert" ON public.compatibilidade_modelos_loja;
    DROP POLICY IF EXISTS "compat_modelos_loja_update" ON public.compatibilidade_modelos_loja;
    DROP POLICY IF EXISTS "compat_modelos_loja_delete" ON public.compatibilidade_modelos_loja;
    DROP TRIGGER IF EXISTS compat_loja_modelos_validar ON public.compatibilidade_modelos_loja;
  END IF;
  IF to_regclass('public.compatibilidade_grupos_loja') IS NOT NULL THEN
    DROP POLICY IF EXISTS "compat_grupos_loja_select" ON public.compatibilidade_grupos_loja;
    DROP POLICY IF EXISTS "compat_grupos_loja_insert" ON public.compatibilidade_grupos_loja;
    DROP POLICY IF EXISTS "compat_grupos_loja_update" ON public.compatibilidade_grupos_loja;
    DROP POLICY IF EXISTS "compat_grupos_loja_delete" ON public.compatibilidade_grupos_loja;
    DROP TRIGGER IF EXISTS compat_loja_grupos_validar ON public.compatibilidade_grupos_loja;
  END IF;
END
$desfaz$;

-- 3) tabelas (APAGA os dados cadastrados pelas lojas) — modelos antes dos grupos
DROP TABLE IF EXISTS public.compatibilidade_modelos_loja;
DROP TABLE IF EXISTS public.compatibilidade_grupos_loja;

-- 4) funções
DROP FUNCTION IF EXISTS public.compat_loja_pode_ler_grupo(uuid);
DROP FUNCTION IF EXISTS public.compat_loja_pode_gravar_grupo(uuid);
DROP FUNCTION IF EXISTS public.compat_loja_grupos_validar();
DROP FUNCTION IF EXISTS public.compat_loja_modelos_validar();

COMMIT;
