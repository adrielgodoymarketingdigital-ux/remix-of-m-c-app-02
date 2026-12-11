/**
 * Pedido PIX logado (create-pix-order) com o desconto do programa de
 * indicação — fase 2. Toda a lógica fica aqui, com as dependências injetadas
 * (banco, RPC, Pagar.me, chave), para testar sem rede. O index.ts só cuida
 * de autenticação, Turnstile, anti-rajada e de montar as dependências.
 *
 * REGRA DE OURO: nenhuma falha do programa de indicação impede a venda.
 * Sem chave (ou chave curta), CPF que não gera HMAC, RPC com erro/timeout
 * ou resposta estranha → faixa 0 e o PIX sai com o cálculo de sempre (só
 * cupom). Se até a função pura falhar (cupom esquisito no banco), vale o
 * cálculo antigo, linha por linha. O log nunca leva CPF, HMAC nem detalhes
 * do erro do banco (o "details" do PostgREST pode trazer a linha gravada).
 *
 * Ordem (pedido real): pro-rata (preço de tabela, como antes) → cupom →
 * registrar o HMAC do CPF (indicacao_registrar_cpf, origem 'pix') → faixa
 * (indicacao_desconto_percentual) → valorPix → Pagar.me → pagamentos_pix.
 * Simular: mesmo cálculo, sem registrar CPF, sem Pagar.me, sem gravar nada.
 *
 * A renovação pública (descontoPixRenovacao.ts) reaproveita a faixa, o
 * cálculo, a gravação e o tratamento do PIX sem registro daqui, mas registra
 * o CPF só DEPOIS do pedido (registrarCpfAposPedido, origem 'pix_renovacao').
 */
import { PLANO_NOMES, PRECOS_CENTAVOS, type PlanoTipoPago } from "./planos-config.ts";
import { calcularCpfHmac, TAMANHO_MINIMO_CHAVE } from "./cpfHmac.ts";
import {
  calcularValorPix,
  type CupomDesconto,
  type OrigemDesconto,
  VALOR_MINIMO_CENTAVOS,
} from "./valorPix.ts";

export const PIX_EXPIRATION_SECONDS = 3600; // 1 hora
export const TIMEOUT_RPC_INDICACAO_MS = 3000;

export const MENSAGEM_PIX_SEM_REGISTRO =
  "Não foi possível registrar o seu PIX. Tente novamente em instantes.";

export type Log = (passo: string, detalhes?: unknown) => void;
export type ErroBanco = { code?: string | null; message?: string | null } | null;
export type RespostaRpc = { data: unknown; error: ErroBanco };

/** Cupom como vem da tabela cupons (tipo 'percent' ou 'flat'; valor em % ou centavos). */
export type CupomBanco = { tipo: string | null; valor: number | null };

export interface AssinaturaAtual {
  plano_tipo: string | null;
  data_inicio: string | null;
  data_fim: string | null;
}

// ─── Mensagens do gateway (movidas do index.ts, sem mudança) ─────────
export const extractGatewayErrorMessage = (payload: unknown) => {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const gatewayResponse = (payload as Record<string, unknown>).gateway_response;
  if (!gatewayResponse || typeof gatewayResponse !== "object") {
    return null;
  }

  const errors = (gatewayResponse as Record<string, unknown>).errors;
  if (!Array.isArray(errors) || errors.length === 0) {
    return null;
  }

  const firstError = errors[0];
  if (
    firstError &&
    typeof firstError === "object" &&
    typeof (firstError as { message?: unknown }).message === "string"
  ) {
    return (firstError as { message: string }).message;
  }

  return null;
};

export const buildPixFailureMessage = (gatewayMessage?: string | null) => {
  if (gatewayMessage?.includes("action_forbidden")) {
    return "O gateway recusou a geração do PIX. Confira se o PIX está habilitado na sua conta e use um CPF válido do pagador.";
  }

  if (gatewayMessage) {
    return `Não foi possível gerar o PIX: ${gatewayMessage}`;
  }

  return "QR Code PIX não foi gerado. Tente novamente.";
};

// ─── Pro-rata (mesma regra de antes: crédito pelo preço de TABELA) ─────
export interface ResultadoProRata {
  amount: number;
  isUpgrade: boolean;
  creditAmount: number;
  currentPlanLabel: string;
}

