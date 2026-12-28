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
      // Só para a página: menu e identidade têm contextos próprios, fora deste teste.
      b.onResolve({ filter: /^@\/(components\/layout\/AppLayout|hooks\/useResolvedUserId)$/ }, (a) => ({ path: a.path, namespace: "falso" }));
      b.onLoad({ filter: /AppLayout$/, namespace: "falso" }, () => ({ contents: "export const AppLayout = (p) => p.children;" }));
      b.onLoad({ filter: /useResolvedUserId$/, namespace: "falso" }, () => ({
        contents: "export const useIdentidade = () => ({ carregando: false, isFilial: globalThis.__filial === true });",
      }));
    },
  }],
  banner: { js: "import{createRequire as __cr}from'module';const require=__cr(import.meta.url);" },
  outfile: join(saida, "tela.test.mjs"),
  logLevel: "warning",
});
execFileSync("node", ["--test", join(saida, "tela.test.mjs")], { stdio: "inherit", cwd: raiz });
