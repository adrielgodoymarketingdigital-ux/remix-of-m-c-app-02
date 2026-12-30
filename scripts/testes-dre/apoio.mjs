// Roda o useRelatorios DE VERDADE (o atual e o da origin/main) no Node, com React e
// Supabase simulados. O banco falso aplica os filtros da consulta e corta em 1000
// linhas, como o Supabase. Só dados fictícios.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "../..");
/** Último commit antes do DRE detalhado. */
const REF_ANTES = process.env.REF_ANTES ?? "1a0f96b";
/** Uma pasta por processo: os testes podem rodar ao mesmo tempo. */
const CACHE = join(RAIZ, "node_modules/.cache/testes-dre", String(process.pid));
process.on("exit", () => rmSync(CACHE, { recursive: true, force: true }));

const STUBS = {
  "@/integrations/supabase/client": "export const supabase = (globalThis.__supabase ??= {});",
  react: "export const useState = (v) => [v, () => {}]; export const useRef = (v) => ({ current: v }); export const useEffect = () => {}; export default {};",
  "@/hooks/use-toast": "export const useToast = () => ({ toast: (t) => globalThis.__avisos.push(t) });",
  "@/lib/i18n/instancia": `
    import i18next from "i18next";
    import pt from "./locales/pt-BR/financeiro";
    import es from "./locales/es/financeiro";
    i18next.init({ lng: "pt-BR", fallbackLng: "pt-BR", initAsync: false, interpolation: { escapeValue: false }, resources: { "pt-BR": { financeiro: pt }, es: { financeiro: es } } });
    export default i18next;`,
  "./useResolvedUserId": "export const useIdentidadeLeitura = () => globalThis.__identidade;",
};

async function empacotar(src, entrada, nome) {
  const outfile = join(CACHE, `${nome}.mjs`);
  await build({
    stdin: { contents: entrada, resolveDir: src, loader: "ts" },
    bundle: true, platform: "node", format: "esm", outfile, logLevel: "error",
    alias: { jspdf: join(RAIZ, "node_modules/jspdf/dist/jspdf.es.min.js") },
    plugins: [{
      name: "stubs",
      setup(b) {
        b.onResolve({ filter: /.*/ }, (a) => (a.path in STUBS ? { path: a.path, namespace: "stub" } : undefined));
        b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: STUBS[a.path], loader: "js", resolveDir: src }));
        b.onResolve({ filter: /^@\// }, (a) => b.resolve(`./${a.path.slice(2)}`, { resolveDir: src, kind: a.kind }));
      },
    }],
  });
  return import(pathToFileURL(outfile).href);
}

export async function carregarHooks() {
  const antes = join(CACHE, "antes");
  mkdirSync(antes, { recursive: true });
  execFileSync("tar", ["-x", "-C", antes], { input: execFileSync("git", ["-C", RAIZ, "archive", REF_ANTES, "src"], { maxBuffer: 1 << 28 }) });
  const hook = 'export { useRelatorios } from "./hooks/useRelatorios";';
  const [a, d] = await Promise.all([empacotar(join(antes, "src"), hook, "hook-antes"), empacotar(join(RAIZ, "src"), hook, "hook-depois")]);
  return { antes: a.useRelatorios, depois: d.useRelatorios };
}

/** Gerador do PDF com o i18next real. A instância do app usa import.meta.glob, que só existe no Vite. */
export const carregarPDF = () => empacotar(join(RAIZ, "src"), `
  export { montarDREPDF } from "./lib/financeiro/drePdf";
  export { default as i18n } from "@/lib/i18n/instancia";
`, "pdf");

