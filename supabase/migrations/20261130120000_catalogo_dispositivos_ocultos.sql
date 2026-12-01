-- =====================================================================
-- Catálogo de Dispositivos: itens OCULTOS da criação de OS
--
-- Uma linha = um item (tipo, marca, modelo ou cor; do catálogo FIXO do código
-- ou personalizado da loja) que a loja escolheu não ver ao criar/editar OS.
-- Guarda só o que foi ocultado de propósito; os filhos de um tipo/marca oculto
-- somem na leitura (o app aplica a hierarquia), não ganham linha.
--
--   - user_id = dono da loja; empresa_id no mesmo padrão de
--     catalogo_dispositivos_custom (NULL = sem empresa; o app grava a empresa
--     ativa e lê "empresa atual OU NULL")
--   - nivel/tipo_valor/marca_nome com o MESMO CHECK de hierarquia do custom
--   - nome nunca é a opção de digitar à mão ("Outra/Outro (digitar manualmente)")
--   - UNIQUE por (dono, empresa, nivel, tipo, marca, nome) sem caixa/espaços
--     nas pontas (acento: o app compara sem acento antes de gravar)
--   - grava (INSERT/DELETE) só o dono; lê: dono, funcionário do dono
--     (is_funcionario_of) e gerente de filial do proprietário (empresa_usuarios,
--     só a filial dele + as sem empresa); anon: nada
--
-- Nenhuma tabela existente é alterada. NÃO mexe em _zerar_catalogo(): ver
-- scripts/catalogo-dispositivos-ocultar/LEIA-ME.md (item "Começar do zero").
-- Idempotente, numa transação só. O app funciona antes desta migration
-- (nada oculto; o diálogo mostra os controles desligados).
-- ROLLBACK: scripts/catalogo-dispositivos-ocultar/rollback.sql
-- CONFERÊNCIA: scripts/catalogo-dispositivos-ocultar/verificacao.sql
-- TESTE (PGlite, BEGIN/ROLLBACK por papel): scripts/catalogo-dispositivos-ocultar/teste-pglite.mjs
-- NUNCA `supabase db push` (o histórico de migrations da produção para em 20260606000001).
-- =====================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- BLOCO 1 — tabela, CHECKs e índices
CREATE TABLE IF NOT EXISTS public.catalogo_dispositivos_ocultos (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  empresa_id  uuid,
  nivel       text NOT NULL,
  nome        text NOT NULL,
  tipo_valor  text,
  marca_nome  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT catalogo_ocultos_nivel
    CHECK (nivel IN ('tipo', 'marca', 'modelo', 'cor')),
  CONSTRAINT catalogo_ocultos_hierarquia CHECK (
    (nivel = 'tipo' AND tipo_valor IS NULL AND marca_nome IS NULL)
    OR (nivel = 'marca' AND tipo_valor IS NOT NULL AND marca_nome IS NULL)
    OR (nivel IN ('modelo', 'cor') AND tipo_valor IS NOT NULL AND marca_nome IS NOT NULL)
  ),
  CONSTRAINT catalogo_ocultos_nome_tamanho
    CHECK (char_length(btrim(nome)) BETWEEN 1 AND 200),
  CONSTRAINT catalogo_ocultos_nao_manual
    CHECK (btrim(nome) NOT IN ('Outra (digitar manualmente)', 'Outro (digitar manualmente)'))
);
COMMENT ON TABLE public.catalogo_dispositivos_ocultos IS
  'Itens do catálogo de dispositivos (fixo do código ou catalogo_dispositivos_custom) que a loja ocultou da criação/edição de OS. Só preferência de exibição: não apaga nada e não muda OS já criadas.';

CREATE INDEX IF NOT EXISTS catalogo_ocultos_lookup_idx
  ON public.catalogo_dispositivos_ocultos (user_id, nivel, tipo_valor, marca_nome);
CREATE UNIQUE INDEX IF NOT EXISTS catalogo_ocultos_unico
  ON public.catalogo_dispositivos_ocultos (
    user_id,
    COALESCE(empresa_id, '00000000-0000-0000-0000-000000000000'::uuid),
    nivel,
    lower(btrim(COALESCE(tipo_valor, ''))),
    lower(btrim(COALESCE(marca_nome, ''))),
    lower(btrim(nome))
  );

-- BLOCO 2 — RLS ligada e permissões (anon sem acesso; sem UPDATE: mostrar = apagar a linha)
ALTER TABLE public.catalogo_dispositivos_ocultos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.catalogo_dispositivos_ocultos FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.catalogo_dispositivos_ocultos TO authenticated;
GRANT ALL ON TABLE public.catalogo_dispositivos_ocultos TO service_role;

-- BLOCO 3A — SELECT do dono
DROP POLICY IF EXISTS "dono le os itens ocultos do catalogo" ON public.catalogo_dispositivos_ocultos;
CREATE POLICY "dono le os itens ocultos do catalogo"
  ON public.catalogo_dispositivos_ocultos FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- BLOCO 3B — SELECT do funcionário (só lê)
DROP POLICY IF EXISTS "funcionario le os itens ocultos do catalogo do dono" ON public.catalogo_dispositivos_ocultos;
CREATE POLICY "funcionario le os itens ocultos do catalogo do dono"
  ON public.catalogo_dispositivos_ocultos FOR SELECT TO authenticated
  USING (public.is_funcionario_of(user_id));

-- BLOCO 3C — SELECT do gerente de filial (só lê; a filial dele + as sem empresa)
DROP POLICY IF EXISTS "gerente de filial le os itens ocultos do catalogo" ON public.catalogo_dispositivos_ocultos;
CREATE POLICY "gerente de filial le os itens ocultos do catalogo"
  ON public.catalogo_dispositivos_ocultos FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.empresa_usuarios eu
    WHERE eu.gerente_id = auth.uid()
      AND eu.proprietario_id = catalogo_dispositivos_ocultos.user_id
      AND (catalogo_dispositivos_ocultos.empresa_id IS NULL OR catalogo_dispositivos_ocultos.empresa_id = eu.empresa_id)
  ));

-- BLOCO 3D — INSERT só do dono, e só numa empresa dele (ou sem empresa)
DROP POLICY IF EXISTS "dono oculta itens do catalogo" ON public.catalogo_dispositivos_ocultos;
CREATE POLICY "dono oculta itens do catalogo"
  ON public.catalogo_dispositivos_ocultos FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND (
      empresa_id IS NULL
      OR EXISTS (SELECT 1 FROM public.empresas e WHERE e.id = catalogo_dispositivos_ocultos.empresa_id AND e.proprietario_id = auth.uid())
    )
  );

-- BLOCO 3E — DELETE só do dono (mostrar de novo)
DROP POLICY IF EXISTS "dono mostra de novo itens do catalogo" ON public.catalogo_dispositivos_ocultos;
CREATE POLICY "dono mostra de novo itens do catalogo"
  ON public.catalogo_dispositivos_ocultos FOR DELETE TO authenticated
  USING (user_id = auth.uid());

COMMIT;
