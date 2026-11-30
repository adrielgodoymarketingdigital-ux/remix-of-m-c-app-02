// deno test --no-check --no-lock --config scripts/testes-troca-pdv-gravacao/deno.json scripts/testes-troca-pdv-gravacao/
// Roda o registrarEntradaTroca REAL (src/lib/vendas/registrarEntradaTroca.ts)
// contra um banco falso em memória (supabaseFalso.ts, ligado pelo deno.json
// desta pasta no lugar do cliente Supabase). Só dados fictícios; nada vai à rede.
import { assertEquals } from "jsr:@std/assert@1";
import { registrarEntradaTroca } from "../../src/lib/vendas/registrarEntradaTroca.ts";
import type { DadosEntradaTroca } from "../../src/lib/vendas/trocaPDV.ts";
import { COMPLEMENTARES_VAZIOS, montarEntradaTroca, vendedorDoCliente } from "../../src/lib/vendas/entradaTrocaForm.ts";
import { chamadas, reiniciarBanco, selects, tabelasAtuais } from "./supabaseFalso.ts";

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

// ── Reaproveitar pessoa de origem pelo documento ────────────────────────────

/** Pessoa já cadastrada (dados fictícios). */
const pessoaExistente = (p: Record<string, unknown> = {}) => ({
  id: "pessoa-antiga", user_id: "dono-teste", empresa_id: null, tipo: "fisica", nome: "Nome Antigo",
  cpf_cnpj: "123.456.789-09", telefone: null, endereco: null, cidade: null, estado: null, cep: null,
  data_nascimento: null, rg: null, email: null, ativo: true, created_at: "2026-01-01T00:00:00Z", ...p,
});

const trocaCom = (cpf: string, extras: Partial<typeof COMPLEMENTARES_VAZIOS> = {}, telefone = "") =>
  montarEntradaTroca({
    ...camposBase, vendedorNome: "Nome Novo", vendedorCpf: cpf, vendedorTelefone: telefone,
    vendedorComplementares: { ...COMPLEMENTARES_VAZIOS, ...extras },
  }, "2026-11-30").dados!;

const insertsPessoa = () => chamadas.filter((c) => c.tabela === "origem_pessoas" && c.op === "insert");
const updatesPessoa = () => chamadas.filter((c) => c.tabela === "origem_pessoas" && c.op === "update");
const pessoaDaCompra = () => chamadas.find((c) => c.tabela === "compras_dispositivos")!.linha.pessoa_id;

Deno.test("mesmo CPF (com ou sem máscara) reaproveita a pessoa: não insere, compra aponta para ela", async () => {
  for (const cpf of ["123.456.789-09", "12345678909", " 123 456 789 09 "]) {
    reiniciarBanco({ tabelas: { origem_pessoas: [pessoaExistente({ cpf_cnpj: "12345678909" })] } });
    assertEquals(await registrarEntradaTroca(trocaCom(cpf), ctx, {}), { ok: true }, cpf);
    assertEquals(insertsPessoa().length, 0, cpf);
    assertEquals(pessoaDaCompra(), "pessoa-antiga", cpf);
  }
});

Deno.test("mesmo CNPJ (14 dígitos) também reaproveita", async () => {
  reiniciarBanco({ tabelas: { origem_pessoas: [pessoaExistente({ cpf_cnpj: "12.345.678/0001-90" })] } });
  await registrarEntradaTroca(trocaCom("12345678000190"), ctx, {});
  assertEquals([insertsPessoa().length, pessoaDaCompra()], [0, "pessoa-antiga"]);
});

Deno.test("CPF diferente cria pessoa nova", async () => {
  reiniciarBanco({ tabelas: { origem_pessoas: [pessoaExistente()] } });
  await registrarEntradaTroca(trocaCom("987.654.321-00"), ctx, {});
  assertEquals(insertsPessoa().length, 1);
  assertEquals(pessoaDaCompra() === "pessoa-antiga", false);
});

Deno.test("CPF que só CONTÉM os dígitos de outro (prefixo/sufixo) não reaproveita", async () => {
  reiniciarBanco({ tabelas: { origem_pessoas: [pessoaExistente({ cpf_cnpj: "123.456.789-091" })] } });
  await registrarEntradaTroca(trocaCom("123.456.789-09"), ctx, {});
  assertEquals(insertsPessoa().length, 1);
});

Deno.test("sem documento (ou com menos de 11 dígitos) cria pessoa nova e nem consulta", async () => {
  for (const cpf of ["", "   ", "1234567890"]) {
    reiniciarBanco({ tabelas: { origem_pessoas: [pessoaExistente({ cpf_cnpj: cpf.trim() || null })] } });
    await registrarEntradaTroca(trocaCom(cpf), ctx, {});
    assertEquals(insertsPessoa().length, 1, `"${cpf}"`);
    assertEquals(selects.some((s) => s.tabela === "origem_pessoas"), false, `"${cpf}"`);
  }
});

