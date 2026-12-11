/**
 * PIX de renovação pela rota PÚBLICA /renovar (create-pix-order-renovacao,
 * verify_jwt=false) com o desconto do programa de indicação — fase 2.
 * Dependências injetadas, como em descontoPix.ts, de onde vêm a faixa, o
 * cálculo com fallback, a gravação com nova tentativa e o tratamento do PIX
 * sem registro.
 *
 * REGRA DE OURO: nenhuma falha da indicação impede a venda. Sem chave, RPC
 * com erro/timeout ou faixa estranha → faixa 0 e o valor de sempre. O log
 * nunca leva CPF, HMAC nem o detalhe do erro do banco.
 *
 * Diferenças para o PIX logado:
 * - A faixa é calculada ANTES do pedido, só com os CPFs já registrados.
 * - O CPF é registrado DEPOIS do pedido e do pagamento gravado, com origem
 *   'pix_renovacao' e o pagarme_order_id (só vira confiável na trava quando
 *   esse pedido for pago pela mesma conta: indicacao_mesmo_cpf no SQL).
 * - Rota pública: a resposta NÃO revela a faixa, a origem do desconto nem
 *   nada da indicação. Só valor_original_centavos e valor_final_centavos.
 * - Sem pro-rata e sem simular (a rota nunca teve). Hoje a rota não recebe
 *   cupom: o index.ts passa cupom = null.
 */
import { PLANO_NOMES, PRECOS_CENTAVOS, type PlanoTipoPago } from "./planos-config.ts";
import {
  calcularValorComFallback,
  colunasDesconto,
  type CupomBanco,
  type DepsPedidoPix,
  gravarPagamentoPix,
  MENSAGEM_PIX_SEM_REGISTRO,
  obterFaixaIndicacao,
  PIX_EXPIRATION_SECONDS,
  registrarCpfAposPedido,
  tratarPixSemRegistro,
} from "./descontoPix.ts";

export type DepsPedidoPixRenovacao = Omit<DepsPedidoPix, "buscarAssinaturaAtual" | "buscarCupom">;

export interface EntradaPedidoPixRenovacao {
  userId: string;
  userEmail: string;
  plano: PlanoTipoPago;
  /** Já validado pelo index.ts. */
  cpfDigits: string;
  cupom: CupomBanco | null;
  cliente: { nome: string; telefone: string };
}

export interface ResultadoPedidoPixRenovacao {
  /** Corpo da resposta 200 (pública: nada da indicação). */
  corpo: Record<string, unknown>;
  orderId: string;
  valorFinalCentavos: number;
}

/** Falhas do gateway e da gravação lançam Error com a mensagem para o usuário. */
export async function processarPedidoPixRenovacao(
  e: EntradaPedidoPixRenovacao,
  deps: DepsPedidoPixRenovacao,
): Promise<ResultadoPedidoPixRenovacao> {
  const log = deps.log;
  const agora = deps.agora ?? (() => Date.now());
  const plano = e.plano;
  const base = PRECOS_CENTAVOS[plano];
  const displayName = PLANO_NOMES[plano];

  // ── faixa (sem registrar CPF ainda) e valor final; nenhum dos dois lança ──
  const { faixa } = await obterFaixaIndicacao({ userId: e.userId, cpfDigits: e.cpfDigits, registrarCpf: false }, deps);
  const calculo = calcularValorComFallback({ base, plano, cupom: e.cupom, faixa }, log);
  const amount = calculo.valorFinal;
  log("Criando PIX renovação", {
    user_id: e.userId,
    plano,
    base: calculo.valorBase,
    amount,
    origem: calculo.descontoOrigem,
    faixa: calculo.descontoIndicacaoPercent,
  });

  // ── pedido na Pagar.me ──
  const orderPayload = {
    items: [{ amount, description: `Renovação ${displayName}`, quantity: 1 }],
    customer: {
      name: e.cliente.nome,
      email: e.userEmail,
      type: "individual",
      document: e.cpfDigits,
      phones: {
        mobile_phone: {
          country_code: "55",
          area_code: e.cliente.telefone.substring(0, 2),
          number: e.cliente.telefone.substring(2),
        },
      },
    },
    payments: [{ payment_method: "pix", pix: { expires_in: PIX_EXPIRATION_SECONDS } }],
    metadata: {
      user_id: e.userId,
      plano_tipo: plano,
      origem: "renovacao",
      desconto_origem: calculo.descontoOrigem,
      desconto_indicacao_percent: String(calculo.descontoIndicacaoPercent),
    },
    closed: true,
  };

  const resposta = await deps.criarPedidoPagarme(orderPayload);
  const pagarmeData = resposta.data;

  if (!resposta.ok) {
    log("Erro Pagar.me", { status: resposta.status, erro: pagarmeData?.message ?? null });
    throw new Error(pagarmeData?.message ?? "Erro ao criar cobrança PIX.");
  }

  const charge = pagarmeData.charges?.[0];
  const lastTransaction = charge?.last_transaction;
  const qrCode = lastTransaction?.qr_code ?? null;
  const qrCodeUrl = lastTransaction?.qr_code_url ?? null;

  if (!qrCode) {
    throw new Error("QR Code PIX não foi gerado. Tente novamente.");
  }

  // ── pagamentos_pix (antes o erro do insert era ignorado) ──
  const pixExpiration = new Date(agora() + PIX_EXPIRATION_SECONDS * 1000).toISOString();
  const gravado = await gravarPagamentoPix(
    deps.inserirPagamento,
    {
      user_id: e.userId,
      plano_tipo: plano,
      valor_centavos: amount,
      status: "pending",
      pagarme_order_id: pagarmeData.id,
      pagarme_charge_id: charge?.id ?? null,
      pagarme_transaction_id: lastTransaction?.id ?? null,
      pix_qr_code: qrCode,
      pix_qr_code_url: qrCodeUrl,
      pix_expiration: pixExpiration,
    },
    colunasDesconto(calculo),
    log,
  );

  if (!gravado.ok) {
    await tratarPixSemRegistro(deps, {
      orderId: pagarmeData.id,
      chargeId: charge?.id ?? null,
      userId: e.userId,
      plano,
      valorCentavos: amount,
      origem: "renovacao",
    });
    throw new Error(MENSAGEM_PIX_SEM_REGISTRO);
  }
  log("PIX salvo", { orderId: pagarmeData.id, semColunasNovas: gravado.semColunasNovas });

  // ── CPF só agora, com o pedido (nunca lança) ──
  await registrarCpfAposPedido({ userId: e.userId, cpfDigits: e.cpfDigits, orderId: pagarmeData.id }, deps);

  return {
    corpo: {
      order_id: pagarmeData.id,
      status: pagarmeData.status,
      qr_code: qrCode,
      qr_code_url: qrCodeUrl,
      pix_copy_paste: qrCode,
      expires_at: pixExpiration,
      valor_original_centavos: calculo.valorBase,
      valor_final_centavos: amount,
    },
    orderId: pagarmeData.id,
    valorFinalCentavos: amount,
  };
}
