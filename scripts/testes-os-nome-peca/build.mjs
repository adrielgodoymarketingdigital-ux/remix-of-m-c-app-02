// Empacota os testes de componente (jsdom) e de documento do "nome da peça".
// Uso: ver run.sh. argv[2] = raiz do repositório, argv[3] = pasta com jsdom/testing-library.
import path from "node:path";
import fs from "node:fs";
import { createRequire } from "node:module";
const RAIZ = path.resolve(process.argv[2]);
const DEPS = path.resolve(process.argv[3]);
const H = path.dirname(new URL(import.meta.url).pathname);
const reqRaiz = createRequire(path.join(RAIZ, "package.json"));
const { build } = reqRaiz("esbuild");
const exts = [".tsx", ".ts", "/index.tsx", "/index.ts", ""];
const MOCKS = {
  "@/hooks/useProdutos": `${H}/mocks/useProdutos.ts`,
  "@/components/produtos/DialogCadastroProduto": `${H}/mocks/DialogCadastroProduto.tsx`,
  "@/integrations/supabase/client": `${H}/mocks/supabaseClient.ts`,
};
const alias = {
  name: "alias",
  setup(b) {
    b.onResolve({ filter: /^@\// }, (a) => {
      if (MOCKS[a.path]) return { path: MOCKS[a.path] };
      const base = path.join(RAIZ, "src", a.path.slice(2));
      for (const e of exts) if (fs.existsSync(base + e) && fs.statSync(base + e).isFile()) return { path: base + e };
      return undefined;
    });
    // Uma cópia só de React (a do projeto), também para a testing-library.
    b.onResolve({ filter: /^react(-dom)?(\/.*)?$/ }, (a) => ({ path: reqRaiz.resolve(a.path) }));
    // jsPDF: build ES (o build node perde o default export).
    b.onResolve({ filter: /^jspdf$/ }, () => ({ path: path.join(RAIZ, "node_modules/jspdf/dist/jspdf.es.min.js") }));
  },
};
for (const nome of ["componentes", "documentos"]) {
  await build({
    entryPoints: [`${H}/${nome}.test.tsx`], bundle: true, platform: "node", format: "cjs",
    outfile: path.join(DEPS, `nome-peca-${nome}.cjs`), plugins: [alias], jsx: "automatic",
    nodePaths: [path.join(RAIZ, "node_modules"), path.join(DEPS, "node_modules")],
    external: ["jsdom"],
    define: { "import.meta.env.DEV": "false", "import.meta.env.PROD": "true", "import.meta.env.MODE": '"test"' },
    loader: { ".css": "empty" }, logLevel: "error",
  });
}