export function calcularProRata(
  plano: PlanoTipoPago,
  currentSub: AssinaturaAtual | null,
  agoraMs: number,
  log: Log = () => {},
): ResultadoProRata {
  const fullAmount = PRECOS_CENTAVOS[plano];
  let amount = fullAmount;
  let isUpgrade = false;
  let creditAmount = 0;
  let currentPlanLabel = "";

  if (currentSub && currentSub.plano_tipo && currentSub.data_fim) {
    const currentPlano = currentSub.plano_tipo as string;
    const currentPrice = PRECOS_CENTAVOS[currentPlano as PlanoTipoPago] ?? 0;

    // Só calcular pro-rata se o plano atual é pago e o novo é mais caro
    if (currentPrice > 0 && fullAmount > currentPrice) {
      const dataFim = new Date(currentSub.data_fim).getTime();
      const dataInicio = new Date(currentSub.data_inicio ?? currentSub.data_fim).getTime();
      const now = agoraMs;

      const totalDays = Math.max((dataFim - dataInicio) / (1000 * 60 * 60 * 24), 1);
      const remainingDays = Math.max((dataFim - now) / (1000 * 60 * 60 * 24), 0);

      if (remainingDays > 0) {
        creditAmount = Math.round((remainingDays / totalDays) * currentPrice);
        const diff = fullAmount - creditAmount;
        // Mínimo de R$1,00 (100 centavos) para a Pagar.me processar
        amount = Math.max(diff, VALOR_MINIMO_CENTAVOS);
        isUpgrade = true;
        currentPlanLabel = PLANO_NOMES[currentPlano as PlanoTipoPago] ?? currentPlano;

        log("🔄 Upgrade detectado (pro-rata)", {
          currentPlano,
          currentPrice,
          totalDays: Math.round(totalDays),
          remainingDays: Math.round(remainingDays * 10) / 10,
          creditAmount,
          originalAmount: fullAmount,
          adjustedAmount: amount,
        });
      }
    }
  }

  return { amount, isUpgrade, creditAmount, currentPlanLabel };
}

// ─── Faixa de indicação (nunca lança) ───────────────────────────────────
export interface DepsIndicacao {
  rpc: (nome: string, args: Record<string, unknown>) => Promise<RespostaRpc>;
  lerChave: () => string | null;
  log: Log;
  timeoutRpcMs?: number;
}

export interface FaixaIndicacao {
  faixa: number;
  /** null = calculou; senão, por que ficou sem desconto de indicação. */
  motivo: string | null;
}

function comTimeout<T>(promessa: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<never>((_, rejeitar) => {
    timer = setTimeout(() => rejeitar(new Error("timeout")), ms);
  });
  return Promise.race([promessa, limite]).finally(() => clearTimeout(timer));
}

/** Só código e mensagem, curtos: nunca o "details" (pode ter a linha com o HMAC). */
function resumoErro(e: unknown): Record<string, string> {
  if (e instanceof Error) return { erro: e.name === "Error" ? e.message.slice(0, 120) : e.name };
  const b = (e ?? {}) as { code?: unknown; message?: unknown };
  return {
    ...(typeof b.code === "string" ? { codigo: b.code } : {}),
    ...(typeof b.message === "string" ? { erro: b.message.slice(0, 120) } : {}),
  };
}

type OrigemCpf = "pix" | "pix_renovacao";

/** HMAC do CPF + indicacao_registrar_cpf. null = gravou; senão, o motivo da falha. */
async function chamarRegistrarCpf(
  p: { userId: string; cpfDigits: string | null; chave: string; origem: OrigemCpf; orderId: string | null },
  deps: DepsIndicacao,
  ms: number,
): Promise<{ motivo: string; erro?: unknown } | null> {
  let hmac: string;
  try {
    hmac = await calcularCpfHmac(p.cpfDigits ?? "", p.chave);
  } catch (e) {
    return { motivo: "hmac_falhou", erro: e };
  }
  const reg = await comTimeout(
    deps.rpc("indicacao_registrar_cpf", {
      p_user_id: p.userId,
      p_cpf_hmac: hmac,
      p_origem: p.origem,
      p_pagarme_order_id: p.orderId,
    }),
    ms,
  );
  if (reg.error) return { motivo: "registrar_cpf_falhou", erro: reg.error };
  return null;
}

