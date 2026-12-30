// App DE VERDADE (build de produção) com um banco em memória por trás da API simulada: o que a tela
// grava é lido de volta, então dá para conferir estoque, vendas e a OS reaberta. Dados fictícios.
import { abrir, assentar } from "../testes-config-abas/apoio.mjs";
export { assentar, navegador } from "../testes-config-abas/apoio.mjs";

export const EU = "00000000-0000-4000-8000-0000000000aa", DONO = "00000000-0000-4000-8000-0000000000bb";
export const MATRIZ = "00000000-0000-4000-8000-0000000000e1", FILIAL = "00000000-0000-4000-8000-0000000000e2";
export const uuid = (n) => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;
const criado = "2026-06-10T12:00:00Z";
export const peca = (n, nome, x = {}) => ({ id: uuid(n), nome, user_id: EU, empresa_id: null, quantidade: 5, custo: 100, preco: 180, lucro: 80, qualidade: null, codigo_barras: null, fotos: [], deleted_at: null, created_at: criado, ...x });
export const servico = (n, nome, x = {}) => ({ id: uuid(n), nome, user_id: EU, empresa_id: null, custo: 0, preco: 100, lucro: 100, quantidade: 0, codigo: null, peca_id: null, peca_estoque_id: null, produto_estoque_id: null, tipo_servico_id: null, created_at: criado, ...x });

let conferidos = 0, falhas = 0;
export const ok = (v, m, x) => { conferidos++; if (!v) falhas++; console.log(`  ${v ? "✓" : "✗"} ${m}${v || x === undefined ? "" : ` ${JSON.stringify(x).slice(0, 500)}`}`); };
export const fim = () => { console.log(`\n${conferidos - falhas}/${conferidos} ok`); process.exitCode = falhas ? 1 : 0; };

/** Valor da coluna ou de caminho JSON simples (a->>b). */
const passa = (l, params) => [...params].every(([col, c]) => {
  if (["select", "order", "limit", "offset", "on_conflict", "columns", "or"].includes(col)) return true;
  if (c.startsWith("eq.")) return String(l[col]) === c.slice(3);
  if (c === "is.null") return l[col] == null;
  if (c.startsWith("in.(")) return c.slice(4, -1).split(",").map((s) => s.replace(/"/g, "")).includes(String(l[col]));
  if (c.startsWith("ilike.")) return new RegExp(`^${c.slice(6).replace(/[.+^$()[\]\\]/g, "\\$&").replace(/[%*]/g, ".*").replace(/_/g, ".")}$`, "i").test(l[col] ?? "");
  return true;
});

export async function abrirLoja(papel, opcoes, dados) {
  const app = await abrir(papel, opcoes);
  Object.assign(app.tabelas, { vendas: [], ordens_servico: [], clientes: [], contas: [] }, dados);
  let n = 900000;
  await app.ctx.route(/\.supabase\.co\/rest\/v1\/(?!rpc\/)/, async (r) => {
    const req = r.request(), url = new URL(req.url()), metodo = req.method(), nome = url.pathname.split("/").pop();
    if (metodo === "OPTIONS") return r.fallback();
    const headers = { "access-control-allow-origin": "*", "access-control-expose-headers": "*" };
    const t = (app.tabelas[nome] ??= []);
    const um = (req.headers().accept ?? "").includes("vnd.pgrst.object");
    const responder = (linhas, status) => um
      ? (linhas.length === 1 ? r.fulfill({ status, json: linhas[0], headers }) : r.fulfill({ status: 406, json: { code: "PGRST116", details: "0 rows", message: "0 rows" }, headers }))
      : r.fulfill({ status, json: linhas, headers: { ...headers, "content-range": `0-${Math.max(0, linhas.length - 1)}/${linhas.length}` } });
    if (metodo === "GET" || metodo === "HEAD") {
      let linhas = t.filter((l) => passa(l, url.searchParams));
      const ou = url.searchParams.get("or");
      if (ou?.includes("ilike")) { // nome.ilike.X,codigo.eq."Y": a conferência de duplicadas
        const partes = ou.slice(1, -1).split(/,(?=\w+\.(?:ilike|eq|is)\.)/).map((p) => p.match(/^(\w+)\.(\w+)\.(.*)$/));
        linhas = linhas.filter((l) => partes.some(([, col, op, v]) => passa(l, [[col, `${op}.${v.replace(/^"|"$/g, "")}`]])));
      }
      const embutir = (l) => (nome === "servicos" ? { ...l, pecas: app.tabelas.pecas?.find((p) => p.id === l.peca_id) ?? null } : l);
      return responder(linhas.map(embutir), 200);
    }
    app.gravacoes.push({ metodo, nome, corpo: req.postDataJSON(), busca: url.search });
    if (metodo === "POST") {
      const novas = [req.postDataJSON()].flat().map((l) => ({ id: uuid(++n), created_at: new Date().toISOString(), deleted_at: null, ...l }));
      t.push(...novas);
      return responder(novas, 201);
    }
    const alvo = t.filter((l) => passa(l, url.searchParams));
    if (metodo === "PATCH") for (const l of alvo) Object.assign(l, req.postDataJSON());
    if (metodo === "DELETE") app.tabelas[nome] = t.filter((l) => !alvo.includes(l));
    return responder(alvo, 200);
  });
  return app;
}
export const esperarTela = assentar;
