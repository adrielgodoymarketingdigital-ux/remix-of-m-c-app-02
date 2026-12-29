-- =====================================================================
-- Funcionário (comissão) na VENDA AVULSA e no SERVIÇO AVULSO.
--
-- Aplicar à mão no SQL Editor, ANTES do front. NUNCA `supabase db push`.
-- Idempotente: pode rodar de novo sem efeito.
--
-- O que faz, em vendas_avulsas e servicos_avulsos:
--   1. coluna funcionario_id uuid NULL → loja_funcionarios(id), ON DELETE SET NULL
--      (registros antigos ficam NULL = sem funcionário e sem comissão);
--   2. índice por funcionário e data;
--   3. trava: o funcionário tem de ser DA MESMA LOJA do registro
--      (loja_funcionarios.loja_user_id = user_id). Vale por qualquer caminho.
-- As policies (RLS) das duas tabelas NÃO mudam.
--
-- ROLLBACK (voltar o front ANTES; a última parte apaga os vínculos gravados):
--   BEGIN;
--   DROP TRIGGER IF EXISTS vendas_avulsas_validar_funcionario ON public.vendas_avulsas;
--   DROP TRIGGER IF EXISTS servicos_avulsos_validar_funcionario ON public.servicos_avulsos;
--   DROP FUNCTION IF EXISTS public.avulsos_validar_funcionario();
--   ALTER TABLE public.vendas_avulsas   DROP COLUMN IF EXISTS funcionario_id;
--   ALTER TABLE public.servicos_avulsos DROP COLUMN IF EXISTS funcionario_id;
--   NOTIFY pgrst, 'reload schema';
--   COMMIT;
-- =====================================================================

BEGIN;

ALTER TABLE public.vendas_avulsas
  ADD COLUMN IF NOT EXISTS funcionario_id uuid NULL
  REFERENCES public.loja_funcionarios(id) ON DELETE SET NULL;

ALTER TABLE public.servicos_avulsos
  ADD COLUMN IF NOT EXISTS funcionario_id uuid NULL
  REFERENCES public.loja_funcionarios(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.vendas_avulsas.funcionario_id IS
  'Funcionário que ganha a comissão desta venda avulsa (regra de VENDA). NULL = sem comissão.';
COMMENT ON COLUMN public.servicos_avulsos.funcionario_id IS
  'Funcionário que ganha a comissão deste serviço avulso (regra de SERVIÇO). NULL = sem comissão.';

CREATE INDEX IF NOT EXISTS idx_vendas_avulsas_funcionario_id
  ON public.vendas_avulsas (funcionario_id, created_at) WHERE funcionario_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_servicos_avulsos_funcionario_id
  ON public.servicos_avulsos (funcionario_id, created_at) WHERE funcionario_id IS NOT NULL;

-- SECURITY DEFINER só para enxergar loja_funcionarios independentemente do RLS
-- de quem grava; a função não devolve dado nenhum, só aceita ou recusa.
CREATE OR REPLACE FUNCTION public.avulsos_validar_funcionario()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.funcionario_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.loja_funcionarios lf
     WHERE lf.id = NEW.funcionario_id
       AND lf.loja_user_id = NEW.user_id
  ) THEN
    RAISE EXCEPTION 'Funcionário não pertence a esta loja'
      USING ERRCODE = 'AV001';
  END IF;

  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION public.avulsos_validar_funcionario() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
     WHERE tgname = 'vendas_avulsas_validar_funcionario'
       AND tgrelid = 'public.vendas_avulsas'::regclass
  ) THEN
    CREATE TRIGGER vendas_avulsas_validar_funcionario
      BEFORE INSERT OR UPDATE OF funcionario_id, user_id ON public.vendas_avulsas
      FOR EACH ROW EXECUTE FUNCTION public.avulsos_validar_funcionario();
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
     WHERE tgname = 'servicos_avulsos_validar_funcionario'
       AND tgrelid = 'public.servicos_avulsos'::regclass
  ) THEN
    CREATE TRIGGER servicos_avulsos_validar_funcionario
      BEFORE INSERT OR UPDATE OF funcionario_id, user_id ON public.servicos_avulsos
      FOR EACH ROW EXECUTE FUNCTION public.avulsos_validar_funcionario();
  END IF;
END
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
