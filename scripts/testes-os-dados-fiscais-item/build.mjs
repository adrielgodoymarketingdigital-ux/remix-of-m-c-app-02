// Empacota o salvarOrdemServico REAL (antes = origin/main, novo = árvore) com o
// Supabase falso de scripts/testes-os-tecnicos. Uso: ver run.sh.
// argv[2] = raiz, argv[3] = saída, argv[4] = commit "antes".
import path from "node:path";
import { empacotarAntesNovo } from "../testes-os-tecnicos/empacotarAntesNovo.mjs";
await empacotarAntesNovo({
  raiz: path.resolve(process.argv[2]),
  saida: path.resolve(process.argv[3]),
  refAntes: process.argv[4],
  alvos: [
    "src/components/ordens/ordem-servico-wizard/handleSubmitOrdemServico.ts",
  ],
  mocks: { "@/integrations/supabase/client": path.resolve(process.argv[2], "scripts/testes-os-tecnicos/salvar/mocks/supabaseClient.ts") },
});