/**
 * Faixa de indicação. registrarCpf = true (PIX logado real): grava o HMAC
 * do CPF com origem 'pix' ANTES de pedir a faixa. false (simular, renovação):
 * não grava nada; a faixa usa só os CPFs já registrados.
 */
export async function obterFaixaIndicacao(
  params: { userId: string; cpfDigits: string | null; registrarCpf: boolean },
  deps: DepsIndicacao,
): Promise<FaixaIndicacao> {
  const ms = deps.timeoutRpcMs ?? TIMEOUT_RPC_INDICACAO_MS;
  const semDesconto = (motivo: string, e?: unknown): FaixaIndicacao => {
    deps.log("Indicação: PIX segue sem desconto de indicação", { motivo, ...(e ? resumoErro(e) : {}) });
    return { faixa: 0, motivo };
  };

  try {
    const chave = deps.lerChave();
    if (!chave || chave.length < TAMANHO_MINIMO_CHAVE) return semDesconto("sem_chave");

    // Pedido real logado: grava o HMAC deste CPF ANTES da faixa (entra na trava já agora).
    if (params.registrarCpf) {
      const falha = await chamarRegistrarCpf(
        { userId: params.userId, cpfDigits: params.cpfDigits, chave, origem: "pix", orderId: null },
        deps,
        ms,
      );
      if (falha) return semDesconto(falha.motivo, falha.erro);
    }

    const res = await comTimeout(deps.rpc("indicacao_desconto_percentual", { p_user_id: params.userId }), ms);
    if (res.error) return semDesconto("faixa_falhou", res.error);
    if (typeof res.data !== "number" || !Number.isFinite(res.data)) return semDesconto("faixa_invalida");
    return { faixa: res.data, motivo: null };
  } catch (e) {
    return semDesconto("indicacao_erro", e);
  }
}

/**
 * Renovação pública: grava o HMAC do CPF com origem 'pix_renovacao' e o
 * pedido, DEPOIS que o pedido existe e o pagamento foi gravado. Só vira CPF
 * confiável na trava quando esse pedido for pago pela mesma conta (SQL).
 * Nunca lança; true = gravou. O log leva só o motivo.
 */
export async function registrarCpfAposPedido(
  params: { userId: string; cpfDigits: string; orderId: string },
  deps: DepsIndicacao,
): Promise<boolean> {
  const ms = deps.timeoutRpcMs ?? TIMEOUT_RPC_INDICACAO_MS;
  const naoGravou = (motivo: string, e?: unknown) => {
    deps.log("Indicação: CPF da renovação não registrado (a venda segue)", { motivo, ...(e ? resumoErro(e) : {}) });
    return false;
  };
  try {
    const chave = deps.lerChave();
    if (!chave || chave.length < TAMANHO_MINIMO_CHAVE) return naoGravou("sem_chave");
    const falha = await chamarRegistrarCpf(
      { userId: params.userId, cpfDigits: params.cpfDigits, chave, origem: "pix_renovacao", orderId: params.orderId },
      deps,
      ms,
    );
    if (falha) return naoGravou(falha.motivo, falha.erro);
    return true;
  } catch (e) {
    return naoGravou("indicacao_erro", e);
  }
}

// ─── Valor final (nunca lança) ──────────────────────────────────────────
export interface CalculoValorPix {
  valorFinal: number;
  valorBase: number;
  descontoOrigem: OrigemDesconto;
  descontoCentavos: number;
  descontoIndicacaoPercent: number;
  descontoIndicacaoCentavos: number;
  /** false = caiu no cálculo antigo (as colunas novas ficam NULL). */
  calculoFase2: boolean;
}

/** tipo 'percent' → percentual; qualquer outro tipo → valor fixo em centavos. */
export function mapearCupom(cupom: CupomBanco | null): CupomDesconto | null {
  if (!cupom) return null;
  return { tipo: cupom.tipo === "percent" ? "percent" : "flat", valor: cupom.valor as number };
}

/**
 * O cálculo do create-pix-order antes da fase 2 (só cupom). Diferença única:
 * desconto não finito ou negativo é ignorado (antes, cupom negativo cobrava
 * ACIMA do preço e NaN ia para a Pagar.me).
 */
