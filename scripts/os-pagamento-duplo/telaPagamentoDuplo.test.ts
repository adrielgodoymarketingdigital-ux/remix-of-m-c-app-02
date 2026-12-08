// deno test --no-check --allow-read --allow-env --config scripts/os-pagamento-duplo/deno.json scripts/os-pagamento-duplo/
// FASE 2 (tela) do pagamento da OS em duas formas. Dados fictícios.
// 1) ANTES x DEPOIS: com a divisão desligada, dados_pagamento e as colunas
//    gravadas são exatamente os do origin/main (cópia literal em ./referencia/).
// 2) Validação do componente (mensagens em português) e estado ao abrir a OS.
// 3) Cenários de dinheiro: dinheiro+pix, crédito+dinheiro, parte a prazo,
//    entrada + saldo em duas formas, edição de OS entregue (1→2 e 2→1) com caixa
//    fechado x aberto, taxa por parte sem duplicar.
// 4) Conta a receber com parte a prazo: impacto das opções A x B em recibo,
//    Contas (total/falta), inadimplentes/Dashboard (valor) e "marcar como paga".
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  PAGAMENTO_DUPLO_DESLIGADO,
  colunasSegundaFormaParaGravar,
  contasTaxaParaLancarOS,
  dadosPagamentoComSegundaForma,
  divisaoTemParteAPrazoOS,
  estadoPagamentoDuploDaOS,
  fatiasCartaoDoPagamentoOS,
  restanteNaPrimeiraFormaOS,
  segundaFormaDoEstadoOS,
  taxasDoPagamentoDuploOS,
  temAPrazoNoPagamentoOS,
  validarEstadoPagamentoDuploOS,
  type EstadoPagamentoDuploOS,
} from "../../src/lib/ordemServico/pagamentoDuploTelaOS.ts";
import {
  montarDadosPagamentoSimplificadaOS,
  montarDadosPagamentoWizardOS,
} from "../../src/lib/ordemServico/dadosPagamentoOS.ts";
import { dadosPagamentoWizardMain, dadosPagamentoSimplificadaMain } from "./referencia/dadosPagamentoOrigemMain.ts";
import { montarContasTaxaCartaoOS, planejarRecebimentoEntregaOS } from "../../src/lib/ordemServico/pagamentoOS.ts";
import {
  planejarParteAPrazoContaOS,
  registrarParteAPrazoContaOSCore,
  type ParametrosParteAPrazoOS,
} from "../../src/lib/ordemServico/contaParteAPrazoOS.core.ts";
import type { ContaReceberOSLinha } from "../../src/lib/ordemServico/quitarContaReceberDaOS.core.ts";
import { calcularRecebimentoOS } from "../../src/lib/ordemServico/calcularRecebimentoOS.ts";
import { calcTotalFalta } from "../../src/lib/contas/totalConta.ts";
import { dadosPagamentoDaSaida, type TaxaBandeira } from "../../src/lib/ordemServico/taxaCartaoSaida.ts";
import { agregarServicosNoCaixa, derivarEventosRecebimentoOS, type OrdemParaCaixa } from "../../src/lib/caixa/servicosCaixa.ts";
import { ajustarCaixasFechadosOS } from "../../src/lib/caixa/ajustarCaixasFechadosOS.ts";
import { estadoMock, type CaixaMock } from "./mock/supabaseClient.ts";

const ligado = (p: Partial<EstadoPagamentoDuploOS>): EstadoPagamentoDuploOS => ({
  ...PAGAMENTO_DUPLO_DESLIGADO,
  ativo: true,
  ...p,
});
const fmt = (v: number) => `R$ ${v.toFixed(2).replace(".", ",")}`;

// ── 1. ANTES x DEPOIS com a divisão desligada ────────────────────────────────
// "Desligado" em todas as formas que a tela pode produzir: sem o campo, o
// padrão, e o interruptor desligado com lixo de um uso anterior.
const DESLIGADOS: Array<EstadoPagamentoDuploOS | undefined> = [
  undefined,
  PAGAMENTO_DUPLO_DESLIGADO,
  { ...PAGAMENTO_DUPLO_DESLIGADO, formaSegunda: "pix", valorSegunda: 50, parcelasSegunda: 3, bandeiraSegunda: "b1" },
  ligado({ formaSegunda: "pix", valorSegunda: 0 }), // ligado sem valor > 0 não grava 2ª forma
  ligado({ formaSegunda: "", valorSegunda: 50 }),
];
const FORMAS_OS = ["", "dinheiro", "pix", "debito", "credito", "credito_parcelado", "a_prazo"];

