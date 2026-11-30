// "Atualizar agora" no computador: o clique ativa a versão nova e o aviso some?
//
// Dois builds de produção DE VERDADE (v1 e v2, só muda a versão de exibição),
// cada um com seu service worker real. Um servidor local imita a Vercel
// (arquivo inexistente → index.html com 200) e "publica" o v2 trocando a pasta
// servida. Supabase simulado com dados 100% fictícios; nada sai da máquina.
//
//   VERCEL_GIT_COMMIT_SHA=v1... npx vite build --outDir <v1>
//   VERCEL_GIT_COMMIT_SHA=v2... npx vite build --outDir <v2>
//   PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS=1 PLAYWRIGHT_PATH=<.../node_modules/playwright> \
//     node scripts/testes-pwa-atualizacao/botao-atualizar.playwright.mjs <v1> <v2> <pasta-saida> <rotulo> [chromium|webkit]
//
// Para cada tela (1280×800, 1440×900) e rota do app logado:
//   1. mede com document.elementFromPoint o que está no centro de cada botão do aviso (H1);
//   2. clica com o mouse de verdade no centro de "Atualizar agora";
//   3. registra o ciclo waiting → SKIP_WAITING → activate → controllerchange → reload (H2/H3/H4)
//      e se o aviso volta depois da recarga.
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_PATH ?? "playwright");
const [v1Arg, v2Arg, saidaArg, rotulo = "teste", motor = "chromium"] = process.argv.slice(2);
const DISTS = { 1: path.resolve(v1Arg), 2: path.resolve(v2Arg) };
const SAIDA = path.resolve(saidaArg);
mkdirSync(SAIDA, { recursive: true });
const LOG = path.join(SAIDA, `log-${rotulo}-${motor}.txt`);
writeFileSync(LOG, `# ${rotulo} (${motor}) ${new Date().toISOString()}\n`);
const log = (...a) => {
  const linha = a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ");
  console.log(linha);
  appendFileSync(LOG, linha + "\n");
};

const TERCEIROS = (process.env.TERCEIROS ?? "").split(",");

