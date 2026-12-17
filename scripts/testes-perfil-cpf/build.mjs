// Empacota perfilCpf.test.tsx (alias @ -> src; hooks com rede/Supabase trocados por dublês).
import { build } from "esbuild";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = resolve(AQUI, "../..");
const DUBLES = {
  "@/hooks/useMercado": "useMercado.ts",
  "@/hooks/useConsultaCnpj": "useConsultaCnpj.ts",
  "@/hooks/use-toast": "use-toast.ts",
  "@/integrations/supabase/client": "supabaseClient.ts",
};

await build({
  entryPoints: [resolve(AQUI, "perfilCpf.test.tsx")],
  bundle: true,
  platform: "node",
  format: "esm",
  jsx: "automatic",
  alias: { "@": resolve(RAIZ, "src") },
  banner: { js: "import{createRequire as __cr}from'module';const require=__cr(import.meta.url);" },
  outfile: process.argv[2],
  logLevel: "warning",
  plugins: [{
    name: "dubles",
    setup(b) {
      b.onResolve({ filter: /^@\/(hooks|integrations)\// }, (args) =>
        DUBLES[args.path] ? { path: resolve(AQUI, "dubles", DUBLES[args.path]) } : undefined);
    },
  }],
});
