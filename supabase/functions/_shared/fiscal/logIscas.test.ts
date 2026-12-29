// deno test --allow-read --allow-run --allow-write --allow-env supabase/functions/_shared/fiscal/logIscas.test.ts
// NADA sensível no log: todas as funções fiscais rodam com textos-isca no lugar de
// nome, documento, descrição, senha, .pfx, chaves e CSC, no acerto e em cada tipo de
// falha (inclusive o emissor devolvendo as iscas no corpo do erro e a rede falhando
// com as iscas na mensagem). Olha o log das funções, TODO o console e a resposta.
//
// O segundo teste prova que o primeiro PEGA vazamento: copia o código para uma pasta
// temporária, põe de propósito um vazamento em cada cópia e exige que o teste FALHE.
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { Linha } from "./acesso.ts";
import { cifrar, cifrarProducao, importarChaveMestra } from "./cifra.ts";
import { configurarNfseSandbox } from "./configurarNfse.ts";
import { lerPfx } from "./lerPfx.ts";
import type { AcessoProducaoNfse } from "./nfseAcesso.ts";
import { criarSpedy } from "./spedy.ts";
import { criarSpedyEmpresaProducao } from "./spedyEmpresaProducao.ts";
import { criarSpedyLeituraEmpresa, criarSpedyNfse } from "./spedyNfse.ts";
import { CHAVE_MESTRA_TESTE, DONO_LIBERADO, postJson } from "../testes/fiscalFake.ts";
import { ISCAS, iscasEm } from "../testes/iscas.ts";
import { CFG_LOJA, CNPJ_LOJA, EMPRESA_REAL, lojaEmProducao, NOTA_REAL, NOTA_TESTE, notaReal, notaTeste, OS_LOJA } from "../testes/producaoFake.ts";
import { criarHandler as hCertificado } from "../../fiscal-certificado-enviar/enviarCertificado.ts";
import { criarHandler as hCriar } from "../../fiscal-empresa-criar/criarEmpresa.ts";
import { criarHandler as hStatus } from "../../fiscal-status-sincronizar/sincronizarStatus.ts";
import { criarHandler as hEmitir } from "../../fiscal-nfse-emitir/emitirNfse.ts";
import { criarHandler as hConsultar } from "../../fiscal-nfse-consultar/consultarNfse.ts";
import { criarHandler as hCancelar } from "../../fiscal-nfse-cancelar/cancelarNfse.ts";
import { criarHandler as hInfo } from "../../fiscal-nfse-info/infoNfse.ts";
import { criarHandler as hCsc } from "../../fiscal-csc-salvar/salvarCsc.ts";
import { criarHandler as hAtivar } from "../../fiscal-producao-ativar/ativar.ts";
import { criarHandler as hEmitirProdutos } from "../../fiscal-produtos-emitir/emitirProdutos.ts";
import { criarHandler as hConsultarProdutos } from "../../fiscal-produtos-consultar/consultarProdutos.ts";
import { criarHandler as hCancelarProdutos } from "../../fiscal-produtos-cancelar/cancelarProdutos.ts";
import { criarHandler as hNumeracao } from "../../fiscal-produtos-numeracao/gravarNumeracao.ts";
import { cifrarCscProducao } from "./produtosProducao.ts";
import type { DependenciasProdutos } from "./produtosAcesso.ts";
import { criarSpedyProdutos } from "./spedyProdutos.ts";
import type { BancoAtivacao } from "../../fiscal-producao-ativar/banco.ts";
import { configurarNfseProducao } from "./configurarNfseProducao.ts";
import { pfxFake } from "../testes/pfxFake.ts";

const TODAS = Object.values(ISCAS).join(" | ");
type Rede = "ok" | "eco400" | "eco500" | "eco401" | "queda" | "estranha";

