// deno test --no-check --no-lock --config scripts/testes-troca-pdv-gravacao/deno.json scripts/testes-troca-pdv-gravacao/
// Roda o registrarEntradaTroca REAL (src/lib/vendas/registrarEntradaTroca.ts)
// contra um banco falso em memória (supabaseFalso.ts, ligado pelo deno.json
// desta pasta no lugar do cliente Supabase). Só dados fictícios; nada vai à rede.
import { assertEquals } from "jsr:@std/assert@1";
import { registrarEntradaTroca } from "../../src/lib/vendas/registrarEntradaTroca.ts";
import type { DadosEntradaTroca } from "../../src/lib/vendas/trocaPDV.ts";
import { COMPLEMENTARES_VAZIOS, montarEntradaTroca, vendedorDoCliente } from "../../src/lib/vendas/entradaTrocaForm.ts";
import { chamadas, reiniciarBanco } from "./supabaseFalso.ts";

const ctx = { userId: "dono-teste", empresaId: "empresa-teste", grupoVenda: "grupo-teste", caixaId: null };

const aparelhoBase = {
  marca: "Marca Teste",
  modelo: "Modelo Teste",
  imei: "111111111111111",
  numeroSerie: null,
  cor: null,
  capacidadeGb: 128,
  condicao: "usado",
  checklistEntrada: null,
};

const dados = (aparelho: DadosEntradaTroca["aparelho"]): DadosEntradaTroca => ({
  vendedor: { nome: "Pessoa Teste", cpf: null, telefone: null },
  aparelho,
  valorEntrada: 500,
  valorVenda: 800,
  observacoes: null,
});

const linhaDispositivo = () => chamadas.find((c) => c.tabela === "dispositivos" && c.op === "insert")!.linha;

Deno.test("grava imei2 quando o aparelho tem IMEI 2", async () => {
  reiniciarBanco();
  const r = await registrarEntradaTroca(dados({ ...aparelhoBase, imei2: "222222222222222" }), ctx, {});
  assertEquals(r, { ok: true });
  assertEquals([linhaDispositivo().imei, linhaDispositivo().imei2], ["111111111111111", "222222222222222"]);
});

Deno.test("IMEI 2 vazio no diálogo → grava imei2 null", async () => {
  reiniciarBanco();
  const r = montarEntradaTroca({
    vendedorNome: "Pessoa Teste", vendedorCpf: "", vendedorTelefone: "",
    marca: "Marca Teste", modelo: "Modelo Teste", imei: "111111111111111", imei2: "  ",
    numeroSerie: "", cor: "", capacidadeGb: "", condicao: "usado", checklistEntrada: {},
    valorCusto: "500", valorVenda: "800", observacoes: "",
  });
  await registrarEntradaTroca(r.dados!, ctx, {});
  assertEquals(linhaDispositivo().imei2, null);
});

Deno.test("troca pendente antiga (JSON sem imei2) → grava imei2 null e o resto igual ao de antes", async () => {
  reiniciarBanco();
  const antiga = JSON.parse(JSON.stringify(dados(aparelhoBase))) as DadosEntradaTroca;
  assertEquals("imei2" in antiga.aparelho, false);
  const r = await registrarEntradaTroca(antiga, ctx, {});
  assertEquals(r, { ok: true });
  // Linha exata: a de antes da F2 + imei2 null + fotos [] / foto_url null (os padrões das colunas).
  assertEquals(linhaDispositivo(), {
    user_id: "dono-teste",
    empresa_id: "empresa-teste",
    tipo: "celular",
    marca: "Marca Teste",
    modelo: "Modelo Teste",
    imei: "111111111111111",
    imei2: null,
    numero_serie: null,
    cor: null,
    capacidade_gb: 128,
    condicao: "usado",
    custo: 500,
    preco: 800,
    quantidade: 1,
    vendido: false,
    garantia: false,
    origem_tipo: "troca_pdv",
    // Sem o campo fotos: os padrões das colunas ('[]'::jsonb e null), como antes.
    fotos: [],
    foto_url: null,
  });
});

Deno.test("nenhuma outra mudança: mesmas etapas, mesmas tabelas, na mesma ordem", async () => {
  reiniciarBanco();
  await registrarEntradaTroca(dados({ ...aparelhoBase, imei2: "222222222222222" }), ctx, {});
  assertEquals(chamadas.map((c) => `${c.op}:${c.tabela}`), [
    "insert:origem_pessoas",
    "insert:dispositivos",
    "insert:compras_dispositivos",
    "update:dispositivos",
    "upsert:vendas_trocas",
  ]);
  // imei2 só na linha do aparelho.
  assertEquals(chamadas.filter((c) => "imei2" in c.linha).map((c) => c.tabela), ["dispositivos"]);
});

