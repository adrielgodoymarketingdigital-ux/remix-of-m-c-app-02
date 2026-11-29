-- ROLLBACK de 20261129130000_os_retirada_prevista.sql
-- NÃO RODE — só em emergência. Remove as restrições e as 2 colunas (perde os
-- horários de retirada já gravados; o resto da OS fica intacto).
ALTER TABLE public.ordens_servico DROP CONSTRAINT IF EXISTS ordens_servico_retirada_avisos_unicos;
ALTER TABLE public.ordens_servico DROP CONSTRAINT IF EXISTS ordens_servico_retirada_avisos_faixa;
ALTER TABLE public.ordens_servico DROP CONSTRAINT IF EXISTS ordens_servico_retirada_avisos_max5;
ALTER TABLE public.ordens_servico DROP COLUMN IF EXISTS retirada_avisos_min;
ALTER TABLE public.ordens_servico DROP COLUMN IF EXISTS retirada_prevista_em;