function chavesIguais(a: unknown, b: unknown) {
  if (a === undefined || b === undefined) return assertEquals(a, b);
  assertEquals(Object.keys(a as object).sort(), Object.keys(b as object).sort());
  assertEquals(a, b);
}

Deno.test("antes x depois: dados_pagamento do assistente idêntico com a divisão desligada", () => {
  let n = 0;
  for (const forma of FORMAS_OS) for (const parcelas of [1, 2, 6]) for (const desconto of [0, 10])
  for (const [mostrarEntrada, valorEntrada] of [[false, 0], [false, 40], [true, 0], [true, 30], [true, 500]] as const)
  for (const formaEntrada of ["dinheiro", "pix"]) for (const semData of [false, true])
  for (const data of [undefined, new Date("2026-12-20T12:00:00Z")])
  for (const [subtotal, total] of [[0, 0], [150, 140], [150, 150]]) for (const duplo of DESLIGADOS) {
    n++;
    const form = {
      formaPagamento: forma, numeroParcelas: parcelas, desconto, valorEntrada, mostrarEntrada,
      formaPagamentoEntrada: formaEntrada, dataVencimentoPrazo: data, semDataDefinida: semData, pagamentoDuplo: duplo,
    };
    chavesIguais(montarDadosPagamentoWizardOS(form, subtotal, total), dadosPagamentoWizardMain(form, subtotal, total));
  }
  assert(n > 10000);
});

Deno.test("antes x depois: dados_pagamento da OS simplificada idêntico com a divisão desligada", () => {
  for (const forma of FORMAS_OS) for (const desconto of [0, 5]) for (const duplo of DESLIGADOS)
  for (const totais of [
    { subtotal: 0, total: 0, entrada: 0, saldo: 0 },
    { subtotal: 150, total: 150, entrada: 0, saldo: 150 },
    { subtotal: 150, total: 145, entrada: 30, saldo: 115 },
  ]) {
    const form = { formaPagamento: forma, desconto, pagamentoDuplo: duplo };
    chavesIguais(montarDadosPagamentoSimplificadaOS(form, totais), dadosPagamentoSimplificadaMain(form, totais));
  }
});

Deno.test("antes x depois: colunas gravadas = {} (payload de sempre) sem 2ª forma antes e depois", () => {
  for (const duplo of DESLIGADOS) {
    for (const antes of [null, undefined, {}, { segunda_forma_pagamento: null, valor_segunda_forma: null }]) {
      const c = colunasSegundaFormaParaGravar(duplo, antes);
      assertEquals(Object.keys(c).length, 0, "nenhuma chave nova no INSERT/UPDATE");
      // o payload montado fica byte a byte igual
      assertEquals(JSON.stringify({ forma_pagamento: "pix", ...c }), JSON.stringify({ forma_pagamento: "pix" }));
    }
  }
});

Deno.test("antes x depois: dados_pagamento da ENTREGA idêntico (mesmo objeto) com a divisão desligada", () => {
  for (const atual of [undefined, null, { forma: "pix", entrada: 30 }, { forma: "credito_parcelado", parcelas: 4 }]) {
    for (const forma of FORMAS_OS) for (const parcelas of [1, 3]) for (const duplo of DESLIGADOS) {
      const antes = dadosPagamentoDaSaida(atual, forma, parcelas);
      const depois = dadosPagamentoComSegundaForma(antes, duplo);
      assert(depois === antes, "desligada devolve o MESMO objeto");
    }
  }
});

Deno.test("antes x depois: vencimento do a prazo só muda quando a 2ª forma é a prazo", () => {
  for (const forma of FORMAS_OS) for (const duplo of DESLIGADOS) {
    assertEquals(temAPrazoNoPagamentoOS(forma, duplo), forma === "a_prazo");
    assertEquals(divisaoTemParteAPrazoOS(forma, duplo), false);
  }
  assertEquals(temAPrazoNoPagamentoOS("dinheiro", ligado({ formaSegunda: "a_prazo", valorSegunda: 50 })), true);
  assertEquals(divisaoTemParteAPrazoOS("a_prazo", ligado({ formaSegunda: "pix", valorSegunda: 50 })), true);
});

