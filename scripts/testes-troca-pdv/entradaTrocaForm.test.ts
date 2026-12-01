// deno test --no-check scripts/testes-troca-pdv/entradaTrocaForm.test.ts
// Roda as funções reais de src/lib/vendas/entradaTrocaForm.ts (montagem e
// validação do diálogo "Dispositivo de Entrada (Troca)").
//
// Prova de "nada mudou": `referenciaAntiga` é a cópia literal do handleConfirmar
// do DialogDispositivoEntrada.tsx antes da extração (commit 207a93e), só com
// os setters/toast trocados por retorno. Para as mesmas entradas, a função nova
// tem de dar EXATAMENTE o mesmo resultado (mesmo erro ou mesmo objeto).
import { assertEquals, assertStrictEquals } from "jsr:@std/assert@1";
import {
  colunasImeiDaEntrada,
  filtrarClientesTroca,
  imeisRepetidos,
  LIMITE_CLIENTES_TROCA,
  montarEntradaTroca,
  secaoClienteTroca,
  vendedorDoCliente,
  colunasFotosDaEntrada,
  colunasPessoaDaEntrada,
  COMPLEMENTARES_VAZIOS,
  emailValido,
  enderecoComposto,
  nascimentoValido,
  temEnderecoComplementar,
  camposParaCompletar,
  documentoReaproveitavel,
  escolherPessoaReaproveitada,
  padraoBuscaDocumento,
  lupaCepDisponivel,
  type CamposEntradaTroca,
  type ComplementaresVendedor,
} from "../../src/lib/vendas/entradaTrocaForm.ts";
import type { DadosEntradaTroca } from "../../src/lib/vendas/trocaPDV.ts";

// ── Referência: lógica antiga, copiada do diálogo ─────────────────────────────
function referenciaAntiga(c: CamposEntradaTroca): { erro: string } | { dados: DadosEntradaTroca } {
  const { vendedorNome, vendedorCpf, vendedorTelefone, marca, modelo, imei, numeroSerie, cor, capacidadeGb, condicao, valorCusto, valorVenda, observacoes } = c;
  const checklist = { entrada: c.checklistEntrada as Record<string, boolean> };
  if (!vendedorNome.trim()) {
    return { erro: "informeVendedor" };
  }
  if (!marca.trim() || !modelo.trim()) {
    return { erro: "informeMarcaModelo" };
  }
  const custo = parseFloat(valorCusto.replace(",", "."));
  if (isNaN(custo) || custo <= 0) {
    return { erro: "custoInvalido" };
  }
  const venda = parseFloat(valorVenda.replace(",", "."));
  if (isNaN(venda) || venda <= 0) {
    return { erro: "vendaInvalido" };
  }

  const capacidade = capacidadeGb ? parseInt(capacidadeGb) : NaN;
  const checklistEntrada =
    checklist.entrada && Object.keys(checklist.entrada).length > 0
      ? checklist.entrada
      : null;

  return {
    dados: {
      vendedor: {
        nome: vendedorNome.trim(),
        cpf: vendedorCpf.trim() || null,
        telefone: vendedorTelefone.trim() || null,
      },
      aparelho: {
        marca: marca.trim(),
        modelo: modelo.trim(),
        imei: imei.trim() || null,
        numeroSerie: numeroSerie.trim() || null,
        cor: cor.trim() || null,
        capacidadeGb: Number.isFinite(capacidade) ? capacidade : null,
        condicao,
        checklistEntrada,
      },
      valorEntrada: Math.round(custo * 100) / 100,
      valorVenda: Math.round(venda * 100) / 100,
      observacoes: observacoes.trim() || null,
    },
  };
}

const novo = (c: CamposEntradaTroca) => {
  const r = montarEntradaTroca(c);
  return r.ok ? { dados: r.dados } : { erro: r.erro };
};

// Estado inicial do diálogo (resetForm): tudo vazio, condição "usado", checklist {}.
const vazio: CamposEntradaTroca = {
  vendedorNome: "",
  vendedorCpf: "",
  vendedorTelefone: "",
  marca: "",
  modelo: "",
  imei: "",
  numeroSerie: "",
  cor: "",
  capacidadeGb: "",
  condicao: "usado",
  checklistEntrada: {},
  valorCusto: "",
  valorVenda: "",
  observacoes: "",
};

const completo: CamposEntradaTroca = {
  vendedorNome: "  Maria Teste  ",
  vendedorCpf: " 123.456.789-00 ",
  vendedorTelefone: " (11) 90000-0000 ",
  marca: " Apple ",
  modelo: " iPhone 12 ",
  imei: " 356789104567891 ",
  numeroSerie: " F2LXX ",
  cor: " Azul ",
  capacidadeGb: "128",
  condicao: "semi_novo",
  checklistEntrada: { tela: true, bateria: false },
  valorCusto: "1500,555",
  valorVenda: "2199.9",
  observacoes: "  risco na tampa ",
};

