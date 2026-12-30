// node --test scripts/testes-notas-fiscais/regras.test.ts
// Regras puras da tela "Notas fiscais": abas, período, filtros, totais e ZIP.
import assert from "node:assert/strict";
import { test } from "node:test";
import { strFromU8, strToU8, unzipSync } from "fflate";
import {
  abaNotasDaUrl, abasNotasVisiveis, ambientesNoPeriodo, diasDoPeriodo, filtrarEntrada, filtrarSaida, instantesDoPeriodo,
  LIMITE_ARQUIVOS_ZIP, nomeDoZip, nomeNoZip, type NotaEntrada, type NotaSaida, paginar, passaDoLimite, planejarZipEntrada,
  planejarZipSaida, totaisEntrada, totaisSaida,
} from "../../src/lib/fiscal/listaNotas.ts";
import { gerarZipNotas } from "../../src/lib/fiscal/gerarZipNotas.ts";

const xml = { tipo: "xml" as const, caminho: "u/n/xml.xml" };
const pdf = { tipo: "pdf" as const, caminho: "u/n/pdf.pdf" };
const saida = (x: Partial<NotaSaida> = {}): NotaSaida => ({
  id: "abcdef12-0000-4000-8000-000000000001", tipo: "nfce", numero: "123", serie: "1", status: "autorizada", ambiente: "producao",
  origem: "venda", origem_id: "g1", valor_total: 10.1, created_at: "2026-12-10T12:00:00Z", xml_url: null, pdf_url: null, copias: [xml, pdf], ...x,
});
const CHAVE = "35261211222333000181550010000045671000045678";
const entrada = (x: Partial<NotaEntrada> = {}): NotaEntrada => ({
  id: "e1", emitente_nome: "Distribuidora São João", emitente_cnpj: "11222333000181", numero: "4567", serie: "1", chave_acesso: CHAVE,
  data_emissao: "2026-12-05T12:00:00Z", valor_total_centavos: 10010, status: "concluida", xml_path: `u/${CHAVE}.xml`, itens: 3, ...x,
});
const TUDO = { teste: false, tipo: "todos", status: "todos", busca: "" } as const;

test("abas: cada uma pela sua regra; a pedida só vale para quem a vê", () => {
  assert.deepEqual(abasNotasVisiveis({ saida: true, entrada: true }), ["saida", "entrada"]);
  assert.deepEqual(abasNotasVisiveis({ saida: false, entrada: true }), ["entrada"]);
  assert.deepEqual(abasNotasVisiveis({ saida: false, entrada: false }), []);
  assert.equal(abaNotasDaUrl(null, ["saida", "entrada"]), "saida");
  assert.equal(abaNotasDaUrl("entrada", ["saida", "entrada"]), "entrada");
  assert.equal(abaNotasDaUrl("xyz", ["saida", "entrada"]), "saida");
  assert.equal(abaNotasDaUrl("entrada", ["saida"]), "saida");
  assert.equal(abaNotasDaUrl("saida", ["entrada"]), "entrada");
  assert.equal(abaNotasDaUrl("saida", []), null);
});

test("período: este mês, mês passado (vira o ano), personalizado e fevereiro bissexto", () => {
  const p = (tipo: "este_mes" | "mes_passado" | "personalizado", inicio = "", fim = "") => ({ tipo, inicio, fim });
  assert.deepEqual(diasDoPeriodo(p("este_mes"), "2026-12-29"), { inicio: "2026-12-01", fim: "2026-12-31" });
  assert.deepEqual(diasDoPeriodo(p("mes_passado"), "2027-01-05"), { inicio: "2026-12-01", fim: "2026-12-31" });
  assert.deepEqual(diasDoPeriodo(p("este_mes"), "2028-02-10"), { inicio: "2028-02-01", fim: "2028-02-29" });
  assert.deepEqual(diasDoPeriodo(p("personalizado", "2026-11-15", "2026-12-02")), { inicio: "2026-11-15", fim: "2026-12-02" });
  assert.equal(diasDoPeriodo(p("personalizado", "2026-12-02", "2026-11-15")), null);
  assert.equal(diasDoPeriodo(p("personalizado", "", "2026-11-15")), null);
});

test("limites no horário de Brasília: nota das 23h do último dia é do mês", () => {
  const { de, ate } = instantesDoPeriodo({ inicio: "2026-12-01", fim: "2026-12-31" });
  assert.deepEqual([de, ate], ["2026-12-01T03:00:00.000Z", "2027-01-01T02:59:59.999Z"]);
});