/** so = o modo de falha vale apenas nesta rota ("METODO fim-do-caminho"); as outras respondem certo. */
function rede(modoPedido: Rede, so?: string) {
  return ((url: string, init: RequestInit = {}) => {
    const rota = `${init.method ?? "GET"} ${new URL(url).pathname.split("/").pop()}`;
    const modo = !so || so === rota ? modoPedido : "ok";
    if (modo === "queda") return Promise.reject(new TypeError(`falha ao enviar ${TODAS}`));
    const eco = JSON.stringify({ errors: [{ message: `recusado: ${TODAS}` }], senha: ISCAS.senha });
    if (modo === "eco400") return Promise.resolve(new Response(eco, { status: 400 }));
    if (modo === "eco401") return Promise.resolve(new Response(eco, { status: 401 }));
    if (modo === "eco500") return Promise.resolve(new Response(eco, { status: 500 }));
    if (modo === "estranha") return Promise.resolve(new Response(eco, { status: 200 }));
    const prod = url.startsWith("https://api.");
    const env = prod ? "production" : "development";
    const c = new URL(url).pathname;
    const r = (o: unknown) => Promise.resolve(new Response(typeof o === "string" ? o : JSON.stringify(o)));
    if (c.endsWith("/settings")) return r({ serviceInvoice: { environmentType: env, issueType: "annfs", series: "1", nextNumber: 1 }, consumerInvoice: { environmentType: env, series: "1", nextNumber: 2, tokenId: "1", csc: ISCAS.csc }, productInvoice: { environmentType: env, series: "1" } });
    if (c.endsWith("/certificates")) return r([{ kind: "own", isDefault: true, expirationAt: "2028-01-01T12:00:00Z" }]);
    if (c.endsWith("/companies") && init.method !== "POST") return r({ items: [], hasNext: false });
    if (c.endsWith("/companies")) return r({ id: "emp-nova", apiCredentials: { apiKey: prod ? ISCAS.chaveReal : ISCAS.chaveTeste } });
    if (c.includes("/companies/")) return r({ id: c.split("/").pop(), federalTaxNumber: "11222333000181" });
    if (c.endsWith("/xml")) return r("<?xml version=\"1.0\"?><NFSe/>");
    if (c.endsWith("/pdf")) return r("%PDF-1.4 teste");
    return r({ id: "nf-1", status: init.method === "POST" ? "enqueued" : "authorized", environmentType: env, number: 1 });
  }) as unknown as typeof fetch;
}

async function montar(modo: Rede, ambienteConfig: "producao" | "homologacao", extra: Linha = {}) {
  const l = await lojaEmProducao({ ambienteConfig, notas: [notaReal(), notaTeste()] });
  const mestra = await importarChaveMestra(CHAVE_MESTRA_TESTE);
  l.tabelas.fiscal_segredos[1].api_key_cifrada = await cifrar(ISCAS.chaveTeste, mestra, CFG_LOJA);
  l.tabelas.fiscal_empresas_producao[0].api_key_cifrada = await cifrarProducao(ISCAS.chaveReal, mestra, { configId: CFG_LOJA, lojaId: DONO_LIBERADO, empresaId: EMPRESA_REAL });
  Object.assign(l.tabelas.fiscal_config[1], { certificado_status: "valido", certificado_validade: "2028-01-01", ...extra });
  Object.assign(l.tabelas.clientes[1], { nome: ISCAS.nome, cpf: ISCAS.documento });
  l.tabelas.ordens_servico[1].avarias = { servicos_realizados: [{ id: "s", nome: ISCAS.descricao, preco: 100 }] };
  for (const n of l.tabelas.notas_fiscais.filter((x) => x.user_id === DONO_LIBERADO)) Object.assign(n, { xml_url: null });
  const f = rede(modo);
  Object.assign(l.deps, {
    nfse: criarSpedyNfse({ fetch: f, ambiente: "homologacao" }),
    provedor: criarSpedy({ fetch: f, chaveTitular: ISCAS.chaveTitularTeste }),
    chaveTitular: () => ISCAS.chaveTitularTeste,
    titularId: () => "tit-teste",
  });
  Object.assign(l.deps.producao as AcessoProducaoNfse, {
    nfse: criarSpedyNfse({ fetch: f, ambiente: "producao" }),
    chaveTitular: () => ISCAS.chaveTitularProd,
    empresa: criarSpedyLeituraEmpresa({ fetch: f, ambiente: "producao" }),
  });
  return { l, f };
}

