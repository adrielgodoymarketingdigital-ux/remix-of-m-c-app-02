-- BLOCO 4 — TESTE DENTRO DE TRANSAÇÃO (nada fica gravado). Rodar depois dos blocos 1 e 3.
--
-- ANTES DE RODAR: troque o e-mail da linha c_email pelo da conta de teste cuja
-- matriz aparece como "Minha Empresa" (o nome não fica gravado no banco, por
-- isso a conta vai pelo e-mail). Conta da Microsolda Brasil é RECUSADA.
--
-- Usa só aparelhos FICTÍCIOS criados aqui dentro ("TESTE FANTASMA ..."); não lê
-- nem altera dado de cliente. O bloco SEMPRE termina com erro de propósito:
--   "RESULTADO: 7 de 7 OK — nada foi gravado ..."
-- É esse erro que desfaz tudo (mesmo se o ROLLBACK do fim não rodar).
-- Qualquer outra mensagem de erro = o teste não chegou ao fim (nada gravado também).
BEGIN;
DO $teste$
DECLARE
  c_email constant text := 'COLOQUE_AQUI_O_EMAIL_DA_CONTA_MINHA_EMPRESA';
  v_uid    uuid;
  v_dev    uuid;
  v_exec   uuid;
  v_n      bigint;
  v_vivos  bigint;
  v_cota0  bigint;
  v_cota1  bigint;
  v_criado timestamptz;
  v_ok     int := 0;
  v_total  int := 0;
  v_linhas text[] := '{}';