// ── Mesmas entradas → mesmo resultado de antes ───────────────────────────────
const casosAntigos: [string, CamposEntradaTroca][] = [
  ["formulário vazio", vazio],
  ["nome só com espaços", { ...completo, vendedorNome: "   " }],
  ["sem marca", { ...completo, marca: " " }],
  ["sem modelo", { ...completo, modelo: "" }],
  ["custo vazio", { ...completo, valorCusto: "" }],
  ["custo zero", { ...completo, valorCusto: "0" }],
  ["custo negativo", { ...completo, valorCusto: "-10" }],
  ["custo texto", { ...completo, valorCusto: "abc" }],
  ["venda vazia", { ...completo, valorVenda: "" }],
  ["venda zero", { ...completo, valorVenda: "0,00" }],
  ["completo (trim, vírgula, centavos)", completo],
  ["só obrigatórios", { ...vazio, vendedorNome: "João", marca: "Samsung", modelo: "A55", valorCusto: "800", valorVenda: "1200" }],
  ["capacidade não numérica", { ...completo, capacidadeGb: "abc" }],
  ["capacidade com decimal", { ...completo, capacidadeGb: "64.5" }],
  ["checklist vazio vira null", { ...completo, checklistEntrada: {} }],
  ["checklist undefined vira null", { ...completo, checklistEntrada: undefined }],
  ["valores com muitas casas", { ...completo, valorCusto: "0.005", valorVenda: "1,999" }],
  ["valor com milhar BR (comportamento antigo)", { ...completo, valorCusto: "1.500,00" }],
  ["vários erros: vale o primeiro", { ...vazio, vendedorNome: "", marca: "", valorCusto: "0" }],
];

for (const [nome, campos] of casosAntigos) {
  Deno.test(`igual ao de antes: ${nome}`, () => {
    assertEquals(novo(campos), referenciaAntiga(campos));
  });
}

Deno.test("sem IMEI 2 o objeto não ganha a chave imei2 (idêntico ao de hoje)", () => {
  const r = montarEntradaTroca(completo);
  assertStrictEquals(r.ok, true);
  assertEquals("imei2" in r.dados!.aparelho, false);
  assertEquals(Object.keys(r.dados!.aparelho), [
    "marca", "modelo", "imei", "numeroSerie", "cor", "capacidadeGb", "condicao", "checklistEntrada",
  ]);
});

Deno.test("valores exatos do caso completo", () => {
  assertEquals(montarEntradaTroca(completo).dados, {
    vendedor: { nome: "Maria Teste", cpf: "123.456.789-00", telefone: "(11) 90000-0000" },
    aparelho: {
      marca: "Apple",
      modelo: "iPhone 12",
      imei: "356789104567891",
      numeroSerie: "F2LXX",
      cor: "Azul",
      capacidadeGb: 128,
      condicao: "semi_novo",
      checklistEntrada: { tela: true, bateria: false },
    },
    valorEntrada: 1500.56,
    valorVenda: 2199.9,
    observacoes: "risco na tampa",
  });
});

// ── Troca pendente antiga (salva no navegador antes do IMEI 2) ───────────────
Deno.test("troca pendente antiga, sem imei2: lê do JSON e grava imei2 null", () => {
  const salvoAntigo = JSON.stringify({
    vendedor: { nome: "Maria", cpf: null, telefone: null },
    aparelho: { marca: "Apple", modelo: "iPhone 11", imei: "359876543210987", numeroSerie: null, cor: null, capacidadeGb: 64, condicao: "usado", checklistEntrada: null },
    valorEntrada: 900,
    valorVenda: 1300,
    observacoes: null,
  });
  const dados = JSON.parse(salvoAntigo) as DadosEntradaTroca;
  assertEquals(colunasImeiDaEntrada(dados.aparelho), { imei: "359876543210987", imei2: null });
  // Sem IMEI nenhum também não quebra.
  assertEquals(colunasImeiDaEntrada({ ...dados.aparelho, imei: null }), { imei: null, imei2: null });
});

Deno.test("colunasImeiDaEntrada repassa o IMEI 2 quando existe", () => {
  const r = montarEntradaTroca({ ...completo, imei2: " 356789104567892 " });
  assertEquals(colunasImeiDaEntrada(r.dados!.aparelho), { imei: "356789104567891", imei2: "356789104567892" });
});