// ---------- banco simulado ----------
const ehData = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v);
/** Como o Postgres com a sessão em UTC. */
const instante = (v) => Date.parse(v.length === 10 ? `${v}T00:00:00Z` : /Z|[+-]\d{2}:\d{2}$/.test(v) ? v : `${v}Z`);
const comparar = (a, b) => (ehData(a) && ehData(b) ? instante(a) - instante(b) : a < b ? -1 : a > b ? 1 : 0);
/** Lógica de três valores: comparar com nulo nunca é verdadeiro. */
const testar = (valor, op, alvo) => {
  if (op === "is") return alvo === "null" ? valor == null : valor === (alvo === "true");
  if (op === "not.is") return valor != null;
  if (valor == null) return false;
  if (op === "eq") return String(valor) === String(alvo);
  if (op === "neq") return String(valor) !== String(alvo);
  return op === "gte" ? comparar(valor, alvo) >= 0 : comparar(valor, alvo) <= 0;
};
export function partir(texto) {
  const partes = []; let nivel = 0, atual = "";
  for (const c of texto) {
    if (c === "(") nivel++;
    if (c === ")") nivel--;
    if (c === "," && nivel === 0) { partes.push(atual); atual = ""; } else atual += c;
  }
  return [...partes, atual];
}
export function condicao(texto) {
  if (texto.startsWith("and(")) { const c = partir(texto.slice(4, -1)).map(condicao); return (l) => c.every((f) => f(l)); }
  const [, coluna, op, alvo] = texto.match(/^(\w+)\.(not\.is|\w+)\.(.*)$/s);
  return (l) => testar(l[coluna], op, alvo);
}

export function simular(tabelas, { identidade = {}, userId = "eu", corte = 1000 } = {}) {
  const consultas = [];
  globalThis.__avisos = [];
  globalThis.__identidade = { userId, empresaId: null, isFilial: false, carregando: false, ...identidade };
  Object.assign(globalThis.__supabase, {
    auth: { getSession: async () => ({ data: { session: { user: { id: userId } } } }) },
    from(tabela) {
      const filtros = [], ordem = [], registro = { tabela, filtros: [] };
      let de = 0, ate = Infinity;
      const q = {
        select: () => q,
        order: (c, o = {}) => (ordem.push([c, o.ascending !== false]), q),
        range: (a, b) => ((de = a), (ate = b), q),
        in: (c, lista) => (filtros.push((l) => lista.includes(l[c])), registro.filtros.push(["in", c, lista.length]), q),
        or: (t) => { const f = partir(t).map(condicao); filtros.push((l) => f.some((x) => x(l))); registro.filtros.push(["or", t]); return q; },
        then(ok, erro) {
          consultas.push({ ...registro, de });
          const falha = globalThis.__falharEm === tabela;
          let linhas = (tabelas[tabela] ?? []).filter((l) => filtros.every((f) => f(l)));
          linhas = linhas.toSorted((a, b) => { for (const [c, asc] of ordem) { const r = a[c] == null ? 1 : b[c] == null ? -1 : comparar(a[c], b[c]); if (r) return asc ? r : -r; } return 0; });
          return Promise.resolve(falha ? { data: null, error: new Error("fora do ar") } : { data: structuredClone(linhas.slice(de, Math.min(ate + 1, de + corte))), error: null }).then(ok, erro);
        },
      };
      for (const op of ["eq", "neq", "gte", "lte", "is"]) q[op] = (c, v) => { filtros.push((l) => testar(l[c], op, op === "is" ? String(v) : v)); registro.filtros.push([op, c, v]); return q; };
      return q;
    },
  });
  return { consultas };
}

// ---------- dados fictícios ----------
export function sorteio(semente) {
  let s = semente;
  return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
}

