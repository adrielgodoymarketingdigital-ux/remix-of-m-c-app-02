-- =====================================================================
-- Fiscal: prazo de cancelamento das notas (aviso na tela) e hora real da autorização
-- =====================================================================
-- Aplicar à mão no SQL Editor. NUNCA `supabase db push`.
-- Idempotente: pode rodar duas vezes. Nenhum dado existente é alterado ou apagado.
--
-- 1) notas_fiscais.autorizada_em: hora REAL da autorização, devolvida pelo emissor
--    com fuso explícito. NULL nas notas antigas e quando o emissor não diz o fuso.
--    emitida_em continua como está.
-- 2) fiscal_prazos_cancelamento: prazo por tipo de nota e, se preciso, por UF.
--    Editável sem deploy. Só informa: nada no sistema bloqueia por causa dela.
-- 3) fiscal_prazo_cancelamento(nota): prazo da nota + hora do SERVIDOR. Roda com a RLS
--    de quem chama (só vê a nota quem já a vê hoje).
-- 4) "Começar do zero": a tabela não tem dono, então entra como GLOBAL (nunca é
--    apagada). autorizada_em segue notas_fiscais, que já é MANTER.
--
-- Para incluir um prazo estadual depois (só com a fonte oficial em mãos):
--   INSERT INTO public.fiscal_prazos_cancelamento (tipo, uf, minutos, fonte)
--   VALUES ('nfce', 'XX', 1440, 'norma da Sefaz-XX');
--
-- VOLTAR ATRÁS: não precisa. O código antigo não usa nada daqui, e o novo funciona sem
-- isto (mostra só o aviso genérico).
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

-- ---------------------------------------------------------------------
-- 1) Hora real da autorização
-- ---------------------------------------------------------------------
ALTER TABLE public.notas_fiscais ADD COLUMN IF NOT EXISTS autorizada_em timestamptz;

COMMENT ON COLUMN public.notas_fiscais.autorizada_em IS
  'Hora da autorização informada pelo emissor, só quando veio com fuso explícito. NULL = desconhecida (não usar emitida_em no lugar).';

-- ---------------------------------------------------------------------
-- 2) Prazos
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fiscal_prazos_cancelamento (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo        text NOT NULL CHECK (tipo IN ('nfce', 'nfe', 'nfse')),
  uf          text CHECK (uf ~ '^[A-Z]{2}$'),
  minutos     integer CHECK (minutos > 0),
  fonte       text NOT NULL,
  observacao  text,
  criado_em   timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.fiscal_prazos_cancelamento IS
  'Prazo normal de cancelamento por tipo de nota. Só informa na tela; nunca bloqueia. Cadastrar apenas o que estiver em fonte oficial.';
COMMENT ON COLUMN public.fiscal_prazos_cancelamento.uf IS 'NULL = vale para todo o país. Linha com a UF da loja tem preferência.';
COMMENT ON COLUMN public.fiscal_prazos_cancelamento.minutos IS 'NULL = sem prazo numérico (a tela não mostra tempo).';

CREATE UNIQUE INDEX IF NOT EXISTS uq_fiscal_prazos_cancelamento_tipo_uf
  ON public.fiscal_prazos_cancelamento (tipo, (COALESCE(uf, '')));

INSERT INTO public.fiscal_prazos_cancelamento (tipo, uf, minutos, fonte, observacao) VALUES
  ('nfce', NULL, 30,   'Ajuste SINIEF 19/2016, cláusula décima quinta (redação do Ajuste SINIEF 07/2018)', 'Regra nacional. O estado pode ter prazo próprio.'),
  ('nfe',  NULL, 1440, 'Ajuste SINIEF 07/2005, cláusula décima segunda', 'Regra nacional: 24 horas. O estado pode ter prazo próprio.'),
  ('nfse', NULL, NULL, 'Legislação de cada município', 'Sem prazo numérico: cada município define.')
ON CONFLICT DO NOTHING;

ALTER TABLE public.fiscal_prazos_cancelamento ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.fiscal_prazos_cancelamento FROM PUBLIC, anon, authenticated;
-- INSERT/UPDATE/DELETE passam pelas policies abaixo: só admin do MecApp.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.fiscal_prazos_cancelamento TO authenticated;
GRANT ALL ON public.fiscal_prazos_cancelamento TO service_role;

DO $policies$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'fiscal_prazos_cancelamento'
                 AND policyname = 'autenticados veem prazos de cancelamento') THEN
    CREATE POLICY "autenticados veem prazos de cancelamento"
      ON public.fiscal_prazos_cancelamento FOR SELECT TO authenticated
      USING (true);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'fiscal_prazos_cancelamento'
                 AND policyname = 'admin grava prazos de cancelamento') THEN
    CREATE POLICY "admin grava prazos de cancelamento"
      ON public.fiscal_prazos_cancelamento FOR ALL TO authenticated
      USING (public.has_role(auth.uid(), 'admin'))
      WITH CHECK (public.has_role(auth.uid(), 'admin'));
  END IF;