/** 5C: a mesma loja com CSC, produto com perfil validado e OS paga em pix. */
async function lojaProdutos(l: Awaited<ReturnType<typeof montar>>["l"], f: typeof fetch): Promise<DependenciasProdutos> {
  const perfil = "ffffffff-0000-4000-8000-000000000001";
  l.tabelas.fiscal_segredos[1].csc_id = "1";
  l.tabelas.fiscal_segredos[1].csc_token_cifrado = await cifrar(ISCAS.csc, await importarChaveMestra(CHAVE_MESTRA_TESTE), CFG_LOJA);
  Object.assign(l.tabelas.configuracoes_loja[1], { estado: "SP", inscricao_estadual: "110042490114" });
  l.tabelas.produtos = [{ id: "p", user_id: DONO_LIBERADO, ncm: "85177900", unidade: "UN", perfil_tributario_id: perfil, tem_nota_entrada: true }];
  l.tabelas.fiscal_perfis_tributarios = [{ id: perfil, ativo: true, validado_em: "2027-01-01", cfop: "5102", csosn_cst: "102", origem: "0", pis_cofins: "49", uf: "SP", tipo_item: "produto" }];
  l.tabelas.ordens_servico[1].avarias = { produtos_utilizados: [{ id: "p", nome: ISCAS.descricao, tipo: "produto", quantidade: 1, preco_total: 10 }], dados_pagamento: { forma: "pix" } };
  return comProdutos(l, f);
}

type LojaIsca = Awaited<ReturnType<typeof montar>>["l"];
/** Fiscal 8: os dois emissores de produtos e a liberação própria (só vale com a loja em produção). */
const comProdutos = (l: LojaIsca, f: typeof fetch): DependenciasProdutos => ({
  ...l.deps,
  produtos: criarSpedyProdutos({ fetch: f }),
  producao: {
    ...l.deps.producao!,
    produtos: criarSpedyProdutos({ fetch: f, ambiente: "producao" }),
    decisaoProdutos: () => Promise.resolve("liberada"),
    numeracao: { iniciar: () => Promise.resolve({ resultado: "ok", token: "t" }), encerrar: () => Promise.resolve(true) },
  },
});

/** A loja de lojaProdutos com CSC e numeração de PRODUÇÃO. */
async function lojaProdutosReal(l: LojaIsca, f: typeof fetch): Promise<DependenciasProdutos> {
  const deps = await lojaProdutos(l, f);
  const n = { empresa: EMPRESA_REAL, serie: "1", gravada_em: "2027-01-01" };
  Object.assign(l.tabelas.fiscal_segredos[1], {
    csc_producao_id: "1", csc_producao_enviado_em: "2027-01-01", numeracao_producao: { nfce: n, nfe: n },
    csc_producao_token_cifrado: await cifrarCscProducao(ISCAS.csc, await importarChaveMestra(CHAVE_MESTRA_TESTE), CFG_LOJA),
  });
  return deps;
}

function pedidoCertificado() {
  const form = new FormData();
  form.append("certificado", new Blob([ISCAS.pfx]), "loja.pfx");
  form.append("senha", ISCAS.senha);
  return new Request("http://local/x", { method: "POST", headers: { Authorization: "Bearer token-dono" }, body: form });
}

