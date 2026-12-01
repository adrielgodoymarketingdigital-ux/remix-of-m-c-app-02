-- =====================================================================
-- Limite de dispositivos: a exclusão permanente não devolve mais a vaga
-- (BLOCO 1 de 3 — rodar sozinho no SQL Editor; NUNCA `supabase db push`)
--
-- O limite do plano conta as linhas de `dispositivos` do user_id (inclusive
-- vendidos e na lixeira) + os "fantasmas" de cota_registros_apagados. Até aqui
-- só o "Começar do zero" gravava fantasma; o DELETE de um aparelho avulso
-- (lixeira › Excluir permanentemente) apagava a linha e a vaga voltava.
--
-- Agora um trigger BEFORE DELETE em `dispositivos` grava UM fantasma
-- (tipo 'dispositivo', mesmo user_id, criado_em = created_at ORIGINAL do
-- aparelho, igual ao "Começar do zero"), por qualquer caminho de exclusão.
-- NÃO grava quando:
--   a) o aparelho foi cadastrado há menos de 30 min (carência: cadastro
--      errado/duplicado não custa vaga) — constante c_carencia abaixo;
--   b) a exclusão é do "Começar do zero": a execução já gravou o fantasma de
--      cada aparelho antes de apagar. Reconhecida pela linha que a própria
--      zerar_meus_dados_executar grava em zerar_dados_execucoes NA MESMA
--      transação (executado_em = now(), o default da coluna). A função de
--      zerar NÃO muda;
--   c) o dono não existe mais em auth.users (apagar a conta: o CASCADE de
--      auth.users apaga os aparelhos e o fantasma não teria dono).
-- O INSERT fica num bloco com EXCEPTION: se der qualquer erro, avisa
-- (WARNING) e a exclusão segue. O trigger nunca derruba uma exclusão.
--
-- Sem retroativo: nada é gravado para exclusões antigas; ninguém muda de
-- contagem ao aplicar (só exclusões a partir daqui geram fantasma).
-- Mover para a lixeira (UPDATE deleted_at) não é DELETE: não gera fantasma.
--
-- Depois deste bloco:  scripts/limite-dispositivos-apagados/bloco-3-verificar.sql
--                      scripts/limite-dispositivos-apagados/bloco-4-teste-rollback.sql
-- (não existe bloco 2: zerar_meus_dados_executar fica como está)
--
-- ROLLBACK DE EMERGÊNCIA (NÃO RODE, só em emergência) — também em
-- scripts/limite-dispositivos-apagados/rollback-emergencia.sql:
--   BEGIN;
--   SET LOCAL lock_timeout = '5s';
--   DROP TRIGGER IF EXISTS trg_dispositivos_fantasma_cota ON public.dispositivos;
--   DROP FUNCTION IF EXISTS public.dispositivos_fantasma_cota();
--   COMMIT;
--   Os fantasmas já gravados ficam (contam no limite). Para tirá-los também,
--   ver o passo 2 (opcional) de rollback-emergencia.sql.
-- =====================================================================

BEGIN;

-- CREATE TRIGGER pede trava em `dispositivos`: se houver fila, desiste em
-- 5 s em vez de segurar o cadastro de aparelhos de todo mundo. Rodar de novo.
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.dispositivos_fantasma_cota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  -- Carência: aparelho cadastrado há MENOS que isto sai sem custar vaga.
  -- (o app mostra a mesma regra: CARENCIA_FANTASMA_MINUTOS em
  --  src/lib/dispositivos/exclusaoPermanente.ts — mudar os dois juntos)
  c_carencia constant interval := interval '30 minutes';
BEGIN
  -- a) carência (sem data: conta, como o aparelho vivo sem data conta no total)
  IF OLD.created_at IS NOT NULL AND OLD.created_at > now() - c_carencia THEN
    RETURN OLD;
  END IF;

  -- b) "Começar do zero": a execução desta transação já gravou o fantasma
  IF EXISTS (SELECT 1 FROM public.zerar_dados_execucoes e
              WHERE e.user_id = OLD.user_id AND e.executado_em = now()) THEN
    RETURN OLD;
  END IF;

  -- c) conta sendo apagada (cascade de auth.users)
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.user_id) THEN
    RETURN OLD;
  END IF;

  BEGIN
    INSERT INTO public.cota_registros_apagados (user_id, tipo, criado_em)
    VALUES (OLD.user_id, 'dispositivo', OLD.created_at);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'dispositivos_fantasma_cota: fantasma não gravado para o aparelho % (%): %',
      OLD.id, SQLSTATE, SQLERRM;
  END;
  RETURN OLD;
END
$fn$;

COMMENT ON FUNCTION public.dispositivos_fantasma_cota() IS
  'Exclusão permanente de aparelho não devolve vaga do plano: grava fantasma em cota_registros_apagados '
  '(carência de 30 min; ignora o Começar do zero, que já grava o seu; ignora conta sendo apagada). '
  'Migration 20261201120000.';

-- Função de trigger: ninguém chama direto.
REVOKE ALL ON FUNCTION public.dispositivos_fantasma_cota() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_dispositivos_fantasma_cota ON public.dispositivos;
CREATE TRIGGER trg_dispositivos_fantasma_cota
  BEFORE DELETE ON public.dispositivos
  FOR EACH ROW
  EXECUTE FUNCTION public.dispositivos_fantasma_cota();

COMMIT;
