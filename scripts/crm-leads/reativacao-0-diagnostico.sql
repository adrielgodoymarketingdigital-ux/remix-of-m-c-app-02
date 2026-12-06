-- =====================================================================
-- CRM — REATIVAÇÃO DE EX-ASSINANTES — DIAGNÓSTICO ANTES DE APLICAR.
-- SOMENTE LEITURA. UMA linha, só CONTAGENS (nenhum id, nome, e-mail ou
-- telefone sai daqui). Rodar em produção ANTES de
-- 20261206120000_crm_reativacao_ex_assinantes.sql.
--
-- Esperado: ok_dependencias, ok_feedback_aplicado, ok_colunas e
-- ok_funcao_ainda_nao_existe = true. Se algum ok_* der false: PARE e me mande.
-- O resto é para anotar e me mandar (valida a regra de "não renovou").
--
-- Mesmas regras da função (janela padrão de 3 a 120 dias, Brasília). A PAUSA
-- entre campanhas e o "já recebeu nesta campanha" NÃO entram aqui: depois de
-- aplicar, reativacao-2-verificacao.sql mostra o total já com a pausa.
--
-- Colunas (cada número é parte do anterior, salvo indicação):
--   pagaram_alguma_vez        contas com pagamento real (PIX pago, cartão
--                             Pagar.me ou notificação com cobrança), sem
--                             bloqueio do admin
--   ja_renovaram              dessas, com acesso pago HOJE (renovou/voltou)
--   ex_assinantes             dessas, SEM acesso pago hoje
--   ex_sem_vencimento         ex-assinantes sem data_fim ou em plano fora da
--                             regra (trial/demonstracao/admin): ficam fora
--   vencidos_3_a_120          ex-assinantes com data_fim entre 3 e 120 dias atrás
--   pix_pago_apos_vencimento  desses, com PIX pago depois do vencimento: fora
--   bloqueados_admin_na_janela  (à parte) contas com bloqueado_admin cujo
--                             vencimento cai na janela, pagando ou não: já
--                             estão fora de pagaram_alguma_vez
--   excl_admin_teste_funcionario  dos vencidos, admin/teste/funcionário/gerente
--   com_celular_valido        dos que sobraram, celular BR +55 DDD 9XXXXXXXX
--   excl_opt_out              desses, com opt-out (telefone ou vínculo)
--   excl_outra_conta_ativa    desses, outra conta do MESMO telefone com acesso pago hoje
--   elegiveis_telefones       telefones distintos que sobram (antes da pausa)
--   status_plano_pagaram      todos que pagaram alguma vez, por status /
--                             plano_tipo / data_fim (futura, passada, vazia)
-- =====================================================================
WITH f AS (
  SELECT p.proname, md5(regexp_replace(p.prosrc, '\s+', ' ', 'g')) AS h
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname IN ('_crm_pagantes', '_crm_profile_elegivel', 'crm_normalizar_telefone')
),
precos(plano_tipo) AS (
  VALUES ('basico_mensal'), ('intermediario_mensal'), ('profissional_mensal'), ('profissional_ultra_mensal'),
         ('basico_anual'), ('intermediario_anual'), ('profissional_anual'), ('profissional_ultra_anual')
),
hoje AS (SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date AS d),
vigentes AS (
  SELECT DISTINCT a.user_id AS uid
    FROM public.assinaturas a
   WHERE a.liberacao_temp_id IS NOT NULL
      OR (a.plano_tipo::text IN (SELECT plano_tipo FROM precos)
          AND (a.data_fim > now()
               OR (a.status::text IN ('active', 'trialing')
                   AND (a.data_fim IS NULL OR a.data_proxima_cobranca > now()))))
),
tel_vigentes AS (
  SELECT DISTINCT public.crm_normalizar_telefone(pf.celular) AS tel
    FROM vigentes v JOIN public.profiles pf ON pf.user_id = v.uid
),
pagaram AS (
  SELECT p.user_id AS uid FROM public._crm_pagantes(ARRAY(SELECT DISTINCT a.user_id FROM public.assinaturas a)) p
),
ex AS (SELECT pg.uid FROM pagaram pg WHERE pg.uid NOT IN (SELECT uid FROM vigentes)),
vencidos AS (
  SELECT a.user_id AS uid, max(a.data_fim) AS data_fim
    FROM public.assinaturas a
   WHERE (a.plano_tipo::text IN (SELECT plano_tipo FROM precos) OR a.plano_tipo::text = 'free')
     AND a.data_fim IS NOT NULL AND a.data_fim <= now()
   GROUP BY a.user_id
),
janela AS (
  SELECT v.uid, v.data_fim FROM vencidos v, hoje
   WHERE (hoje.d - (v.data_fim AT TIME ZONE 'America/Sao_Paulo')::date) BETWEEN 3 AND 120
),
ex_venc AS (SELECT e.uid, j.data_fim FROM ex e JOIN janela j ON j.uid = e.uid),
sem_pix_depois AS (
  SELECT v.* FROM ex_venc v
   WHERE NOT EXISTS (SELECT 1 FROM public.pagamentos_pix pp
                      WHERE pp.user_id = v.uid AND pp.status = 'paid' AND pp.paid_at >= v.data_fim)
),
perfil_ok AS (SELECT s.uid FROM sem_pix_depois s WHERE public._crm_profile_elegivel(s.uid)),
cel AS (
  SELECT p.uid, public.crm_normalizar_telefone(pf.celular) AS tel
    FROM perfil_ok p JOIN public.profiles pf ON pf.user_id = p.uid
),
cel_br AS (SELECT * FROM cel WHERE tel ~ '^\+55[1-9]{2}9[0-9]{8}$'),
com_opt AS (
  SELECT c.* FROM cel_br c
   WHERE EXISTS (SELECT 1 FROM public.crm_leads l WHERE l.opt_out AND l.telefone_e164 = c.tel)
      OR EXISTS (SELECT 1 FROM public.crm_leads l WHERE l.opt_out AND l.cadastro_user_id = c.uid)
),
sem_opt AS (SELECT * FROM cel_br EXCEPT SELECT * FROM com_opt),
outra_ativa AS (SELECT s.* FROM sem_opt s WHERE s.tel IN (SELECT tel FROM tel_vigentes WHERE tel IS NOT NULL)),
final AS (SELECT * FROM sem_opt EXCEPT SELECT * FROM outra_ativa),
dist AS (
  SELECT a.status::text || ' / ' || a.plano_tipo::text || ' / fim '
         || CASE WHEN a.data_fim IS NULL THEN 'vazia' WHEN a.data_fim > now() THEN 'futura' ELSE 'passada' END AS chave,
         count(*) AS n
    FROM public.assinaturas a JOIN pagaram pg ON pg.uid = a.user_id
   GROUP BY 1
)
SELECT
  coalesce((SELECT string_agg(h, ' / ' ORDER BY proname) FROM f)
    = '83436d28276fb79cf60bef2da5fd0890 / 62d97936d613da5e272e0e70cacc4047 / 743b00cfd292a0196daded7f16ef5e4c', false) AS ok_dependencias,
  (to_regclass('public.crm_contato_campanha') IS NOT NULL
    AND to_regprocedure('public.crm_contato_registrar(text, jsonb)') IS NOT NULL
    AND to_regclass('public.crm_lead_mensagens') IS NOT NULL) AS ok_feedback_aplicado,
  (SELECT count(*) = 12 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND (table_name, column_name) IN (
        ('assinaturas', 'data_fim'), ('assinaturas', 'data_proxima_cobranca'), ('assinaturas', 'liberacao_temp_id'),
        ('assinaturas', 'status'), ('assinaturas', 'plano_tipo'), ('assinaturas', 'bloqueado_admin'),
        ('pagamentos_pix', 'paid_at'), ('profiles', 'nome'), ('profiles', 'celular'),
        ('crm_leads', 'ultima_msg_lead_em'), ('crm_leads', 'opt_out'), ('crm_lead_mensagens', 'direcao'))) AS ok_colunas,
  (to_regprocedure('public.crm_reativacao_contato(text, integer, integer, integer, integer, boolean, text, integer, integer, uuid[])') IS NULL)
    AS ok_funcao_ainda_nao_existe,
  (SELECT count(*) FROM pagaram) AS pagaram_alguma_vez,
  (SELECT count(*) FROM pagaram WHERE uid IN (SELECT uid FROM vigentes)) AS ja_renovaram,
  (SELECT count(*) FROM ex) AS ex_assinantes,
  (SELECT count(*) FROM ex WHERE uid NOT IN (SELECT uid FROM vencidos)) AS ex_sem_vencimento,
  (SELECT count(*) FROM ex_venc) AS vencidos_3_a_120,
  (SELECT count(*) FROM ex_venc) - (SELECT count(*) FROM sem_pix_depois) AS pix_pago_apos_vencimento,
  (SELECT count(*) FROM janela j
    WHERE EXISTS (SELECT 1 FROM public.assinaturas x WHERE x.user_id = j.uid AND x.bloqueado_admin = true)) AS bloqueados_admin_na_janela,
  (SELECT count(*) FROM sem_pix_depois) - (SELECT count(*) FROM perfil_ok) AS excl_admin_teste_funcionario,
  (SELECT count(*) FROM cel_br) AS com_celular_valido,
  (SELECT count(*) FROM com_opt) AS excl_opt_out,
  (SELECT count(*) FROM outra_ativa) AS excl_outra_conta_ativa,
  (SELECT count(DISTINCT tel) FROM final) AS elegiveis_telefones,
  (SELECT string_agg(chave || ': ' || n, ' | ' ORDER BY n DESC, chave) FROM dist) AS status_plano_pagaram;