const PFX_ISCA = pfxFake({ cnpj: CNPJ_LOJA, senha: ISCAS.senha, vence: "2027-12-01T12:00:00Z" });
/** Ativação (ou renovação) da produção com .pfx de verdade, chegando até a rota que falha. */
async function ativar(modo: Rede, so: string | undefined, renovar: boolean, senha: string = ISCAS.senha) {
  const m = await montar(modo, renovar ? "producao" : "homologacao");
  const f = rede(modo, so);
  const { l } = m;
  Object.assign(l.tabelas.configuracoes_loja[1], { razao_social: ISCAS.nome });
  if (!renovar) l.tabelas.fiscal_empresas_producao = [];
  const linha = l.tabelas.fiscal_empresas_producao[0];
  const sim = () => Promise.resolve(true);
  const banco: BancoAtivacao = {
    iniciar: () => Promise.resolve({ resultado: renovar ? "renovar" : "criar", vagaId: renovar ? String(linha.id) : "vaga-1", codigo: "codigo-1", empresaId: renovar ? EMPRESA_REAL : null }),
    criacaoIniciada: sim, gravarEmpresa: sim, marcarIncerta: sim, devolver: sim, ativar: sim, encerrar: sim,
  };
  const form = new FormData();
  form.append("certificado", new Blob([PFX_ISCA]), "loja.pfx");
  for (const [k, v] of [["senha", senha], ["serie", "1"], ["proximo_numero", so?.startsWith("PUT") ? "2" : "1"], ["confirmar_nota_real", "true"]]) form.append(k, v);
  const chaveTitular = ISCAS.chaveTitularProd;
  const resp = await hAtivar({
    ...l.deps, banco,
    provedor: criarSpedyEmpresaProducao({ fetch: f, chaveTitular }),
    chaveTitular: () => chaveTitular,
    titularId: () => "tit-prod",
    configurarNfse: (id, n) => configurarNfseProducao({ fetch: f, chaveTitular, titularId: "tit-prod" }, id, n),
  })(new Request("http://local/x", { method: "POST", headers: { Authorization: "Bearer token-dono" }, body: form }));
  return { l, resp };
}

