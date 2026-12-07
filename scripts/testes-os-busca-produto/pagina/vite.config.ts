// Servidor só da página de teste (porta 8116; a cópia da main usa 8117 com PORTA=8117).
import { defineConfig, mergeConfig } from "vite";
import base from "../vite.config";

const porta = Number(process.env.PORTA ?? 8116);
export default defineConfig((env) =>
  mergeConfig(base(env), {
    cacheDir: `node_modules/.vite-teste-local-${porta}`,
    server: { host: "localhost", port: porta, strictPort: true },
  })
);