// ── IMEI 2 (novo) ────────────────────────────────────────────────────────────
Deno.test("IMEI 2 preenchido entra no aparelho, com trim", () => {
  const r = montarEntradaTroca({ ...completo, imei2: "  356789104567892 " });
  assertStrictEquals(r.ok, true);
  assertEquals(r.dados!.aparelho.imei2, "356789104567892");
});

Deno.test("campo IMEI 2 na tela mas vazio: imei2 null e nada bloqueia", () => {
  for (const imei2 of ["", "   "]) {
    const r = montarEntradaTroca({ ...completo, imei2 });
    assertStrictEquals(r.ok, true);
    assertEquals(r.dados!.aparelho.imei2, null);
    // O resto é idêntico ao de hoje.
    const { imei2: _, ...resto } = r.dados!.aparelho;
    assertEquals({ ...r.dados!, aparelho: resto }, (referenciaAntiga(completo) as { dados: DadosEntradaTroca }).dados);
  }
});

Deno.test("IMEI 1 igual ao IMEI 2 bloqueia (mesma regra da compra: ignora espaços/traços)", () => {
  assertEquals(montarEntradaTroca({ ...completo, imei: "356789104567891", imei2: "356789104567891" }).erro, "imeiRepetido");
  assertEquals(montarEntradaTroca({ ...completo, imei: "35 6789-104567891", imei2: "356789104567891 " }).erro, "imeiRepetido");
});

Deno.test("IMEI 2 sem IMEI 1 não bloqueia", () => {
  const r = montarEntradaTroca({ ...completo, imei: "", imei2: "356789104567892" });
  assertStrictEquals(r.ok, true);
  assertEquals(r.dados!.aparelho.imei, null);
  assertEquals(r.dados!.aparelho.imei2, "356789104567892");
});

Deno.test("ordem das recusas: vendedor e marca/modelo antes do IMEI repetido; IMEI antes dos valores", () => {
  const repetido = { imei: "356789104567891", imei2: "356789104567891" };
  assertEquals(montarEntradaTroca({ ...completo, ...repetido, vendedorNome: "" }).erro, "informeVendedor");
  assertEquals(montarEntradaTroca({ ...completo, ...repetido, marca: "" }).erro, "informeMarcaModelo");
  assertEquals(montarEntradaTroca({ ...completo, ...repetido, valorCusto: "0" }).erro, "imeiRepetido");
});

Deno.test("imeisRepetidos: só com os dois preenchidos", () => {
  assertEquals(imeisRepetidos("123", "123"), true);
  assertEquals(imeisRepetidos("123", "124"), false);
  assertEquals(imeisRepetidos("123", ""), false);
  assertEquals(imeisRepetidos("123", null), false);
  assertEquals(imeisRepetidos("", ""), false);
  assertEquals(imeisRepetidos(null, undefined), false);
});

// ── Cliente já cadastrado → vendedor (novo) ──────────────────────────────────
// vendedorDoCliente ganhou `complementares` (endereço e nascimento); as provas
// antigas olham só nome, documento e telefone, que não mudaram.
const semComplementares = ({ complementares: _c, ...resto }: ReturnType<typeof vendedorDoCliente>) => resto;

Deno.test("vendedorDoCliente copia nome, CPF e telefone como estão no cadastro", () => {
  assertEquals(
    semComplementares(vendedorDoCliente({ nome: "Maria Teste", cpf: "123.456.789-00", cnpj: null, telefone: "(11) 90000-0000" })),
    { nome: "Maria Teste", documento: "123.456.789-00", telefone: "(11) 90000-0000" },
  );
  // Sem máscara e sem trim: exatamente o que está gravado.
  assertEquals(
    semComplementares(vendedorDoCliente({ nome: " Ana ", cpf: "12345678900", telefone: "11900000000" })),
    { nome: " Ana ", documento: "12345678900", telefone: "11900000000" },
  );
});

Deno.test("vendedorDoCliente: CNPJ quando não há CPF; CPF ganha se houver os dois", () => {
  assertEquals(vendedorDoCliente({ nome: "Loja X", cpf: null, cnpj: "12.345.678/0001-90" }).documento, "12.345.678/0001-90");
  assertEquals(vendedorDoCliente({ nome: "Y", cpf: "", cnpj: "12.345.678/0001-90" }).documento, "12.345.678/0001-90");
  assertEquals(vendedorDoCliente({ nome: "Z", cpf: "111", cnpj: "222" }).documento, "111");
});

Deno.test("vendedorDoCliente: campos ausentes viram texto vazio (campo editável fica em branco)", () => {
  assertEquals(semComplementares(vendedorDoCliente({ nome: "Só nome" })), { nome: "Só nome", documento: "", telefone: "" });
  assertEquals(semComplementares(vendedorDoCliente({ nome: null, cpf: undefined, telefone: null })), { nome: "", documento: "", telefone: "" });
});

