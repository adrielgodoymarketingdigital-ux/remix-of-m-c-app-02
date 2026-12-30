-- Conferência da migration 20270112120000 (somente leitura, sem dado de cliente).
-- Esperado: 4 colunas, 2 vínculos SET NULL, 1 CHECK, 2 índices. "preenchidos" = 0 logo após aplicar.
SELECT 'colunas' AS item, count(*)::text AS valor, '4' AS esperado
  FROM information_schema.columns
 WHERE table_schema = 'public'
   AND (table_name, column_name) IN (('servicos', 'peca_estoque_id'), ('servicos', 'produto_estoque_id'), ('produtos', 'qualidade'), ('pecas', 'qualidade'))
UNION ALL
SELECT 'vínculos SET NULL', count(*)::text, '2' FROM pg_constraint
 WHERE conrelid = 'public.servicos'::regclass AND confdeltype = 'n'
   AND conname IN ('servicos_peca_estoque_id_fkey', 'servicos_produto_estoque_id_fkey')
UNION ALL
SELECT 'check de um item só', count(*)::text, '1' FROM pg_constraint
 WHERE conrelid = 'public.servicos'::regclass AND conname = 'servicos_um_item_estoque_check'
UNION ALL
SELECT 'índices', count(*)::text, '2' FROM pg_indexes
 WHERE schemaname = 'public' AND indexname IN ('idx_servicos_peca_estoque_id', 'idx_servicos_produto_estoque_id')
UNION ALL
SELECT 'serviços com vínculo preenchido', count(*)::text, '0 logo após aplicar' FROM public.servicos
 WHERE peca_estoque_id IS NOT NULL OR produto_estoque_id IS NOT NULL;