test("filtros da Saída: tipo, status, número (com ou sem zeros) e teste separado de real", () => {
  const notas = [saida({ id: "1" }), saida({ id: "2", tipo: "nfse", numero: "45", status: "cancelada" }), saida({ id: "3", numero: null, status: "rejeitada" }), saida({ id: "4", ambiente: "homologacao" })];
  const ids = (f: object) => filtrarSaida(notas, { ...TUDO, ...f }).map((n) => n.id).join();
  assert.equal(ids({}), "1,2,3");
  assert.equal(ids({ teste: true }), "4");
  assert.equal(ids({ tipo: "nfse" }), "2");
  assert.equal(ids({ status: "rejeitada" }), "3");
  for (const busca of ["123", "000123", " 12 ", "23"]) assert.equal(ids({ busca }), "1", busca);
  assert.equal(ids({ busca: "abc" }), "");
  assert.equal(ids({ busca: "999" }), "");
  assert.deepEqual(ambientesNoPeriodo(notas), { reais: true, teste: true });
  assert.deepEqual(ambientesNoPeriodo([]), { reais: false, teste: false });
});

test("filtros da Entrada: status, número, fornecedor sem acento e chave", () => {
  const notas = [entrada(), entrada({ id: "e2", emitente_nome: "Peças 3D Ltda", numero: "88", chave_acesso: "9".repeat(44), status: "cancelada" })];
  const ids = (busca: string, status: "todos" | "concluida" | "cancelada" = "todos") => filtrarEntrada(notas, { busca, status }).map((n) => n.id).join();
  assert.equal(ids(""), "e1,e2");
  assert.equal(ids("", "cancelada"), "e2");
  assert.equal(ids("sao joao"), "e1");
  assert.equal(ids("PEÇAS"), "e2");
  assert.equal(ids("pecas 3d"), "e2");
  assert.equal(ids("004567"), "e1");
  assert.equal(ids(CHAVE), "e1");
  assert.equal(ids(CHAVE.replace(/(\d{4})/g, "$1 ")), "e1");
  assert.equal(ids("9999"), "", "pedaço curto não casa com o meio da chave");
});

test("totais: só as autorizadas somam; centavos sem erro de ponto flutuante", () => {
  const notas = [saida({ valor_total: 0.1 }), saida({ valor_total: 0.2 }), saida({ valor_total: null }), ...(["cancelada", "rejeitada", "processando", "erro"] as const).map((status) => saida({ status, valor_total: 500 }))];
  assert.deepEqual(totaisSaida(notas), { quantidade: 7, autorizadas: 3, centavos: 30 });
  assert.deepEqual(totaisEntrada([entrada(), entrada({ valor_total_centavos: 5 }), entrada({ status: "cancelada" })]), { quantidade: 2, centavos: 10015 });
});

test("paginação: 25 por página, página fora do intervalo volta para a válida", () => {
  const l = Array.from({ length: 60 }, (_, i) => i);
  assert.deepEqual([paginar(l, 3).itens.length, paginar(l, 3).paginas, paginar(l, 9).pagina, paginar(l, 0).pagina, paginar([], 1).paginas], [10, 3, 3, 1, 1]);
});

test("nomes no ZIP: número e série; nunca dado do cliente", () => {
  assert.equal(nomeNoZip(saida(), "xml"), "nfce-000123-001.xml");
  assert.equal(nomeNoZip(saida({ tipo: "nfe", numero: "1234567", serie: "10" }), "pdf"), "nfe-1234567-010.pdf");
  assert.equal(nomeNoZip(saida({ tipo: "nfse", serie: null }), "xml"), "nfse-000123.xml");
  assert.equal(nomeNoZip(saida(), "xml_cancelamento"), "nfce-000123-001-cancelamento.xml");
  assert.equal(nomeNoZip(saida({ numero: null }), "xml"), "nfce-sem-numero-abcdef12.xml");
  assert.equal(nomeNoZip(saida({ numero: "../12", serie: "a/b" }), "xml"), "nfce-000012-0ab.xml");
  const comExtra = { ...saida(), cliente: "Maria Teste", cpf: "52998224725" } as NotaSaida;
  assert.doesNotMatch(JSON.stringify(planejarZipSaida([comExtra], true)), /Maria|52998224725/);
});

test("nome do ZIP: mês, vários meses e notas de teste", () => {
  const dez = { inicio: "2026-12-01", fim: "2026-12-31" };
  assert.equal(nomeDoZip("saida", dez), "notas-saida-2026-12.zip");
  assert.equal(nomeDoZip("entrada", dez), "notas-entrada-2026-12.zip");
  assert.equal(nomeDoZip("entrada", { ...dez, inicio: "2026-10-05" }), "notas-entrada-2026-10-a-2026-12.zip");
  assert.equal(nomeDoZip("saida", dez, true), "notas-saida-teste-2026-12.zip");
});