/** Loja sorteada com todos os casos: a prazo, pagamento duplo, item de OS, peça no PDV, cancelada... */
export function lojaSorteada(semente, { vendas = 120, ordens = 60, inicio = "2026-10-20", dias = 80, empresas = [null] } = {}) {
  const r = sorteio(semente), um = (l) => l[Math.floor(r() * l.length)], valor = (max) => Math.round(r() * max * 100) / 100;
  const base = Date.parse(`${inicio}T03:00:00Z`);
  const quando = () => new Date(base + Math.floor(r() * dias * 86_400_000)).toISOString();
  const id = (p, n) => `${p}-${String(n).padStart(6, "0")}`;
  const produtos = Array.from({ length: 25 }, (_, i) => ({ id: id("prod", i), nome: `Produto ${i}`, preco: 50, custo: i % 5 === 0 ? 0 : 5 + i }));
  const pecas = Array.from({ length: 10 }, (_, i) => ({ id: id("peca", i), nome: `Peça ${i}`, custo: 10 + i }));
  const aparelhos = Array.from({ length: 15 }, (_, i) => ({ id: id("disp", i), marca: um(["Apple", "Samsung"]), modelo: `Modelo ${i % 6}`, preco: 900, custo: 300 + i * 10 }));
  const t = { vendas: [], ordens_servico: [], servicos: [{ id: "serv-1", nome: "Troca de tela", preco: 200, custo: 35 }], servicos_avulsos: [], vendas_avulsas: [], contas: [] };
  for (let i = 0; i < vendas; i++) {
    const caso = r(), aparelho = r() < 0.3, prod = um(produtos), disp = um(aparelhos), peca = um(pecas), data = quando();
    const v = {
      id: id("venda", i), user_id: "eu", empresa_id: um(empresas), cancelada: r() < 0.08, tipo: aparelho ? "dispositivo" : "produto", data, data_recebimento: null, recebido: true,
      dispositivo_id: aparelho ? disp.id : null, produto_id: aparelho ? null : prod.id, peca_id: null, dispositivos: aparelho ? disp : null, produtos: aparelho ? null : prod, pecas: null,
      quantidade: aparelho ? 1 : um([1, 1, 2, 3, null]), total: valor(aparelho ? 2000 : 300) + 1, valor_desconto_manual: r() < 0.2 ? valor(20) : 0, valor_desconto_cupom: null,
      custo_unitario: r() < 0.15 ? 0 : aparelho ? disp.custo : prod.custo, forma_pagamento: um(["pix", "dinheiro", "credito", "debito"]), parcela_numero: null, total_parcelas: null,
      grupo_venda: id("grupo", i), segunda_forma_pagamento: null, valor_segunda_forma: null, observacoes: null,
    };
    if (caso < 0.12) { // a prazo parcelada, parte recebida
      const n = um([2, 3, 4]);
      for (let p = 1; p <= n; p++) {
        const recebido = r() < 0.6;
        t.vendas.push({ ...v, id: id(`venda-p${p}`, i), forma_pagamento: "a_receber", parcela_numero: p, total_parcelas: n, total: Math.round((v.total / n) * 100) / 100, custo_unitario: v.custo_unitario / n, recebido, data_recebimento: recebido ? quando() : null });
      }
      continue;
    }
    if (caso < 0.2) { // pagamento duplo, 2ª forma a receber
      t.vendas.push({ ...v, segunda_forma_pagamento: "a_receber", valor_segunda_forma: Math.round(v.total * 40) / 100 });
      const recebido = r() < 0.6;
      t.vendas.push({ ...v, id: id("venda-2f", i), forma_pagamento: "a_receber", total: Math.round(v.total * 40) / 100, valor_desconto_manual: 0, custo_unitario: r() < 0.3 ? 0 : v.custo_unitario * 0.4, recebido, data_recebimento: recebido ? quando() : null, observacoes: "pagamento_duplo_secundario" });
      continue;
    }
    if (caso < 0.27) Object.assign(v, { observacoes: `Peça/Produto utilizado na OS ${i}` });
    else if (caso < 0.33) Object.assign(v, { tipo: "produto", dispositivo_id: null, produto_id: null, dispositivos: null, produtos: null, peca_id: peca.id, pecas: peca, custo_unitario: peca.custo });
    else if (caso < 0.36) Object.assign(v, { total_parcelas: 3, parcela_numero: um([1, 2]), forma_pagamento: "credito_parcelado" });
    else if (caso < 0.4) Object.assign(v, { dispositivos: null, produtos: null, observacoes: "Nome gravado [forma:Carnê]" });
    t.vendas.push(v);
  }
  for (let i = 0; i < ordens; i++) {
    const usados = r() < 0.6 ? [um(produtos), um(pecas)].map((p, k) => ({ id: p.id, nome: p.nome, tipo: k ? "peca" : "produto", quantidade: um([1, 2]), custo_unitario: r() < 0.2 ? 0 : p.custo, preco_total: valor(120) })) : [];
    const custos = r() < 0.2 ? [{ id: "c1", tipo: um(["frete", "brinde", "outro"]), descricao: "Item", valor: valor(30) + 1, repassar_cliente: r() < 0.5 }] : [];
    const total = valor(400) + usados.reduce((s, u) => s + u.preco_total, 0) + custos.filter((c) => c.repassar_cliente).reduce((s, c) => s + c.valor, 0);
    const forma = um(["pix", "a_prazo", "dinheiro"]), entrada = r() < 0.3 ? Math.min(total, 50) : 0, entregue = r() < 0.8;
    const os = { id: id("os", i), numero_os: String(i + 1), user_id: "eu", empresa_id: um(empresas), deleted_at: r() < 0.05 ? quando() : null, status: entregue ? um(["entregue", "garantia"]) : um(["finalizado", "aguardando", "cancelado"]), total, forma_pagamento: forma, data_saida: entregue ? quando() : null, created_at: quando(), servico_id: "serv-1", servico: t.servicos[0], segunda_forma_pagamento: null, valor_segunda_forma: null,
      avarias: { servicos_realizados: r() < 0.8 ? [{ nome: "Troca de tela", custo: valor(80) }, ...(r() < 0.3 ? [{ nome: "Limpeza", custo: 0 }] : [])] : [], produtos_utilizados: usados, custos_adicionais: custos, dados_pagamento: { forma, entrada, saldo_cancelado: r() < 0.05 } } };
    t.ordens_servico.push(os);
    if (forma === "a_prazo" || entrada) t.contas.push({ id: id("conta-os", i), user_id: "eu", empresa_id: os.empresa_id, tipo: "receber", status: um(["pendente", "recebido"]), os_numero: os.numero_os, valor: total, data: quando().slice(0, 10), nome: "OS", descricao: "", categoria: "OS" });
  }
  for (let i = 0; i < 15; i++) {
    t.servicos_avulsos.push({ id: id("sa", i), user_id: "eu", empresa_id: um(empresas), nome: "Formatação", preco: valor(100), custo: valor(20), status: um(["finalizado", "cancelado"]), created_at: quando() });
    t.vendas_avulsas.push({ id: id("va", i), user_id: "eu", descricao: um(["Capinha", "Cabo usb", "cabo  USB"]), valor: valor(60), deleted_at: r() < 0.1 ? quando() : null, created_at: quando() });
  }
  for (let i = 0; i < 40; i++) {
    const pagar = r() < 0.75, data = quando().slice(0, 10);
    // Dia 1º fora do sorteio: é o caso corrigido na evolução mensal, testado à parte.
    t.contas.push({ id: id("conta", i), user_id: "eu", empresa_id: um(empresas), os_numero: null, tipo: pagar ? "pagar" : "receber", status: pagar ? um(["pago", "pago", "pendente"]) : um(["recebido", "pendente"]), nome: "Conta", valor: valor(500), data: data.endsWith("-01") ? `${data.slice(0, 8)}02` : data, data_pagamento: r() < 0.5 ? quando().slice(0, 10) : null, descricao: pagar ? "Taxa 3% da bandeira Visa sobre a venda" : r() < 0.3 ? "venda_id:x" : "Aluguel de sala", categoria: pagar ? um(["Aluguel", "Energia", "Taxa de Cartão", "", null]) : "Outros", compra_estoque: r() < 0.1 });
  }
  return t;
}