// ── 2. Validação, estado inicial, restante ────────────────────────────────────
Deno.test("validação do componente: mensagens em português", () => {
  const v = (e: Partial<EstadoPagamentoDuploOS>, primeira = "dinheiro", saldo = 150) =>
    validarEstadoPagamentoDuploOS(ligado(e), primeira, saldo);
  assertEquals(validarEstadoPagamentoDuploOS(PAGAMENTO_DUPLO_DESLIGADO, "", 0), []);
  assertEquals(v({ formaSegunda: "pix", valorSegunda: 50 }), []);
  assertEquals(v({}), ["Escolha a segunda forma de pagamento.", "Informe o valor da segunda forma de pagamento."]);
  assertEquals(v({ formaSegunda: "pix" }), ["Informe o valor da segunda forma de pagamento."]);
  assertEquals(v({ valorSegunda: 50 }), ["Escolha a segunda forma de pagamento."]);
  assertEquals(v({ formaSegunda: "pix", valorSegunda: 0 }), ["O valor da segunda forma não pode ser zero."]);
  assertEquals(v({ formaSegunda: "pix", valorSegunda: -5 }), ["O valor da segunda forma não pode ser negativo."]);
  assertEquals(v({ formaSegunda: "pix", valorSegunda: 150 }), ["O valor da segunda forma precisa ser menor que o valor a receber (R$ 150,00)."]);
  assertEquals(v({ formaSegunda: "pix", valorSegunda: 151 }), ["O valor da segunda forma precisa ser menor que o valor a receber (R$ 150,00)."]);
  assertEquals(v({ formaSegunda: "dinheiro", valorSegunda: 50 }), ["A segunda forma de pagamento precisa ser diferente da primeira."]);
  assertEquals(v({ formaSegunda: "a_receber", valorSegunda: 50 }, "a_prazo"), ["Só uma das duas formas pode ficar a prazo."]);
  assertEquals(v({ formaSegunda: "pix", valorSegunda: 50 }, ""), ["Escolha a primeira forma de pagamento."]);
  // com entrada a divisão vale para o saldo: 150 − 30 = 120
  assertEquals(v({ formaSegunda: "pix", valorSegunda: 120 }, "dinheiro", 120), ["O valor da segunda forma precisa ser menor que o valor a receber (R$ 120,00)."]);
  assertEquals(v({ formaSegunda: "pix", valorSegunda: 119.99 }, "dinheiro", 120), []);
});

Deno.test("estado ao abrir a OS: vem das colunas (e parcelas do espelho)", () => {
  assertEquals(estadoPagamentoDuploDaOS(null), { ...PAGAMENTO_DUPLO_DESLIGADO });
  assertEquals(estadoPagamentoDuploDaOS({ segunda_forma_pagamento: null, valor_segunda_forma: null }).ativo, false);
  assertEquals(estadoPagamentoDuploDaOS({ segunda_forma_pagamento: "pix", valor_segunda_forma: "50" }), ligado({ formaSegunda: "pix", valorSegunda: 50, parcelasSegunda: 2 }));
  assertEquals(
    estadoPagamentoDuploDaOS({ segunda_forma_pagamento: "credito_parcelado", valor_segunda_forma: 90, avarias: { dados_pagamento: { parcelas_segunda_forma: 3 } } }),
    ligado({ formaSegunda: "credito_parcelado", valorSegunda: 90, parcelasSegunda: 3 }),
  );
  assertEquals(estadoPagamentoDuploDaOS({ segunda_forma_pagamento: "credito", valor_segunda_forma: 90 }).parcelasSegunda, 1);
});

Deno.test("restante na 1ª forma", () => {
  assertEquals(restanteNaPrimeiraFormaOS(150, ligado({ formaSegunda: "pix", valorSegunda: 50 })), 100);
  assertEquals(restanteNaPrimeiraFormaOS(120, ligado({ formaSegunda: "pix", valorSegunda: 50 })), 70);
  assertEquals(restanteNaPrimeiraFormaOS(150, PAGAMENTO_DUPLO_DESLIGADO), 150);
  assertEquals(restanteNaPrimeiraFormaOS(150, ligado({ formaSegunda: "pix", valorSegunda: 999 })), 0);
});

