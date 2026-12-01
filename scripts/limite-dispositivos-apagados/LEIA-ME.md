# Limite de dispositivos: exclusão permanente não libera vaga

**Regra.** O limite do plano conta as linhas de `dispositivos` do dono (vendidos e
na lixeira inclusive) + os fantasmas de `cota_registros_apagados`. Desde a
migration `20261201120000`, todo DELETE de aparelho grava um fantasma (tipo
`dispositivo`, data de cadastro original), exceto:

- aparelho cadastrado há **menos de 30 min** (carência — `c_carencia` no trigger e
  `CARENCIA_FANTASMA_MINUTOS` em `src/lib/dispositivos/exclusaoPermanente.ts`; mudar os dois juntos);
- exclusão do **Começar do zero** (a execução já grava o fantasma; o trigger reconhece
  a linha de `zerar_dados_execucoes` da mesma transação — a função de zerar não mudou);
- **conta sendo apagada** (CASCADE de `auth.users`).

Mover para a lixeira não gera fantasma. Sem retroativo.

Na lixeira, aparelho com **venda** (`vendas.dispositivo_id`), **troca**
(`vendas_trocas.dispositivo_entrada_id`) ou **IMEI vendido** (`dispositivo_imeis.vendido`)
não é excluído permanentemente. OS não tem ligação por id com o estoque.

## Ordem no SQL Editor (um por vez; NUNCA `supabase db push`)

| # | Arquivo | O que faz |
|---|---------|-----------|
| 1 | `supabase/migrations/20261201120000_limite_dispositivos_fantasma_exclusao.sql` | função + trigger (BEGIN/COMMIT, `lock_timeout` 5 s) |
| 2 | — | não existe: `zerar_meus_dados_executar` fica como está |
| 3 | `bloco-3-verificar.sql` | só leitura: 12 linhas, todas `ok = true` |
| 4 | `bloco-4-teste-rollback.sql` | trocar o e-mail da conta de teste; termina SEMPRE com o erro `RESULTADO: 7 de 7 OK — nada foi gravado` |
| — | `rollback-emergencia.sql` | NÃO RODE, só em emergência |
| — | `proposta-fks-historico.sql` | proposta, não está pronta para rodar |

`cat <arquivo> | pbcopy` e colar no SQL Editor.

## Testes

```
npm i --prefix <pasta> @electric-sql/pglite@0.3.16
PGLITE_DIR=<pasta> node scripts/limite-dispositivos-apagados/teste-pglite.mjs   # 43 provas
TZ=UTC deno test --no-check --allow-read scripts/testes-limite-dispositivos-apagados/
npx vite --port 8243 --strictPort --host 127.0.0.1
PLAYWRIGHT_PATH=<.../playwright> node scripts/testes-limite-dispositivos-apagados/tela.playwright.mjs <capturas> ambos
```