export function calculoAntigo(base: number, cupom: CupomBanco | null): number {
  if (!cupom) return base;
  const valor = Number(cupom.valor ?? 0);
  const desconto = cupom.tipo === "percent" ? Math.round(base * (valor / 100)) : valor;
  if (!Number.isFinite(desconto) || desconto < 0) return base;
  return Math.max(base - desconto, VALOR_MINIMO_CENTAVOS);
}

export function calcularValorComFallback(
  entrada: { base: number; plano: PlanoTipoPago; cupom: CupomBanco | null; faixa: number },
  log: Log,
): CalculoValorPix {
  try {
    const r = calcularValorPix({
      valorBaseCentavos: entrada.base,
      plano: entrada.plano,
      cupom: mapearCupom(entrada.cupom),
      faixaIndicacao: entrada.faixa,
    });
    return { ...r, calculoFase2: true };
  } catch (e) {
    log("Cálculo de desconto falhou — usando o cálculo antigo", resumoErro(e));
    const valorFinal = calculoAntigo(entrada.base, entrada.cupom);
    const desconto = Math.max(entrada.base - valorFinal, 0);
    return {
      valorFinal,
      valorBase: entrada.base,
      descontoOrigem: desconto > 0 ? "cupom" : "nenhum",
      descontoCentavos: desconto,
      descontoIndicacaoPercent: 0,
      descontoIndicacaoCentavos: 0,
      calculoFase2: false,
    };
  }
}

/** Colunas novas de pagamentos_pix ({} quando caiu no cálculo antigo). */
export function colunasDesconto(c: CalculoValorPix): Record<string, unknown> {
  if (!c.calculoFase2) return {};
  return {
    valor_original_centavos: c.valorBase,
    desconto_origem: c.descontoOrigem,
    desconto_indicacao_percent: c.descontoIndicacaoPercent,
    desconto_indicacao_centavos: c.descontoIndicacaoCentavos,
  };
}

export function blocoDesconto(c: CalculoValorPix) {
  return {
    origem: c.descontoOrigem,
    percentual: c.descontoIndicacaoPercent,
    centavos: c.descontoCentavos,
    valor_base_centavos: c.valorBase,
  };
}

// ─── Gravação em pagamentos_pix (1 nova tentativa sem as colunas novas) ──
const COLUNAS_NOVAS = [
  "valor_original_centavos",
  "desconto_origem",
  "desconto_indicacao_percent",
  "desconto_indicacao_centavos",
];

/** Erro que as colunas novas podem causar: coluna inexistente (banco sem a migração) ou CHECK. */
export function erroDasColunasNovas(erro: ErroBanco): boolean {
  if (!erro) return false;
  if (erro.code === "42703" || erro.code === "PGRST204" || erro.code === "23514") return true;
  const msg = erro.message ?? "";
  return COLUNAS_NOVAS.some((c) => msg.includes(c));
}

export async function gravarPagamentoPix(
  inserir: (linha: Record<string, unknown>) => Promise<{ error: ErroBanco }>,
  linhaBase: Record<string, unknown>,
  colunasNovas: Record<string, unknown>,
  log: Log,
): Promise<{ ok: boolean; semColunasNovas: boolean }> {
  const temNovas = Object.keys(colunasNovas).length > 0;
  const primeira = await inserir({ ...linhaBase, ...colunasNovas });
  if (!primeira.error) return { ok: true, semColunasNovas: !temNovas };

  log("Erro ao salvar pagamento", resumoErro(primeira.error));
  if (!temNovas || !erroDasColunasNovas(primeira.error)) return { ok: false, semColunasNovas: !temNovas };

  const segunda = await inserir(linhaBase);
  if (!segunda.error) {
    log("Pagamento salvo sem as colunas de desconto (nova tentativa)");
    return { ok: true, semColunasNovas: true };
  }
  log("Erro ao salvar pagamento (nova tentativa)", resumoErro(segunda.error));
  return { ok: false, semColunasNovas: true };
}

/**
 * PIX criado na Pagar.me sem linha em pagamentos_pix: o pagamento não
 * ativaria a assinatura. Cancela a cobrança e avisa o admin; quem chama
 * lança MENSAGEM_PIX_SEM_REGISTRO (o QR não vai ao cliente).
 */
