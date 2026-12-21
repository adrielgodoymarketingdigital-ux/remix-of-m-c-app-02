// Empacota os testes de tela/estoque (alias @ -> src; supabase client -> falso) e roda com node --test.
// Uso: node scripts/testes-os-separar-peca/build.mjs
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, "../..");
const saida = join(raiz, "prova-cache.local/testes-os-separar-peca"); // *.local no .gitignore
mkdirSync(saida, { recursive: true });

const falso = {
  name: "supabase-falso",
  setup(b) {
    b.onResolve({ filter: /^@\/integrations\/supabase\/client$/ }, () => ({ path: join(aqui, "supabaseFalso.ts") }));
  },
};

const arquivos = ["tela.test.tsx", "estoque.test.ts"];
for (const a of arquivos) {
  await build({
    entryPoints: [join(aqui, a)],
    bundle: true,
    platform: "node",
    format: "esm",
    jsx: "automatic",
    alias: { "@": join(raiz, "src") },
    plugins: [falso],
    banner: { js: "import{createRequire as __cr}from'module';const require=__cr(import.meta.url);" },
    outfile: join(saida, a.replace(/\.tsx?$/, ".mjs")),
    logLevel: "warning",
  });
}
execFileSync("node", ["--test", ...arquivos.map((a) => join(saida, a.replace(/\.tsx?$/, ".mjs")))], { stdio: "inherit" });