Deno.test("cliente copiado → montar entrada: mesmo resultado de digitar à mão", () => {
  const v = vendedorDoCliente({ nome: "Maria Teste", cpf: "123.456.789-00", telefone: "(11) 90000-0000" });
  const viaCliente = montarEntradaTroca({ ...completo, vendedorNome: v.nome, vendedorCpf: v.documento, vendedorTelefone: v.telefone });
  const digitado = montarEntradaTroca({ ...completo, vendedorNome: "Maria Teste", vendedorCpf: "123.456.789-00", vendedorTelefone: "(11) 90000-0000" });
  assertEquals(viaCliente, digitado);
  // Cliente sem documento/telefone → null, como hoje com os campos vazios.
  const semDados = vendedorDoCliente({ nome: "Maria" });
  const r = montarEntradaTroca({ ...completo, vendedorNome: semDados.nome, vendedorCpf: semDados.documento, vendedorTelefone: semDados.telefone });
  assertEquals(r.dados!.vendedor, { nome: "Maria", cpf: null, telefone: null });
});

// ── F3: buscar cliente cadastrado (quem entrega o aparelho) ─────────────────
// Lista fictícia, na ordem do useClientes (por nome).
const clientes = [
  { id: "1", nome: "Ana Paula Teste", cpf: "123.456.789-00", telefone: "(11) 98888-7777" },
  { id: "2", nome: "Bruno Exemplo", cpf: "98765432100", telefone: "11977776666" },
  { id: "3", nome: "Empresa Fictícia Ltda", cnpj: "12.345.678/0001-90", telefone: null },
  { id: "4", nome: "João Ninguém", cpf: null, cnpj: null, telefone: "(21) 3333-4444" },
  { id: "5", nome: "Mariana Ana", cpf: "", telefone: "" },
  { id: "6", nome: "Ana Lúcia", cpf: "111.222.333-44" },
  { id: "7", nome: "Ana Beatriz", cpf: "555.666.777-88" },
  { id: "8", nome: "Ana Clara", cpf: "999.000.111-22" },
  { id: "9", nome: "Ana Dias", cpf: "333.444.555-66" },
];
const ids = (termo: string) => filtrarClientesTroca(clientes, termo).map((c) => c.id);

Deno.test("busca por nome: sem acento, sem caixa, por palavras; quem começa com o termo vem primeiro", () => {
  assertEquals(ids("joao"), ["4"]);
  assertEquals(ids("JOÃO ninguem"), ["4"]);
  assertEquals(ids("ficticia ltda"), ["3"]);
  assertEquals(ids("paula ana"), ["1"]);
  // "Mariana Ana" contém "ana" mas não começa com ele: fica depois das "Ana ...".
  assertEquals(ids("ana"), ["1", "6", "7", "8", "9"]);
});

Deno.test("limite de 5 sugestões", () => {
  assertEquals(LIMITE_CLIENTES_TROCA, 5);
  assertEquals(ids("a").length, 5);
  assertEquals(filtrarClientesTroca(clientes, "ana", 2).map((c) => c.id), ["1", "6"]);
});

Deno.test("busca por CPF com e sem pontuação", () => {
  assertEquals(ids("123.456.789-00"), ["1"]);
  assertEquals(ids("12345678900"), ["1"]);
  assertEquals(ids("987.654"), ["2"]); // gravado sem pontuação, digitado com
  assertEquals(ids("456789"), ["1"]); // pedaço do meio
});

Deno.test("busca por CNPJ com e sem pontuação", () => {
  assertEquals(ids("12.345.678/0001-90"), ["3"]);
  assertEquals(ids("12345678000190"), ["3"]);
  assertEquals(ids("0001-90"), ["3"]);
});

Deno.test("busca por telefone com e sem pontuação", () => {
  assertEquals(ids("(11) 98888-7777"), ["1"]);
  assertEquals(ids("11988887777"), ["1"]);
  assertEquals(ids("3333-4444"), ["4"]);
  assertEquals(ids("97777 6666"), ["2"]);
});

Deno.test("menos de 3 dígitos não busca por documento/telefone; termo vazio não sugere nada", () => {
  assertEquals(ids("11"), []);
  assertEquals(ids(""), []);
  assertEquals(ids("   "), []);
  assertEquals(ids("zzz"), []);
});

Deno.test("lista vazia ou campos nulos não quebram", () => {
  assertEquals(filtrarClientesTroca([], "ana"), []);
  assertEquals(filtrarClientesTroca([{ nome: "Sem Nada", cpf: null, cnpj: null, telefone: null }], "123").length, 0);
});

