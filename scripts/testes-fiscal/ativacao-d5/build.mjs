// Testes do assistente de ativação (Parte D, D5): empacota tela.test.tsx (alias
// @ -> src; cliente Supabase -> falso, sem rede) e roda com node --test.
// Uso: node scripts/testes-fiscal/ativacao-d5/build.mjs
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, "../../..");
const saida = join(raiz, "prova-cache.local/testes-fiscal-ativacao-d5"); // *.local no .gitignore
mkdirSync(saida, { recursive: true });

await build({
  entryPoints: [join(aqui, "tela.test.tsx")],
  bundle: true,
  platform: "node",
  format: "esm",
  jsx: "automatic",
  alias: { "@": join(raiz, "src") },
  plugins: [{
    name: "supabase-falso",
    setup(b) {
      b.onResolve({ filter: /^@\/integrations\/supabase\/client$/ }, () => ({ path: join(aqui, "supabaseFalso.ts") }));
    },
  }],
  banner: { js: "import{createRequire as __cr}from'module';const require=__cr(import.meta.url);" },
  outfile: join(saida, "tela.test.mjs"),
  logLevel: "warning",
});
execFileSync("node", ["--test", join(saida, "tela.test.mjs")], { stdio: "inherit" });
