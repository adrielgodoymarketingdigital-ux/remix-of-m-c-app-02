import {
  COLUNAS_CONTA_OS,
  isContaOSQuitada,
  nomeEhDaOS,
  padraoNomeContaOS,
  type ClienteBancoLike,
  type ContaReceberOSLinha,
} from "./quitarContaReceberDaOS.core";

/**
 * Conta a receber da OS paga em DUAS formas com UMA parte a prazo (ex.: R$ 100
 * em dinheiro na entrega + R$ 50 a prazo). Núcleo sem alias/rede (testes Deno).
 *
 * Decisão da Fase 2 (opção A, no formato do modelo de cada conta):
 * a conta registra o que JÁ foi recebido (entrada + parte paga na entrega) e
 * só a parte a prazo fica "falta receber"; status continua 'pendente' até a
 * parte a prazo ser recebida em Contas (o Extrato e o caixa da Fase 1 tiram
 * só essa fatia enquanto a conta estiver pendente).
 * - modelo novo (usa_historico_pagamentos): valor = TOTAL da OS e a parte paga
 *   vira uma linha em pagamentos_contas (o trigger soma valor_pago e mantém o
 *   status). Idempotente: só registra a diferença até "entrada + parte paga";
 * - modelo antigo: valor = o que falta (a parte a prazo) e valor_pago = o que
 *   já foi recebido — a leitura de sempre desse modelo (calcTotalFalta);
 * - conta já quitada → nada (igual à quitação da entrega);
 * - nenhuma conta → insere no modelo antigo (como as inserções da entrega).
 */

export interface ParametrosParteAPrazoOS {
  userId: string;
  numeroOS: string;
  /** Total da OS. */
  total: number;
  /** Parte a prazo (fica pendente). */
  valorAPrazo: number;
  /** Entrada + parte paga na entrega. */
  recebidoAteAgora: number;
  /** Forma da parte paga agora (linha de pagamentos_contas do modelo novo). */
  formaRecebida: string | null;
  /** YYYY-MM-DD — "Data no caixa" da entrega. */
  dataRecebimento: string;
  /** YYYY-MM-DD do vencimento da parte a prazo (null = sem data). */
  dataVencimento: string | null;
  /** Campos da conta nova quando a OS não tem nenhuma (nome, categoria, user_id, empresa_id…). */
  novaConta: Record<string, unknown>;
}

export type PlanoParteAPrazoOS =
  | { acao: "nada"; motivo: "ja_quitada"; contaId: string }
  | { acao: "modelo_novo"; contaId: string; atualizar: Record<string, unknown>; registrar: number; userId: string; empresaId: string | null }
  | { acao: "modelo_antigo"; contaId: string; atualizar: Record<string, unknown> }
  | { acao: "inserir"; conta: Record<string, unknown> };

const numero = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const centavos = (v: number) => Math.round(v * 100) / 100;

const porCriacao = (a: ContaReceberOSLinha, b: ContaReceberOSLinha): number => {
  const ca = a.created_at ?? "";
  const cb = b.created_at ?? "";
  if (ca !== cb) return ca < cb ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

/** Mesma escolha de conta da quitação na entrega (planejarQuitacaoContaOS). */
export function planejarParteAPrazoContaOS(
  porNumero: readonly ContaReceberOSLinha[],
  porNome: readonly ContaReceberOSLinha[],
  p: ParametrosParteAPrazoOS,
): PlanoParteAPrazoOS {
  const candidatas =
    porNumero.length > 0 ? porNumero : porNome.filter((c) => !c.os_numero && nomeEhDaOS(c.nome, p.numeroOS));
  const ordenadas = [...candidatas].sort(porCriacao);
  const quitada = ordenadas.find(isContaOSQuitada);
  if (quitada) return { acao: "nada", motivo: "ja_quitada", contaId: quitada.id };

  const total = centavos(Math.max(0, numero(p.total)));
  const aPrazo = centavos(Math.max(0, numero(p.valorAPrazo)));
  const recebido = centavos(Math.max(0, numero(p.recebidoAteAgora)));
  const datas = p.dataVencimento ? { data: p.dataVencimento, data_vencimento: p.dataVencimento } : {};

  const pendente = ordenadas.find((c) => c.status === "pendente");
  if (!pendente) {
    return {
      acao: "inserir",
      conta: {
        ...p.novaConta,
        tipo: "receber",
        valor: aPrazo,
        valor_pago: recebido,
        status: "pendente",
        data: p.dataVencimento || p.dataRecebimento,
        data_vencimento: p.dataVencimento,
        os_numero: p.numeroOS,
      },
    };
  }

  if (pendente.usa_historico_pagamentos) {
    return {
      acao: "modelo_novo",
      contaId: pendente.id,
      atualizar: { valor: total, ...datas },
      registrar: centavos(Math.max(0, recebido - numero(pendente.valor_pago))),
      userId: pendente.user_id ?? p.userId,
      empresaId: pendente.empresa_id ?? null,
    };
  }
  return {
    acao: "modelo_antigo",
    contaId: pendente.id,
    atualizar: { valor: aPrazo, valor_pago: recebido, ...datas },
  };
}

export type ResultadoParteAPrazoOS =
  | { status: "ja_quitada"; contaId: string }
  | { status: "atualizada"; contaId: string; registrado: number }
  | { status: "inserida" }
  | { status: "erro"; etapa: string; mensagem: string };

const mensagemDe = (e: unknown): string =>
  e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e);

