// Dados simulados e atalhos das telas de Notas fiscais (telas.playwright.mjs e selecao.playwright.mjs).
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { abrir } from "../testes-config-abas/apoio.mjs";

export const EU = "00000000-0000-4000-8000-0000000000aa", OUTRA = "00000000-0000-4000-8000-0000000000cc", FILIAL = "00000000-0000-4000-8000-0000000000e2";
export const PAPEL = "admin com a nota de produtos conectada"; // admin: pode trocar o idioma e a RLS o deixaria ler todas as lojas

const [ano, mes] = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date()).split("-").map(Number);
export const MES = `${ano}-${String(mes).padStart(2, "0")}`;
export const noDia = (d, hora = "12:00") => `${MES}-${String(d).padStart(2, "0")}T${hora}:00-03:00`;
/** 23h30 do último dia do mês passado em Brasília: em UTC já é este mês. */
export const mesPassado = new Date(new Date(`${MES}-01T00:00:00-03:00`).getTime() - 30 * 60_000).toISOString();
export const uuid = (n) => `11111111-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const OS1 = uuid(901), VENDA = uuid(902);

export const saida = (n, extra) => ({ id: uuid(n), user_id: EU, empresa_id: null, tipo: "nfse", numero: null, serie: null, status: "autorizada", ambiente: "producao", origem: "os", origem_id: OS1, valor_total: 10, created_at: noDia(n), xml_url: null, pdf_url: null, motivo_erro: null, incerto: false, tentativa: 1, copias: [], ...extra });
export const copias = (n, ...tipos) => tipos.map((tipo) => ({ tipo, caminho: `${EU}/${uuid(n)}/${tipo}.${tipo === "pdf" ? "pdf" : "xml"}` }));
export const SAIDAS = () => [
  saida(1, { numero: "123", valor_total: 150.5, copias: copias(1, "xml", "pdf"), cliente_final: "NOME DO CLIENTE" }),
  saida(2, { tipo: "nfce", numero: "100", serie: "1", valor_total: 40, origem: "venda", origem_id: VENDA, xml_url: `${EU}/${uuid(2)}.xml`, pdf_url: `${EU}/${uuid(2)}.pdf` }),
  saida(3, { tipo: "nfe", numero: "7", serie: "1", status: "cancelada", valor_total: 99, copias: copias(3, "xml", "pdf", "xml_cancelamento") }),
  saida(4, { status: "rejeitada", valor_total: 70 }),
  saida(5, { tipo: "nfce", status: "processando", valor_total: 60 }),
  saida(6, { tipo: "nfce", numero: "101", serie: "1", valor_total: 9.5, origem: "venda", origem_id: VENDA }),
  saida(7, { numero: "55", ambiente: "homologacao", valor_total: 5000, copias: copias(7, "xml", "pdf") }),
  saida(8, { numero: "77", created_at: mesPassado, valor_total: 33, copias: copias(8, "xml", "pdf") }),
  saida(9, { numero: "666", user_id: OUTRA, valor_total: 6666, copias: copias(9, "xml") }),
];
export const compra = (n, extra) => ({ id: uuid(100 + n), user_id: EU, empresa_id: null, emitente_nome: "Peças São João Ltda", emitente_cnpj: "11222333000181", numero: String(n), serie: "1", chave_acesso: String(n).padStart(44, "3"), data_emissao: noDia(n), valor_total_centavos: 12345, status: "concluida", xml_path: `${EU}/${String(n).padStart(44, "3")}.xml`, itens: [{ count: n }], created_at: noDia(n), ...extra });
export const COMPRAS = () => [
  compra(1), compra(2, { emitente_nome: "Distribuidora Norte", emitente_cnpj: "12345678909", xml_path: null, valor_total_centavos: 1000 }), compra(3, { status: "cancelada", valor_total_centavos: 7700 }),
  compra(4, { empresa_id: FILIAL, emitente_nome: "Só da Filial" }), compra(5, { user_id: OUTRA, emitente_nome: "Outra Loja" }), compra(6, { data_emissao: mesPassado, emitente_nome: "Do mês passado" }),
];

/** Abre o app com as duas tabelas, o storage e a importação simulados como o Supabase responde. */
export async function preparar(papel, opcoes, mudar = {}) {
  const a = await abrir(papel, opcoes);
  const e = { saidas: SAIDAS(), compras: COMPRAS(), consultas: [], assinadas: [], baixados: [], enviados: [], funcoes: [], rpcs: [], registros: [], falhar: () => false, atraso: 0, erroSaida: false, ...mudar };
  a.tabelas.ordens_servico = [{ id: OS1, numero_os: "000123", user_id: EU, deleted_at: null, created_at: noDia(1) }];
  a.tabelas.produtos[0].codigo_barras = "7891234567895";
  a.pg.on("console", (m) => e.registros.push(m.text()));
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };
  const passa = (linha, params) => [...params].every(([c, v]) => {
    if (["select", "order", "limit", "offset"].includes(c)) return true;
    const [op, ...resto] = v.split("."), valor = resto.join(".");
    if (op === "eq") return String(linha[c]) === valor;
    if (op === "is") return linha[c] == null;
    if (op === "gte") return new Date(linha[c]) >= new Date(valor);
    if (op === "lte") return new Date(linha[c]) <= new Date(valor);
    return true;
  });
  await a.ctx.route(/supabase\.co\/(rest\/v1\/(notas_fiscais|notas_fiscais_arquivos|compras_xml_importadas)\b|rest\/v1\/rpc\/importar_nfe_compra|storage\/v1|functions\/v1)/, async (r) => {
    const req = r.request(), u = new URL(req.url()), json = (corpo, status = 200) => r.fulfill({ status, json: corpo, headers });
    if (req.method() === "OPTIONS") return r.fulfill({ status: 204, headers });
    const fim = u.pathname.split("/").pop();
    if (u.pathname.startsWith("/functions/v1/")) {
      const corpo = req.postDataJSON(); e.funcoes.push({ nome: fim, corpo });
      const n = e.saidas.find((x) => x.id === corpo?.nota_id);
      if (!n || !fim.endsWith("-consultar")) return json({});
      n.copias = copias(Number(n.id.slice(-12)), "xml", "pdf");
      return json({ nota: { ...n, copias: undefined }, copia: { pendentes: [], sem_xml_cancelamento: false } });
    }
    if (u.pathname.startsWith("/storage/v1/object/sign/")) {
      const caminho = decodeURIComponent(u.pathname.replace("/storage/v1/object/sign/", ""));
      if (req.method() !== "POST") return r.fulfill({ status: 200, contentType: "text/plain", body: "arquivo", headers });
      e.assinadas.push({ caminho, ...req.postDataJSON() });
      return json({ signedURL: `/object/sign/${caminho}?token=x` });
    }
    if (u.pathname.startsWith("/storage/v1/object/")) {
      const caminho = decodeURIComponent(u.pathname.replace("/storage/v1/object/", "").replace("authenticated/", ""));
      if (req.method() !== "GET") { e.enviados.push(caminho); return json({ Key: caminho, Id: "x" }); }
      e.baixados.push(caminho);
      return e.falhar(caminho) ? json({ message: "fora do ar" }, 500) : r.fulfill({ status: 200, contentType: "application/octet-stream", body: `conteudo de ${caminho}`, headers });
    }
    if (fim === "importar_nfe_compra") {
      const { payload } = req.postDataJSON(); e.rpcs.push(payload);
      if (e.rpcErro) return json(e.rpcErro, 409);
      e.compras.push(compra(50, { emitente_nome: "FORNECEDOR FICTICIO DE ACESSORIOS LTDA", chave_acesso: e.chave, numero: "1234", data_emissao: noDia(9), created_at: noDia(9), valor_total_centavos: 5000, xml_path: `${EU}/${e.chave}.xml`, itens: [{ count: 1 }] }));
      return json({ importacao_id: uuid(150), itens: 1, vinculados: 1, novos: 0, unidades: 10, custo_total_centavos: 5000, xml_anexado: true });
    }
    const deSaida = fim === "notas_fiscais";
    if (deSaida || fim === "compras_xml_importadas") e.consultas.push({ fim, busca: u.searchParams.toString(), dono: u.searchParams.get("user_id") });
    if (deSaida && /copias/.test(u.searchParams.get("select") ?? "")) {
      if (e.atraso) await new Promise((ok) => setTimeout(ok, e.atraso));
      if (e.erroSaida) return json({ message: "fora do ar" }, 500);
    }
    let linhas = (deSaida ? e.saidas : fim === "compras_xml_importadas" ? e.compras : []).filter((l) => passa(l, u.searchParams));
    linhas.sort((x, y) => new Date(y.data_emissao ?? y.created_at) - new Date(x.data_emissao ?? x.created_at));
    const ini = Number(u.searchParams.get("offset") ?? 0), max = Number(u.searchParams.get("limit") ?? 1000);
    linhas = linhas.slice(ini, ini + max);
    if ((req.headers().accept ?? "").includes("vnd.pgrst.object")) return linhas.length === 1 ? json(linhas[0]) : json({ code: "PGRST116", details: `${linhas.length} rows`, message: "0 rows" }, 406);
    return r.fulfill({ json: linhas, headers: { ...headers, "content-range": `0-${Math.max(0, linhas.length - 1)}/${linhas.length}` } });
  });
  return { ...a, e };
}

export const curta = (pg) => { const u = new URL(pg.url()); return u.pathname + u.search + u.hash; };
export const visivel = (pg, id) => pg.locator(`[data-testid="${id}"]:visible`);
export const idsNaTela = (pg, id) => visivel(pg, id).evaluateAll((x) => x.map((n) => Number(n.dataset.nota.slice(-12))));
export const linha = (pg, id, n) => pg.locator(`[data-testid="${id}"][data-nota="${uuid(n)}"]:visible`);
export const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const limpo = (t) => t.replace(/\s+/g, " ").trim();
export async function escolher(pg, campo, opcao) { await pg.locator(`#notas-filtro-${campo}`).click(); await pg.getByRole("option", { name: opcao, exact: true }).click(); }
export async function semSobra(pg) { return pg.evaluate(() => { const m = document.querySelector("main"); return document.documentElement.scrollWidth - document.documentElement.clientWidth <= 1 && m.scrollWidth - m.clientWidth <= 1 && [...m.querySelectorAll("table")].every((x) => x.parentElement.scrollWidth - x.parentElement.clientWidth <= 1); }); }
export async function assinar(pg, botao) { const popup = pg.waitForEvent("popup"); await botao.click(); await (await popup).close(); }
export async function baixarZip(pg) { const espera = pg.waitForEvent("download"); await visivel(pg, "notas-zip-gerar").click(); const d = await espera; return { nome: d.suggestedFilename(), arquivos: unzipSync(new Uint8Array(readFileSync(await d.path()))) }; }