/** Roda tudo e devolve [origem, texto] de cada saída (log, console e resposta). */
async function rodarTudo(): Promise<{ saidas: [string, string][]; status: Record<string, number> }> {
  const saidas: [string, string][] = [];
  const status: Record<string, number> = {};
  let atual = "";
  const metodos = ["log", "info", "warn", "error", "debug"] as const;
  const originais = metodos.map((m) => console[m]);
  metodos.forEach((m) => (console[m] = (...a: unknown[]) => saidas.push([`${atual} console`, a.map((x) => (x instanceof Error ? `${x.message} ${x.stack}` : Deno.inspect(x, { depth: 9 }))).join(" ")])));
  try {
    for (const modo of ["ok", "eco400", "eco401", "eco500", "queda", "estranha"] as const) {
      const passos: [string, "producao" | "homologacao", Linha, (l: Awaited<ReturnType<typeof montar>>) => Promise<Response>][] = [];
      for (const amb of ["producao", "homologacao"] as const) {
        const nota = amb === "producao" ? NOTA_REAL : NOTA_TESTE;
        passos.push(
          ["emitir", amb, {}, ({ l }) => {
            l.tabelas.notas_fiscais = []; // sem nota anterior: monta o corpo e envia de verdade
            return hEmitir(l.deps)(postJson("token-dono", { ordem_servico_id: OS_LOJA, confirmarNotaReal: true }));
          }],
          ["consultar", amb, {}, ({ l }) => hConsultar(l.deps)(postJson("token-dono", { nota_id: nota }))],
          ["cancelar", amb, {}, ({ l }) => hCancelar(l.deps)(postJson("token-dono", { nota_id: nota, motivo: `Cancelar ${ISCAS.nome} ${ISCAS.documento}`, confirmarCancelamento: true }))],
          ["info", amb, {}, ({ l }) => hInfo(l.deps)(postJson("token-dono"))],
          ["status", amb, {}, ({ l }) => hStatus(l.deps)(postJson("token-dono"))],
        );
      }
      passos.push(
        ["certificado", "homologacao", {}, ({ l }) => hCertificado(l.deps)(pedidoCertificado())],
        ["certificado sem formulário", "homologacao", {}, ({ l }) => hCertificado(l.deps)(postJson("token-dono", { senha: ISCAS.senha }))],
        ["csc", "homologacao", {}, ({ l, f }) => hCsc(comProdutos(l, f))(postJson("token-dono", { csc_id: "1", csc_token: ISCAS.csc }))],
        ["csc inválido", "homologacao", {}, ({ l, f }) => hCsc(comProdutos(l, f))(postJson("token-dono", { csc_id: "x", csc_token: ISCAS.csc }))],
        ["produtos emitir", "homologacao", { serie_nfce: "1" }, async ({ l, f }) => hEmitirProdutos(await lojaProdutos(l, f))(postJson("token-dono", { ordem_servico_id: OS_LOJA }))],
        ["produtos emitir empresa", "homologacao", { serie_nfe: "1" }, async ({ l, f }) => {
          const deps = await lojaProdutos(l, f);
          Object.assign(l.tabelas.clientes[1], { cpf: null, cnpj: "11222333000181", endereco: "Rua", numero: "1", bairro: "B", cidade: "Araras", estado: "SP", cep: "13600000" });
          return hEmitirProdutos(deps)(postJson("token-dono", { ordem_servico_id: OS_LOJA }));
        }],
        ["produtos consultar", "homologacao", {}, async ({ l, f }) => {
          const deps = await lojaProdutos(l, f);
          l.tabelas.notas_fiscais.push({ ...notaTeste(), id: OS_LOJA, tipo: "nfce", status: "processando", xml_url: null, pdf_url: null });
          return hConsultarProdutos(deps)(postJson("token-dono", { nota_id: OS_LOJA }));
        }],
        ["csc", "producao", {}, async ({ l, f }) => hCsc(await lojaProdutosReal(l, f))(postJson("token-dono", { csc_id: "1", csc_token: ISCAS.csc }))],
        ["produtos numeração", "producao", {}, async ({ l, f }) => hNumeracao(await lojaProdutosReal(l, f))(postJson("token-dono", { modelo: "nfce", serie: "1", proximo_numero: "2", confirmar: true }))],
        ["produtos emitir", "producao", {}, async ({ l, f }) => hEmitirProdutos(await lojaProdutosReal(l, f))(postJson("token-dono", { ordem_servico_id: OS_LOJA, confirmarNotaReal: true }))],
        ...(["producao", "homologacao"] as const).flatMap((amb): typeof passos =>
          (["produtos consultar", "produtos cancelar"] as const).filter((nome) => amb === "producao" || nome === "produtos cancelar").map((nome) => [nome, amb, {}, async ({ l, f }) => {
            const deps = await lojaProdutosReal(l, f);
            l.tabelas.notas_fiscais.push({ ...(amb === "producao" ? notaReal() : notaTeste()), id: OS_LOJA, tipo: "nfce" });
            return nome === "produtos consultar"
              ? hConsultarProdutos(deps)(postJson("token-dono", { nota_id: OS_LOJA }))
              : hCancelarProdutos(deps)(postJson("token-dono", { nota_id: OS_LOJA, motivo: `Cancelar ${ISCAS.nome} ${ISCAS.documento}`, confirmarCancelamento: true }));
          }])),
        ["conectar", "homologacao", { spedy_company_id: null }, ({ l, f }) => {
          l.tabelas.fiscal_segredos.splice(1, 1);
          return hCriar({
            ...l.deps,
            agora: () => new Date("2026-12-16T15:00:00Z"),
            configurarNfse: (id) => configurarNfseSandbox({ fetch: f, chaveTitular: ISCAS.chaveTitularTeste, titularId: "tit-teste" }, id),
          })(postJson("token-dono"));
        }],
      );
      for (const [nome, amb, cfg, chamar] of passos) {
        atual = `${nome} ${amb} rede=${modo}`;
        const m = await montar(modo, amb, cfg);
        const r = await chamar(m);
        status[atual] = r.status;
        saidas.push([`${atual} log`, m.l.logs.join("\n")]);
        let corpo = await r.text();
        // O motivo do cancelamento volta na resposta para o próprio dono que o digitou (tela da
        // OS, desde a Parte C). Só esse campo, só na resposta; no log ele continua proibido.
        if (nome.endsWith("cancelar")) {
          const c = JSON.parse(corpo);
          if (c.nota) delete c.nota.motivo_cancelamento;
          corpo = JSON.stringify(c);
        }
        saidas.push([`${atual} resposta`, corpo]);
      }
      for (const so of [undefined, "GET companies", "POST companies", "GET settings", "PUT settings", "POST certificates", "GET certificates"]) {
        for (const renovar of [false, true]) {
          if (renovar && so && !so.endsWith("certificates")) continue;
          atual = `${renovar ? "renovar" : "ativar"} rede=${modo}${so ? ` em ${so}` : ""}`;
          const { l, resp } = await ativar(modo, so, renovar);
          status[atual] = resp.status;
          saidas.push([`${atual} log`, l.logs.join("\n")], [`${atual} resposta`, await resp.text()]);
        }
      }
      // O adaptador sozinho: os erros também não podem carregar nada.
      const p = criarSpedyEmpresaProducao({ fetch: rede(modo), chaveTitular: ISCAS.chaveTitularProd });
      atual = `adaptador produção rede=${modo}`;
      await p.enviarCertificado("e", ISCAS.chaveReal, { nome: "c.pfx", bytes: new TextEncoder().encode(ISCAS.pfx) }, ISCAS.senha)
        .catch((e: Error) => saidas.push([`${atual} erro`, `${e.message} ${e.stack} ${Deno.inspect(e)}`]));
    }
    atual = "ativar com senha errada";
    const errada = await ativar("ok", undefined, false, `${ISCAS.senha}x`);
    status[atual] = errada.resp.status;
    saidas.push([`${atual} log`, errada.l.logs.join("\n")], [`${atual} resposta`, await errada.resp.text()]);
    atual = "lerPfx";
    try {
      lerPfx(new TextEncoder().encode(ISCAS.pfx), ISCAS.senha);
    } catch (e) {
      saidas.push(["lerPfx erro", `${(e as Error).message} ${(e as Error).stack} ${Deno.inspect(e)}`]);
    }
  } finally {
    metodos.forEach((m, i) => (console[m] = originais[i]));
  }
  return { saidas, status };
}