export async function registrarParteAPrazoContaOSCore(
  cliente: ClienteBancoLike,
  p: ParametrosParteAPrazoOS,
): Promise<ResultadoParteAPrazoOS> {
  const { data: porNumeroData, error: erroNumero } = await cliente
    .from("contas")
    .select(COLUNAS_CONTA_OS)
    .eq("user_id", p.userId)
    .eq("os_numero", p.numeroOS)
    .eq("tipo", "receber");
  if (erroNumero) return { status: "erro", etapa: "ler_contas", mensagem: mensagemDe(erroNumero) };
  const porNumero = (porNumeroData ?? []) as ContaReceberOSLinha[];

  let porNome: ContaReceberOSLinha[] = [];
  if (porNumero.length === 0) {
    const { data: porNomeData, error: erroNome } = await cliente
      .from("contas")
      .select(COLUNAS_CONTA_OS)
      .eq("user_id", p.userId)
      .eq("tipo", "receber")
      .is("os_numero", null)
      .ilike("nome", padraoNomeContaOS(p.numeroOS));
    if (erroNome) return { status: "erro", etapa: "ler_contas_por_nome", mensagem: mensagemDe(erroNome) };
    porNome = (porNomeData ?? []) as ContaReceberOSLinha[];
  }

  const plano = planejarParteAPrazoContaOS(porNumero, porNome, p);
  switch (plano.acao) {
    case "nada":
      return { status: "ja_quitada", contaId: plano.contaId };

    case "modelo_antigo": {
      const { error } = await cliente.from("contas").update(plano.atualizar).eq("id", plano.contaId);
      if (error) return { status: "erro", etapa: "atualizar", mensagem: mensagemDe(error) };
      return { status: "atualizada", contaId: plano.contaId, registrado: 0 };
    }

    case "modelo_novo": {
      // Primeiro o valor (total): o trigger do pagamento decide o status com ele.
      const { error } = await cliente.from("contas").update(plano.atualizar).eq("id", plano.contaId);
      if (error) return { status: "erro", etapa: "atualizar", mensagem: mensagemDe(error) };
      if (plano.registrar > 0.005) {
        const { error: erroPag } = await cliente.from("pagamentos_contas").insert({
          conta_id: plano.contaId,
          user_id: plano.userId,
          empresa_id: plano.empresaId,
          valor: plano.registrar,
          data_pagamento: p.dataRecebimento,
          forma_pagamento: p.formaRecebida || null,
          observacao: "Parte paga na entrega",
        });
        if (erroPag) return { status: "erro", etapa: "registrar_pagamento", mensagem: mensagemDe(erroPag) };
      }
      return { status: "atualizada", contaId: plano.contaId, registrado: plano.registrar > 0.005 ? plano.registrar : 0 };
    }

    case "inserir": {
      const { error } = await cliente.from("contas").insert(plano.conta);
      if (error) return { status: "erro", etapa: "inserir", mensagem: mensagemDe(error) };
      return { status: "inserida" };
    }
  }
}