test("plano da Saída: autorizadas e canceladas; sem cópia fica listada; nomes repetidos não se apagam", () => {
  const notas = [
    saida(), saida({ copias: [xml] }), saida({ numero: "9", status: "cancelada", copias: [xml, { tipo: "xml_cancelamento", caminho: "u/n/c.xml" }] }),
    saida({ numero: "10", copias: [] }), saida({ numero: "11", copias: [], xml_url: "u/antigo.xml" }), saida({ status: "rejeitada" }), saida({ status: "processando" }), saida({ status: "erro" }),
  ];
  const so = planejarZipSaida(notas, false);
  assert.deepEqual(so.arquivos.map((a) => a.nome), ["nfce-000123-001.xml", "nfce-000123-001-2.xml", "nfce-000009-001.xml", "nfce-000009-001-cancelamento.xml", "nfce-000011-001.xml"]);
  assert.equal(so.arquivos.at(-1)!.bucket, "notas-fiscais");
  assert.equal(so.arquivos[0].bucket, "notas-fiscais-arquivos");
  assert.deepEqual(so.fora, [{ nome: "nfce-000010-001.xml", motivo: "sem_copia" }]);
  const com = planejarZipSaida(notas, true);
  assert.equal(com.arquivos.filter((a) => a.nome.endsWith(".pdf")).length, 1);
  assert.equal(com.fora.length, 5);
});

test("plano da Entrada: só concluídas; nome = chave; sem XML fica listada", () => {
  const p = planejarZipEntrada([entrada(), entrada({ status: "cancelada" }), entrada({ chave_acesso: "1".repeat(44), xml_path: null })]);
  assert.deepEqual(p.arquivos, [{ nome: `${CHAVE}.xml`, bucket: "notas-compra-xml", caminho: `u/${CHAVE}.xml` }]);
  assert.deepEqual(p.fora, [{ nome: `${"1".repeat(44)}.xml`, motivo: "sem_xml" }]);
});

test("limite de 500 ARQUIVOS: 500 passa, 501 não; PDF conta", () => {
  const n = (q: number) => Array.from({ length: q }, (_, i) => saida({ numero: String(i + 1) }));
  assert.equal(LIMITE_ARQUIVOS_ZIP, 500);
  assert.equal(passaDoLimite(planejarZipSaida(n(500), false)), false);
  assert.equal(passaDoLimite(planejarZipSaida(n(501), false)), true);
  assert.equal(passaDoLimite(planejarZipSaida(n(250), true)), false);
  assert.equal(passaDoLimite(planejarZipSaida(n(251), true)), true);
});

const arq = (nome: string) => ({ nome, bucket: "b", caminho: nome });

test("ZIP: conteúdo íntegro, na ordem; falha e arquivo vazio não derrubam os outros", async () => {
  const tentativas: Record<string, number> = {}, passos: number[] = [];
  const r = await gerarZipNotas(["a.xml", "ruim.xml", "vazio.xml", "instavel.xml", "b.pdf"].map(arq), {
    baixar: async ({ nome }) => {
      tentativas[nome] = (tentativas[nome] ?? 0) + 1;
      if (nome === "ruim.xml" || (nome === "instavel.xml" && tentativas[nome] === 1)) throw new Error("404");
      return nome === "vazio.xml" ? new Uint8Array() : strToU8(`<n>${nome} ção</n>`);
    },
    onProgresso: (f) => passos.push(f),
  });
  const dentro = unzipSync(r.zip!);
  assert.deepEqual(Object.keys(dentro), ["a.xml", "instavel.xml", "b.pdf"]);
  assert.equal(strFromU8(dentro["a.xml"]), "<n>a.xml ção</n>");
  assert.deepEqual(r.falhas, [{ nome: "ruim.xml", motivo: "falha" }, { nome: "vazio.xml", motivo: "falha" }]);
  assert.equal(r.incluidos, 3);
  assert.deepEqual(passos, [0, 1, 2, 3, 4, 5]);
  assert.equal(tentativas["ruim.xml"], 2);
});

test("ZIP: todos falham = sem arquivo; download parado estoura o tempo; cancelar não gera nada", async () => {
  const todos = await gerarZipNotas([arq("a.xml")], { baixar: () => Promise.reject(new Error("x")) });
  assert.deepEqual([todos.zip, todos.falhas.length], [null, 1]);
  const parado = await gerarZipNotas([arq("a.xml"), arq("b.xml")], { baixar: (a) => (a.nome === "a.xml" ? new Promise(() => {}) : Promise.resolve(strToU8("x"))), limiteMs: 20 });
  assert.deepEqual([parado.incluidos, parado.falhas[0].nome], [1, "a.xml"]);
  let parar = false;
  const c = await gerarZipNotas(Array.from({ length: 50 }, (_, i) => arq(`${i}.xml`)), { baixar: async () => strToU8("x"), onProgresso: (f) => { if (f === 3) parar = true; }, cancelado: () => parar });
  assert.deepEqual([c.zip, c.cancelado], [null, true]);
});

test("ZIP: 4 downloads ao mesmo tempo, no máximo; 500 arquivos inteiros", async () => {
  let agora = 0, pico = 0;
  const r = await gerarZipNotas(Array.from({ length: 500 }, (_, i) => arq(`${i}.xml`)), {
    baixar: async (a) => { pico = Math.max(pico, ++agora); await new Promise((ok) => setTimeout(ok, 1)); agora--; return strToU8(a.nome); },
  });
  assert.equal(Object.keys(unzipSync(r.zip!)).length, 500);
  assert.equal(pico, 4);
});