export async function tratarPixSemRegistro(
  deps: Pick<DepsPedidoPix, "cancelarCobrancaPagarme" | "avisarAdmin">,
  p: { orderId: string; chargeId: string | null; userId: string; plano: PlanoTipoPago; valorCentavos: number; origem?: string },
): Promise<void> {
  const cancelada = p.chargeId ? await deps.cancelarCobrancaPagarme(p.chargeId) : false;
  await deps.avisarAdmin({
    tipo: "pagamento_falhou",
    titulo: "PIX gerado sem registro no banco",
    mensagem: cancelada
      ? `Pedido ${p.orderId}: a gravação em pagamentos_pix falhou e a cobrança foi cancelada na Pagar.me. O cliente viu um erro e pode tentar de novo.`
      : `Pedido ${p.orderId}: a gravação em pagamentos_pix falhou e a cobrança NÃO foi cancelada. Cancele na Pagar.me ou, se for pago, libere manualmente.`,
    dados: {
      user_id: p.userId,
      plano_tipo: p.plano,
      pagarme_order_id: p.orderId,
      pagarme_charge_id: p.chargeId,
      valor_centavos: p.valorCentavos,
      cobranca_cancelada: cancelada,
      ...(p.origem ? { origem: p.origem } : {}),
    },
  });
}

// ─── Pedido completo ────────────────────────────────────────────────────
export interface RespostaPagarme {
  ok: boolean;
  status: number;
  // deno-lint-ignore no-explicit-any
  data: any;
}

export interface DepsPedidoPix extends DepsIndicacao {
  buscarAssinaturaAtual: (userId: string) => Promise<AssinaturaAtual | null>;
  buscarCupom: (couponId: string) => Promise<CupomBanco | null>;
  criarPedidoPagarme: (payload: Record<string, unknown>) => Promise<RespostaPagarme>;
  /** Cancela a cobrança na Pagar.me. Nunca lança; true = cancelada. */
  cancelarCobrancaPagarme: (chargeId: string) => Promise<boolean>;
  inserirPagamento: (linha: Record<string, unknown>) => Promise<{ error: ErroBanco }>;
  avisarAdmin: (aviso: Record<string, unknown>) => Promise<unknown>;
  agora?: () => number;
}

export interface EntradaPedidoPix {
  userId: string;
  userEmail: string;
  plano: PlanoTipoPago;
  /** Obrigatório no pedido real (já validado); ignorado ao simular. */
  cpfDigits: string | null;
  couponId: string | null;
  simular: boolean;
  /** Só no pedido real. */
  cliente?: { nome: string; telefone: string };
}

/**
 * Devolve o corpo da resposta (200). Falhas do gateway e da gravação lançam
 * Error com a mensagem para o usuário (o index.ts escolhe o status).
 */