Deno.test("gravação com a divisão ligada: colunas + espelho; de 2 formas para 1 limpa", () => {
  const e = ligado({ formaSegunda: "credito_parcelado", valorSegunda: 50.004, parcelasSegunda: 3 });
  assertEquals(colunasSegundaFormaParaGravar(e, null), { segunda_forma_pagamento: "credito_parcelado", valor_segunda_forma: 50 });
  assertEquals(
    dadosPagamentoComSegundaForma({ forma: "dinheiro", total: 150 }, e),
    { forma: "dinheiro", total: 150, segunda_forma: "credito_parcelado", valor_segunda_forma: 50, parcelas_segunda_forma: 3 },
  );
  assertEquals(
    dadosPagamentoComSegundaForma({ forma: "dinheiro" }, ligado({ formaSegunda: "pix", valorSegunda: 50, parcelasSegunda: 4 })),
    { forma: "dinheiro", segunda_forma: "pix", valor_segunda_forma: 50 },
  );
  // de 2 formas para 1: colunas nulas e espelho removido
  const antes = { segunda_forma_pagamento: "pix", valor_segunda_forma: 50 };
  assertEquals(colunasSegundaFormaParaGravar(PAGAMENTO_DUPLO_DESLIGADO, antes), { segunda_forma_pagamento: null, valor_segunda_forma: null });
  assertEquals(
    dadosPagamentoComSegundaForma({ forma: "dinheiro", segunda_forma: "pix", valor_segunda_forma: 50 }, PAGAMENTO_DUPLO_DESLIGADO),
    { forma: "dinheiro" },
  );
  // a 1ª forma vai em forma_pagamento (sempre gravada junto): sem ela, não salva
  assert(validarEstadoPagamentoDuploOS(e, "", 150).length > 0);
});

// ── 3. Cenários de dinheiro ───────────────────────────────────────────────────
const BANDEIRA: TaxaBandeira = { id: "b1", bandeira: "Visa", taxa_debito: 2, taxa_credito: 3, taxas_parcelado: { "3": 6 } };
const calcularTaxa = (t: TaxaBandeira, forma: string, parcelas?: number, valor?: number) => {
  let percentual = 0;
  if (forma === "debito") percentual = t.taxa_debito;
  else if (forma === "credito") percentual = t.taxa_credito;
  else if (forma === "credito_parcelado" && parcelas) percentual = t.taxas_parcelado[String(parcelas)] ?? t.taxa_credito;
  return { percentual, valor: valor ? (valor * percentual) / 100 : 0 };
};
const ctxTaxa = { numeroOS: "TESTE-1", dataCaixa: "2026-12-08", userId: "u", empresaId: null, formatar: fmt };

/** OS como fica gravada depois de salvar a tela (colunas + avarias). */
function osGravada(p: { total: number; forma: string; entrada?: number; estado?: EstadoPagamentoDuploOS; status?: string }): OrdemParaCaixa {
  return {
    numero_os: "TESTE-1",
    status: p.status ?? "entregue",
    total: p.total,
    forma_pagamento: p.forma,
    ...colunasSegundaFormaParaGravar(p.estado, null),
    created_at: "2026-11-02T10:00:00",
    data_caixa: "2026-11-05",
    data_saida: "2026-11-05T18:00:00",
    clientes: { nome: "Cliente" },
    avarias: {
      dados_pagamento: dadosPagamentoComSegundaForma(
        { forma: p.forma, entrada: p.entrada ?? 0, ...(p.entrada ? { forma_pagamento_entrada: "pix" } : {}) },
        p.estado,
      ),
    },
  } as OrdemParaCaixa;
}
function porForma(o: OrdemParaCaixa, conta: string | null) {
  const a = agregarServicosNoCaixa(derivarEventosRecebimentoOS(o, conta), "2026-11-01", "2026-11-30");
  return { dinheiro: a.total_dinheiro, pix: a.total_pix, cartao: a.total_cartao, a_receber: a.total_a_receber, total: a.total_servicos };
}

Deno.test("dinheiro R$ 100 + Pix R$ 50: quita e o caixa separa as formas", () => {
  const o = osGravada({ total: 150, forma: "dinheiro", estado: ligado({ formaSegunda: "pix", valorSegunda: 50 }) });
  const plano = planejarRecebimentoEntregaOS(o);
  assertEquals(plano.modo, "quitar");
  assertEquals(plano.recebidoNaEntrega, 150);
  assertEquals(porForma(o, "recebido"), { dinheiro: 100, pix: 50, cartao: 0, a_receber: 0, total: 150 });
});

Deno.test("crédito R$ 100 + dinheiro R$ 50: taxa só sobre a parte do cartão", () => {
  const estado = ligado({ formaSegunda: "dinheiro", valorSegunda: 50 });
  const taxas = taxasDoPagamentoDuploOS({ formaPrimeira: "credito", saldo: 150, estado, bandeiraPrimeira: "b1", parcelasPrimeira: 1, taxasAtivas: [BANDEIRA], calcularTaxa });
  assertEquals(taxas.map((t) => t.valor), [3, 0]);
  const contas = montarContasTaxaCartaoOS(taxas, ctxTaxa);
  assertEquals(contas.length, 1);
  assertEquals(contas[0].valor, 3);
  assertEquals(contas[0].descricao, "Taxa 3% da bandeira Visa sobre OS TESTE-1 (R$ 100,00)");
  const o = osGravada({ total: 150, forma: "credito", estado });
  assertEquals(porForma(o, "recebido"), { dinheiro: 50, pix: 0, cartao: 100, a_receber: 0, total: 150 });
});