Deno.test("retomada: aparelho já gravado não é inserido de novo", async () => {
  reiniciarBanco({ falharEm: "compras_dispositivos" });
  const progresso = {};
  const r1 = await registrarEntradaTroca(dados({ ...aparelhoBase, imei2: "222222222222222" }), ctx, progresso);
  assertEquals(r1.ok, false);
  reiniciarBanco();
  const r2 = await registrarEntradaTroca(dados({ ...aparelhoBase, imei2: "222222222222222" }), ctx, progresso);
  assertEquals(r2, { ok: true });
  assertEquals(chamadas.filter((c) => c.tabela === "dispositivos" && c.op === "insert").length, 0);
});

// ── F3: cliente escolhido = cópia dos dados em origem_pessoas (sem cliente_id) ──
const camposBase = {
  vendedorNome: "", vendedorCpf: "", vendedorTelefone: "",
  marca: "Marca Teste", modelo: "Modelo Teste", imei: "111111111111111", imei2: "",
  numeroSerie: "", cor: "", capacidadeGb: "", condicao: "usado", checklistEntrada: {},
  valorCusto: "500", valorVenda: "800", observacoes: "",
};
const pessoaGravada = () => chamadas.find((c) => c.tabela === "origem_pessoas")!.linha;
/** Colunas da seção de dados pessoais: null quando a tela não preencheu (ou troca antiga). */
const COLUNAS_NOVAS_NULL = { endereco: null, cidade: null, estado: null, cep: null, data_nascimento: null, rg: null, email: null };

Deno.test("cliente escolhido: origem_pessoas recebe a cópia, igual a digitar à mão, sem cliente_id", async () => {
  const cliente = { id: "cli-1", nome: "Cliente Fictício", cpf: null, cnpj: "12.345.678/0001-90", telefone: "(11) 90000-0000" };
  const v = vendedorDoCliente(cliente);
  reiniciarBanco();
  await registrarEntradaTroca(montarEntradaTroca({ ...camposBase, vendedorNome: v.nome, vendedorCpf: v.documento, vendedorTelefone: v.telefone }).dados!, ctx, {});
  const viaCliente = pessoaGravada();
  reiniciarBanco();
  await registrarEntradaTroca(montarEntradaTroca({ ...camposBase, vendedorNome: "Cliente Fictício", vendedorCpf: "12.345.678/0001-90", vendedorTelefone: "(11) 90000-0000" }).dados!, ctx, {});
  assertEquals(viaCliente, pessoaGravada());
  assertEquals(viaCliente, {
    user_id: "dono-teste", empresa_id: "empresa-teste", tipo: "fisica", nome: "Cliente Fictício", cpf_cnpj: "12.345.678/0001-90",
    telefone: "(11) 90000-0000", ...COLUNAS_NOVAS_NULL, ativo: true,
  });
  assertEquals(chamadas.some((c) => "cliente_id" in c.linha), false);
});

Deno.test("sem cliente escolhido: origem_pessoas igual à de antes", async () => {
  reiniciarBanco();
  await registrarEntradaTroca(montarEntradaTroca({ ...camposBase, vendedorNome: "Pessoa Teste" }).dados!, ctx, {});
  // A de antes + empresa_id da loja + colunas novas null (já eram o padrão delas).
  assertEquals(pessoaGravada(), { user_id: "dono-teste", empresa_id: "empresa-teste", tipo: "fisica", nome: "Pessoa Teste", cpf_cnpj: null, telefone: null, ...COLUNAS_NOVAS_NULL, ativo: true });
});

// ── Cadastro completo do vendedor (seção "Endereço e dados pessoais") ────────

Deno.test("venda com troca: pessoa gravada com endereço composto, colunas e empresa_id", async () => {
  reiniciarBanco();
  const r = montarEntradaTroca({
    ...camposBase, vendedorNome: "Pessoa Completa", vendedorCpf: "123.456.789-09", vendedorTelefone: "(11) 91111-2222",
    vendedorComplementares: {
      ...COMPLEMENTARES_VAZIOS, cep: "01310-100", rua: "Avenida Paulista", numero: "1000", bairro: "Bela Vista",
      complemento: "Apto 12", cidade: "São Paulo", estado: "SP", dataNascimento: "1990-05-20", rg: "12.345.678-9", email: "pessoa@teste.com",
    },
  }, "2026-11-30");
  assertEquals(await registrarEntradaTroca(r.dados!, ctx, {}), { ok: true });
  assertEquals(pessoaGravada(), {
    user_id: "dono-teste", empresa_id: "empresa-teste", tipo: "fisica",
    nome: "Pessoa Completa", cpf_cnpj: "123.456.789-09", telefone: "(11) 91111-2222",
    endereco: "Avenida Paulista, 1000, Bela Vista, Apto 12", cidade: "São Paulo", estado: "SP", cep: "01310-100",
    data_nascimento: "1990-05-20", rg: "12.345.678-9", email: "pessoa@teste.com", ativo: true,
  });
});

Deno.test("loja sem empresa (empresaId null) → empresa_id null, como as compras", async () => {
  reiniciarBanco();
  await registrarEntradaTroca(montarEntradaTroca({ ...camposBase, vendedorNome: "Sem Empresa" }).dados!, { ...ctx, empresaId: null }, {});
  assertEquals(pessoaGravada().empresa_id, null);
  assertEquals(chamadas.find((c) => c.tabela === "compras_dispositivos")!.linha.empresa_id, null);
});