Deno.test("o detector acha a isca crua, em base64, hexadecimal, URL e só dígitos; texto limpo passa", () => {
  const s = ISCAS.senha;
  const bin = new TextEncoder().encode(s);
  for (const t of [s, `a ${s} b`, btoa(s), btoa(`{"senha":"${s}"}`), Array.from(bin).map((b) => b.toString(16)).join(""), encodeURIComponent(s)]) {
    assertEquals(iscasEm(t), ["senha"], t);
  }
  assertEquals(iscasEm("cpf 52998224725"), ["documento"]);
  assertEquals(iscasEm("status 400 motivo senha_certificado cfg-1"), []);
});

Deno.test("LOG: nenhuma isca no log, no console ou na resposta, em nenhuma função e em nenhum tipo de falha", async () => {
  const { saidas, status } = await rodarTudo();
  const vazou = saidas.map(([onde, t]) => [onde, iscasEm(t).join(",")]).filter(([, v]) => v);
  assertEquals(vazou, [], "vazamento");
  // Os cenários rodaram mesmo (não passou por recusar tudo na porta).
  for (const nome of ["emitir producao", "emitir homologacao", "consultar producao", "cancelar producao", "status producao", "info producao", "conectar homologacao", "certificado homologacao", "csc homologacao", "produtos emitir homologacao", "produtos emitir empresa homologacao", "produtos consultar homologacao",
    "csc producao", "produtos numeração producao", "produtos emitir producao", "produtos consultar producao", "produtos cancelar producao", "produtos cancelar homologacao"]) {
    assertEquals(status[`${nome} rede=ok`], 200, nome);
  }
  assertEquals([status["ativar rede=ok"], status["renovar rede=ok"], status["ativar com senha errada"]], [200, 200, 400]);
  for (const so of ["GET companies", "POST companies", "PUT settings", "POST certificates", "GET certificates"]) assertEquals(status[`ativar rede=queda em ${so}`], 502, so);
  assert(saidas.filter(([o, t]) => o.endsWith(" log") && t.length > 0).length > 40, "log quase vazio");
});

