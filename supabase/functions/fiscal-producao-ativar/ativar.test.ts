// deno test --allow-all supabase/functions/fiscal-producao-ativar/ativar.test.ts
// Banco em memória. As funções SQL reais: scripts/testes-fiscal/ativacao-d3b-fluxo.test.ts.
import { rodarCenarios } from "../_shared/testes/ativacaoCenarios.ts";
import { lojaEmMemoria } from "../_shared/testes/ativacaoFake.ts";

rodarCenarios("memória", lojaEmMemoria);