export async function processarPedidoPix(
  e: EntradaPedidoPix,
  deps: DepsPedidoPix,
): Promise<Record<string, unknown>> {
  const log = deps.log;
  const agora = deps.agora ?? (() => Date.now());
  const plano = e.plano;
  const fullAmount = PRECOS_CENTAVOS[plano];
  const displayName = PLANO_NOMES[plano];

  // ── pro-rata ──
  const currentSub = await deps.buscarAssinaturaAtual(e.userId);
  const proRata = calcularProRata(plano, currentSub, agora(), log);

  // ── cupom (já validado e com o uso contado pela validar-cupom) ──
  const cupom = e.couponId ? await deps.buscarCupom(e.couponId) : null;

  // ── indicação (nunca lança) e valor final (nunca lança) ──
  const { faixa } = await obterFaixaIndicacao(
    { userId: e.userId, cpfDigits: e.cpfDigits, registrarCpf: !e.simular },
    deps,
  );
  const calculo = calcularValorComFallback({ base: proRata.amount, plano, cupom, faixa }, log);
  const amount = calculo.valorFinal;
  log("Valor do PIX calculado", {
    simular: e.simular,
    base: calculo.valorBase,
    final: amount,
    origem: calculo.descontoOrigem,
    faixa: calculo.descontoIndicacaoPercent,
    desconto: calculo.descontoCentavos,
    ...(e.couponId ? { coupon_id: e.couponId } : {}),
  });

  const upgrade = proRata.isUpgrade
    ? {
      is_upgrade: true,
      original_amount_cents: fullAmount,
      credit_amount_cents: proRata.creditAmount,
      upgrade_from: proRata.currentPlanLabel,
    }
    : {};

  if (e.simular) {
    return {
      simulacao: true,
      plan: { code: plano, name: displayName, amount_cents: amount },
      desconto: blocoDesconto(calculo),
      ...upgrade,
    };
  }

  // ── pedido na Pagar.me ──
  const cliente = e.cliente ?? { nome: e.userEmail.split("@")[0], telefone: "11999999999" };
  const orderPayload = {
    items: [
      {
        amount,
        description: proRata.isUpgrade
          ? `Upgrade ${proRata.currentPlanLabel} → ${displayName} (pro-rata)`
          : `Assinatura ${displayName}`,
        quantity: 1,
      },
    ],
    customer: {
      name: cliente.nome,
      email: e.userEmail,
      type: "individual",
      document: e.cpfDigits,
      phones: {
        mobile_phone: {
          country_code: "55",
          area_code: cliente.telefone.substring(0, 2),
          number: cliente.telefone.substring(2),
        },
      },
    },
    payments: [
      {
        payment_method: "pix",
        pix: {
          expires_in: PIX_EXPIRATION_SECONDS,
        },
      },
    ],
    metadata: {
      user_id: e.userId,
      plano_tipo: plano,
      ...(e.couponId ? { coupon_id: e.couponId } : {}),
      desconto_origem: calculo.descontoOrigem,
      desconto_indicacao_percent: String(calculo.descontoIndicacaoPercent),
    },
    closed: true,
  };

  log("Enviando pedido à Pagar.me");
  const resposta = await deps.criarPedidoPagarme(orderPayload);
  const pagarmeData = resposta.data;
  const initialGatewayMessage = extractGatewayErrorMessage(
    pagarmeData?.charges?.[0]?.last_transaction,
  );

  if (!resposta.ok) {
    log("Erro Pagar.me", { status: resposta.status, erro: initialGatewayMessage || pagarmeData?.message || null });
    throw new Error(
      buildPixFailureMessage(
        initialGatewayMessage ||
          pagarmeData?.message ||
          JSON.stringify(pagarmeData),
      ),
    );
  }

  log("Pedido Pagar.me criado", {
    orderId: pagarmeData.id,
    status: pagarmeData.status,
  });

  // ── dados do QR Code ──
  const charge = pagarmeData.charges?.[0];
  const lastTransaction = charge?.last_transaction;
  const gatewayMessage = extractGatewayErrorMessage(lastTransaction);

  if (
    pagarmeData.status === "failed" ||
    charge?.status === "failed" ||
    lastTransaction?.status === "failed"
  ) {
    log("Transação PIX falhou no gateway", {
      orderId: pagarmeData.id,
      orderStatus: pagarmeData.status,
      chargeStatus: charge?.status,
      transactionStatus: lastTransaction?.status,
      gatewayMessage,
    });
    throw new Error(buildPixFailureMessage(gatewayMessage));
  }

  const qrCode = lastTransaction?.qr_code ?? null;
  const qrCodeUrl = lastTransaction?.qr_code_url ?? null;
  const pixCopyPaste = lastTransaction?.qr_code ?? qrCode;

  if (!qrCode) {
    log("QR Code não retornado pela Pagar.me", { orderId: pagarmeData.id, chargeId: charge?.id, chargeStatus: charge?.status, gatewayMessage });
    throw new Error(buildPixFailureMessage(gatewayMessage));
  }

  // ── pagamentos_pix ──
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
    // Sem linha no banco, o pagamento não ativaria a assinatura: cancela a
    // cobrança, avisa o admin e NÃO mostra o QR ao cliente.
    await tratarPixSemRegistro(deps, {
      orderId: pagarmeData.id,
      chargeId: charge?.id ?? null,
      userId: e.userId,
      plano,
      valorCentavos: amount,
    });
    throw new Error(MENSAGEM_PIX_SEM_REGISTRO);
  }
  log("Pagamento PIX salvo no banco", { semColunasNovas: gravado.semColunasNovas });

  return {
    order_id: pagarmeData.id,
    status: pagarmeData.status,
    qr_code: qrCode,
    qr_code_url: qrCodeUrl,
    pix_copy_paste: pixCopyPaste,
    expires_at: pixExpiration,
    plan: {
      code: plano,
      name: displayName,
      amount_cents: amount,
    },
    ...upgrade,
    desconto: blocoDesconto(calculo),
  };
}