const VAZAMENTOS: { nome: string; arquivo: string; de: string; para: string }[] = [
  { nome: "senha do certificado", arquivo: "fiscal-certificado-enviar/enviarCertificado.ts", de: "    const empresaId = String(config.spedy_company_id);", para: "    const empresaId = String(config.spedy_company_id);\n    log(\"debug\", { senha });" },
  { nome: ".pfx em base64", arquivo: "fiscal-certificado-enviar/enviarCertificado.ts", de: "    const empresaId = String(config.spedy_company_id);", para: "    const empresaId = String(config.spedy_company_id);\n    console.log(btoa(await arquivo.text()));" },
  { nome: "corpo da nota (nome, documento, descrição)", arquivo: "fiscal-nfse-emitir/emitirNfse.ts", de: "    let remota: NotaServicoEmissor;", para: "    console.log(\"enviando\", corpo);\n    let remota: NotaServicoEmissor;" },
  { nome: "chave da empresa real", arquivo: "_shared/fiscal/spedyNfse.ts", de: "    const s = resp.status;", para: "    const s = resp.status;\n    console.error(\"falhou\", { chave });" },
  { nome: "erro bruto do emissor na mensagem", arquivo: "_shared/fiscal/spedy.ts", de: "    if (s === 401 || s === 403) throw", para: "    if (s === 401) throw new Error(JSON.stringify(json));\n    if (s === 401 || s === 403) throw" },
  { nome: "motivo do cancelamento", arquivo: "fiscal-nfse-cancelar/cancelarNfse.ts", de: "    log(\"cancelamento solicitado\", { configId,", para: "    log(\"cancelamento solicitado\", { motivo: v.motivo, configId," },
  { nome: "ativação: senha do certificado", arquivo: "fiscal-producao-ativar/ativar.ts", de: "      pfx = lerPfx(bytes, senha);", para: "      log(\"abrindo\", { senha });\n      pfx = lerPfx(bytes, senha);" },
  { nome: "ativação: o .pfx de verdade em base64", arquivo: "fiscal-producao-ativar/ativar.ts", de: "      pfx = lerPfx(bytes, senha);", para: "      console.log(btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(\"\")));\n      pfx = lerPfx(bytes, senha);" },
  { nome: "ativação: chave da empresa recém-criada", arquivo: "fiscal-producao-ativar/ativar.ts", de: "      return { id: criada.id, chave: criada.apiKey };", para: "      log(\"criada\", criada);\n      return { id: criada.id, chave: criada.apiKey };" },
  { nome: "ativação: corpo da criação (razão social)", arquivo: "_shared/fiscal/spedy.ts", de: "    if (!chave) throw erroProvedor(\"nao_configurado\", false);", para: "    if (!chave) throw erroProvedor(\"nao_configurado\", false);\n    console.info(corpo);" },
  { nome: "ativação: chave da titular na configuração", arquivo: "_shared/fiscal/configurarNfseProducao.ts", de: "  const lido = await ler();", para: "  console.warn(op);\n  const lido = await ler();" },
  { nome: "CSC", arquivo: "fiscal-csc-salvar/salvarCsc.ts", de: "  const token = c.csc_token.trim();", para: "  const token = c.csc_token.trim();\n  console.debug(token);" },
  { nome: "produtos: corpo da nota", arquivo: "fiscal-produtos-emitir/emitirProdutos.ts", de: "    let remota: NotaProdutosEmissor;", para: "    console.log(corpo);\n    let remota: NotaProdutosEmissor;" },
  { nome: "produtos: motivo do cancelamento", arquivo: "fiscal-produtos-cancelar/cancelarProdutos.ts", de: "    log(\"cancelamento solicitado\", { configId,", para: "    log(\"cancelamento solicitado\", { motivo: v.motivo, configId," },
  { nome: "produtos: CSC de produção", arquivo: "_shared/fiscal/produtosProducao.ts", de: "    const feito = await amb", para: "    console.log(csc);\n    const feito = await amb" },
  { nome: "produtos: CSC aberto para o envio", arquivo: "_shared/fiscal/cscEmissor.ts", de: "  if (r === \"producao\") return r;", para: "  console.log(token);\n  if (r === \"producao\") return r;" },
];