BEGIN
  PERFORM set_config('lock_timeout', '3s', true);

  SELECT id INTO v_uid FROM auth.users WHERE lower(email) = lower(c_email);
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Conta não encontrada: troque o e-mail na linha c_email (nada foi gravado).';
  END IF;
  IF EXISTS (SELECT 1 FROM public.configuracoes_loja WHERE user_id = v_uid AND nome_loja ILIKE '%microsolda%')
     OR EXISTS (SELECT 1 FROM public.empresas WHERE proprietario_id = v_uid AND nome ILIKE '%microsolda%')
     OR EXISTS (SELECT 1 FROM public.profiles WHERE user_id = v_uid AND nome ILIKE '%microsolda%') THEN
    RAISE EXCEPTION 'Recusado: conta da Microsolda Brasil. Use a conta de teste "Minha Empresa" (nada foi gravado).';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.dispositivos'::regclass
                  AND tgname = 'trg_dispositivos_fantasma_cota' AND tgenabled = 'O') THEN
    RAISE EXCEPTION 'O trigger não está instalado/ligado: rode o bloco 1 antes (nada foi gravado).';
  END IF;

  -- Contagem do limite como o app faz (regra de total): linhas vivas + fantasmas de aparelho.
  SELECT count(*) INTO v_vivos FROM public.dispositivos WHERE user_id = v_uid;
  SELECT count(*) INTO v_cota0 FROM public.cota_registros_apagados WHERE user_id = v_uid AND tipo = 'dispositivo';

  -- T1: cadastrado há 31 min (fora da carência) → exclusão permanente grava 1 fantasma com a data original
  v_criado := now() - interval '31 minutes';
  INSERT INTO public.dispositivos (user_id, tipo, marca, modelo, created_at)
  VALUES (v_uid, 'Celular', 'TESTE', 'TESTE FANTASMA 31min', v_criado) RETURNING id INTO v_dev;
  DELETE FROM public.dispositivos WHERE id = v_dev;
  SELECT count(*) INTO v_n FROM public.cota_registros_apagados
   WHERE user_id = v_uid AND tipo = 'dispositivo' AND apagado_em = now() AND criado_em = v_criado AND execucao_id IS NULL;
  v_total := v_total + 1;
  IF v_n = 1 THEN v_ok := v_ok + 1; END IF;
  v_linhas := v_linhas || format('T1 31 min → fantasmas=%s (esperado 1)', v_n);

  -- T2: cadastrado há 29 min (dentro da carência) → 0 fantasma
  v_criado := now() - interval '29 minutes';
  INSERT INTO public.dispositivos (user_id, tipo, marca, modelo, created_at)
  VALUES (v_uid, 'Celular', 'TESTE', 'TESTE FANTASMA 29min', v_criado) RETURNING id INTO v_dev;
  DELETE FROM public.dispositivos WHERE id = v_dev;
  SELECT count(*) INTO v_n FROM public.cota_registros_apagados
   WHERE user_id = v_uid AND tipo = 'dispositivo' AND apagado_em = now() AND criado_em = v_criado;
  v_total := v_total + 1;
  IF v_n = 0 THEN v_ok := v_ok + 1; END IF;
  v_linhas := v_linhas || format('T2 29 min → fantasmas=%s (esperado 0)', v_n);

  -- T3: só mover para a lixeira (soft delete) → 0 fantasma
  v_criado := now() - interval '2 hours';
  INSERT INTO public.dispositivos (user_id, tipo, marca, modelo, created_at)
  VALUES (v_uid, 'Celular', 'TESTE', 'TESTE FANTASMA lixeira', v_criado) RETURNING id INTO v_dev;
  UPDATE public.dispositivos SET deleted_at = now() WHERE id = v_dev;
  SELECT count(*) INTO v_n FROM public.cota_registros_apagados
   WHERE user_id = v_uid AND tipo = 'dispositivo' AND apagado_em = now() AND criado_em = v_criado;
  v_total := v_total + 1;
  IF v_n = 0 THEN v_ok := v_ok + 1; END IF;
  v_linhas := v_linhas || format('T3 lixeira → fantasmas=%s (esperado 0)', v_n);

  -- T4: o mesmo aparelho, agora excluído da lixeira → 1 fantasma
  DELETE FROM public.dispositivos WHERE id = v_dev;
  SELECT count(*) INTO v_n FROM public.cota_registros_apagados
   WHERE user_id = v_uid AND tipo = 'dispositivo' AND apagado_em = now() AND criado_em = v_criado;
  v_total := v_total + 1;
  IF v_n = 1 THEN v_ok := v_ok + 1; END IF;
  v_linhas := v_linhas || format('T4 excluir da lixeira → fantasmas=%s (esperado 1)', v_n);

  -- T5: a contagem do limite não caiu: antes = vivos + fantasmas; depois de T1..T4
  -- (4 cadastrados, 4 apagados, 2 fora da carência) deve ser antes + 2.
  SELECT count(*) INTO v_cota1 FROM public.cota_registros_apagados WHERE user_id = v_uid AND tipo = 'dispositivo';
  SELECT count(*) INTO v_n FROM public.dispositivos WHERE user_id = v_uid;
  v_total := v_total + 1;
  IF (v_n + v_cota1) = (v_vivos + v_cota0 + 2) THEN v_ok := v_ok + 1; END IF;
  v_linhas := v_linhas || format('T5 limite: antes=%s depois=%s (esperado %s)', v_vivos + v_cota0, v_n + v_cota1, v_vivos + v_cota0 + 2);

  -- T6: "Começar do zero" lógico — igual à zerar_meus_dados_executar: grava a
  -- execução, grava o fantasma do aparelho e só então apaga a linha. Esperado 1 (não 2).
  -- (fica por último: depois da execução registrada, esta transação é "do zerar")
  v_criado := now() - interval '3 hours';
  INSERT INTO public.dispositivos (user_id, tipo, marca, modelo, created_at)
  VALUES (v_uid, 'Celular', 'TESTE', 'TESTE FANTASMA zerar', v_criado) RETURNING id INTO v_dev;
  INSERT INTO public.zerar_dados_execucoes (user_id, categorias_pedidas, categorias_efetivas)
  VALUES (v_uid, ARRAY['estoque'], ARRAY['estoque']) RETURNING id INTO v_exec;
  INSERT INTO public.cota_registros_apagados (user_id, tipo, criado_em, execucao_id)
  VALUES (v_uid, 'dispositivo', v_criado, v_exec);
  DELETE FROM public.dispositivos WHERE id = v_dev;
  SELECT count(*) INTO v_n FROM public.cota_registros_apagados
   WHERE user_id = v_uid AND tipo = 'dispositivo' AND apagado_em = now() AND criado_em = v_criado;
  v_total := v_total + 1;
  IF v_n = 1 THEN v_ok := v_ok + 1; END IF;
  v_linhas := v_linhas || format('T6 Começar do zero → fantasmas=%s (esperado 1, não 2)', v_n);

  -- T7: nenhum aparelho fictício sobrou
  SELECT count(*) INTO v_n FROM public.dispositivos WHERE user_id = v_uid AND modelo LIKE 'TESTE FANTASMA%';
  v_total := v_total + 1;
  IF v_n = 0 THEN v_ok := v_ok + 1; END IF;
  v_linhas := v_linhas || format('T7 aparelhos de teste restantes=%s (esperado 0)', v_n);

  RAISE EXCEPTION 'RESULTADO: % de % OK — nada foi gravado (este erro desfaz tudo). %',
    v_ok, v_total, array_to_string(v_linhas, ' | ');
END
$teste$;
ROLLBACK;
