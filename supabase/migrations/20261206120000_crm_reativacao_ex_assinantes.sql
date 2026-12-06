-- =====================================================================
-- CRM — REATIVAÇÃO DE EX-ASSINANTES (n8n -> Edge Function crm-leads,
-- ação "reativacao_contato"). O registro de quem recebeu continua sendo a
-- ação "contato_registrar" (crm_contato_registrar), na MESMA tabela
-- crm_contato_campanha da pesquisa de feedback.
--
-- Depende (nenhuma delas é alterada aqui):
--   fase 1 do CRM: crm_leads (opt-out, ultima_msg_lead_em), crm_lead_mensagens,
--     crm_normalizar_telefone, _crm_pagantes, _crm_profile_elegivel;
--   feedback (20261122130000): crm_contato_campanha.
-- Ordem e conferências: scripts/crm-leads/LEIA-ME.md (seção "Reativação").
--
-- ADITIVA: cria 1 função. Nenhuma tabela nova, nenhuma tabela ou função
-- existente alterada, nenhum dado gravado.
--
-- crm_reativacao_contato(...) — service_role. Devolve {itens:[{user_id,
-- primeira_palavra, telefone, dias_vencido}], total_elegiveis,
-- excluidos_por_pausa}. Mesma saída de crm_pagantes_contato + dias_vencido.
--
-- "NÃO RENOVOU" (assinaturas tem 1 linha por usuário; os webhooks fazem
-- upsert por user_id). Quando o plano acaba, a linha fica de um destes jeitos:
--   a) plano pago (os 8 de PRECOS_CENTAVOS) com status 'canceled'
--      (cron cancelar-assinaturas-vencidas, webhook de cancelamento da
--      Pagar.me, cancelamento mantendo acesso), 'past_due'/'unpaid'
--      (cobrança falhou) ou ainda 'active' com data_fim no passado (o cron
--      só cancela 3 dias depois);
--   b) plano 'free' (cancel-subscription grava data_fim = agora;
--      check-subscription regride para free mantendo data_fim).
--   Vencimento = assinaturas.data_fim. dias_vencido = dias de calendário de
--   Brasília entre data_fim e hoje. Sem data_fim não há vencimento: fica fora.
--   plano 'demonstracao'/'admin' = conta de teste (_crm_profile_elegivel);
--   'trial' nunca foi plano pago: fica fora.
--
-- "JÁ RENOVOU / VOLTOU" (fica fora), olhando o TELEFONE inteiro:
--   - alguma conta com esse telefone tem acesso pago hoje: plano pago e
--     (data_fim futura, ou status active/trialing com data_fim vazia ou
--     data_proxima_cobranca futura), ou está numa liberação temporária
--     (liberacao_temp_id);
--   - a própria conta tem PIX pago (pagamentos_pix) em/depois do vencimento
--     (pagou e o plano ainda não foi atualizado).
--
-- Elegível = TODAS:
--   1. já pagou de verdade (_crm_pagantes: PIX pago, cartão Pagar.me ou
--      notificação com cobrança) e a conta não foi bloqueada pelo admin
--      (_crm_pagantes tira bloqueado_admin). Cortesia liberada à mão: fora;
--   2. não renovou (acima) e venceu entre p_dias_vencido_min e
--      p_dias_vencido_max dias atrás (inclusive);
--   3. _crm_profile_elegivel: não é admin, conta de teste, funcionário nem
--      gerente de filial;
--   4. profiles.celular vira celular brasileiro (+55 DDD 9XXXXXXXX);
--   5. o telefone não tem opt-out em crm_leads, e a conta não está ligada a
--      um lead com opt-out;
--   6. ninguém com esse telefone recebeu ('enviado') NESTA campanha;
--   7. PAUSA: ninguém com esse telefone recebeu ('enviado') em QUALQUER
--      campanha nos últimos p_pausa_dias dias ('falhou' não conta). No
--      segundo contato, a campanha anterior NÃO conta para a pausa (as outras
--      continuam contando);
--   8. (opcional) p_exclui_respondeu_apos_dias: o telefone não mandou
--      mensagem para a loja nos últimos N dias (já está conversando);
--   9. SEGUNDO CONTATO (p_segundo_contato): o telefone recebeu ('enviado')
--      p_campanha_anterior há pelo menos p_dias_apos_anterior dias e NÃO
--      respondeu depois disso (nenhuma mensagem de 'entrada' do mesmo
--      telefone em crm_lead_mensagens, nem crm_leads.ultima_msg_lead_em,
--      depois do envio).
--   Um telefone = uma pessoa: as regras 5–9 valem para o telefone inteiro e
--   sai 1 conta por telefone (a de menor user_id). Ordem estável: quem nunca
--   falhou nesta campanha primeiro, depois quem falhou; dentro de cada grupo,
--   quem venceu há MENOS dias primeiro, depois por user_id.
--
-- Idempotente. Rollback: scripts/crm-leads/rollback-reativacao.sql
-- =====================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $$
BEGIN
  IF to_regclass('public.crm_contato_campanha') IS NULL
     OR to_regprocedure('public._crm_pagantes(uuid[])') IS NULL
     OR to_regprocedure('public._crm_profile_elegivel(uuid)') IS NULL
     OR to_regprocedure('public.crm_normalizar_telefone(text)') IS NULL
     OR to_regclass('public.crm_lead_mensagens') IS NULL THEN
    RAISE EXCEPTION 'Aplique antes a fase 1 do CRM e a migration 20261122130000_crm_feedback_pagantes.sql'
      USING ERRCODE = '55000';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_reativacao_contato(
  p_campanha text,
  p_limite integer,
  p_pausa_dias integer,
  p_dias_vencido_min integer,
  p_dias_vencido_max integer,
  p_segundo_contato boolean DEFAULT false,
  p_campanha_anterior text DEFAULT NULL,
  p_dias_apos_anterior integer DEFAULT 5,
  p_exclui_respondeu_apos_dias integer DEFAULT NULL,
  p_user_ids uuid[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_res jsonb;
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF p_campanha IS NULL OR p_campanha !~ '^[a-z0-9_-]{3,40}$' THEN
    RAISE EXCEPTION 'campanha inválida' USING ERRCODE = '22023';
  END IF;
  IF p_limite IS NULL OR p_limite < 1 OR p_limite > 50 THEN
    RAISE EXCEPTION 'limite inválido (1 a 50)' USING ERRCODE = '22023';
  END IF;
  IF p_pausa_dias IS NULL OR p_pausa_dias < 30 OR p_pausa_dias > 365 THEN
    RAISE EXCEPTION 'pausa_dias inválido (30 a 365)' USING ERRCODE = '22023';
  END IF;
  IF p_dias_vencido_min IS NULL OR p_dias_vencido_min < 0 OR p_dias_vencido_min > 365 THEN
    RAISE EXCEPTION 'dias_vencido_min inválido (0 a 365)' USING ERRCODE = '22023';
  END IF;
  IF p_dias_vencido_max IS NULL OR p_dias_vencido_max < 1 OR p_dias_vencido_max > 365 THEN
    RAISE EXCEPTION 'dias_vencido_max inválido (1 a 365)' USING ERRCODE = '22023';
  END IF;
  IF p_dias_vencido_max <= p_dias_vencido_min THEN
    RAISE EXCEPTION 'dias_vencido_max inválido (maior que dias_vencido_min)' USING ERRCODE = '22023';
  END IF;
  IF p_segundo_contato IS NULL THEN
    RAISE EXCEPTION 'segundo_contato inválido' USING ERRCODE = '22023';
  END IF;
  IF p_segundo_contato THEN
    IF p_campanha_anterior IS NULL OR p_campanha_anterior !~ '^[a-z0-9_-]{3,40}$' OR p_campanha_anterior = p_campanha THEN
      RAISE EXCEPTION 'campanha_anterior inválida' USING ERRCODE = '22023';
    END IF;
    IF p_dias_apos_anterior IS NULL OR p_dias_apos_anterior < 2 OR p_dias_apos_anterior > 30 THEN
      RAISE EXCEPTION 'dias_apos_anterior inválido (2 a 30)' USING ERRCODE = '22023';
    END IF;
  ELSIF p_campanha_anterior IS NOT NULL THEN
    RAISE EXCEPTION 'campanha_anterior inválida (só no segundo contato)' USING ERRCODE = '22023';
  END IF;
  IF p_exclui_respondeu_apos_dias IS NOT NULL AND (p_exclui_respondeu_apos_dias < 1 OR p_exclui_respondeu_apos_dias > 90) THEN
    RAISE EXCEPTION 'exclui_respondeu_apos_dias inválido (1 a 90)' USING ERRCODE = '22023';
  END IF;
  IF p_user_ids IS NOT NULL AND (cardinality(p_user_ids) < 1 OR cardinality(p_user_ids) > 10) THEN
    RAISE EXCEPTION 'user_ids inválido (1 a 10)' USING ERRCODE = '22023';
  END IF;

  WITH precos(plano_tipo) AS (
    -- Espelho dos planos pagos de PRECOS_CENTAVOS (_shared/planos-config.ts) = _crm_pagantes
    VALUES ('basico_mensal'), ('intermediario_mensal'), ('profissional_mensal'), ('profissional_ultra_mensal'),
           ('basico_anual'), ('intermediario_anual'), ('profissional_anual'), ('profissional_ultra_anual')
  ),
  vigentes AS (
    -- acesso pago HOJE (qualquer conta): renovou, voltou a assinar ou está liberado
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
  vencidos AS (
    -- vencimento da última assinatura paga (plano pago ou já regredido para free)
    SELECT a.user_id AS uid, max(a.data_fim) AS data_fim
      FROM public.assinaturas a
     WHERE (a.plano_tipo::text IN (SELECT plano_tipo FROM precos) OR a.plano_tipo::text = 'free')
       AND a.data_fim IS NOT NULL
       AND a.data_fim <= now()
       AND (p_user_ids IS NULL OR a.user_id = ANY (p_user_ids))
     GROUP BY a.user_id
  ),
  janela AS (
    SELECT v.uid, v.data_fim, (v_hoje - (v.data_fim AT TIME ZONE 'America/Sao_Paulo')::date) AS dias
      FROM vencidos v
  ),
  na_janela AS (
    SELECT * FROM janela j WHERE j.dias BETWEEN p_dias_vencido_min AND p_dias_vencido_max
  ),
  pagantes AS (
    -- já pagou de verdade; _crm_pagantes também tira quem tem bloqueado_admin
    SELECT p.user_id AS uid FROM public._crm_pagantes(ARRAY(SELECT uid FROM na_janela)) p
  ),
  base AS (
    SELECT pf.user_id AS uid, nj.data_fim, nj.dias,
           public.crm_normalizar_telefone(pf.celular) AS tel,
           split_part(btrim(regexp_replace(coalesce(pf.nome, ''), '\s+', ' ', 'g')), ' ', 1) AS palavra
      FROM pagantes pg
      JOIN na_janela nj ON nj.uid = pg.uid
      JOIN public.profiles pf ON pf.user_id = pg.uid
     WHERE public._crm_profile_elegivel(pf.user_id)
  ),
  cel AS (
    SELECT * FROM base WHERE tel ~ '^\+55[1-9]{2}9[0-9]{8}$'
  ),
  contatos AS (
    -- telefone ATUAL de quem já foi contatado: bloqueia o número em todas as contas
    SELECT c.campanha, c.resultado, c.enviado_em, c.destinatario_user_id AS uid,
           public.crm_normalizar_telefone(pf.celular) AS tel
      FROM public.crm_contato_campanha c
      LEFT JOIN public.profiles pf ON pf.user_id = c.destinatario_user_id
  ),
  avaliados AS (
    SELECT cel.uid, cel.tel, cel.palavra, cel.dias,
           (EXISTS (SELECT 1 FROM public.crm_leads l WHERE l.opt_out AND l.telefone_e164 = cel.tel)
             OR EXISTS (SELECT 1 FROM public.crm_leads l WHERE l.opt_out AND l.cadastro_user_id = cel.uid)) AS optout,
           (cel.uid IN (SELECT uid FROM vigentes)
             OR cel.tel IN (SELECT tel FROM tel_vigentes WHERE tel IS NOT NULL)
             OR EXISTS (SELECT 1 FROM public.pagamentos_pix pp
                         WHERE pp.user_id = cel.uid AND pp.status = 'paid' AND pp.paid_at >= cel.data_fim)) AS renovou,
           EXISTS (SELECT 1 FROM contatos k
                    WHERE k.campanha = p_campanha AND k.resultado = 'enviado'
                      AND (k.uid = cel.uid OR k.tel = cel.tel)) AS ja_nesta,
           EXISTS (SELECT 1 FROM contatos k
                    WHERE k.resultado = 'enviado' AND k.enviado_em > now() - make_interval(days => p_pausa_dias)
                      AND NOT (p_segundo_contato AND k.campanha = p_campanha_anterior)
                      AND (k.uid = cel.uid OR k.tel = cel.tel)) AS em_pausa,
           EXISTS (SELECT 1 FROM contatos k
                    WHERE k.campanha = p_campanha AND k.resultado = 'falhou' AND k.uid = cel.uid) AS falhou_antes,
           (p_exclui_respondeu_apos_dias IS NOT NULL AND (
              EXISTS (SELECT 1 FROM public.crm_leads l
                       WHERE l.telefone_e164 = cel.tel
                         AND l.ultima_msg_lead_em > now() - make_interval(days => p_exclui_respondeu_apos_dias))
              OR EXISTS (SELECT 1 FROM public.crm_leads l JOIN public.crm_lead_mensagens m ON m.lead_id = l.id
                          WHERE l.telefone_e164 = cel.tel AND m.direcao = 'entrada'
                            AND m.enviada_em > now() - make_interval(days => p_exclui_respondeu_apos_dias)))) AS conversando,
           (SELECT max(k.enviado_em) FROM contatos k
             WHERE p_segundo_contato AND k.campanha = p_campanha_anterior AND k.resultado = 'enviado'
               AND (k.uid = cel.uid OR k.tel = cel.tel)) AS anterior_em
      FROM cel
  ),
  avaliados2 AS (
    SELECT a.*,
           (a.anterior_em IS NOT NULL AND (
              EXISTS (SELECT 1 FROM public.crm_leads l
                       WHERE l.telefone_e164 = a.tel AND l.ultima_msg_lead_em > a.anterior_em)
              OR EXISTS (SELECT 1 FROM public.crm_leads l JOIN public.crm_lead_mensagens m ON m.lead_id = l.id
                          WHERE l.telefone_e164 = a.tel AND m.direcao = 'entrada' AND m.enviada_em > a.anterior_em))) AS respondeu
      FROM avaliados a
  ),
  grupos AS (
    -- 1 telefone = 1 pessoa; regras de bloqueio valem para o número inteiro
    SELECT a.tel,
           (array_agg(a.uid ORDER BY a.uid))[1] AS uid,
           (array_agg(a.palavra ORDER BY a.uid))[1] AS palavra,
           (array_agg(a.dias ORDER BY a.uid))[1] AS dias,
           bool_or(a.optout) AS optout, bool_or(a.renovou) AS renovou, bool_or(a.ja_nesta) AS ja_nesta,
           bool_or(a.em_pausa) AS em_pausa, bool_or(a.falhou_antes) AS falhou_antes,
           bool_or(a.conversando) AS conversando,
           max(a.anterior_em) AS anterior_em, bool_or(a.respondeu) AS respondeu
      FROM avaliados2 a
     GROUP BY a.tel
  ),
  segundo_ok AS (
    SELECT g.* FROM grupos g
     WHERE NOT p_segundo_contato
        OR (g.anterior_em IS NOT NULL
            AND g.anterior_em <= now() - make_interval(days => p_dias_apos_anterior)
            AND NOT g.respondeu)
  ),
  candidatos AS (
    SELECT * FROM segundo_ok g WHERE NOT g.optout AND NOT g.renovou AND NOT g.ja_nesta AND NOT g.conversando
  ),
  elegiveis AS (
    SELECT * FROM candidatos c WHERE NOT c.em_pausa
  ),
  lote AS (
    SELECT e.uid, e.palavra, e.tel, e.dias, e.falhou_antes
      FROM elegiveis e
     ORDER BY e.falhou_antes, e.dias, e.uid
     LIMIT p_limite
  )
  SELECT jsonb_build_object(
    'itens', coalesce((SELECT jsonb_agg(jsonb_build_object('user_id', l.uid, 'primeira_palavra', l.palavra,
                                                           'telefone', l.tel, 'dias_vencido', l.dias)
                                        ORDER BY l.falhou_antes, l.dias, l.uid) FROM lote l), '[]'::jsonb),
    'total_elegiveis', (SELECT count(*) FROM elegiveis),
    'excluidos_por_pausa', (SELECT count(*) FROM candidatos c WHERE c.em_pausa)
  ) INTO v_res;

  RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.crm_reativacao_contato(text, integer, integer, integer, integer, boolean, text, integer, integer, uuid[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_reativacao_contato(text, integer, integer, integer, integer, boolean, text, integer, integer, uuid[])
  TO service_role;

COMMIT;