Deno.test("débito R$ 60 + crédito parcelado 3x R$ 90: uma taxa por parte de cartão", () => {
  const estado = ligado({ formaSegunda: "credito_parcelado", valorSegunda: 90, parcelasSegunda: 3, bandeiraSegunda: "b1" });
  const fatias = fatiasCartaoDoPagamentoOS({ formaPrimeira: "debito", saldo: 150, estado, bandeiraPrimeira: "b1", parcelasPrimeira: 1 });
  assertEquals(fatias.map((f) => [f.forma, f.valor, f.parcelas]), [["debito", 60, 1], ["credito_parcelado", 90, 3]]);
  const contas = montarContasTaxaCartaoOS(
    taxasDoPagamentoDuploOS({ formaPrimeira: "debito", saldo: 150, estado, bandeiraPrimeira: "b1", parcelasPrimeira: 1, taxasAtivas: [BANDEIRA], calcularTaxa }),
    ctxTaxa,
  );
  assertEquals(contas.map((c) => c.valor), [1.2, 5.4]);
});

Deno.test("taxa por parte sem duplicar (reentrega, taxa antiga de uma conta só)", () => {
  const estado = ligado({ formaSegunda: "credito", valorSegunda: 50, bandeiraSegunda: "b1" });
  const novas = montarContasTaxaCartaoOS(
    taxasDoPagamentoDuploOS({ formaPrimeira: "debito", saldo: 150, estado, bandeiraPrimeira: "b1", parcelasPrimeira: 1, taxasAtivas: [BANDEIRA], calcularTaxa }),
    ctxTaxa,
  );
  assertEquals(novas.length, 2);
  // 1ª entrega: lança as duas
  assertEquals(contasTaxaParaLancarOS([], novas).length, 2);
  // reentrega com as mesmas partes: nada
  assertEquals(contasTaxaParaLancarOS(novas, novas), []);
  // só uma das duas já existe: lança só a outra
  assertEquals(contasTaxaParaLancarOS([novas[0]], novas), [novas[1]]);
  // a OS já tem uma taxa lançada como conta única (criação com uma forma, ou outra bandeira): não lança nada
  const antiga = { categoria: "Taxa de Cartão", os_numero: "TESTE-1", descricao: "Taxa 3% da bandeira Visa sobre OS TESTE-1 (R$ 150,00)" };
  assertEquals(contasTaxaParaLancarOS([antiga], novas), []);
  // taxa de OUTRA OS não atrapalha
  assertEquals(contasTaxaParaLancarOS([{ ...antiga, os_numero: "TESTE-2" }], novas).length, 2);
});

Deno.test("entrada R$ 30 + saldo dinheiro R$ 70 + Pix R$ 50", () => {
  const o = osGravada({ total: 150, forma: "dinheiro", entrada: 30, estado: ligado({ formaSegunda: "pix", valorSegunda: 50 }) });
  const plano = planejarRecebimentoEntregaOS(o);
  assertEquals(plano.fatias.map((f) => [f.forma, f.valor]), [["dinheiro", 70], ["pix", 50]]);
  assertEquals(plano.modo, "quitar");
  // entrada (Pix) + 70 dinheiro + 50 Pix
  assertEquals(porForma(o, "recebido"), { dinheiro: 70, pix: 80, cartao: 0, a_receber: 0, total: 150 });
});

// ── 4. Conta a receber com parte a prazo (opção A no modelo de cada conta) ────
const conta = (p: Partial<ContaReceberOSLinha>): ContaReceberOSLinha => ({
  id: "c1", status: "pendente", valor: 150, valor_pago: 0, usa_historico_pagamentos: true,
  created_at: "2026-11-02T10:00:00", user_id: "u", empresa_id: null, os_numero: "TESTE-1", nome: "OS TESTE-1 - Cliente", ...p,
});
const paramsParcial = (p: Partial<ParametrosParteAPrazoOS> = {}): ParametrosParteAPrazoOS => ({
  userId: "u", numeroOS: "TESTE-1", total: 150, valorAPrazo: 50, recebidoAteAgora: 100, formaRecebida: "dinheiro",
  dataRecebimento: "2026-11-05", dataVencimento: "2026-12-05", novaConta: { nome: "OS TESTE-1 - Cliente", categoria: "Serviços", user_id: "u", empresa_id: null },
  ...p,
});
/** Conta como fica depois do plano (o trigger do modelo novo soma valor_pago). */
function contaDepois(c: ContaReceberOSLinha, p: ParametrosParteAPrazoOS) {
  const plano = planejarParteAPrazoContaOS([c], [], p);
  if (plano.acao === "modelo_novo") return { ...c, ...plano.atualizar, valor_pago: Number(c.valor_pago) + plano.registrar };
  if (plano.acao === "modelo_antigo") return { ...c, ...plano.atualizar };
  throw new Error(plano.acao);
}
const ordemRecibo = { total: 150, avarias: { dados_pagamento: { entrada: 0 } } };

