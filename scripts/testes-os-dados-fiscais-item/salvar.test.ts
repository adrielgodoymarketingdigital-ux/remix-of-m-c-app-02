// Rodar com: bash scripts/testes-os-dados-fiscais-item/run.sh
// salvarOrdemServico REAL (edição): os dados fiscais da linha da peça
// (peca_origem_id, fiscal, icms_st) sobrevivem a salvar a OS. Supabase falso.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { preservarDadosFiscaisItens } from "../../src/lib/ordemServico/dadosFiscaisItemOS.ts";

const PASTA = Deno.env.get("SALVAR_BUNDLES");
if (!PASTA) throw new Error("rode pelo run.sh (SALVAR_BUNDLES)");
const antes = await import(`file://${PASTA}/antes/handleSubmitOrdemServico.js`);
const novo = await import(`file://${PASTA}/novo/handleSubmitOrdemServico.js`);

type Op = [string, unknown[]];
interface Chamada { alvo: string; ops: Op[] }
const g = globalThis as unknown as {
  __supabaseFalso: { chamadas: Chamada[]; responder: (c: Chamada) => { data: unknown; error: unknown } };
};

const PECA_ANTIGA = {
  id: "avulso-1", nome: "Peça - Troca de Bateria iPhone 13", tipo: "peca", quantidade: 1,
  preco_unitario: 150, custo_unitario: 90, preco_total: 150, avulso: true, separado_da_linha: "L-1",
};
const ORIGEM = "11111111-1111-4111-8111-111111111111";
const FISCAL = { ncm: "85076000", unidade: "UN", perfil_tributario_id: null, tem_nota_entrada: true };
const ST = { modalidade: 4, base: 200, aliquota: 18, valor: 10 };
/** O que o banco tem na leitura feita durante o save. */
let banco: { data: unknown; error: unknown };
const PELICULA = { id: "prod-1", nome: "Película", tipo: "produto", quantidade: 1, preco_unitario: 30, custo_unitario: 5, preco_total: 30 };
const SERVICO = {
  id: "srv-bat", nome: "Troca de Bateria iPhone 13", preco: 100, custo: 0, lucro: 100, peca_valor: 0,
  custo_confirmado: true, created_at: "", user_id: "", linha_os: { linha_id: "L-1" },
};
const ORDEM = {
  id: "os-1", numero_os: "101", user_id: "dono-1", empresa_id: null, cliente_id: null,
  status: "em_andamento", total: 280, created_at: "2026-11-20T13:00:00Z", data_saida: null,
  funcionario_id: null, tipo_servico_id: null,
  avarias: {
    servicos_realizados: [{ id: "srv-bat", nome: "Troca de Bateria iPhone 13", preco: 100, custo: 0, lucro: 100, peca_valor: 0, linha_id: "L-1" }],
    produtos_utilizados: [PECA_ANTIGA, PELICULA],
  },
};

function responder(c: Chamada): { data: unknown; error: unknown } {
  const metodos = c.ops.map((o) => o[0]);
  const unico = metodos.includes("single") || metodos.includes("maybeSingle");
  if (c.alvo === "ordens_servico" && metodos.includes("select") && !metodos.includes("update") && !metodos.includes("insert")) {
    return banco;
  }
  if (unico && (metodos.includes("insert") || metodos.includes("update"))) return { data: { id: `${c.alvo}-novo` }, error: null };
  // Estoque do cadastro (película): tem saldo.
  if ((c.alvo === "produtos" || c.alvo === "pecas") && unico) return { data: { quantidade: 10 }, error: null };
  return { data: unico ? null : [], error: null };
}

