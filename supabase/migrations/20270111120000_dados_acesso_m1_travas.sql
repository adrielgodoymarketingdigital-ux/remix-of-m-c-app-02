-- =====================================================================
-- Dados de acesso, M1: colunas mantidas só pelo servidor.
--
-- 1) loja_funcionarios: vínculo com o login (funcionario_user_id) e loja.
--    Quem grava é a função criar-funcionario.
-- 2) empresa_usuarios: vínculo do gerente. Quem grava é criar-filial. O app
--    continua alterando permissoes.
-- 3) profiles.email: acompanha o e-mail do login.
--
-- Vale para anon/authenticated (current_user). service_role, SQL Editor e
-- funções SECURITY DEFINER (ex.: handle_new_user) não são afetados.
--
-- Nenhum dado existente muda. Nenhuma policy muda. Reexecutável.
-- Aplicar ANTES do deploy das funções e do front.
-- _zerar_catalogo: não muda (nenhuma tabela nova).
-- Desfazer: scripts/dados-de-acesso/rollback-m1.sql
-- Aplicar manualmente no SQL Editor (NUNCA `supabase db push`).
-- A última consulta do arquivo é a conferência.
-- =====================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

-- ---------- 1 e 2. vínculos de funcionário e de gerente ----------------
CREATE OR REPLACE FUNCTION public.recusar_vinculo_pelo_app()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Este vínculo só pode ser definido pelo servidor.'
    USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.recusar_vinculo_pelo_app()
  FROM PUBLIC, anon, authenticated, service_role;

-- O WHEN é avaliado como quem fez o comando: por isso current_user vale aqui.
-- A linha do dono (eh_dono) nasce sem login e passa.
DROP TRIGGER IF EXISTS loja_funcionarios_vinculo_ins ON public.loja_funcionarios;
CREATE TRIGGER loja_funcionarios_vinculo_ins
  BEFORE INSERT ON public.loja_funcionarios
  FOR EACH ROW
  WHEN (current_user IN ('anon', 'authenticated') AND NEW.funcionario_user_id IS NOT NULL)
  EXECUTE FUNCTION public.recusar_vinculo_pelo_app();

DROP TRIGGER IF EXISTS loja_funcionarios_vinculo_upd ON public.loja_funcionarios;
CREATE TRIGGER loja_funcionarios_vinculo_upd
  BEFORE UPDATE ON public.loja_funcionarios
  FOR EACH ROW
  WHEN (current_user IN ('anon', 'authenticated')
        AND (NEW.funcionario_user_id, NEW.loja_user_id)
            IS DISTINCT FROM (OLD.funcionario_user_id, OLD.loja_user_id))
  EXECUTE FUNCTION public.recusar_vinculo_pelo_app();

DROP TRIGGER IF EXISTS empresa_usuarios_vinculo_ins ON public.empresa_usuarios;
CREATE TRIGGER empresa_usuarios_vinculo_ins
  BEFORE INSERT ON public.empresa_usuarios
  FOR EACH ROW
  WHEN (current_user IN ('anon', 'authenticated'))
  EXECUTE FUNCTION public.recusar_vinculo_pelo_app();

DROP TRIGGER IF EXISTS empresa_usuarios_vinculo_upd ON public.empresa_usuarios;
CREATE TRIGGER empresa_usuarios_vinculo_upd
  BEFORE UPDATE ON public.empresa_usuarios
  FOR EACH ROW
  WHEN (current_user IN ('anon', 'authenticated')
        AND (NEW.gerente_id, NEW.proprietario_id, NEW.empresa_id)
            IS DISTINCT FROM (OLD.gerente_id, OLD.proprietario_id, OLD.empresa_id))
  EXECUTE FUNCTION public.recusar_vinculo_pelo_app();

-- ---------- 3. e-mail do perfil = e-mail do login ----------------------
-- SECURITY DEFINER só para ler auth.users. Não recusa o comando: corrige o
-- valor, para não quebrar quem salva o perfil inteiro.
CREATE OR REPLACE FUNCTION public.profiles_email_do_login()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_email text;
BEGIN
  SELECT u.email INTO v_email FROM auth.users u WHERE u.id = NEW.user_id;
  IF TG_OP = 'UPDATE' THEN
    NEW.email := COALESCE(v_email, OLD.email);
  ELSE
    NEW.email := v_email;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.profiles_email_do_login()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS profiles_email_do_login_ins ON public.profiles;
CREATE TRIGGER profiles_email_do_login_ins
  BEFORE INSERT ON public.profiles
  FOR EACH ROW
  WHEN (current_user IN ('anon', 'authenticated'))
  EXECUTE FUNCTION public.profiles_email_do_login();

DROP TRIGGER IF EXISTS profiles_email_do_login_upd ON public.profiles;
CREATE TRIGGER profiles_email_do_login_upd
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  WHEN (current_user IN ('anon', 'authenticated')
        AND NEW.email IS DISTINCT FROM OLD.email)
  EXECUTE FUNCTION public.profiles_email_do_login();

COMMIT;

-- ---------- CONFERÊNCIA (só leitura): as 4 linhas têm que dar OK -------
WITH gatilhos AS (
  SELECT tgname::text AS nome FROM pg_trigger
  WHERE NOT tgisinternal AND tgenabled = 'O'
    AND tgrelid IN ('public.loja_funcionarios'::regclass, 'public.empresa_usuarios'::regclass, 'public.profiles'::regclass)
)
SELECT 1 AS n, 'Vínculo do funcionário (2 gatilhos)' AS item,
       CASE WHEN count(*) = 2 THEN 'OK' ELSE 'FALHA' END AS resultado
FROM gatilhos WHERE nome IN ('loja_funcionarios_vinculo_ins', 'loja_funcionarios_vinculo_upd')
UNION ALL
SELECT 2, 'Vínculo do gerente (2 gatilhos)',
       CASE WHEN count(*) = 2 THEN 'OK' ELSE 'FALHA' END
FROM gatilhos WHERE nome IN ('empresa_usuarios_vinculo_ins', 'empresa_usuarios_vinculo_upd')
UNION ALL
SELECT 3, 'E-mail do perfil (2 gatilhos)',
       CASE WHEN count(*) = 2 THEN 'OK' ELSE 'FALHA' END
FROM gatilhos WHERE nome IN ('profiles_email_do_login_ins', 'profiles_email_do_login_upd')
UNION ALL
SELECT 4, 'Funções fechadas para o app',
       CASE WHEN bool_or(has_function_privilege(papel, funcao, 'EXECUTE')) THEN 'FALHA' ELSE 'OK' END
FROM (VALUES ('anon'), ('authenticated')) p(papel),
     (VALUES ('public.recusar_vinculo_pelo_app()'), ('public.profiles_email_do_login()')) f(funcao)
ORDER BY n;
