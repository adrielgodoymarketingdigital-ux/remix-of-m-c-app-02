-- PASSO 2: aplicar. Colar tudo no SQL Editor e rodar de uma vez (um bloco só).
-- Mesmo conteúdo de supabase/migrations/20261203120000_caixa_movimentacoes_leitura_loja.sql
-- Rodar o 1-diagnostico-antes.sql ANTES e o 3-verificacao.sql DEPOIS.
BEGIN;

-- Sangria/suprimento visíveis para a loja inteira (só LEITURA).
--
-- Problema: caixa_movimentacoes tem uma única policy (criada fora das
-- migrations), "usuarios podem gerenciar suas movimentacoes", FOR ALL,
-- USING/WITH CHECK (auth.uid() = user_id). O user_id da movimentação é quem
-- estava logado; numa loja com um caixa só e duas funcionárias, a do turno da
-- tarde não lê as sangrias da manhã e o fechamento (soma por caixa_id) fica
-- errado.
--
-- Correção: policy NOVA, só FOR SELECT, que se soma (OR) à antiga. A antiga
-- NÃO é alterada: gravar, editar e apagar continuam só no que cada um lançou.
--
-- A linha fica legível quando o caixa (caixa_id) é da loja de quem está logado:
--   - caixas.proprietario_id = auth.uid()                   (dono)
--   - public.is_funcionario_of(caixas.proprietario_id)      (funcionário ativo)
--   - proprietario_id nulo (caixa antigo) e caixas.user_id = auth.uid()
-- is_funcionario_of é a função já usada nas policies de vendas, OS, contas,
-- vendas_avulsas e vendas_trocas (loja_funcionarios, ativo = true).
--
-- A consulta a caixas fica numa função SECURITY DEFINER (search_path fixo):
-- não depende da RLS de caixas e não entra em recursão de policy.
--
-- Rollback: scripts/caixa-movimentacoes-loja/4-rollback.sql
-- Aplicar manualmente no SQL Editor (NUNCA `supabase db push`).

CREATE OR REPLACE FUNCTION public.caixa_e_da_loja_do_usuario(p_caixa_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.caixas c
    WHERE c.id = p_caixa_id
      AND auth.uid() IS NOT NULL
      AND (
        c.proprietario_id = auth.uid()
        OR (c.proprietario_id IS NOT NULL AND public.is_funcionario_of(c.proprietario_id))
        OR (c.proprietario_id IS NULL AND c.user_id = auth.uid())
      )
  )
$$;

REVOKE ALL ON FUNCTION public.caixa_e_da_loja_do_usuario(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.caixa_e_da_loja_do_usuario(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "loja le movimentacoes dos seus caixas" ON public.caixa_movimentacoes;
CREATE POLICY "loja le movimentacoes dos seus caixas"
  ON public.caixa_movimentacoes
  FOR SELECT
  TO authenticated
  USING (public.caixa_e_da_loja_do_usuario(caixa_id));

COMMIT;