Deno.test("vendedorDoCliente: cliente sem CPF usa o CNPJ; sem telefone fica vazio", () => {
  assertEquals(semComplementares(vendedorDoCliente(clientes[2])), { nome: "Empresa Fictícia Ltda", documento: "12.345.678/0001-90", telefone: "" });
  assertEquals(semComplementares(vendedorDoCliente(clientes[4])), { nome: "Mariana Ana", documento: "", telefone: "" });
  assertEquals(semComplementares(vendedorDoCliente(clientes[3])), { nome: "João Ninguém", documento: "", telefone: "(21) 3333-4444" });
});

Deno.test("seção do cliente: sem a prop clientes não há busca; sem clienteVenda não há botão", () => {
  assertEquals(secaoClienteTroca({}), { busca: false, usarClienteVenda: false }); // cartão do aparelho: igual a antes
  assertEquals(secaoClienteTroca({ clientes: undefined, clienteVenda: null }), { busca: false, usarClienteVenda: false });
  assertEquals(secaoClienteTroca({ clientes: [] }), { busca: true, usarClienteVenda: false }); // PDV sem clientes ainda
  assertEquals(secaoClienteTroca({ clientes, clienteVenda: clientes[0] }), { busca: true, usarClienteVenda: true });
  assertEquals(secaoClienteTroca({ clientes, clienteVenda: { nome: "  " } }), { busca: true, usarClienteVenda: false });
});

Deno.test("troca sem cliente escolhido: mesmos dados de antes (referência antiga)", () => {
  // O diálogo só muda os três campos do vendedor ao escolher; sem escolher, é o de sempre.
  assertEquals(novo(completo), referenciaAntiga(completo));
});

// ── Fotos do aparelho de entrada ────────────────────────────────────────────

const camposFotos: CamposEntradaTroca = {
  vendedorNome: "Pessoa Teste", vendedorCpf: "", vendedorTelefone: "",
  marca: "Marca Teste", modelo: "Modelo Teste", imei: "", imei2: "",
  numeroSerie: "", cor: "", capacidadeGb: "", condicao: "usado", checklistEntrada: {},
  valorCusto: "500", valorVenda: "800", observacoes: "",
};

Deno.test("fotos: 2 fotos entram no aparelho na ordem", () => {
  const r = montarEntradaTroca({ ...camposFotos, fotos: ["https://x/f1.jpg", "https://x/f2.jpg"] });
  assertEquals(r.dados!.aparelho.fotos, ["https://x/f1.jpg", "https://x/f2.jpg"]);
});

Deno.test("fotos: strings vazias são filtradas", () => {
  const r = montarEntradaTroca({ ...camposFotos, fotos: ["", "https://x/f2.jpg", ""] });
  assertEquals(r.dados!.aparelho.fotos, ["https://x/f2.jpg"]);
});

Deno.test("fotos: sem foto → lista vazia", () => {
  const r = montarEntradaTroca({ ...camposFotos, fotos: [] });
  assertEquals(r.dados!.aparelho.fotos, []);
});

Deno.test("fotos: campo ausente → o objeto não ganha a chave fotos (idêntico ao de antes)", () => {
  const r = montarEntradaTroca(camposFotos);
  assertEquals("fotos" in r.dados!.aparelho, false);
});

Deno.test("fotos não mudam validação nem os demais dados", () => {
  const sem = montarEntradaTroca(camposFotos);
  const com = montarEntradaTroca({ ...camposFotos, fotos: ["https://x/f1.jpg"] });
  const { fotos: _f, ...aparelhoCom } = com.dados!.aparelho;
  assertEquals({ ...com.dados!, aparelho: aparelhoCom }, sem.dados!);
  assertEquals(montarEntradaTroca({ ...camposFotos, vendedorNome: " ", fotos: ["https://x/f1.jpg"] }), { ok: false, erro: "informeVendedor" });
});

Deno.test("colunasFotosDaEntrada: 2 fotos → fotos e foto_url = primeira", () => {
  const r = montarEntradaTroca({ ...camposFotos, fotos: ["https://x/f1.jpg", "https://x/f2.jpg"] });
  assertEquals(colunasFotosDaEntrada(r.dados!.aparelho), { fotos: ["https://x/f1.jpg", "https://x/f2.jpg"], foto_url: "https://x/f1.jpg" });
});

Deno.test("colunasFotosDaEntrada: sem fotos → [] e null", () => {
  const r = montarEntradaTroca({ ...camposFotos, fotos: [] });
  assertEquals(colunasFotosDaEntrada(r.dados!.aparelho), { fotos: [], foto_url: null });
});