Deno.test("pessoa de OUTRO dono ou INATIVA não é reaproveitada", async () => {
  for (const outra of [pessoaExistente({ user_id: "outro-dono" }), pessoaExistente({ ativo: false })]) {
    reiniciarBanco({ tabelas: { origem_pessoas: [outra] } });
    await registrarEntradaTroca(trocaCom("123.456.789-09"), ctx, {});
    assertEquals(insertsPessoa().length, 1);
    assertEquals(updatesPessoa().length, 0);
    assertEquals(pessoaDaCompra() === "pessoa-antiga", false);
  }
});

Deno.test("completa só os campos vazios; nenhum campo preenchido é sobrescrito", async () => {
  reiniciarBanco({
    tabelas: {
      origem_pessoas: [pessoaExistente({ telefone: "(11) 1111-1111", endereco: "Rua Velha, 1", cidade: "  ", email: "velho@teste.com" })],
    },
  });
  await registrarEntradaTroca(
    trocaCom("123.456.789-09", {
      rua: "Rua Nova", numero: "2", cidade: "Campinas", estado: "SP", cep: "13010-000",
      dataNascimento: "1980-02-03", rg: "55.555.555-5", email: "novo@teste.com",
    }, "(11) 2222-2222"),
    ctx,
    {},
  );
  assertEquals(updatesPessoa().length, 1);
  const u = updatesPessoa()[0];
  assertEquals(u.linha, { cidade: "Campinas", estado: "SP", cep: "13010-000", data_nascimento: "1980-02-03", rg: "55.555.555-5" });
  assertEquals(u.filtros, [["id", "pessoa-antiga"], ["user_id", "dono-teste"]]);
  // Linha depois: o que estava preenchido continua igual; nome e documento nunca mudam.
  const depois = tabelasAtuais().origem_pessoas[0];
  assertEquals(
    [depois.nome, depois.cpf_cnpj, depois.telefone, depois.endereco, depois.email, depois.cidade],
    ["Nome Antigo", "123.456.789-09", "(11) 1111-1111", "Rua Velha, 1", "velho@teste.com", "Campinas"],
  );
});

Deno.test("pessoa reaproveitada já completa → nenhum update", async () => {
  reiniciarBanco({ tabelas: { origem_pessoas: [pessoaExistente({ telefone: "1", endereco: "R", cidade: "C", estado: "SP", cep: "1", data_nascimento: "1990-01-01", rg: "1", email: "a@b.co" })] } });
  await registrarEntradaTroca(trocaCom("12345678909", { rua: "Outra", cidade: "Outra" }, "9"), ctx, {});
  assertEquals([insertsPessoa().length, updatesPessoa().length, pessoaDaCompra()], [0, 0, "pessoa-antiga"]);
});

Deno.test("duas pessoas iguais → reaproveita a mais antiga", async () => {
  reiniciarBanco({
    tabelas: {
      origem_pessoas: [
        pessoaExistente({ id: "pessoa-nova", created_at: "2026-06-01T00:00:00Z" }),
        pessoaExistente({ id: "pessoa-velha", created_at: "2025-01-01T00:00:00Z" }),
      ],
    },
  });
  await registrarEntradaTroca(trocaCom("12345678909"), ctx, {});
  assertEquals(pessoaDaCompra(), "pessoa-velha");
});

Deno.test("segunda troca com o mesmo CPF reaproveita a pessoa criada pela primeira", async () => {
  reiniciarBanco();
  await registrarEntradaTroca(trocaCom("123.456.789-09", { cidade: "Campinas" }), { ...ctx, grupoVenda: "g1" }, {});
  const primeira = pessoaDaCompra();
  chamadas.length = 0;
  await registrarEntradaTroca(trocaCom("12345678909", { rua: "Rua Nova", cidade: "Outra" }), { ...ctx, grupoVenda: "g2" }, {});
  assertEquals(insertsPessoa().length, 0);
  assertEquals(pessoaDaCompra(), primeira);
  // Completou só a rua (cidade já estava preenchida pela primeira troca).
  assertEquals(updatesPessoa()[0].linha, { endereco: "Rua Nova" });
});

Deno.test("falha ao completar não derruba a troca (pessoa reaproveitada, demais etapas gravadas)", async () => {
  reiniciarBanco({ falharEm: "origem_pessoas", tabelas: { origem_pessoas: [pessoaExistente()] } });
  const r = await registrarEntradaTroca(trocaCom("12345678909", { cidade: "Campinas" }), ctx, {});
  assertEquals(r, { ok: true });
  assertEquals(pessoaDaCompra(), "pessoa-antiga");
  assertEquals(chamadas.some((c) => c.tabela === "vendas_trocas"), true);
});

Deno.test("retomada com pessoa já gravada: nem consulta nem reaproveita de novo", async () => {
  reiniciarBanco({ tabelas: { origem_pessoas: [pessoaExistente()] } });
  await registrarEntradaTroca(trocaCom("12345678909"), ctx, { pessoaId: "pessoa-do-progresso" });
  assertEquals(selects.some((s) => s.tabela === "origem_pessoas"), false);
  assertEquals(pessoaDaCompra(), "pessoa-do-progresso");
});
