-- =====================================================================
-- ROLLBACK DE EMERGÊNCIA — NÃO RODE, só em emergência.
-- Desfaz o bloco 1 (20261201120000_limite_dispositivos_fantasma_exclusao.sql).
-- Não existe bloco 2: zerar_meus_dados_executar não foi alterada, nada a restaurar.
-- =====================================================================

-- PASSO 1 — tira o trigger e a função (a exclusão volta a ser como antes).
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP TRIGGER IF EXISTS trg_dispositivos_fantasma_cota ON public.dispositivos;
DROP FUNCTION IF EXISTS public.dispositivos_fantasma_cota();
COMMIT;

-- PASSO 2 (OPCIONAL, só se a decisão for devolver as vagas) — apaga os
-- fantasmas gravados pelo trigger. Os do trigger são os de aparelho SEM
-- execucao_id gravados DEPOIS da aplicação do bloco 1. Troque a data pela do
-- dia/hora em que o bloco 1 rodou (horário de Brasília). Confira o número com
-- o SELECT antes de apagar.
--
-- SELECT count(*) FROM public.cota_registros_apagados
--  WHERE tipo = 'dispositivo' AND execucao_id IS NULL
--    AND apagado_em >= TIMESTAMPTZ '2026-12-01 00:00 America/Sao_Paulo';
--
-- BEGIN;
-- DELETE FROM public.cota_registros_apagados
--  WHERE tipo = 'dispositivo' AND execucao_id IS NULL
--    AND apagado_em >= TIMESTAMPTZ '2026-12-01 00:00 America/Sao_Paulo';
-- COMMIT;
