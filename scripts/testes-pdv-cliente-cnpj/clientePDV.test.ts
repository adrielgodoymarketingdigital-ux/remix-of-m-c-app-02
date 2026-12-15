// deno test --no-check --allow-read scripts/testes-pdv-cliente-cnpj/
// Cadastro rápido de cliente do PDV com o campo único "CPF / CNPJ" (mesmas
// funções de Clientes/OS) e a busca de cliente do PDV também por CNPJ.
// Dados fictícios: nomes inventados e documentos de exemplo, sem dígito verificador válido.
import { assertEquals } from "jsr:@std/assert@1";
import { documentoParaColunas, mascararDocumento } from "../../src/lib/clientes/dadosCliente.ts";
import {
  documentoExibicaoPDV, filtrarClientesPDV, LIMITE_SUGESTOES_CLIENTE,
} from "../../src/lib/pdv/clientePDV.ts";

// Formulário do PDV: digita → máscara → ao salvar, documentoParaColunas sem cliente atual.
const salvar = (digitado: string) => documentoParaColunas(mascararDocumento(digitado));

Deno.test("cadastro do PDV: CPF vai para cpf", () => {
  assertEquals(salvar("11122233344"), { cpf: "111.222.333-44", cnpj: "" });
  assertEquals(salvar("111.222.333-44"), { cpf: "111.222.333-44", cnpj: "" });
});

Deno.test("cadastro do PDV: CNPJ vai para cnpj", () => {
  assertEquals(salvar("11222333000100"), { cpf: "", cnpj: "11.222.333/0001-00" });
  assertEquals(salvar("11.222.333/0001-00"), { cpf: "", cnpj: "11.222.333/0001-00" });
});

Deno.test("cadastro do PDV: campo vazio não grava documento", () => {
  assertEquals(salvar(""), { cpf: "", cnpj: "" });
  assertEquals(salvar("   "), { cpf: "", cnpj: "" });
});

Deno.test("cadastro do PDV: incompleto segue a regra de Clientes (até 11 dígitos = cpf, acima = cnpj)", () => {
  assertEquals(salvar("1234"), { cpf: "123.4", cnpj: "" });
  assertEquals(salvar("112223330001"), { cpf: "", cnpj: "11.222.333/0001" });
});

Deno.test("máscara limita em 18 caracteres (o maxLength do campo)", () => {
  assertEquals(mascararDocumento("1122233300010099999").length, 18);
});

const CLIENTES = [
  { id: "1", nome: "Fulano de Teste", telefone: "(11) 90000-0001", cpf: "111.222.333-44", cnpj: null },
  { id: "2", nome: "Empresa Exemplo Ltda", telefone: null, cpf: null, cnpj: "11.222.333/0001-00" },
  { id: "3", nome: "Beltrana Exemplo", telefone: "11900000003", cpf: "55566677788", cnpj: "" },
  { id: "4", nome: "Loja Sem Mascara", telefone: null, cpf: null, cnpj: "99888777000166" },
];
const ids = (termo: string) => filtrarClientesPDV(CLIENTES, termo).map((c) => c.id);

Deno.test("busca por CNPJ com e sem máscara", () => {
  assertEquals(ids("11.222.333/0001-00"), ["2"]);
  assertEquals(ids("11222333000100"), ["2"]);
  assertEquals(ids("0001-00"), ["2"]);
  // gravado sem máscara, digitado com máscara
  assertEquals(ids("99.888.777/0001-66"), ["4"]);
  assertEquals(ids("99888777"), ["4"]);
});

Deno.test("busca por CPF: com máscara (como antes) e agora também sem", () => {
  assertEquals(ids("111.222.333-44"), ["1"]);
  assertEquals(ids("11122233344"), ["1"]);
  assertEquals(ids("555.666.777-88"), ["3"]);
});

Deno.test("busca por nome e telefone inalterada", () => {
  assertEquals(ids("fulano"), ["1"]);
  assertEquals(ids("EXEMPLO"), ["2", "3"]);
  assertEquals(ids("(11) 90000-0001"), ["1"]);
  assertEquals(ids("11900000003"), ["3"]);
  assertEquals(ids("ninguém"), []);
  assertEquals(ids(""), []);
  assertEquals(ids("   "), []);
});

Deno.test("termo com letras não busca pelos dígitos do documento", () => {
  assertEquals(ids("rua 111"), []);
});

Deno.test("limite de 5 sugestões mantido", () => {
  const muitos = Array.from({ length: 8 }, (_, i) => ({ nome: `Cliente Teste ${i}`, cnpj: `11.222.333/000${i}-00` }));
  assertEquals(LIMITE_SUGESTOES_CLIENTE, 5);
  assertEquals(filtrarClientesPDV(muitos, "teste").length, 5);
  assertEquals(filtrarClientesPDV(muitos, "11222333").length, 5);
});

Deno.test("exibição: CPF, senão CNPJ, formatado", () => {
  assertEquals(documentoExibicaoPDV({ cpf: "111.222.333-44", cnpj: "11.222.333/0001-00" }), "111.222.333-44");
  assertEquals(documentoExibicaoPDV({ cpf: null, cnpj: "11.222.333/0001-00" }), "11.222.333/0001-00");
  assertEquals(documentoExibicaoPDV({ cpf: "", cnpj: "99888777000166" }), "99.888.777/0001-66");
  assertEquals(documentoExibicaoPDV({ cpf: "55566677788" }), "555.666.777-88");
  // formato fora do padrão aparece como foi gravado
  assertEquals(documentoExibicaoPDV({ cpf: "1234" }), "1234");
  assertEquals(documentoExibicaoPDV({ cpf: null, cnpj: "RUT 12.345.678-9" }), "RUT 12.345.678-9");
  assertEquals(documentoExibicaoPDV(null), "");
});