Deno.test("troca pendente antiga do localStorage (vendedor sem chaves novas) grava como antes + empresa_id", async () => {
  reiniciarBanco();
  const salvo = JSON.stringify({ dados: dados(aparelhoBase), ctx, progresso: {}, erro: "x" });
  const pendente = JSON.parse(salvo) as { dados: DadosEntradaTroca; ctx: typeof ctx };
  assertEquals(Object.keys(pendente.dados.vendedor).sort(), ["cpf", "nome", "telefone"]);
  assertEquals(await registrarEntradaTroca(pendente.dados, pendente.ctx, {}), { ok: true });
  assertEquals(pessoaGravada(), {
    user_id: "dono-teste", empresa_id: "empresa-teste", tipo: "fisica", nome: "Pessoa Teste", cpf_cnpj: null, telefone: null,
    ...COLUNAS_NOVAS_NULL, ativo: true,
  });
});

// ── Fotos do aparelho de entrada ────────────────────────────────────────────

const camposDialogo = {
  vendedorNome: "Pessoa Teste", vendedorCpf: "", vendedorTelefone: "",
  marca: "Marca Teste", modelo: "Modelo Teste", imei: "111111111111111", imei2: "",
  numeroSerie: "", cor: "", capacidadeGb: "", condicao: "usado", checklistEntrada: {},
  valorCusto: "500", valorVenda: "800", observacoes: "",
};

Deno.test("com 2 fotos: grava fotos e foto_url = primeira", async () => {
  reiniciarBanco();
  const r = await registrarEntradaTroca(dados({ ...aparelhoBase, fotos: ["https://x/f1.jpg", "https://x/f2.jpg"] }), ctx, {});
  assertEquals(r, { ok: true });
  assertEquals(linhaDispositivo().fotos, ["https://x/f1.jpg", "https://x/f2.jpg"]);
  assertEquals(linhaDispositivo().foto_url, "https://x/f1.jpg");
});

Deno.test("sem fotos (lista vazia): grava [] e null", async () => {
  reiniciarBanco();
  await registrarEntradaTroca(dados({ ...aparelhoBase, fotos: [] }), ctx, {});
  assertEquals([linhaDispositivo().fotos, linhaDispositivo().foto_url], [[], null]);
});

Deno.test("fotos com string vazia são filtradas (foto_url = 1ª não vazia)", async () => {
  reiniciarBanco();
  await registrarEntradaTroca(dados({ ...aparelhoBase, fotos: ["", "https://x/f2.jpg", ""] }), ctx, {});
  assertEquals(linhaDispositivo().fotos, ["https://x/f2.jpg"]);
  assertEquals(linhaDispositivo().foto_url, "https://x/f2.jpg");
});

Deno.test("só strings vazias: grava [] e null", async () => {
  reiniciarBanco();
  await registrarEntradaTroca(dados({ ...aparelhoBase, fotos: ["", ""] }), ctx, {});
  assertEquals([linhaDispositivo().fotos, linhaDispositivo().foto_url], [[], null]);
});

Deno.test("diálogo → gravação: fotos do diálogo chegam ao aparelho, vazias filtradas", async () => {
  reiniciarBanco();
  const r = montarEntradaTroca({ ...camposDialogo, fotos: ["https://x/f1.jpg", "", "https://x/f3.jpg"] });
  await registrarEntradaTroca(r.dados!, ctx, {});
  assertEquals(linhaDispositivo().fotos, ["https://x/f1.jpg", "https://x/f3.jpg"]);
  assertEquals(linhaDispositivo().foto_url, "https://x/f1.jpg");
});

Deno.test("diálogo sem foto: linha do aparelho igual à de troca antiga (fotos [] e foto_url null)", async () => {
  reiniciarBanco();
  const r = montarEntradaTroca({ ...camposDialogo, fotos: [] });
  await registrarEntradaTroca(r.dados!, ctx, {});
  const comDialogo = linhaDispositivo();
  reiniciarBanco();
  const antiga = JSON.parse(JSON.stringify(dados({ ...aparelhoBase, imei2: null, capacidadeGb: null }))) as DadosEntradaTroca;
  await registrarEntradaTroca(antiga, ctx, {});
  assertEquals(comDialogo, linhaDispositivo());
});

Deno.test("fotos só na linha do aparelho; demais etapas iguais", async () => {
  reiniciarBanco();
  await registrarEntradaTroca(dados({ ...aparelhoBase, fotos: ["https://x/f1.jpg"] }), ctx, {});
  assertEquals(chamadas.map((c) => `${c.op}:${c.tabela}`), [
    "insert:origem_pessoas",
    "insert:dispositivos",
    "insert:compras_dispositivos",
    "update:dispositivos",
    "upsert:vendas_trocas",
  ]);
  assertEquals(chamadas.filter((c) => "fotos" in c.linha || "foto_url" in c.linha).map((c) => c.tabela), ["dispositivos"]);
});