Deno.test("parte a prazo (dinheiro R$ 100 + a prazo R$ 50): só R$ 50 fica pendente", () => {
  const o = osGravada({ total: 150, forma: "dinheiro", estado: ligado({ formaSegunda: "a_prazo", valorSegunda: 50 }) });
  const plano = planejarRecebimentoEntregaOS(o);
  assertEquals([plano.modo, plano.valorAPrazo, plano.recebidoAteAgora], ["manter_pendente", 50, 100]);
  // caixa: com a conta pendente só entra o dinheiro; quitada, entra tudo
  assertEquals(porForma(o, "pendente"), { dinheiro: 100, pix: 0, cartao: 0, a_receber: 0, total: 100 });
  assertEquals(porForma(o, "recebido"), { dinheiro: 100, pix: 0, cartao: 0, a_receber: 50, total: 150 });

  for (const modeloNovo of [true, false]) {
    const antes = modeloNovo ? conta({}) : conta({ usa_historico_pagamentos: false, valor: 150, valor_pago: null });
    const depois = contaDepois(antes, paramsParcial());
    // recibo, Contas (total/falta), inadimplentes/Dashboard usam estes números
    assertEquals(calcularRecebimentoOS(ordemRecibo, [depois]), { total: 150, recebido: 100, aReceber: 50, vencimentoSaldo: "2026-12-05" });
    assertEquals(calcTotalFalta(depois), { total: 150, falta: 50 });
    assertEquals(depois.status, "pendente");
  }
});

Deno.test("impacto A x B: B (valor = saldo, valor_pago = entrada) esquece a parte paga; A literal no modelo antigo dobra o total", () => {
  // B: a conta continua dizendo que falta tudo
  const b = conta({ usa_historico_pagamentos: false, valor: 150, valor_pago: 0 });
  assertEquals(calcularRecebimentoOS(ordemRecibo, [b]).aReceber, 150);
  assertEquals(calcTotalFalta(b).falta, 150);
  // A literal (valor = total) numa conta do modelo antigo: Contas mostra total 250
  const aLiteral = conta({ usa_historico_pagamentos: false, valor: 150, valor_pago: 100 });
  assertEquals(calcTotalFalta(aLiteral), { total: 250, falta: 150 });
  // A no formato de cada modelo (o implementado): certo nos dois
  assertEquals(calcTotalFalta(contaDepois(conta({}), paramsParcial())), { total: 150, falta: 50 });
  assertEquals(calcTotalFalta(contaDepois(conta({ usa_historico_pagamentos: false, valor_pago: null }), paramsParcial())), { total: 150, falta: 50 });
});

Deno.test("conta da parte a prazo: entrada já registrada, idempotente, quitada, sem conta", () => {
  // entrada R$ 30 (já em pagamentos_contas) + dinheiro R$ 70 + a prazo R$ 50
  const p = paramsParcial({ valorAPrazo: 50, recebidoAteAgora: 100 });
  const plano = planejarParteAPrazoContaOS([conta({ valor_pago: 30 })], [], p);
  assert(plano.acao === "modelo_novo");
  assertEquals([plano.atualizar.valor, plano.registrar], [150, 70]);
  // reentrega: nada a registrar de novo
  const de2 = planejarParteAPrazoContaOS([conta({ valor_pago: 100 })], [], p);
  assert(de2.acao === "modelo_novo" && de2.registrar === 0);
  // conta corrompida pela edição antiga (valor = saldo) volta a ter valor = total
  const corrompida = planejarParteAPrazoContaOS([conta({ valor: 120, valor_pago: 30 })], [], p);
  assert(corrompida.acao === "modelo_novo" && corrompida.atualizar.valor === 150);
  // já recebida em Contas: não mexe
  assertEquals(planejarParteAPrazoContaOS([conta({ status: "recebido" })], [], p).acao, "nada");
  // sem conta: insere no modelo antigo (falta = parte a prazo)
  const ins = planejarParteAPrazoContaOS([], [], p);
  assert(ins.acao === "inserir");
  assertEquals([ins.conta.valor, ins.conta.valor_pago, ins.conta.status, ins.conta.data_vencimento], [50, 100, "pendente", "2026-12-05"]);
  // conta antiga sem os_numero, achada pelo nome exato
  const porNome = planejarParteAPrazoContaOS([], [conta({ os_numero: null, usa_historico_pagamentos: false })], p);
  assertEquals(porNome.acao, "modelo_antigo");
  assertEquals(planejarParteAPrazoContaOS([], [conta({ os_numero: null, nome: "OS TESTE-10 - X" })], p).acao, "inserir");
});

