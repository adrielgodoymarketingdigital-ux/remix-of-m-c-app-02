# Catálogo de Dispositivos: ocultar itens da criação de OS — banco

**Ninguém roda nada daqui pelo Claude. NUNCA `supabase db push`** (o histórico de migrations
da produção para em 20260606000001; tudo depois foi aplicado à mão).

O app funciona ANTES do SQL: nada fica oculto e o diálogo mostra os controles desligados
com o aviso "ainda não disponível".

## Ordem (SQL Editor)

1. `supabase/migrations/20261130120000_catalogo_dispositivos_ocultos.sql` — cria a tabela, CHECKs,
   índices e RLS. Idempotente, numa transação.
2. `verificacao.sql` — só leitura; o esperado está no cabeçalho.
3. (Opcional, mas recomendado) `zerar-catalogo-manter.sql` — põe a tabela como MANTER (1590) no
   `_zerar_catalogo()`. Sem isso o "Começar do zero" recusa (`tabela_nao_classificada`) a loja que
   tiver ao menos um item oculto. Trava por md5 da produção de 2026-11-30 (4ebedf6a…): se o
   catálogo mudou, para e nada muda. Desfazer: `catalogo-producao-2026-11-30.sql`.

## Emergência

`rollback.sql` — NÃO RODE, só em emergência. Apaga a tabela (e as ocultações das lojas).

## Teste local (PGlite, sem produção)

    mkdir -p /tmp/pg && npm i --prefix /tmp/pg @electric-sql/pglite@0.3.16
    PGLITE_DIR=/tmp/pg node scripts/catalogo-dispositivos-ocultar/teste-pglite.mjs

Cada papel (dono, funcionário, funcionário inativo, gerente de filial, anon) roda em
BEGIN … ROLLBACK; o teste confere no fim que nada ficou gravado.
