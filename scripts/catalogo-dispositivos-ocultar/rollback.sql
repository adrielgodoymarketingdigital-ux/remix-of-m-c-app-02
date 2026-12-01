-- =====================================================================
-- ROLLBACK de 20261130120000_catalogo_dispositivos_ocultos.sql
-- NÃO RODE, só em emergência.
--
-- Apaga a tabela e TODAS as ocultações gravadas pelas lojas (só esta tabela;
-- nada do catálogo personalizado nem das OS). O app volta sozinho a mostrar
-- tudo na criação de OS e o diálogo mostra os controles desligados.
--
-- Se o zerar-catalogo-manter.sql (opcional) tiver sido rodado, rode ANTES
-- catalogo-producao-2026-11-30.sql para tirar a linha 1590 do _zerar_catalogo():
-- com a tabela apagada a linha não quebra nada (to_regclass = NULL), mas fica sobrando.
-- =====================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP TABLE IF EXISTS public.catalogo_dispositivos_ocultos;
COMMIT;
