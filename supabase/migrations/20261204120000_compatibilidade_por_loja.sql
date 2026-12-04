-- =====================================================================
-- Compatibilidade de películas e vidros POR LOJA
--
-- Cada loja cadastra os próprios grupos/modelos, que só ela enxerga. As
-- tabelas oficiais (grupos_compatibilidade_pelicula e
-- grupo_compatibilidade_modelos) NÃO são alteradas.
--
--   compatibilidade_grupos_loja   (id, loja_user_id, nome, tipo, criado_em, criado_por)
--   compatibilidade_modelos_loja  (id, grupo_id → grupo da loja ON DELETE CASCADE,
--                                  marca, modelo, UNIQUE(grupo_id, marca, modelo))
--
--   - loja_user_id = dono da loja (mesmo conceito de loja_funcionarios.loja_user_id)
--   - LÊ: o dono e os funcionários ATIVOS dele (public.is_funcionario_of, a
--     mesma função das outras tabelas da loja); GRAVA: só o dono
--   - modelos: a checagem olha o grupo pai por função SECURITY DEFINER
--     (compat_loja_pode_ler_grupo / compat_loja_pode_gravar_grupo), sem
--     recursão de RLS; EXECUTE negado a anon
--   - limites no BANCO (trigger): 200 grupos por loja, 50 modelos por grupo;
--     textos com trim, não vazios, nome até 80, marca/modelo até 60
--   - "Começar do zero": as duas tabelas entram no _zerar_catalogo() como
--     MANTER (configuração da loja, como catalogo_dispositivos_custom). Sem
--     isso o zerar recusaria (tabela_nao_classificada) quem tiver grupo próprio.
--
-- Idempotente, numa transação só. O app publicado antes desta migration
-- continua só com os dados oficiais (o botão "Adicionar compatibilidade" não
-- aparece enquanto as tabelas não existem).
-- DIAGNÓSTICO: scripts/compatibilidade-por-loja/1-diagnostico-antes.sql
-- CONFERÊNCIA: scripts/compatibilidade-por-loja/3-verificacao.sql
-- ROLLBACK:    scripts/compatibilidade-por-loja/4-rollback.sql
-- TESTE (PGlite): scripts/compatibilidade-por-loja/teste-pglite.mjs
-- NUNCA `supabase db push` (o histórico de migrations da produção para em 20260606000001).
-- =====================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- BLOCO 1 — tabelas e índices
CREATE TABLE IF NOT EXISTS public.compatibilidade_grupos_loja (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  loja_user_id  uuid NOT NULL DEFAULT auth.uid(),
  nome          text NOT NULL,
  tipo          text NOT NULL DEFAULT 'pelicula',
  criado_em     timestamptz NOT NULL DEFAULT now(),
  criado_por    uuid DEFAULT auth.uid(),
  CONSTRAINT compat_grupos_loja_tipo CHECK (tipo IN ('pelicula', 'vidro')),
  CONSTRAINT compat_grupos_loja_nome CHECK (nome = btrim(nome) AND char_length(nome) BETWEEN 1 AND 80)
);
COMMENT ON TABLE public.compatibilidade_grupos_loja IS
  'Grupos de compatibilidade de película/vidro cadastrados pela própria loja (loja_user_id = dono). Só a loja enxerga; os oficiais ficam em grupos_compatibilidade_pelicula.';

CREATE TABLE IF NOT EXISTS public.compatibilidade_modelos_loja (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grupo_id  uuid NOT NULL REFERENCES public.compatibilidade_grupos_loja (id) ON DELETE CASCADE,
  marca     text NOT NULL,
  modelo    text NOT NULL,
  CONSTRAINT compat_modelos_loja_unico UNIQUE (grupo_id, marca, modelo),
  CONSTRAINT compat_modelos_loja_marca CHECK (marca = btrim(marca) AND char_length(marca) BETWEEN 1 AND 60),
  CONSTRAINT compat_modelos_loja_modelo CHECK (modelo = btrim(modelo) AND char_length(modelo) BETWEEN 1 AND 60)
);
COMMENT ON TABLE public.compatibilidade_modelos_loja IS
  'Modelos (marca/modelo) dos grupos de compatibilidade da própria loja.';

CREATE INDEX IF NOT EXISTS compat_grupos_loja_loja_tipo_idx
  ON public.compatibilidade_grupos_loja (loja_user_id, tipo);
-- (grupo_id) já é coberto pelo índice do UNIQUE (grupo_id, marca, modelo).

