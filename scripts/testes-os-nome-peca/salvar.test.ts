// Rodar com: bash scripts/testes-os-nome-peca/salvar.sh
// salvarOrdemServico REAL (edição) com a peça separada renomeada na lista:
// o nome novo é gravado com avulso/separado_da_linha, nada de estoque, e a
// gravação é idêntica à do save de antes (origin/main) para a mesma entrada.
// Supabase falso que só registra chamadas; nada vai à rede nem ao banco.
import { assert, assertEquals } from "jsr:@std/assert@1";

const PASTA = Deno.env.get("SALVAR_BUNDLES");
if (!PASTA) throw new Error("rode pelo salvar.sh (SALVAR_BUNDLES)");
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
    return { data: unico ? ORDEM : [ORDEM], error: null };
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

async function rodar(modulo: { salvarOrdemServico: (p: unknown) => Promise<unknown> }, produtos: unknown[]) {
  g.__supabaseFalso.chamadas = [];
  g.__supabaseFalso.responder = responder;
  const registro: string[] = [];
  const params = {
    formData: formData(produtos), ordem: ORDEM, tecnicoId: "", tecnicosOS: [], tipoServicoId: "",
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

const RENOMEADA = { ...PECA_ANTIGA, nome: "Bateria iPhone 13 Original" };

Deno.test("edição: nome editado da peça separada é gravado, com avulso e separado_da_linha", async () => {
  const r = await rodar(novo, [RENOMEADA, PELICULA]);
  assertEquals(r.erro, null);
  assert(r.registro.includes("onSuccess"), JSON.stringify(r.registro));
  const [peca, pelicula] = produtosGravados(r);
  assertEquals(peca.nome, "Bateria iPhone 13 Original");
  assertEquals(peca.id, "avulso-1");
  assertEquals(peca.avulso, true);
  assertEquals(peca.separado_da_linha, "L-1");
  assertEquals([peca.preco_unitario, peca.custo_unitario, peca.preco_total, peca.quantidade], [150, 90, 150, 1]);
  assertEquals(pelicula.nome, "Película");
});

Deno.test("renomear não mexe no estoque: mesmas chamadas fora a gravação da OS que sem renomear", async () => {
  const semRenomear = await rodar(novo, [PECA_ANTIGA, PELICULA]);
  const renomeada = await rodar(novo, [RENOMEADA, PELICULA]);
  const tirarNome = (r: { chamadas: Chamada[] }) =>
    JSON.stringify(r.chamadas).replaceAll("Bateria iPhone 13 Original", "Peça - Troca de Bateria iPhone 13");
  assertEquals(tirarNome(renomeada), tirarNome(semRenomear));
  // E nada de estoque/venda para a peça avulsa.
  const tocaAvulsa = renomeada.chamadas.some((c: Chamada) =>
    ["vendas", "pecas", "produtos", "movimentacoes_estoque"].includes(c.alvo) && JSON.stringify(c).includes("avulso-1"));
  assertEquals(tocaAvulsa, false);
});

Deno.test("save igual ao de antes (origin/main) para a mesma entrada", async () => {
  const a = await rodar(antes, [RENOMEADA, PELICULA]);
  const n = await rodar(novo, [RENOMEADA, PELICULA]);
  assertEquals(n, a);
});
