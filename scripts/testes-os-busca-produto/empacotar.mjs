// Empacota src/hooks/useProdutos.ts (o da branch ou o de uma revisão do git)
// trocando React, Supabase, sonner e identidade por falsos (pasta fakes/).
// Uso: node empacotar.mjs <saida.mjs> [revisao-git]
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, "../..");
const esbuildDir = process.env.ESBUILD_DIR ?? path.join(raiz, "node_modules");
const esbuild = createRequire(path.join(esbuildDir, "x.js"))("esbuild");
const [saida, revisao] = process.argv.slice(2);
const fake = (n) => path.join(aqui, "fakes", n);
const trocas = {
  react: fake("react.mjs"),
  sonner: fake("sonner.mjs"),
  "@/integrations/supabase/client": fake("supabase.mjs"),
  "./useFuncionarioPermissoes": fake("identidade.mjs"),
  "./useAssinatura": fake("identidade.mjs"),
  "./useResolvedUserId": fake("identidade.mjs"),
};
const hookDir = path.join(raiz, "src/hooks");
const entrada = revisao
  ? { stdin: { contents: execFileSync("git", ["--no-pager", "show", `${revisao}:src/hooks/useProdutos.ts`], { cwd: raiz, encoding: "utf8" }), resolveDir: hookDir, loader: "ts", sourcefile: "useProdutos.ts" } }
  : { entryPoints: [path.join(hookDir, "useProdutos.ts")] };
await esbuild.build({
  ...entrada,
  bundle: true, format: "esm", platform: "node", outfile: saida, logLevel: "error",
  plugins: [{
    name: "trocas",
    setup(b) {
      b.onResolve({ filter: /.*/ }, (a) => {
        if (trocas[a.path]) return { path: trocas[a.path], external: true };
        if (a.path.startsWith("@/")) {
          const base = path.join(raiz, "src", a.path.slice(2));
          for (const ext of [".ts", ".tsx", "/index.ts"]) {
            try { execFileSync("test", ["-f", base + ext]); return { path: base + ext }; } catch { /* próxima */ }
          }
        }
        if (a.path.startsWith("@supabase/")) return { path: a.path, external: true };
        return undefined;
      });
    },
  }],
});
console.log("ok", saida, revisao ?? "(branch)");
