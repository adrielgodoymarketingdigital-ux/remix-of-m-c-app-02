// deno test --no-check --allow-read scripts/testes-cliente-sobrescrito/
// Confirmação antes de a OS alterar o cadastro de um cliente que tem outras OS
// (src/lib/ordemServico/confirmacaoAlteracaoCliente.ts). Origem: editar o nome na
// OS (ou o autopreenchimento do navegador) sobrescreveu o cadastro de um
// cliente com 131 OS, em silêncio.
import { assertEquals } from "jsr:@std/assert@1";
import {
  diferencasCliente,
  normalizarCampoCliente,
  precisaConfirmarAlteracaoCliente,
  textoConfirmacaoCliente,
} from "../../src/lib/ordemServico/confirmacaoAlteracaoCliente.ts";
import { payloadClienteOS } from "../../src/lib/clientes/dadosCliente.ts";

const CADASTRO = {
  nome: "Maria da Silva",
  telefone: "(11) 99999-0000",
  cpf: "123.456.789-01",
  endereco: "Rua das Flores",
  numero: "100",
  bairro: "Centro",
  cidade: "São Paulo",
  estado: "SP",
  cep: "01001-000",
  email: "maria@exemplo.com",
  data_nascimento: "1990-05-20",
};

/** Formulário da OS completa preenchido com o próprio cadastro. */
const FORM = {
  nome: CADASTRO.nome,
  telefone: CADASTRO.telefone,
  cpf: CADASTRO.cpf,
  endereco: CADASTRO.endereco,
  numero: CADASTRO.numero,
  bairro: CADASTRO.bairro,
  cidade: CADASTRO.cidade,
  estado: CADASTRO.estado,
  cep: CADASTRO.cep,
  dataNascimento: CADASTRO.data_nascimento,
};

const decidir = (form: typeof FORM, qtdOutrasOS: number) =>
  precisaConfirmarAlteracaoCliente(CADASTRO, payloadClienteOS(form), qtdOutrasOS);

Deno.test("nenhum campo mudou: não pede, mesmo com muitas outras OS", () => {
  const r = decidir(FORM, 131);
  assertEquals(r.precisa, false);
  assertEquals(r.camposAlterados, []);
});

Deno.test("só caixa/espaços no nome: não pede", () => {
  assertEquals(decidir({ ...FORM, nome: "  MARIA   da silva " }, 131).precisa, false);
  assertEquals(decidir({ ...FORM, cidade: "são paulo" }, 5).precisa, false);
});

Deno.test("só máscara no CEP/CPF/telefone: não pede", () => {
  assertEquals(decidir({ ...FORM, cep: "01001000", cpf: "12345678901", telefone: "11999990000" }, 3).precisa, false);
});

Deno.test("mudou o nome: pede, com antes → depois", () => {
  const r = decidir({ ...FORM, nome: "João Pereira" }, 131);
  assertEquals(r.precisa, true);
  assertEquals(r.camposAlterados, ["nome"]);
  assertEquals(r.diferencas, [{ campo: "nome", rotulo: "Nome", antes: "Maria da Silva", depois: "João Pereira" }]);
});

Deno.test("mudou o endereço (o caso do autopreenchimento): pede e lista só o que mudou", () => {
  const r = decidir(
    { ...FORM, nome: "João Pereira", endereco: "Av. Brasil", numero: "7", bairro: "Jardim", cidade: "Campinas", estado: "SP", cep: "13010-000" },
    131,
  );
  assertEquals(r.precisa, true);
  // Estado igual (SP) não entra; CPF e telefone iguais também não.
  assertEquals(r.camposAlterados, ["nome", "endereco", "numero", "bairro", "cidade", "cep"]);
});

Deno.test("cliente com 0 outras OS: não pede (atualiza direto, como antes)", () => {
  const r = decidir({ ...FORM, nome: "João Pereira", endereco: "Av. Brasil" }, 0);
  assertEquals(r.precisa, false);
  assertEquals(r.camposAlterados, ["nome", "endereco"]);
});

Deno.test("com 1 ou mais outras OS: pede", () => {
  assertEquals(decidir({ ...FORM, telefone: "(11) 98888-7777" }, 1).precisa, true);
  assertEquals(decidir({ ...FORM, cpf: "987.654.321-00" }, 2).precisa, true);
  assertEquals(decidir({ ...FORM, numero: "200" }, 131).precisa, true);
});

Deno.test("campo vazio no formulário com valor no cadastro: conta como mudança", () => {
  const r = decidir({ ...FORM, bairro: "", telefone: "" }, 4);
  assertEquals(r.precisa, true);
  assertEquals(r.diferencas, [
    { campo: "bairro", rotulo: "Bairro", antes: "Centro", depois: "" },
    { campo: "telefone", rotulo: "Telefone", antes: "(11) 99999-0000", depois: "" },
  ]);
});

Deno.test("cadastro vazio e formulário vazio (null x \"\"): não é mudança", () => {
  const cadastro = { nome: "Ana", telefone: null, cpf: null, endereco: null, numero: null, bairro: null, cidade: null, estado: null, cep: null };
  const payload = payloadClienteOS({ nome: "Ana", telefone: "", cpf: "", endereco: "", numero: "", bairro: "", cidade: "", estado: "", cep: "" });
  assertEquals(precisaConfirmarAlteracaoCliente(cadastro, payload, 10).precisa, false);
});

Deno.test("data de nascimento e e-mail não pedem confirmação", () => {
  assertEquals(decidir({ ...FORM, dataNascimento: "2000-01-01" }, 131).precisa, false);
});

Deno.test("tela sem os campos de endereço (ausentes no payload): só compara o que enviou", () => {
  const payload = payloadClienteOS({ nome: CADASTRO.nome, telefone: CADASTRO.telefone, cpf: CADASTRO.cpf });
  assertEquals(diferencasCliente(CADASTRO, payload), []);
});

Deno.test("normalização", () => {
  assertEquals(normalizarCampoCliente("nome", "  Maria   DA Silva "), "maria da silva");
  assertEquals(normalizarCampoCliente("cep", "01001-000"), "01001000");
  assertEquals(normalizarCampoCliente("telefone", null), "");
});

Deno.test("texto do diálogo", () => {
  assertEquals(
    textoConfirmacaoCliente("Maria", 131),
    "Você alterou dados do cadastro do cliente Maria. Esse cliente tem 131 outras OS, e todas passarão a mostrar os dados novos.",
  );
  assertEquals(
    textoConfirmacaoCliente("Maria", 1),
    "Você alterou dados do cadastro do cliente Maria. Esse cliente tem 1 outra OS, e ela passará a mostrar os dados novos.",
  );
});
