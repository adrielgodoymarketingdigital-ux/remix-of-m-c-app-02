-- NÃO RODE, só em emergência.
-- =====================================================================
-- !!! NÃO RODE — SÓ EM EMERGÊNCIA !!!
-- CRM — ROLLBACK da REATIVAÇÃO DE EX-ASSINANTES
-- (20261206120000_crm_reativacao_ex_assinantes.sql).
--
-- Apaga só a função crm_reativacao_contato. NÃO apaga dado: o registro de
-- quem recebeu fica em crm_contato_campanha (da pesquisa de feedback), e a
-- pausa entre campanhas continua valendo se a função for reaplicada.
--
-- Desligue ANTES o workflow de reativação do n8n (senão ele recebe 500).
-- Não mexe em crm_contato_campanha, crm_contato_registrar,
-- crm_pagantes_contato nem em nada das fases 1, 1C, 1D e 2A.
-- =====================================================================
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DROP FUNCTION IF EXISTS public.crm_reativacao_contato(text, integer, integer, integer, integer, boolean, text, integer, integer, uuid[]);

COMMIT;
