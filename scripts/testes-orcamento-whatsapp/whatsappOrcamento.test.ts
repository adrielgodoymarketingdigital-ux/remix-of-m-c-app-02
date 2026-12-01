// deno test --no-check scripts/testes-orcamento-whatsapp/
// TZ=Asia/Tokyo deno test --no-check scripts/testes-orcamento-whatsapp/
// Dados e telefones totalmente fictícios. Usa os textos REAIS de src/locales (pt-BR e es).
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import comumPt from "../../src/locales/pt-BR/comum.ts";
import comumEs from "../../src/locales/es/comum.ts";
import {
  diaValidade,
  linkWhatsAppOrcamento,
  MAX_ITENS_MENSAGEM,
  modoEnvio,
  montarMensagemOrcamento,
  nomeArquivoPDFOrcamento,
  type OrcamentoParaMensagem,
  primeiroNome,
  situacaoTelefone,
  type Traduzir,
} from "../../src/lib/orcamentos/whatsappOrcamento.ts";
import { numeroWhatsAppAdmin } from "../../src/lib/whatsappNumeroAdmin.ts";

Deno.test(`fuso da máquina: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`, () => {});

// Mini i18next: plural por _one/_other (Intl.PluralRules) e {{var}}.
function tradutor(dic: Record<string, string>, idioma: string): Traduzir {
  const regras = new Intl.PluralRules(idioma);
  return (chave, vars = {}) => {
    const base = typeof vars.count === "number" ? `${chave}_${regras.select(vars.count)}` : chave;
    const modelo = dic[base] ?? dic[`${chave}_other`] ?? dic[chave];
    if (modelo === undefined) throw new Error(`chave ausente: ${chave}`);
    return modelo.replace(/\{\{(\w+)\}\}/g, (_, v) => String(vars[v] ?? ""));
  };
}
const tPt = tradutor(comumPt.orcamentos.whatsapp.mensagem as unknown as Record<string, string>, "pt-BR");
const tEs = tradutor(comumEs.orcamentos.whatsapp.mensagem as unknown as Record<string, string>, "es");
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const fmt = {
  moeda: (v: number) => brl.format(v).replace(/ /g, " "),
  data: (dia: string) => dia.split("-").reverse().join("/"),
};

const base = (extra: Partial<OrcamentoParaMensagem> = {}): OrcamentoParaMensagem => ({
  numero_orcamento: "ORC-0042",
  cliente_nome: "Maria Fictícia da Silva",
  itens: [{ descricao: "Troca de tela", quantidade: 1, valor_total: 350 }],
  desconto: 0,
  valor_total: 350,
  data_validade: "2026-12-15T15:00:00.000Z",
  validade_dias: 15,
  ...extra,
});

// ---------- número ----------
Deno.test("número: só dígitos, com 55 na frente", () => {
  assertEquals(numeroWhatsAppAdmin("(11) 99999-0000"), "5511999990000");
  assertEquals(numeroWhatsAppAdmin("11 3333-0000"), "551133330000"); // 10 dígitos (fixo)
  assertEquals(numeroWhatsAppAdmin("+55 (11) 99999-0000"), "5511999990000"); // já com 55
  assertEquals(numeroWhatsAppAdmin("5511999990000"), "5511999990000");
  assertEquals(numeroWhatsAppAdmin("55 99999-0000"), "5555999990000"); // DDD 55 com 11 dígitos
  assertEquals(numeroWhatsAppAdmin("55 3333-0000"), "555533330000"); // DDD 55 com 10 dígitos
  assertEquals(numeroWhatsAppAdmin(""), null);
  assertEquals(numeroWhatsAppAdmin("  -  "), null);
  assertEquals(numeroWhatsAppAdmin(null), null);
});

Deno.test("número: situação do telefone", () => {
  assertEquals(situacaoTelefone(""), "vazio");
  assertEquals(situacaoTelefone(undefined), "vazio");
  assertEquals(situacaoTelefone("(11) 99999-0000"), "valido");
  assertEquals(situacaoTelefone("11 3333-0000"), "valido");
  assertEquals(situacaoTelefone("5511999990000"), "valido");
  assertEquals(situacaoTelefone("99999"), "invalido");
  assertEquals(situacaoTelefone("119999900001234"), "invalido");
});

