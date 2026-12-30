// /auth/callback não pode escrever token nem code no console. App de verdade
// (build), Auth simulado, dados fictícios; o resto da rede é bloqueado.
//   npx vite build
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> [CHROMIUM_PATH=...] node scripts/dados-de-acesso/callback-console.playwright.mjs [dist]
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? "playwright");
const DIST = path.resolve(process.argv[2] ?? "dist");
const TIPOS = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp" };
const servidor = createServer((req, res) => {
  let arquivo = path.join(DIST, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!existsSync(arquivo) || statSync(arquivo).isDirectory()) arquivo = path.join(DIST, "index.html");
  res.writeHead(200, { "content-type": TIPOS[path.extname(arquivo)] ?? "application/octet-stream" }).end(readFileSync(arquivo));
});
await new Promise((r) => servidor.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${servidor.address().port}/auth/callback`;

const exp = Math.floor(Date.now() / 1000) + 3600;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const TOKEN = `${b64({ alg: "HS256" })}.${b64({ sub: "u1", exp, role: "authenticated" })}.ASSINATURA-SECRETA`;
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const hash = (tipo) => `#access_token=${TOKEN}&expires_at=${exp}&expires_in=3600&refresh_token=REFRESH-SECRETO&token_type=bearer&type=${tipo}`;
const CASOS = [["link de senha", hash("recovery"), "/reset-password"], ["outro link", hash("signup"), null], ["code na URL", "?code=CODE-SECRETO", null]];

const navegador = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
let falhas = 0;
for (const [nome, sufixo, destino] of CASOS) {
  const contexto = await navegador.newContext({ serviceWorkers: "block" });
  await contexto.route("**/*", (rota) => {
    const url = new URL(rota.request().url());
    if (url.hostname === "127.0.0.1") return rota.continue();
    if (url.pathname === "/auth/v1/user") return rota.fulfill({ status: 200, headers: CORS, json: { id: "00000000-0000-4000-8000-0000000000aa", aud: "authenticated", email: "t@ex.test" } });
    return rota.abort();
  });
  const pagina = await contexto.newPage();
  const linhas = [];
  pagina.on("console", (m) => linhas.push(m.text()));
  await pagina.goto(BASE + sufixo);
  await pagina.waitForURL((u) => u.pathname !== "/auth/callback", { timeout: 15000 });
  await pagina.waitForTimeout(500);
  const vazou = linhas.filter((l) => /SECRET[AO]|access_token=|refresh_token=/.test(l));
  const passouPeloCallback = linhas.some((l) => l.includes("[AuthCallback]"));
  const certo = !destino || new URL(pagina.url()).pathname === destino;
  const ok = !vazou.length && passouPeloCallback && certo;
  if (!ok) falhas++;
  console.log(`${ok ? "ok   " : "FALHA"} ${nome}: ${vazou.length} linha(s) com segredo; foi para ${new URL(pagina.url()).pathname}`);
  await contexto.close();
}
await navegador.close(); servidor.close();
process.exit(falhas ? 1 : 0);
