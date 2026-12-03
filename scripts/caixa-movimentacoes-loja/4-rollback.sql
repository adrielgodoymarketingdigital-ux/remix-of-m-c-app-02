-- NÃO RODE, só em emergência.
--
-- Desfaz o 2-aplicar.sql: remove só a policy nova e a função criada para ela
-- (nada mais usa caixa_e_da_loja_do_usuario). A policy antiga
-- "usuarios podem gerenciar suas movimentacoes" não é tocada.
-- Efeito: cada usuário volta a ler só as movimentações que ele mesmo lançou.
BEGIN;

DROP POLICY IF EXISTS "loja le movimentacoes dos seus caixas" ON public.caixa_movimentacoes;
DROP FUNCTION IF EXISTS public.caixa_e_da_loja_do_usuario(uuid);

COMMIT;