// ---------- texto ----------
Deno.test("texto: com nome usa só o primeiro nome", () => {
  const m = montarMensagemOrcamento(base(), "Loja Exemplo", tPt, fmt);
  assertEquals(
    m,
    [
      "Olá, Maria! Tudo bem?",
      "Segue o orçamento nº ORC-0042:",
      "",
      "• Troca de tela: R$ 350,00",
      "",
      "*Total: R$ 350,00*",
      "Válido até 15/12/2026.",
      "",
      "Para aprovar, é só responder esta mensagem. Qualquer dúvida, estamos à disposição.",
      "",
      "Loja Exemplo",
    ].join("\n"),
  );
});

Deno.test("texto: sem nome vira 'Olá!' e sem loja não assina", () => {
  const m = montarMensagemOrcamento(base({ cliente_nome: "   " }), null, tPt, fmt);
  assert(m.startsWith("Olá! Tudo bem?\n"));
  assert(m.endsWith("estamos à disposição."));
  assertEquals(primeiroNome(undefined), "");
});

Deno.test("texto: 1 item com quantidade mostra 2x", () => {
  const m = montarMensagemOrcamento(
    base({ itens: [{ descricao: "Película 3D", quantidade: 2, valor_total: 60 }] }),
    "Loja",
    tPt,
    fmt,
  );
  assertStringIncludes(m, "• 2x Película 3D: R$ 60,00");
});

Deno.test("texto: 6+ itens mostram 5 linhas e '+ N itens'", () => {
  const itens = Array.from({ length: 8 }, (_, i) => ({ descricao: `Item ${i + 1}`, quantidade: 1, valor_total: 10 }));
  const m = montarMensagemOrcamento(base({ itens }), "Loja", tPt, fmt);
  const linhas = m.split("\n").filter((l) => l.startsWith("• "));
  assertEquals(linhas.length, MAX_ITENS_MENSAGEM);
  assertStringIncludes(m, "• Item 5: R$ 10,00\n+ 3 itens");
  assert(!m.includes("Item 6"));
  const seis = montarMensagemOrcamento(base({ itens: itens.slice(0, 6) }), "Loja", tPt, fmt);
  assertStringIncludes(seis, "+ 1 item\n");
});

Deno.test("texto: desconto aparece antes do total; zero não aparece", () => {
  const m = montarMensagemOrcamento(base({ desconto: 25.5, valor_total: 324.5 }), "Loja", tPt, fmt);
  assertStringIncludes(m, "Desconto: R$ 25,50\n*Total: R$ 324,50*");
  assert(!montarMensagemOrcamento(base(), "Loja", tPt, fmt).includes("Desconto"));
});

Deno.test("texto: validade pela data, pelos dias ou nenhuma", () => {
  assertStringIncludes(montarMensagemOrcamento(base(), "L", tPt, fmt), "Válido até 15/12/2026.");
  // 02:00Z do dia 16 ainda é dia 15 em Brasília.
  assertEquals(diaValidade("2026-12-16T02:00:00Z"), "2026-12-15");
  assertEquals(diaValidade("2026-12-20"), "2026-12-20");
  const dias = montarMensagemOrcamento(base({ data_validade: null, validade_dias: 7 }), "L", tPt, fmt);
  assertStringIncludes(dias, "Válido por 7 dias.");
  const umDia = montarMensagemOrcamento(base({ data_validade: null, validade_dias: 1 }), "L", tPt, fmt);
  assertStringIncludes(umDia, "Válido por 1 dia.");
  const sem = montarMensagemOrcamento(base({ data_validade: null, validade_dias: 0 }), "L", tPt, fmt);
  assert(!sem.includes("Válido"));
  assertStringIncludes(sem, "*Total: R$ 350,00*\n\nPara aprovar");
});