Deno.test("colunasFotosDaEntrada: string vazia filtrada também na gravação", () => {
  const aparelho = { ...montarEntradaTroca(camposFotos).dados!.aparelho, fotos: ["", "https://x/f2.jpg"] };
  assertEquals(colunasFotosDaEntrada(aparelho), { fotos: ["https://x/f2.jpg"], foto_url: "https://x/f2.jpg" });
});

Deno.test("troca pendente antiga (JSON sem fotos) → [] e null", () => {
  const antiga = JSON.parse(JSON.stringify(montarEntradaTroca(camposFotos).dados!)) as DadosEntradaTroca;
  assertEquals("fotos" in antiga.aparelho, false);
  assertEquals(colunasFotosDaEntrada(antiga.aparelho), { fotos: [], foto_url: null });
});

// ── Seção "Endereço e dados pessoais" (cadastro completo do vendedor) ─────────

const HOJE = "2026-11-30";
const comp = (p: Partial<ComplementaresVendedor>): ComplementaresVendedor => ({ ...COMPLEMENTARES_VAZIOS, ...p });

Deno.test("sem a seção (campo ausente) → vendedor exatamente como antes (sem chaves novas)", () => {
  const r = montarEntradaTroca(completo, HOJE);
  assertEquals(Object.keys(r.dados!.vendedor).sort(), ["cpf", "nome", "telefone"]);
});

Deno.test("seção vazia → chaves novas todas null, resto igual", () => {
  const sem = montarEntradaTroca(completo, HOJE);
  const com = montarEntradaTroca({ ...completo, vendedorComplementares: COMPLEMENTARES_VAZIOS }, HOJE);
  assertEquals(com.dados!.vendedor, {
    ...sem.dados!.vendedor,
    endereco: null, cidade: null, estado: null, cep: null, dataNascimento: null, rg: null, email: null,
  });
  assertEquals({ ...com.dados!, vendedor: sem.dados!.vendedor }, sem.dados!);
});

Deno.test("seção completa → endereço composto, colunas com trim", () => {
  const r = montarEntradaTroca({
    ...completo,
    vendedorComplementares: comp({
      cep: " 01310-100 ", rua: "  Avenida  Paulista ", numero: " 1000 ", bairro: " Bela Vista ",
      complemento: " Apto 12 ", cidade: " São Paulo ", estado: " SP ", dataNascimento: "1990-05-20",
      rg: " 12.345.678-9 ", email: " pessoa@teste.com ",
    }),
  }, HOJE);
  assertEquals(r.ok, true);
  assertEquals(r.dados!.vendedor, {
    nome: "Maria Teste", cpf: "123.456.789-00", telefone: "(11) 90000-0000",
    endereco: "Avenida Paulista, 1000, Bela Vista, Apto 12",
    cidade: "São Paulo", estado: "SP", cep: "01310-100", dataNascimento: "1990-05-20",
    rg: "12.345.678-9", email: "pessoa@teste.com",
  });
});

Deno.test("enderecoComposto: só as partes preenchidas, na ordem rua, número, bairro, complemento", () => {
  assertEquals(enderecoComposto({ rua: "Rua A", numero: "10", bairro: "Centro", complemento: "Fundos" }), "Rua A, 10, Centro, Fundos");
  assertEquals(enderecoComposto({ rua: "Rua A", bairro: "Centro" }), "Rua A, Centro");
  assertEquals(enderecoComposto({ numero: "10", complemento: "Casa 2" }), "10, Casa 2");
  assertEquals(enderecoComposto({ rua: "  ", numero: "", bairro: null, complemento: undefined }), "");
  assertEquals(enderecoComposto({ rua: " Rua   com  espaços " }), "Rua com espaços");
});

Deno.test("e-mail inválido recusa; vazio ou válido passa", () => {
  for (const ruim of ["sem-arroba", "a@b", "a @b.com", "@b.com", "a@.com x"]) {
    assertEquals(emailValido(ruim), false, ruim);
    assertEquals(montarEntradaTroca({ ...completo, vendedorComplementares: comp({ email: ruim }) }, HOJE), { ok: false, erro: "emailInvalido" });
  }
  for (const bom of ["", "  ", "a@b.co", " pessoa.x+1@loja.com.br "]) assertEquals(emailValido(bom), true, bom);
});