-- BLOCO 2 — textos e limites (BEFORE INSERT/UPDATE)
-- SECURITY DEFINER: conta TODOS os grupos/modelos da loja, sem depender da RLS
-- de quem grava. O advisory lock por loja/grupo evita que duas gravações
-- simultâneas passem juntas do limite.
CREATE OR REPLACE FUNCTION public.compat_loja_grupos_validar()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total int;
BEGIN
  NEW.nome := btrim(coalesce(NEW.nome, ''));
  IF NEW.nome = '' THEN
    RAISE EXCEPTION 'O nome do grupo não pode ficar vazio.'
      USING ERRCODE = 'check_violation', HINT = 'compatibilidade_loja';
  END IF;
  IF char_length(NEW.nome) > 80 THEN
    RAISE EXCEPTION 'O nome do grupo pode ter no máximo 80 caracteres.'
      USING ERRCODE = 'check_violation', HINT = 'compatibilidade_loja';
  END IF;

  IF TG_OP = 'INSERT' OR NEW.loja_user_id IS DISTINCT FROM OLD.loja_user_id THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('compat_loja_grupos:' || NEW.loja_user_id::text, 0));
    SELECT count(*) INTO v_total
      FROM public.compatibilidade_grupos_loja
     WHERE loja_user_id = NEW.loja_user_id;
    IF v_total >= 200 THEN
      RAISE EXCEPTION 'Limite de 200 grupos por loja atingido.'
        USING ERRCODE = 'check_violation', HINT = 'compatibilidade_loja';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.compat_loja_modelos_validar()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total int;
BEGIN
  NEW.marca := btrim(coalesce(NEW.marca, ''));
  NEW.modelo := btrim(coalesce(NEW.modelo, ''));
  IF NEW.marca = '' OR NEW.modelo = '' THEN
    RAISE EXCEPTION 'Marca e modelo não podem ficar vazios.'
      USING ERRCODE = 'check_violation', HINT = 'compatibilidade_loja';
  END IF;
  IF char_length(NEW.marca) > 60 OR char_length(NEW.modelo) > 60 THEN
    RAISE EXCEPTION 'Marca e modelo podem ter no máximo 60 caracteres cada.'
      USING ERRCODE = 'check_violation', HINT = 'compatibilidade_loja';
  END IF;

  IF TG_OP = 'INSERT' OR NEW.grupo_id IS DISTINCT FROM OLD.grupo_id THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('compat_loja_modelos:' || NEW.grupo_id::text, 0));
    SELECT count(*) INTO v_total
      FROM public.compatibilidade_modelos_loja
     WHERE grupo_id = NEW.grupo_id;
    IF v_total >= 50 THEN
      RAISE EXCEPTION 'Limite de 50 modelos por grupo atingido.'
        USING ERRCODE = 'check_violation', HINT = 'compatibilidade_loja';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.compat_loja_grupos_validar() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.compat_loja_modelos_validar() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS compat_loja_grupos_validar ON public.compatibilidade_grupos_loja;
CREATE TRIGGER compat_loja_grupos_validar
  BEFORE INSERT OR UPDATE ON public.compatibilidade_grupos_loja
  FOR EACH ROW EXECUTE FUNCTION public.compat_loja_grupos_validar();

DROP TRIGGER IF EXISTS compat_loja_modelos_validar ON public.compatibilidade_modelos_loja;
CREATE TRIGGER compat_loja_modelos_validar
  BEFORE INSERT OR UPDATE ON public.compatibilidade_modelos_loja
  FOR EACH ROW EXECUTE FUNCTION public.compat_loja_modelos_validar();

-- BLOCO 3 — checagem do grupo pai para os modelos (sem recursão de RLS)
-- Devolvem só true/false (nunca o dono do grupo): quem não é da loja não
-- descobre nada além de "não pode".
CREATE OR REPLACE FUNCTION public.compat_loja_pode_ler_grupo(p_grupo_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.compatibilidade_grupos_loja g
     WHERE g.id = p_grupo_id
       AND (g.loja_user_id = auth.uid() OR public.is_funcionario_of(g.loja_user_id))
  )
$$;

CREATE OR REPLACE FUNCTION public.compat_loja_pode_gravar_grupo(p_grupo_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.compatibilidade_grupos_loja g
     WHERE g.id = p_grupo_id
       AND g.loja_user_id = auth.uid()
  )
$$;

