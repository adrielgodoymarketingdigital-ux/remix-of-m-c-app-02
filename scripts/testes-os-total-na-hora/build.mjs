// Empacota os testes (alias @ -> src; cliente Supabase e useFiscalVisivel falsos) e roda com node --test.
// Uso: node scripts/testes-os-total-na-hora/build.mjs
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, "../..");
const saida = join(raiz, "prova-cache.local/testes-os-total-na-hora"); // *.local no .gitignore
mkdirSync(saida, { recursive: true });

const falsos = {
  name: "falsos",
  setup(b) {
    b.onResolve({ filter: /^@\/integrations\/supabase\/client$/ }, () => ({ path: join(raiz, "scripts/testes-os-separar-peca/supabaseFalso.ts") }));
    b.onResolve({ filter: /^@\/hooks\/useFiscalVisivel$/ }, () => ({ path: join(aqui, "fiscalFalso.ts") }));
  },
};

const arquivos = ["tela.test.tsx"];
for (const a of arquivos) {
  await build({
    entryPoints: [join(aqui, a)],
    bundle: true,
    platform: "node",
    format: "esm",
    jsx: "automatic",
    // jsPDF: build ES (como scripts/impressao-endereco/run.sh); o build node perde o default export.
    alias: { "@": join(raiz, "src"), jspdf: join(raiz, "node_modules/jspdf/dist/jspdf.es.min.js") },
    plugins: [falsos],
    banner: { js: "import{createRequire as __cr}from'module';const require=__cr(import.meta.url);" },
    outfile: join(saida, a.replace(/\.tsx?$/, ".mjs")),
    logLevel: "warning",
  });
}
execFileSync("node", ["--test", ...arquivos.map((a) => join(saida, a.replace(/\.tsx?$/, ".mjs")))], { stdio: "inherit" });