Deno.test("texto: centavos, sem itens e descrição longa/quebrada", () => {
  const m = montarMensagemOrcamento(
    base({
      itens: [
        { descricao: "Bateria\n  original   com\tgarantia", quantidade: 1, valor_total: 199.99 },
        { descricao: "   ", quantidade: 1, valor_total: 5 },
        { descricao: "X".repeat(80), quantidade: 1, valor_total: 0.1 },
      ],
      valor_total: 1234.56,
    }),
    "Loja",
    tPt,
    fmt,
  );
  assertStringIncludes(m, "• Bateria original com garantia: R$ 199,99");
  assertStringIncludes(m, `• ${"X".repeat(59)}…: R$ 0,10`);
  assertStringIncludes(m, "*Total: R$ 1.234,56*");
  const semItens = montarMensagemOrcamento(base({ itens: [] }), "Loja", tPt, fmt);
  assertStringIncludes(semItens, "Segue o orçamento nº ORC-0042:\n\n*Total:");
});

Deno.test("texto: em espanhol", () => {
  const m = montarMensagemOrcamento(base({ desconto: 10, valor_total: 340 }), "Tienda Ejemplo", tEs, fmt);
  assert(m.startsWith("¡Hola, Maria! ¿Cómo está?\nLe enviamos el presupuesto n.º ORC-0042:"));
  assertStringIncludes(m, "Descuento: R$ 10,00");
  assertStringIncludes(m, "Válido hasta el 15/12/2026.");
  assert(m.endsWith("Tienda Ejemplo"));
  const sem = montarMensagemOrcamento(base({ cliente_nome: null, data_validade: null, validade_dias: 1 }), null, tEs, fmt);
  assert(sem.startsWith("¡Hola! ¿Cómo está?"));
  assertStringIncludes(sem, "Válido por 1 día.");
});

Deno.test("texto: no máximo 2 emojis", () => {
  const m = montarMensagemOrcamento(base(), "Loja", tPt, fmt);
  assert((m.match(/\p{Extended_Pictographic}/gu) ?? []).length <= 2);
});

// ---------- link ----------
Deno.test("link: wa.me com número e texto codificado (acentos, &, #, +, quebras)", () => {
  const msg = "Olá, João & Cia! Orçamento #12 + 50% ção\nlinha 2";
  const url = linkWhatsAppOrcamento("(11) 99999-0000", msg);
  assert(url.startsWith("https://wa.me/5511999990000?text="));
  const u = new URL(url);
  assertEquals(u.hostname, "wa.me");
  assertEquals(u.pathname, "/5511999990000");
  assertEquals([...u.searchParams.keys()], ["text"]);
  assertEquals(u.searchParams.get("text"), msg);
  assert(!/[\s&#+]/.test(url.split("?text=")[1]));
});

Deno.test("link: sem número ou número incompleto → wa.me sem destino", () => {
  assertEquals(linkWhatsAppOrcamento("", "Oi"), "https://wa.me/?text=Oi");
  assertEquals(linkWhatsAppOrcamento(null, "Oi"), "https://wa.me/?text=Oi");
  assertEquals(linkWhatsAppOrcamento("1234", "Oi"), "https://wa.me/?text=Oi");
});

Deno.test("link: orçamento cheio (5 linhas de 60 caracteres com acento) cabe em 2000 caracteres", () => {
  const desc = "Substituição da tela frontal original com aro e película çã";
  const itens = Array.from({ length: 12 }, () => ({ descricao: `${desc} extra longa`, quantidade: 3, valor_total: 99999.99 }));
  const m = montarMensagemOrcamento(base({ itens, desconto: 10 }), "Assistência Técnica Exemplo Ltda", tPt, fmt);
  const url = linkWhatsAppOrcamento("11999990000", m);
  console.log(`tamanho do link: ${url.length}`);
  assert(url.length < 2000);
});

// ---------- outros ----------
Deno.test("nome do PDF e modo de envio", () => {
  assertEquals(nomeArquivoPDFOrcamento("ORC-0042"), "orcamento-ORC-0042.pdf");
  assertEquals(nomeArquivoPDFOrcamento("A/B:1"), "orcamento-A-B-1.pdf");
  assertEquals(nomeArquivoPDFOrcamento(""), "orcamento-sem-numero.pdf");
  assertEquals(modoEnvio({ celular: true, podeCompartilharArquivo: true }), "compartilhar");
  assertEquals(modoEnvio({ celular: true, podeCompartilharArquivo: false }), "link");
  assertEquals(modoEnvio({ celular: false, podeCompartilharArquivo: true }), "link");
});
