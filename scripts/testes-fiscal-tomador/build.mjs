// Empacota tela.test.tsx do tomador (jsdom), com Supabase e permissões falsos. Uso: ver run.sh. argv[2] = raiz, argv[3] = pasta com jsdom/testing-library.
import path from "node:path";
import fs from "node:fs";
import { createRequire } from "node:module";
const RAIZ = path.resolve(process.argv[2]);
const DEPS = path.resolve(process.argv[3]);
const H = path.dirname(new URL(import.meta.url).pathname);
const reqRaiz = createRequire(path.join(RAIZ, "package.json"));
const { build } = reqRaiz("esbuild");
const exts = [".tsx", ".ts", "/index.tsx", "/index.ts", ""];
const alias = {
  name: "alias",
  setup(b) {
    // Supabase e permissões falsos (sem rede).
    b.onResolve({ filter: /^@\/integrations\/supabase\/client$/ }, () => ({ path: path.join(H, "supabaseFalso.ts") }));
    b.onResolve({ filter: /^@\/hooks\/useFuncionarioPermissoes$/ }, () => ({ path: path.join(H, "permissoesFalsas.ts") }));
    b.onResolve({ filter: /^@\// }, (a) => {
      const base = path.join(RAIZ, "src", a.path.slice(2));
      for (const e of exts) if (fs.existsSync(base + e) && fs.statSync(base + e).isFile()) return { path: base + e };
      return undefined;
    });
    // Uma cópia só de React (a do projeto), também para a testing-library.
    b.onResolve({ filter: /^react(-dom)?(\/.*)?$/ }, (a) => ({ path: reqRaiz.resolve(a.path) }));
  },
};
await build({
  entryPoints: [`${H}/tela.test.tsx`], bundle: true, platform: "node", format: "cjs",
  outfile: path.join(DEPS, "fiscal-tomador-tela.cjs"), plugins: [alias], jsx: "automatic",
  nodePaths: [path.join(RAIZ, "node_modules"), path.join(DEPS, "node_modules")],
  external: ["jsdom"],
  define: { "import.meta.env.DEV": "false", "import.meta.env.PROD": "true", "import.meta.env.MODE": '"test"' },
  loader: { ".css": "empty" }, logLevel: "error",
});
