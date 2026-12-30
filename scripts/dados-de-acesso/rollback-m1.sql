-- Desfaz 20270111120000_dados_acesso_m1_travas.sql. Nenhum dado muda.
-- Usar SOMENTE se o cadastro de funcionários, de filiais ou o perfil pararem de
-- funcionar por causa dela: sem a M1, estas colunas voltam a ser graváveis pelo
-- app. Reaplicar a M1 assim que possível (ela é reexecutável).
BEGIN;
SET LOCAL lock_timeout = '5s';
-- vínculo do funcionário
DROP TRIGGER IF EXISTS loja_funcionarios_vinculo_ins ON public.loja_funcionarios;
DROP TRIGGER IF EXISTS loja_funcionarios_vinculo_upd ON public.loja_funcionarios;
-- vínculo do gerente
DROP TRIGGER IF EXISTS empresa_usuarios_vinculo_ins ON public.empresa_usuarios;
DROP TRIGGER IF EXISTS empresa_usuarios_vinculo_upd ON public.empresa_usuarios;
-- e-mail do perfil
DROP TRIGGER IF EXISTS profiles_email_do_login_ins ON public.profiles;
DROP TRIGGER IF EXISTS profiles_email_do_login_upd ON public.profiles;
-- por último, as funções que os gatilhos usavam
DROP FUNCTION IF EXISTS public.recusar_vinculo_pelo_app();
DROP FUNCTION IF EXISTS public.profiles_email_do_login();
COMMIT;