function formData(produtos: unknown[]) {
  return {
    clienteNome: "", clienteTelefone: "", clienteCPF: "", clienteEndereco: "", clienteBairro: "",
    clienteNumero: "", clienteCidade: "", clienteEstado: "", clienteCEP: "", clienteDataNascimento: "",
    origemCliente: "", tipoMidia: "",
    dispositivoTipo: "Celular", dispositivoMarca: "Apple", dispositivoModelo: "iPhone 13", dispositivoCor: "",
    dispositivoNumeroSerie: "", dispositivoIMEI: "", dispositivoSistema: "", dispositivoFabricante: "",
    dispositivoSubtipo: "", fotosDispositivo: [],
    localizacaoFisica: "", defeitoRelatado: "Bateria", observacoesInternas: "",
    mostrarObsInternasImpressao: false,
    senhaDesbloqueio: { tipo: "numero", valor: "", padrao: [] },
    checklist: { entrada: {}, saida: {} }, avarias: [],
    servicos: [SERVICO],
    produtos, custosAdicionais: [], tempoGarantia: 90,
    formaPagamento: "", numeroParcelas: 1, desconto: 0, valorEntrada: 0, mostrarEntrada: false,
    formaPagamentoEntrada: "dinheiro", total: 280, entrada: 0, saldo: 0,
    status: "em_andamento",
    assinaturaEntrada: "", tipoAssinaturaEntrada: "digital", assinaturaSaida: "", tipoAssinaturaSaida: "digital",
    dataVencimentoPrazo: undefined, semDataDefinida: false,
    dataEntrada: new Date("2026-11-20T13:00:00Z"), dataSaida: undefined,
  };
}

(globalThis as unknown as { window: unknown }).window = { dispatchEvent: () => true };

const ISO = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})/g;
const normalizar = (v: unknown) => JSON.parse(JSON.stringify(v ?? null).replace(ISO, (m) => (m.startsWith("2026-11-20T13") ? m : "<agora>")));

let ordemDaTela: unknown = ORDEM;
async function rodar(modulo: { salvarOrdemServico: (p: unknown) => Promise<unknown> }, produtos: unknown[]) {
  g.__supabaseFalso.chamadas = [];
  g.__supabaseFalso.responder = responder;
  const registro: string[] = [];
  const params = {
    formData: formData(produtos), ordem: ordemDaTela, tecnicoId: "", tecnicosOS: [], tipoServicoId: "",
    clienteSelecionadoId: null, bandeiraSelecionada: "", taxasAtivas: [], tiposServico: [], funcionarioId: null,
    tecnicoObrigatorioOS: false, isProprietario: true, empresaAtivaCtx: null, temAcessoModulo: () => true,
    calcularTaxa: () => ({ percentual: 0, valor: 0 }),
    toast: (o: unknown) => registro.push(`toast ${JSON.stringify(o)}`),
    trackOSCriada: () => {}, dispararConfetti: () => {}, dispatchEvent: () => {}, navigate: () => {},
    onSuccess: () => registro.push("onSuccess"), onOpenChange: () => {},
  };
  const [log, warn, info, error] = [console.log, console.warn, console.info, console.error];
  console.log = console.warn = console.info = console.error = () => {};
  let erro: string | null = null;
  try {
    await modulo.salvarOrdemServico(params);
  } catch (e) {
    erro = String(e);
  } finally {
    Object.assign(console, { log, warn, info, error });
  }
  return normalizar({ chamadas: g.__supabaseFalso.chamadas, registro, erro });
}

// deno-lint-ignore no-explicit-any
function produtosGravados(r: any): Record<string, unknown>[] {
  const c = r.chamadas.find((c: Chamada) => c.alvo === "ordens_servico" && c.ops.some((o) => o[0] === "update"));
  assert(c, "a OS foi gravada (update)");
  const op = c.ops.find((o: Op) => o[0] === "update");
  return (op[1][0] as { avarias: { produtos_utilizados: Record<string, unknown>[] } }).avarias.produtos_utilizados;
}

const comProdutos = (produtos: unknown[]) => ({ ...ORDEM, avarias: { ...ORDEM.avarias, produtos_utilizados: produtos } });
const noBanco = (produtos: unknown[]) => { banco = { data: comProdutos(produtos), error: null }; ordemDaTela = ORDEM; };
const PECA_FISCAL = { ...PECA_ANTIGA, peca_origem_id: ORIGEM, fiscal: FISCAL, icms_st: ST };
const PELICULA_ST = { ...PELICULA, icms_st: ST };