Deno.test("nascimento: futuro, inexistente ou antes de 1900 recusa; hoje e passado passam", () => {
  assertEquals(nascimentoValido("", HOJE), true);
  assertEquals(nascimentoValido(HOJE, HOJE), true);
  assertEquals(nascimentoValido("1900-01-01", HOJE), true);
  assertEquals(nascimentoValido("2026-12-01", HOJE), false);
  assertEquals(nascimentoValido("2027-01-01", HOJE), false);
  assertEquals(nascimentoValido("1899-12-31", HOJE), false);
  assertEquals(nascimentoValido("2023-02-29", HOJE), false);
  assertEquals(nascimentoValido("0002-05-01", HOJE), false);
  assertEquals(nascimentoValido("20/05/1990", HOJE), false);
  assertEquals(
    montarEntradaTroca({ ...completo, vendedorComplementares: comp({ dataNascimento: "2026-12-01" }) }, HOJE),
    { ok: false, erro: "nascimentoInvalido" },
  );
});

Deno.test("ordem das recusas: vendedor, e-mail, nascimento, depois o aparelho", () => {
  const ruim = comp({ email: "x", dataNascimento: "2099-01-01" });
  assertEquals(montarEntradaTroca({ ...vazio, vendedorComplementares: ruim }, HOJE).erro, "informeVendedor");
  assertEquals(montarEntradaTroca({ ...vazio, vendedorNome: "A", vendedorComplementares: ruim }, HOJE).erro, "emailInvalido");
  assertEquals(montarEntradaTroca({ ...vazio, vendedorNome: "A", vendedorComplementares: comp({ dataNascimento: "2099-01-01" }) }, HOJE).erro, "nascimentoInvalido");
  assertEquals(montarEntradaTroca({ ...vazio, vendedorNome: "A", vendedorComplementares: comp({}) }, HOJE).erro, "informeMarcaModelo");
});

Deno.test("hoje padrão = data de Brasília (nascimento de amanhã recusa sem passar hoje)", () => {
  const amanha = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  assertEquals(montarEntradaTroca({ ...completo, vendedorComplementares: comp({ dataNascimento: amanha }) }).erro, "nascimentoInvalido");
});

Deno.test("vendedorDoCliente copia endereço e nascimento do cliente (como estão)", () => {
  const v = vendedorDoCliente({
    nome: "Maria", cpf: "123.456.789-00", telefone: "11", endereco: "Rua A", numero: "10", bairro: "Centro",
    complemento: "Fundos", cidade: "Campinas", estado: "SP", cep: "13010-000", data_nascimento: "1985-03-04",
  });
  assertEquals(v.complementares, {
    cep: "13010-000", rua: "Rua A", numero: "10", bairro: "Centro", complemento: "Fundos",
    cidade: "Campinas", estado: "SP", dataNascimento: "1985-03-04",
  });
  assertEquals(temEnderecoComplementar({ ...COMPLEMENTARES_VAZIOS, ...v.complementares }), true);
});

Deno.test("vendedorDoCliente: cliente sem endereço → complementares vazios e seção não abre", () => {
  const v = vendedorDoCliente({ nome: "Só nome", endereco: null, data_nascimento: null });
  assertEquals(v.complementares, { cep: "", rua: "", numero: "", bairro: "", complemento: "", cidade: "", estado: "", dataNascimento: "" });
  assertEquals(temEnderecoComplementar({ ...COMPLEMENTARES_VAZIOS, ...v.complementares }), false);
  // Cliente antigo: endereço inteiro em `endereco` → vai para "Rua" e abre a seção.
  assertEquals(temEnderecoComplementar(comp({ rua: "Rua X, 12 - Centro" })), true);
  // Só RG/e-mail/nascimento não contam como endereço.
  assertEquals(temEnderecoComplementar(comp({ rg: "1", email: "a@b.co", dataNascimento: "1990-01-01" })), false);
});

Deno.test("cliente copiado + montar: endereço composto das partes do cliente", () => {
  const v = vendedorDoCliente({ nome: "Maria", cpf: "123.456.789-00", endereco: "Rua A", numero: "10", bairro: "Centro", cidade: "Campinas", estado: "SP", cep: "13010-000", data_nascimento: "1985-03-04" });
  const r = montarEntradaTroca({
    ...completo, vendedorNome: v.nome, vendedorCpf: v.documento, vendedorTelefone: v.telefone,
    vendedorComplementares: { ...COMPLEMENTARES_VAZIOS, ...v.complementares },
  }, HOJE);
  assertEquals(r.dados!.vendedor.endereco, "Rua A, 10, Centro");
  assertEquals([r.dados!.vendedor.cidade, r.dados!.vendedor.estado, r.dados!.vendedor.cep, r.dados!.vendedor.dataNascimento], ["Campinas", "SP", "13010-000", "1985-03-04"]);
});

