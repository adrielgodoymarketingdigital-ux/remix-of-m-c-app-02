-- BLOCO 3 — VERIFICAÇÃO (só leitura). Rodar depois do bloco 1.
-- Toda linha deve sair com ok = true. Não lê dado de cliente nenhum.
SELECT item, valor_atual, esperado, valor_atual = esperado AS ok
FROM (VALUES
  ('1. trigger existe',
   (SELECT count(*)::text FROM pg_trigger
     WHERE tgrelid = 'public.dispositivos'::regclass AND tgname = 'trg_dispositivos_fantasma_cota' AND NOT tgisinternal),
   '1'),
  ('2. trigger habilitado (O = sempre)',
   (SELECT tgenabled::text FROM pg_trigger
     WHERE tgrelid = 'public.dispositivos'::regclass AND tgname = 'trg_dispositivos_fantasma_cota'),
   'O'),
  -- tgtype 11 = ROW (1) + BEFORE (2) + DELETE (8), sem INSERT/UPDATE/TRUNCATE
  ('3. trigger é BEFORE DELETE FOR EACH ROW e chama a função nova',
   (SELECT (tgtype = 11 AND tgfoid = to_regprocedure('public.dispositivos_fantasma_cota()'))::text
      FROM pg_trigger WHERE tgrelid = 'public.dispositivos'::regclass AND tgname = 'trg_dispositivos_fantasma_cota'),
   'true'),
  ('4. função existe',
   (SELECT count(*)::text FROM pg_proc WHERE oid = to_regprocedure('public.dispositivos_fantasma_cota()')),
   '1'),
  ('5. função SECURITY DEFINER',
   (SELECT prosecdef::text FROM pg_proc WHERE oid = to_regprocedure('public.dispositivos_fantasma_cota()')),
   'true'),
  ('6. função com search_path fixo',
   (SELECT array_to_string(proconfig, ',') FROM pg_proc WHERE oid = to_regprocedure('public.dispositivos_fantasma_cota()')),
   'search_path=public, pg_temp'),
  ('7. carência de 30 min no corpo',
   (SELECT (prosrc LIKE '%c_carencia constant interval := interval ''30 minutes''%')::text
      FROM pg_proc WHERE oid = to_regprocedure('public.dispositivos_fantasma_cota()')),
   'true'),
  ('8. anon/authenticated não executam a função',
   (SELECT (has_function_privilege('anon', 'public.dispositivos_fantasma_cota()', 'EXECUTE')
         OR has_function_privilege('authenticated', 'public.dispositivos_fantasma_cota()', 'EXECUTE'))::text),
   'false'),
  ('9. só 1 trigger de usuário em dispositivos',
   (SELECT count(*)::text FROM pg_trigger WHERE tgrelid = 'public.dispositivos'::regclass AND NOT tgisinternal),
   '1'),
  ('10. zerar_meus_dados_executar intacta (não cita o trigger)',
   (SELECT (position('dispositivos_fantasma_cota' IN pg_get_functiondef(p.oid)) = 0)::text
      FROM pg_proc p WHERE p.oid = to_regprocedure('public.zerar_meus_dados_executar(text[],text,text)')),
   'true'),
  ('11. zerar_dados_execucoes.executado_em com default now()',
   (SELECT column_default FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'zerar_dados_execucoes' AND column_name = 'executado_em'),
   'now()'),
  ('12. tipo ''dispositivo'' aceito pelo CHECK da tabela de fantasmas',
   (SELECT (pg_get_constraintdef(oid) LIKE '%''dispositivo''%')::text FROM pg_constraint
     WHERE conname = 'cota_registros_apagados_tipo_check'),
   'true')
) AS t(item, valor_atual, esperado)
ORDER BY split_part(item, '.', 1)::int;