Deno.test("o defeito existia: o save de antes apaga os dados fiscais da linha", async () => {
  noBanco([PECA_FISCAL, PELICULA_ST]);
  const [peca, pelicula] = produtosGravados(await rodar(antes, [PECA_FISCAL, PELICULA_ST]));
  assertEquals([peca.peca_origem_id, peca.fiscal, peca.icms_st, pelicula.icms_st], [undefined, undefined, undefined, undefined]);
});

Deno.test("salvar mantém peca_origem_id, fiscal e icms_st (avulsa e de estoque)", async () => {
  noBanco([PECA_FISCAL, PELICULA_ST]);
  const r = await rodar(novo, [PECA_FISCAL, PELICULA_ST]);
  assertEquals(r.erro, null);
  assertEquals(produtosGravados(r).map((p) => [p.peca_origem_id, p.fiscal, p.icms_st]), [[ORIGEM, FISCAL, ST], [undefined, undefined, ST]]);
});

Deno.test("dados informados com o assistente já aberto: vale o banco, não a tela", async () => {
  noBanco([PECA_FISCAL, PELICULA]);
  const [peca] = produtosGravados(await rodar(novo, [{ ...PECA_ANTIGA, fiscal: { ncm: "00000000" } }, PELICULA]));
  assertEquals([peca.peca_origem_id, peca.fiscal], [ORIGEM, FISCAL]);
});

Deno.test("leitura do banco falhou: mantém o que a tela carregou", async () => {
  banco = { data: null, error: { message: "falha" } };
  ordemDaTela = comProdutos([PECA_FISCAL, PELICULA]);
  const [peca] = produtosGravados(await rodar(novo, [PECA_ANTIGA, PELICULA]));
  assertEquals([peca.peca_origem_id, peca.fiscal, peca.icms_st], [ORIGEM, FISCAL, ST]);
});

Deno.test("renomear mantém tudo; mudar o valor ou a quantidade descarta só o ICMS-ST", async () => {
  noBanco([PECA_FISCAL, PELICULA_ST]);
  const [renomeada] = produtosGravados(await rodar(novo, [{ ...PECA_ANTIGA, nome: "Outro nome" }, PELICULA]));
  assertEquals([renomeada.nome, renomeada.fiscal, renomeada.icms_st], ["Outro nome", FISCAL, ST]);
  const [peca, pelicula] = produtosGravados(await rodar(novo, [
    { ...PECA_ANTIGA, preco_unitario: 160, preco_total: 160 }, { ...PELICULA, quantidade: 2, preco_total: 60 },
  ]));
  assertEquals([peca.peca_origem_id, peca.fiscal, peca.icms_st, pelicula.icms_st], [ORIGEM, FISCAL, undefined, undefined]);
});

Deno.test("peça removida não volta; peça nova não herda nada", async () => {
  noBanco([PECA_FISCAL]);
  const itens = produtosGravados(await rodar(novo, [PELICULA]));
  assertEquals(itens.map((p) => p.id), ["prod-1"]);
  assertEquals("fiscal" in itens[0] || "icms_st" in itens[0] || "peca_origem_id" in itens[0], false);
});

Deno.test("OS sem dado fiscal: gravação e chamadas idênticas às de antes", async () => {
  noBanco([PECA_ANTIGA, PELICULA]);
  assertEquals(await rodar(novo, [PECA_ANTIGA, PELICULA]), await rodar(antes, [PECA_ANTIGA, PELICULA]));
  noBanco([]);
  assertEquals(await rodar(novo, []), await rodar(antes, []));
});

Deno.test("regra pura: sem dado fiscal devolve o mesmo objeto; avarias estranhas não quebram", () => {
  const item = { id: "a", quantidade: 1, preco_total: 10 };
  for (const a of [null, undefined, "x", {}, { produtos_utilizados: null }, { produtos_utilizados: [null, 3, { id: "a" }] }]) {
    assert(preservarDadosFiscaisItens([item], a)[0] === item);
  }
});