Deno.test("conta da parte a prazo: executor grava valor antes do pagamento (trigger decide o status com o total)", async () => {
  const chamadas: string[] = [];
  const contas = [conta({ valor_pago: 0 })];
  const cliente = {
    from: (tabela: string) => {
      const q: Record<string, unknown> = {};
      const fim = { data: tabela === "contas" ? contas : [], error: null };
      for (const m of ["select", "eq", "is", "ilike"]) q[m] = () => q;
      q.then = (ok: (r: unknown) => unknown) => Promise.resolve(fim).then(ok);
      q.update = (v: unknown) => ({ eq: () => { chamadas.push(`update ${tabela} ${JSON.stringify(v)}`); return Promise.resolve({ error: null }); } });
      q.insert = (v: unknown) => { chamadas.push(`insert ${tabela} ${JSON.stringify(v)}`); return Promise.resolve({ error: null }); };
      return q;
    },
  };
  // deno-lint-ignore no-explicit-any
  const r = await registrarParteAPrazoContaOSCore(cliente as any, paramsParcial());
  assertEquals(r, { status: "atualizada", contaId: "c1", registrado: 100 });
  assertEquals(chamadas, [
    'update contas {"valor":150,"data":"2026-12-05","data_vencimento":"2026-12-05"}',
    'insert pagamentos_contas {"conta_id":"c1","user_id":"u","empresa_id":null,"valor":100,"data_pagamento":"2026-11-05","forma_pagamento":"dinheiro","observacao":"Parte paga na entrega"}',
  ]);
});

// ── Edição de OS já entregue: caixa fechado x aberto ──────────────────────────
function caixaMock(status: string): CaixaMock {
  return {
    id: "cx", status, empresa_id: null, data_abertura: "2026-11-05T08:00:00Z", data_fechamento: status === "fechado" ? "2026-11-05T22:00:00Z" : null,
    total_dinheiro: 1000, total_pix: 500, total_cartao: 300, total_a_receber: 0, total_servicos: 400, total_vendas: 1800, saldo_final: 1100,
  };
}
async function ajuste(antes: OrdemParaCaixa, estadoDepois: EstadoPagamentoDuploOS, contaDepoisStatus: string, statusCaixa = "fechado") {
  estadoMock.caixas = [caixaMock(statusCaixa)];
  estadoMock.updates = [];
  // o que handleSubmitOrdemServico manda: ordemAntes = a OS lida; ordemDepois com as colunas e o espelho novos
  const dp = (antes.avarias?.dados_pagamento ?? {}) as Record<string, unknown>;
  const depois = {
    ...antes,
    forma_pagamento: "dinheiro",
    ...colunasSegundaFormaParaGravar(estadoDepois, antes),
    avarias: { dados_pagamento: dadosPagamentoComSegundaForma({ ...dp, forma: "dinheiro" }, estadoDepois) },
  } as OrdemParaCaixa;
  await ajustarCaixasFechadosOS({ ordemAntes: antes, ordemDepois: depois, statusContaAntes: "recebido", statusContaDepois: contaDepoisStatus, userIdCaixa: "u", empresaId: null });
  return estadoMock.updates;
}

Deno.test("edição de OS entregue: 1 forma → 2 formas (caixa fechado move Pix, mantém o total)", async () => {
  const antes = osGravada({ total: 150, forma: "dinheiro" });
  const ups = await ajuste(antes, ligado({ formaSegunda: "pix", valorSegunda: 50 }), "recebido");
  assertEquals(ups.length, 1);
  assertEquals(ups[0].valores.total_dinheiro, 950);
  assertEquals(ups[0].valores.total_pix, 550);
  assertEquals(ups[0].valores.total_servicos, 400);
  assertEquals(ups[0].valores.saldo_final, 1050);
});

