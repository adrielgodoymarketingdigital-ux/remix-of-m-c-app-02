-- =====================================================================
-- ROLLBACK da migration 20261210120000_indicacao_fase1_base.sql.
-- NÃO RODAR sem decisão do dono. Remove SOMENTE o que a migration criou:
--   2 RPCs, 4 funções internas, 3 tabelas (com os vínculos e códigos!)
--   e a coluna assinaturas.concedido_admin_em.
--
-- ANTES de rodar: se a admin-grant-access nova (que grava
-- concedido_admin_em) já foi publicada, publique de novo a versão anterior
-- (git show 39f4cab:supabase/functions/admin-grant-access/index.ts).
-- Sem isso, conceder acesso pelo admin passa a falhar ("column does not
-- exist").
--
-- Apaga os dados de indicação (códigos e vínculos) de forma definitiva.
-- Reexecutável (IF EXISTS).
-- =====================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.indicacao_meu_resumo();
DROP FUNCTION IF EXISTS public.indicacao_vincular(text);
DROP FUNCTION IF EXISTS public.indicacao_mesma_pessoa(uuid, uuid);
DROP FUNCTION IF EXISTS public.indicacao_eh_funcionario(uuid);
DROP FUNCTION IF EXISTS public.indicacao_indicado_ativo(uuid);
DROP FUNCTION IF EXISTS public.indicacao_email_normalizado(text);

DROP TABLE IF EXISTS public.indicacao_tentativas;
DROP TABLE IF EXISTS public.indicacoes;
DROP TABLE IF EXISTS public.indicacao_codigos;

ALTER TABLE public.assinaturas DROP COLUMN IF EXISTS concedido_admin_em;

COMMIT;