Deno.test("colunasPessoaDaEntrada: dados novos → colunas de origem_pessoas", () => {
  const r = montarEntradaTroca({ ...completo, vendedorComplementares: comp({ rua: "Rua A", numero: "1", cidade: "X", estado: "SP", cep: "1", dataNascimento: "1990-01-01", rg: "9", email: "a@b.co" }) }, HOJE);
  assertEquals(colunasPessoaDaEntrada(r.dados!.vendedor), {
    nome: "Maria Teste", cpf_cnpj: "123.456.789-00", telefone: "(11) 90000-0000",
    endereco: "Rua A, 1", cidade: "X", estado: "SP", cep: "1", data_nascimento: "1990-01-01", rg: "9", email: "a@b.co",
  });
});

Deno.test("entrada pendente do localStorage no formato ANTIGO (pdv_entrada_troca_pendente) não quebra", () => {
  // Texto exatamente como o PDV salvava antes desta mudança: vendedor só com nome/cpf/telefone.
  const salvo = JSON.stringify({
    dados: {
      vendedor: { nome: "Pessoa Antiga", cpf: "111.222.333-44", telefone: "(11) 3333-4444" },
      aparelho: { marca: "M", modelo: "X", imei: null, numeroSerie: null, cor: null, capacidadeGb: null, condicao: "usado", checklistEntrada: null },
      valorEntrada: 100, valorVenda: 200, observacoes: null,
    },
    ctx: { userId: "dono", empresaId: null, grupoVenda: "g", caixaId: null },
    progresso: {},
    erro: "falha pessoa",
  });
  // Mesma leitura do PDV (lerEntradaPendente): JSON.parse com cast.
  const pendente = JSON.parse(salvo) as { dados: DadosEntradaTroca };
  assertEquals("endereco" in pendente.dados.vendedor, false);
  assertEquals(colunasPessoaDaEntrada(pendente.dados.vendedor), {
    nome: "Pessoa Antiga", cpf_cnpj: "111.222.333-44", telefone: "(11) 3333-4444",
    endereco: null, cidade: null, estado: null, cep: null, data_nascimento: null, rg: null, email: null,
  });
});

// ── Reaproveitar pessoa de origem pelo documento (funções puras) ─────────────

Deno.test("documentoReaproveitavel: só dígitos, 11 ou mais", () => {
  assertEquals(documentoReaproveitavel("123.456.789-09"), "12345678909");
  assertEquals(documentoReaproveitavel("12.345.678/0001-90"), "12345678000190");
  assertEquals(documentoReaproveitavel("1234567890"), null);
  assertEquals(documentoReaproveitavel(""), null);
  assertEquals(documentoReaproveitavel(null), null);
});

Deno.test("padraoBuscaDocumento: um % entre cada dígito (acha com ou sem máscara)", () => {
  assertEquals(padraoBuscaDocumento("123"), "%1%2%3%");
});

Deno.test("escolherPessoaReaproveitada: mesmo dono, ativa, dígitos exatos, a mais antiga", () => {
  const p = (id: string, x: Record<string, unknown> = {}) =>
    ({ id, user_id: "d", ativo: true, cpf_cnpj: "123.456.789-09", created_at: "2026-01-01", ...x }) as Parameters<typeof escolherPessoaReaproveitada>[0][number];
  assertEquals(escolherPessoaReaproveitada([p("a", { user_id: "outro" }), p("b", { ativo: false }), p("c", { cpf_cnpj: "1234567890900" })], "d", "12345678909"), null);
  assertEquals(escolherPessoaReaproveitada([p("x", { created_at: "2026-05-01" }), p("y", { created_at: "2025-05-01" })], "d", "12345678909")!.id, "y");
  assertEquals(escolherPessoaReaproveitada([p("b2"), p("a2")], "d", "12345678909")!.id, "a2");
  assertEquals(escolherPessoaReaproveitada([p("n", { ativo: null })], "d", "12345678909"), null);
});

Deno.test("camposParaCompletar: só vazio (null/espaços) recebe; preenchido nunca muda", () => {
  assertEquals(
    camposParaCompletar(
      { telefone: "1", endereco: null, cidade: "  ", estado: "SP", email: undefined },
      { telefone: "2", endereco: "Rua", cidade: "C", estado: "RJ", cep: null, email: "  ", rg: "9" },
    ),
    { endereco: "Rua", cidade: "C", rg: "9" },
  );
  assertEquals(camposParaCompletar({ telefone: "1" }, {}), {});
});

Deno.test("lupa do CEP só no mercado Brasil em português", () => {
  assertEquals(lupaCepDisponivel({ mercado: "BR", idioma: "pt-BR" }), true);
  assertEquals(lupaCepDisponivel({ mercado: "BR", idioma: "es" }), false); // ?lang=es
  assertEquals(lupaCepDisponivel({ mercado: "ES_LATAM", idioma: "es" }), false);
  assertEquals(lupaCepDisponivel({ mercado: "ES_LATAM", idioma: "pt-BR" }), false);
});