REVOKE ALL ON FUNCTION public.compat_loja_pode_ler_grupo(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.compat_loja_pode_gravar_grupo(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compat_loja_pode_ler_grupo(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.compat_loja_pode_gravar_grupo(uuid) TO authenticated;

-- BLOCO 4 — RLS e GRANTs
ALTER TABLE public.compatibilidade_grupos_loja ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compatibilidade_modelos_loja ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.compatibilidade_grupos_loja FROM PUBLIC, anon;
REVOKE ALL ON public.compatibilidade_modelos_loja FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.compatibilidade_grupos_loja TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.compatibilidade_modelos_loja TO authenticated;
GRANT ALL ON public.compatibilidade_grupos_loja TO service_role;
GRANT ALL ON public.compatibilidade_modelos_loja TO service_role;

DROP POLICY IF EXISTS "compat_grupos_loja_select" ON public.compatibilidade_grupos_loja;
DROP POLICY IF EXISTS "compat_grupos_loja_insert" ON public.compatibilidade_grupos_loja;
DROP POLICY IF EXISTS "compat_grupos_loja_update" ON public.compatibilidade_grupos_loja;
DROP POLICY IF EXISTS "compat_grupos_loja_delete" ON public.compatibilidade_grupos_loja;

CREATE POLICY "compat_grupos_loja_select" ON public.compatibilidade_grupos_loja
  FOR SELECT TO authenticated
  USING (loja_user_id = auth.uid() OR public.is_funcionario_of(loja_user_id));
CREATE POLICY "compat_grupos_loja_insert" ON public.compatibilidade_grupos_loja
  FOR INSERT TO authenticated
  WITH CHECK (loja_user_id = auth.uid());
CREATE POLICY "compat_grupos_loja_update" ON public.compatibilidade_grupos_loja
  FOR UPDATE TO authenticated
  USING (loja_user_id = auth.uid())
  WITH CHECK (loja_user_id = auth.uid());
CREATE POLICY "compat_grupos_loja_delete" ON public.compatibilidade_grupos_loja
  FOR DELETE TO authenticated
  USING (loja_user_id = auth.uid());

DROP POLICY IF EXISTS "compat_modelos_loja_select" ON public.compatibilidade_modelos_loja;
DROP POLICY IF EXISTS "compat_modelos_loja_insert" ON public.compatibilidade_modelos_loja;
DROP POLICY IF EXISTS "compat_modelos_loja_update" ON public.compatibilidade_modelos_loja;
DROP POLICY IF EXISTS "compat_modelos_loja_delete" ON public.compatibilidade_modelos_loja;

CREATE POLICY "compat_modelos_loja_select" ON public.compatibilidade_modelos_loja
  FOR SELECT TO authenticated
  USING (public.compat_loja_pode_ler_grupo(grupo_id));
CREATE POLICY "compat_modelos_loja_insert" ON public.compatibilidade_modelos_loja
  FOR INSERT TO authenticated
  WITH CHECK (public.compat_loja_pode_gravar_grupo(grupo_id));
CREATE POLICY "compat_modelos_loja_update" ON public.compatibilidade_modelos_loja
  FOR UPDATE TO authenticated
  USING (public.compat_loja_pode_gravar_grupo(grupo_id))
  WITH CHECK (public.compat_loja_pode_gravar_grupo(grupo_id));
CREATE POLICY "compat_modelos_loja_delete" ON public.compatibilidade_modelos_loja
  FOR DELETE TO authenticated
  USING (public.compat_loja_pode_gravar_grupo(grupo_id));

-- BLOCO 5 — "Começar do zero": as duas tabelas no _zerar_catalogo() (MANTER)
-- REMENDO da função EM VIGOR (pg_get_functiondef), como em 20261125120200:
-- entram 2 linhas logo depois da de catalogo_dispositivos_custom (1530):
--   (1600, 'MANTER', NULL, 'public.compatibilidade_grupos_loja',  'loja_user_id = $1'),
--   (1610, 'MANTER', NULL, 'public.compatibilidade_modelos_loja', 'grupo_id IN (SELECT id FROM public.compatibilidade_grupos_loja WHERE loja_user_id = $1)'),
-- Sem _zerar_catalogo() no banco: só avisa. Já remendado: só avisa.
DO $remendo$
DECLARE
  v_def     text;
  v_novo    text;
  v_antes   int;
  v_depois  int;
  v_ancoras int;
  c_ancora  constant text :=
    '(\(1530,\s*''MANTER'',\s*NULL,\s*''public\.catalogo_dispositivos_custom'',\s*''user_id = \$1''\),)';
  c_inserir constant text :=
    E'\\1\n    -- compatibilidade de películas/vidros da própria loja: configuração, fica sempre'
    || E'\n    (1600, ''MANTER'', NULL, ''public.compatibilidade_grupos_loja'',  ''loja_user_id = $1''),'
    || E'\n    (1610, ''MANTER'', NULL, ''public.compatibilidade_modelos_loja'', ''grupo_id IN (SELECT id FROM public.compatibilidade_grupos_loja WHERE loja_user_id = $1)''),';
BEGIN
  IF to_regprocedure('public._zerar_catalogo()') IS NULL THEN
    RAISE NOTICE '_zerar_catalogo() não existe neste banco; remendo ignorado';
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM public._zerar_catalogo() c
              WHERE c.tabela IN ('public.compatibilidade_grupos_loja', 'public.compatibilidade_modelos_loja')) THEN
    RAISE NOTICE '_zerar_catalogo já tem as tabelas de compatibilidade da loja; remendo ignorado';
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM public._zerar_catalogo() c WHERE c.ordem IN (1600, 1610)) THEN
    RAISE EXCEPTION '_zerar_catalogo já usa a ordem 1600 ou 1610: conferir antes de aplicar';
  END IF;

  SELECT count(*) INTO v_antes FROM public._zerar_catalogo();

  v_def := pg_get_functiondef('public._zerar_catalogo()'::regprocedure);
  SELECT count(*) INTO v_ancoras FROM regexp_matches(v_def, c_ancora, 'g');
  IF v_ancoras <> 1 THEN
    RAISE EXCEPTION '_zerar_catalogo: linha 1530 (catalogo_dispositivos_custom) encontrada % vezes (esperado 1)', v_ancoras;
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