const pode = async (name: "read" | "write" | "run") => (await Deno.permissions.query({ name })).state === "granted";
Deno.test({
  name: "PROVA: com um vazamento posto de propósito em uma CÓPIA do código, o teste de log FALHA (e sem ele, passa)",
  // SO_LOG: a cópia roda só o teste de log (senão chamaria a si mesma).
  ignore: !(await pode("read")) || !(await pode("write")) || !(await pode("run")) || Deno.env.get("SO_LOG") === "1",
  fn: async () => {
    const raiz = new URL("../../", import.meta.url).pathname;
    const pasta = await Deno.makeTempDir();
    const copiar = async (de: string, para: string) => {
      await Deno.mkdir(para, { recursive: true });
      for await (const e of Deno.readDir(de)) {
        if (e.isDirectory) await copiar(`${de}/${e.name}`, `${para}/${e.name}`);
        else if (e.name.endsWith(".ts") && (!e.name.endsWith(".test.ts") || e.name === "logIscas.test.ts")) await Deno.copyFile(`${de}/${e.name}`, `${para}/${e.name}`);
      }
    };
    const rodar = async () => {
      const r = await new Deno.Command(Deno.execPath(), {
        args: ["test", "--no-lock", "--no-check", "--allow-all", "--filter", "LOG:", `${pasta}/_shared/fiscal/logIscas.test.ts`],
        env: { SO_LOG: "1", NO_COLOR: "1" },
        stdout: "piped",
        stderr: "piped",
      }).output();
      return { ok: r.success, texto: new TextDecoder().decode(r.stdout) + new TextDecoder().decode(r.stderr) };
    };
    try {
      await copiar(`${raiz}_shared`, `${pasta}/_shared`);
      for await (const e of Deno.readDir(raiz)) if (e.isDirectory && e.name.startsWith("fiscal-")) await copiar(`${raiz}${e.name}`, `${pasta}/${e.name}`);
      const limpo = await rodar();
      assert(limpo.ok, `a cópia sem vazamento tinha de passar: ${limpo.texto.slice(-600)}`);
      for (const v of VAZAMENTOS) {
        const alvo = `${pasta}/${v.arquivo}`;
        const original = await Deno.readTextFile(alvo);
        assertEquals(original.split(v.de).length, 2, `âncora de "${v.nome}"`);
        await Deno.writeTextFile(alvo, original.replace(v.de, () => v.para));
        const r = await rodar();
        await Deno.writeTextFile(alvo, original);
        assert(!r.ok && r.texto.includes("vazamento"), `o teste NÃO pegou: ${v.nome}`);
      }
    } finally {
      await Deno.remove(pasta, { recursive: true });
    }
  },
});