END
$policies$;

-- ---------------------------------------------------------------------
-- 3) Prazo da nota + hora do servidor
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiscal_prazo_cancelamento(p_nota_id uuid)
RETURNS TABLE (tipo text, autorizada_em timestamptz, minutos integer, agora timestamptz)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT n.tipo, n.autorizada_em, p.minutos, now()
    FROM public.notas_fiscais n
    LEFT JOIN LATERAL (
      -- Mesma linha da loja que a emissão usa: a matriz mais antiga.
      SELECT upper(btrim(c.estado)) AS uf
        FROM public.configuracoes_loja c
       WHERE c.user_id = n.user_id AND c.empresa_id IS NULL
       ORDER BY c.created_at
       LIMIT 1
    ) l ON true
    LEFT JOIN LATERAL (
      SELECT f.minutos
        FROM public.fiscal_prazos_cancelamento f
       WHERE f.tipo = n.tipo AND (f.uf IS NULL OR f.uf = l.uf)
       ORDER BY f.uf NULLS LAST
       LIMIT 1
    ) p ON true
   WHERE n.id = p_nota_id
$$;

COMMENT ON FUNCTION public.fiscal_prazo_cancelamento(uuid) IS
  'Prazo normal de cancelamento da nota e a hora do servidor, para o aviso da tela. Só leitura, com a RLS de quem chama.';

REVOKE ALL ON FUNCTION public.fiscal_prazo_cancelamento(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fiscal_prazo_cancelamento(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- 4) _zerar_catalogo: GLOBAL, ao lado de notas_fiscais_eventos (2140)
-- ---------------------------------------------------------------------
DO $remendo$
DECLARE
  v_def     text;
  v_antes   int;
  v_depois  int;
  v_ancoras int;
  c_ancora  constant text := '(\(2140,\s*''GLOBAL'',\s*NULL,\s*''public\.notas_fiscais_eventos'',\s*NULL\),)';
  c_inserir constant text := E'\\1\n    (2141, ''GLOBAL'', NULL, ''public.fiscal_prazos_cancelamento'',   NULL),';
BEGIN
  IF to_regprocedure('public._zerar_catalogo()') IS NULL THEN
    RAISE NOTICE '_zerar_catalogo() não existe neste banco; remendo ignorado';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM public._zerar_catalogo() c WHERE c.tabela = 'public.fiscal_prazos_cancelamento') THEN
    RAISE NOTICE '_zerar_catalogo já tem fiscal_prazos_cancelamento; remendo ignorado';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM public._zerar_catalogo() c WHERE c.ordem = 2141) THEN
    RAISE EXCEPTION '_zerar_catalogo já usa a ordem 2141: conferir antes de aplicar';
  END IF;

  SELECT count(*) INTO v_antes FROM public._zerar_catalogo();
  v_def := pg_get_functiondef('public._zerar_catalogo()'::regprocedure);
  SELECT count(*) INTO v_ancoras FROM regexp_matches(v_def, c_ancora, 'g');
  IF v_ancoras <> 1 THEN
    RAISE EXCEPTION '_zerar_catalogo: linha 2140 (notas_fiscais_eventos) encontrada % vezes (esperado 1)', v_ancoras;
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