// ---------- servidor (imita a Vercel) ----------
let versao = 1;
const TIPOS = { ".js": "application/javascript", ".mjs": "application/javascript", ".css": "text/css", ".html": "text/html; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".woff2": "font/woff2", ".webp": "image/webp" };
const servidor = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  const dist = DISTS[versao];
  let arquivo = path.join(dist, decodeURIComponent(url.pathname));
  if (!existsSync(arquivo) || statSync(arquivo).isDirectory()) arquivo = path.join(dist, "index.html");
  const cabecalhos = { "content-type": TIPOS[path.extname(arquivo)] ?? "application/octet-stream" };
  if (url.pathname === "/sw.js" || arquivo.endsWith("index.html")) cabecalhos["cache-control"] = "public, max-age=0, must-revalidate";
  res.writeHead(200, cabecalhos);
  res.end(readFileSync(arquivo));
});
await new Promise((r) => servidor.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${servidor.address().port}`;

// ---------- Supabase simulado (mesmo modelo de scripts/testes-pwa/atualizacao.playwright.mjs) ----------
const USUARIO = { id: "00000000-0000-4000-8000-0000000000aa", email: "loja.teste@exemplo.test" };
const AGORA = new Date("2026-10-26T15:00:00-03:00");
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const exp = Math.floor(AGORA.getTime() / 1000) + 3600 * 24 * 365;
const JWT = `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url({ sub: USUARIO.id, email: USUARIO.email, role: "authenticated", aud: "authenticated", exp })}.assinatura-ficticia`;
const SESSAO = { access_token: JWT, token_type: "bearer", expires_in: 86400 * 365, expires_at: exp, refresh_token: "refresh-ficticio", user: { id: USUARIO.id, email: USUARIO.email, aud: "authenticated", role: "authenticated", created_at: "2026-01-10T12:00:00Z", user_metadata: { full_name: "Ana Loja Teste" } } };

const tabelas = () => ({
  user_roles: [],
  profiles: [{ id: USUARIO.id, user_id: USUARIO.id, nome: "Ana Loja Teste", email: USUARIO.email, celular: "11999990000", created_at: "2026-01-10T12:00:00Z", idioma: "pt-BR", mercado: "BR", pais: "BR", moeda: "BRL", fuso_horario: "America/Sao_Paulo", preferencias_os: null }],
  assinaturas: [{ id: "a1", user_id: USUARIO.id, plano_tipo: "profissional_ultra_mensal", status: "active", data_inicio: "2026-01-10T12:00:00Z", data_fim: "2026-11-10T12:00:00Z", data_proxima_cobranca: "2026-11-10T12:00:00Z", trial_with_card: false, payment_provider: "pagarme", created_at: "2026-01-10T12:00:00Z", updated_at: "2026-10-10T12:00:00Z", onboarding_completo: true, trial_canceled: false }],
  configuracoes_loja: [{ id: "c1", user_id: USUARIO.id, nome_loja: "Loja Teste", cnpj: "00.000.000/0001-00", telefone: "11999990000", endereco: "Rua A, 1", logo_url: null, empresa_id: null, cidade: "São Paulo", estado: "SP", cep: "01000-000", created_at: "2026-01-10T12:00:00Z" }],
  user_onboarding: [{ user_id: USUARIO.id, completed: true, onboarding_completed: true, onboarding_obrigatorio_completed: true, step: 99 }],
  produtos: [{ id: "p1", user_id: USUARIO.id, nome: "Capinha Teste", preco: 50, custo: 10, quantidade: 10, deleted_at: null, created_at: "2026-10-01T12:00:00Z" }],
  ordens_servico: [{ id: "o1", user_id: USUARIO.id, numero_os: "101", total: 350, status: "entregue", is_teste: false, deleted_at: null, created_at: "2026-10-25T13:00:00Z", avarias: {} }],
});

function filtrar(linhas, params) {
  return linhas.filter((l) => [...params.entries()].every(([col, cond]) => {
    if (["select", "order", "limit", "offset", "on_conflict", "columns", "or", "and"].includes(col) || !(col in l)) return true;
    const v = l[col];
    if (cond.startsWith("eq.")) return String(v) === cond.slice(3);
    if (cond === "is.null") return v == null;
    return true;
  }));
}

async function abrirContexto(navegador, viewport) {
  const ctx = await navegador.newContext({ viewport, timezoneId: "America/Sao_Paulo", locale: "pt-BR", serviceWorkers: "allow" });
  await ctx.clock.install({ time: AGORA });
  await ctx.addInitScript(({ sessao }) => {
    if (localStorage.getItem("__iniciado")) return;
    localStorage.setItem("__iniciado", "1");
    localStorage.setItem("sb-qztuzcchknptrvkdmdph-auth-token", JSON.stringify(sessao));
    localStorage.setItem("mec_notif_banner_dismissed", "true");
    localStorage.setItem("pwa-install-declined", new Date().toISOString());
  }, { sessao: SESSAO });
  const dados = tabelas();
  if (ctx.routeWebSocket) await ctx.routeWebSocket(/supabase\.co/, () => {});
  await ctx.route("**/*", async (r) => {
    const req = r.request();
    const url = new URL(req.url());
    if (url.hostname === "127.0.0.1" || url.protocol === "data:") return r.continue();
    if (url.hostname.endsWith(".supabase.co")) {
      // Consulta lenta: não responde (a requisição fica aberta, como uma RPC pesada).
      if (url.pathname.startsWith("/rest/v1/rpc/consulta_lenta")) return;
      if (url.pathname.startsWith("/auth/v1/user")) return r.fulfill({ status: 200, json: SESSAO.user });
      if (url.pathname.startsWith("/auth/v1/token")) return r.fulfill({ status: 200, json: SESSAO });
      if (url.pathname.startsWith("/functions/v1/") || url.pathname.startsWith("/rest/v1/rpc/")) return r.fulfill({ status: 200, json: null });
      if (url.pathname.startsWith("/storage/v1/")) return r.fulfill({ status: 200, json: [] });
      const m = url.pathname.match(/\/rest\/v1\/([a-z_0-9]+)/);
      if (m) {
        if (req.method() === "PATCH") return r.fulfill({ status: 204, body: "" });
        if (req.method() !== "GET" && req.method() !== "HEAD") return r.fulfill({ status: 201, json: [] });
        const linhas = filtrar(dados[m[1]] ?? [], url.searchParams);
        if ((req.headers()["accept"] ?? "").includes("vnd.pgrst.object")) {
          return linhas.length === 1 ? r.fulfill({ status: 200, json: linhas[0] }) : r.fulfill({ status: 406, json: { code: "PGRST116", message: "0 rows" } });
        }
        return r.fulfill({ status: 200, json: linhas, headers: { "content-range": `0-${Math.max(0, linhas.length - 1)}/${linhas.length}` } });
      }
      return r.fulfill({ status: 404, json: {} });
    }
    // TERCEIROS=onesignal: deixa o SDK do OneSignal carregar e ler a configuração
    // (só GET; nada é gravado na conta do OneSignal).
    if (TERCEIROS.includes("onesignal") && /(^|\.)onesignal\.com$/.test(url.hostname) && req.method() === "GET") return r.continue();
    return r.abort();
  });
  return ctx;
}

const resultados = [];
const registros = [];
const registrar = (nome, ok, detalhe = "") => {
  resultados.push({ nome, ok, detalhe });
  log(`${ok ? "OK   " : "FALHA"} ${nome}${detalhe ? ` — ${typeof detalhe === "string" ? detalhe : JSON.stringify(detalhe)}` : ""}`);
};

const AVISO = "[data-aviso-nova-versao] >> visible=true";
const avisoVisivel = async (pg) => (await pg.locator(AVISO).count().catch(() => 0)) === 1;

async function assentar(pg) {
  await pg.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await pg.waitForTimeout(1200);
}

const estadoSW = (pg) => pg.evaluate(async () => {
  const reg = await navigator.serviceWorker.getRegistration();
  return {
    controller: navigator.serviceWorker.controller?.state ?? null,
    active: reg?.active?.state ?? null,
    waiting: reg?.waiting?.state ?? null,
    installing: reg?.installing?.state ?? null,
    build: window.__build ?? null,
  };
});

// O que está no centro de cada botão do aviso, e o pointer-events do body.
const medirBotoes = (pg) => pg.evaluate(() => {
  const aviso = [...document.querySelectorAll("[data-aviso-nova-versao]")].find((e) => e.getBoundingClientRect().width > 0);
  if (!aviso) return { aviso: null };
  const descrever = (el) => el ? `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}.${String(el.className).slice(0, 90)}` : null;
  const ancestralFixo = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.position === "fixed") return { el: descrever(e), z: s.zIndex, rect: e.getBoundingClientRect().toJSON(), pointerEvents: s.pointerEvents };
    }
    return null;
  };
  const botoes = [...aviso.querySelectorAll("button")].map((b) => {
    const r = b.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const topo = document.elementFromPoint(x, y);
    return {
      texto: b.textContent.trim(),
      centro: { x: Math.round(x), y: Math.round(y) },
      rect: r.toJSON(),
      noTopo: descrever(topo),
      recebeClique: b === topo || b.contains(topo),
      quemCobre: b === topo || b.contains(topo) ? null : ancestralFixo(topo),
    };
  });
  const r = aviso.getBoundingClientRect();
  return {
    aviso: { rect: r.toJSON(), z: getComputedStyle(aviso).zIndex },
    bodyPointerEvents: getComputedStyle(document.body).pointerEvents,
    htmlPointerEvents: getComputedStyle(document.documentElement).pointerEvents,
    botoes,
  };
});

// CANAL=chrome usa o Google Chrome instalado (headless novo = o navegador de verdade).
const navegador = await pw[motor].launch(process.env.CANAL ? { channel: process.env.CANAL } : {});
// TELAS=900x700,1000x700 (janela do app instalado sem maximizar) troca as telas padrão.
const TELAS = (process.env.TELAS ?? "1280x800,1440x900").split(",").map((t) => {
  const [width, height] = t.split("x").map(Number);
  return { nome: t, viewport: { width, height } };
});
const ROTAS = (process.env.ROTAS ?? "/dashboard,/os,/produtos,/pdv").split(",");
// simples: só a página. pendurada: a página tem uma requisição ao Supabase
// aberta (passa pelo SW antigo) na hora do clique. duas-abas: outra aba do app aberta.
// ocioso: clica 60 s depois do aviso. Para "a versão nova não assume", passe como
// <v2> um build com o skipWaiting() desligado no sw.js (ver o relatório da tarefa).
const CENARIOS = (process.env.CENARIOS ?? "simples").split(",");
const CASOS = [];
for (const cenario of CENARIOS) {
  for (const tela of TELAS) for (const rota of cenario === "simples" ? ROTAS : ["/dashboard"]) CASOS.push({ cenario, tela, rota });
}

for (const { cenario, tela, rota } of CASOS) {
  {
    const caso = `[${cenario}] ${tela.nome} ${rota}`;
    versao = 1;
    const ctx = await abrirContexto(navegador, tela.viewport);
    const pg = await ctx.newPage();
    const consoleLinhas = [];
    pg.on("console", (m) => {
      const t = m.text();
      if (/^\[(PWA|SW|Méc)\]/.test(t)) consoleLinhas.push(`${Date.now()} ${t}`);
    });
    // Marca o build da página (vem no console "[Méc] Build ID: ...").
    pg.on("console", (m) => {
      const b = m.text().match(/^\[Méc\] Build ID: (.*)$/);
      if (b) pg.evaluate((v) => { window.__build = v; }, b[1]).catch(() => {});
    });
    await pg.goto(`${BASE}${rota}`);
    await pg.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 60000 });
    await pg.reload();
    await assentar(pg);
    await pg.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await pg.evaluate(() => { window.__marcador = "pagina-v1"; });

    // Publica o v2 e o app procura ao voltar ao foco.
    versao = 2;
    await pg.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    for (let i = 0; i < 90 && !(await estadoSW(pg)).waiting; i++) await pg.waitForTimeout(1000);
    await pg.locator(AVISO).waitFor({ timeout: 10000 }).catch(() => {});
    const apareceu = await avisoVisivel(pg);
    registrar(`${caso}: aviso aparece`, apareceu);
    if (!apareceu) { await ctx.close(); continue; }

    let outra = null;
    if (cenario === "duas-abas") {
      outra = await ctx.newPage();
      await outra.goto(`${BASE}/os`);
      await assentar(outra);
    }
    if (cenario === "pendurada") {
      await pg.evaluate(() => {
        fetch("https://qztuzcchknptrvkdmdph.supabase.co/rest/v1/rpc/consulta_lenta", { method: "POST", headers: { Authorization: "Bearer ficticio", apikey: "ficticio" }, body: "{}" }).catch(() => {});
      });
      await pg.waitForTimeout(500);
    }
    if (cenario === "ocioso") {
      // O usuário clica bem depois: o navegador já parou o worker que espera (ocioso > 30 s).
      await pg.waitForTimeout(Number(process.env.OCIOSO_MS ?? 60000));
    }
    const antes = await estadoSW(pg);
    const medida = await medirBotoes(pg);
    log(`   ${caso} estado antes:`, antes);
    log(`   ${caso} medida:`, medida);
    const atualizar = medida.botoes.find((b) => /Atualizar/.test(b.texto));
    registrar(`${caso}: centro de "Atualizar agora" recebe o clique (H1)`, atualizar.recebeClique, atualizar.recebeClique ? "" : `coberto por ${JSON.stringify(atualizar.quemCobre ?? atualizar.noTopo)}`);
    await pg.screenshot({ path: path.join(SAIDA, `${rotulo}-${motor}-${cenario}-${tela.nome}-${rota.slice(1)}-1-aviso.png`) });

    // Clique de verdade (mouse no centro do botão, como o usuário).
    const t0 = Date.now();
    consoleLinhas.push(`${t0} --- clique do mouse em (${atualizar.centro.x}, ${atualizar.centro.y})`);
    const navegou = pg.waitForEvent("framenavigated", { timeout: 20000 }).then(() => Date.now() - t0).catch(() => null);
    await pg.mouse.click(atualizar.centro.x, atualizar.centro.y);
    await pg.waitForTimeout(300);
    const logoDepois = await pg.evaluate(() => {
      const b = [...document.querySelectorAll("[data-aviso-nova-versao] button")].find((x) => x.getBoundingClientRect().width > 0 && /Atualiz/.test(x.textContent));
      return b ? { texto: b.textContent.trim(), desativado: b.disabled } : null;
    }).catch(() => "navegando");
    log(`   ${caso} 300 ms depois do clique, botão:`, logoDepois);
    if (logoDepois && typeof logoDepois === "object") {
      await pg.screenshot({ path: path.join(SAIDA, `${rotulo}-${motor}-${cenario}-${tela.nome}-${rota.slice(1)}-1b-clique.png`) }).catch(() => {});
    }
    registros.push({ caso, botaoAposClique: logoDepois });
    const msNavegacao = await navegou;
    if (cenario !== "simples") {
      for (let i = 0; i < 8; i++) {
        await pg.waitForTimeout(1000);
        log(`   ${caso} +${i + 1}s depois da recarga:`, await estadoSW(pg).catch((e) => String(e)), "aviso:", await avisoVisivel(pg));
      }
    }
    await assentar(pg);
    await pg.waitForTimeout(2500);
    const depois = await estadoSW(pg).catch((e) => ({ erro: String(e) }));
    const marcador = await pg.evaluate(() => window.__marcador ?? null).catch(() => "erro");
    const avisoDepois = await avisoVisivel(pg);
    log(`   ${caso} estado depois:`, depois, "marcador:", marcador, "recarga em ms:", msNavegacao);
    log(`   ${caso} console:\n      ${consoleLinhas.join("\n      ")}`);
    registrar(`${caso}: clique recarrega a página`, marcador === null && msNavegacao !== null, `recarregou em ${msNavegacao} ms`);
    registrar(`${caso}: versão nova controla (sem waiting) e o build mudou`, depois.waiting === null && depois.build !== null && depois.build !== antes.build, depois);
    registrar(`${caso}: aviso some depois de atualizar`, !avisoDepois);
    await pg.screenshot({ path: path.join(SAIDA, `${rotulo}-${motor}-${cenario}-${tela.nome}-${rota.slice(1)}-2-depois.png`) });
    await ctx.close();
  }
}

await navegador.close();
servidor.close();
writeFileSync(path.join(SAIDA, `resultado-${rotulo}-${motor}.json`), JSON.stringify({ resultados, registros }, null, 1));
const falhas = resultados.filter((r) => !r.ok).length;
log(falhas ? `${falhas} falha(s)` : "OK: nenhuma falha");
process.exit(falhas ? 1 : 0);