Deno.test("edição de OS entregue: 2 formas → 1 forma (desfaz exatamente)", async () => {
  const antes = osGravada({ total: 150, forma: "dinheiro", estado: ligado({ formaSegunda: "pix", valorSegunda: 50 }) });
  const ups = await ajuste(antes, PAGAMENTO_DUPLO_DESLIGADO, "recebido");
  assertEquals(ups.length, 1);
  assertEquals(ups[0].valores.total_dinheiro, 1050);
  assertEquals(ups[0].valores.total_pix, 450);
  assertEquals(ups[0].valores.saldo_final, 1150);
});

Deno.test("edição de OS entregue: 1 forma → dinheiro + parte a prazo (conta pendente tira só a parte a prazo)", async () => {
  const antes = osGravada({ total: 150, forma: "dinheiro" });
  const ups = await ajuste(antes, ligado({ formaSegunda: "a_prazo", valorSegunda: 50 }), "pendente");
  assertEquals(ups.length, 1);
  assertEquals(ups[0].valores.total_dinheiro, 950);
  assertEquals(ups[0].valores.total_servicos, 350);
  assertEquals(ups[0].valores.saldo_final, 1050);
});

Deno.test("edição de OS entregue: caixa ABERTO se resolve no cálculo ao vivo (nenhum total congelado)", () => {
  // ajustarCaixasFechadosOS só lê caixas com status='fechado' (filtro na consulta);
  // o caixa aberto soma as OS na hora: depois da edição, cada forma com a sua parte.
  const depois = osGravada({ total: 150, forma: "dinheiro", estado: ligado({ formaSegunda: "pix", valorSegunda: 50 }) });
  assertEquals(porForma(depois, "recebido"), { dinheiro: 100, pix: 50, cartao: 0, a_receber: 0, total: 150 });
  const volta = osGravada({ total: 150, forma: "dinheiro" });
  assertEquals(porForma(volta, "recebido"), { dinheiro: 150, pix: 0, cartao: 0, a_receber: 0, total: 150 });
});

Deno.test("edição de OS entregue sem mudar nada: nenhum ajuste (1 forma e 2 formas)", async () => {
  assertEquals(await ajuste(osGravada({ total: 150, forma: "dinheiro" }), PAGAMENTO_DUPLO_DESLIGADO, "recebido"), []);
  const duas = ligado({ formaSegunda: "pix", valorSegunda: 50 });
  assertEquals(await ajuste(osGravada({ total: 150, forma: "dinheiro", estado: duas }), duas, "recebido"), []);
});

Deno.test("segundaFormaDoEstadoOS: só ligado com forma e valor > 0", () => {
  for (const d of DESLIGADOS) assertEquals(segundaFormaDoEstadoOS(d), null);
  assertEquals(segundaFormaDoEstadoOS(ligado({ formaSegunda: "pix", valorSegunda: 10 })), { forma: "pix", valor: 10 });
});

// ── Edge get-filiais-metricas: plano B quando as colunas ainda não existem ────
import { buscarOSComSegundaForma, COLUNAS_SEGUNDA_FORMA_OS } from "../../supabase/functions/get-filiais-metricas/segundaFormaOS.ts";

Deno.test("Edge get-filiais-metricas: lê as colunas; sem a migration refaz sem elas; outro erro sobe", async () => {
  const base = "id, total, dados_pagamento:avarias->dados_pagamento";
  const pedidos: string[] = [];
  // banco COM as colunas
  const com = await buscarOSComSegundaForma(base, async (sel) => { pedidos.push(sel); return [{ id: "1", segunda_forma_pagamento: "pix" }]; });
  assertEquals(pedidos, [base + COLUNAS_SEGUNDA_FORMA_OS]);
  assertEquals(com.length, 1);
  // banco SEM as colunas (mensagem do buscarTodas: "Erro ao ler …: column … does not exist")
  pedidos.length = 0;
  const sem = await buscarOSComSegundaForma(base, async (sel) => {
    pedidos.push(sel);
    if (sel.includes("segunda_forma_pagamento")) throw new Error("Erro ao ler ordens de serviço: column ordens_servico.segunda_forma_pagamento does not exist");
    return [{ id: "1" }];
  });
  assertEquals(pedidos, [base + COLUNAS_SEGUNDA_FORMA_OS, base]);
  assertEquals(sem, [{ id: "1" }]);
  // qualquer outro erro continua derrubando a leitura (como antes)
  let erro = "";
  try { await buscarOSComSegundaForma(base, async () => { throw new Error("Erro ao ler ordens de serviço: timeout"); }); } catch (e) { erro = String(e); }
  assert(erro.includes("timeout"));
});
