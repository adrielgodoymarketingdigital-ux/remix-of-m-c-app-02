/**
 * Valor inicial do caixa separado em Pix, notas e moedas (caixas.saldo_inicial_detalhe).
 *
 * caixas.saldo_inicial continua sendo o TOTAL. A separação só entra numa conta:
 * o Pix da abertura não está na gaveta, então sai do dinheiro esperado
 * (saldoInicialNaGaveta). Caixa sem separação: tudo como sempre foi.
 * Sem imports "@/": o teste roda com `node --test`.
 */

// `type` e não `interface`: precisa ser aceito como Json na gravação.
export type DetalheSaldoInicial = { pix: number; notas: number; moedas: number };

/** Texto dos três campos, como o InputDecimal entrega ("39.5"; "" = vazio). */
export type CamposAbertura = { pix: string; notas: string; moedas: string };

export type ModoAbertura = "separado" | "total";

export const CAMPOS_ABERTURA_VAZIOS: CamposAbertura = { pix: "", notas: "", moedas: "" };

/** Vazio, inválido ou negativo = 0 centavos. */
function centavos(valor: unknown): number {
  const n = Number(valor);
  return Number.isFinite(n) && n > 0 ? Math.round((n + Number.EPSILON) * 100) : 0;
}

/** Total e detalhe a gravar. Nada informado = sem detalhe (igual a abrir só com o total 0). */
export function calcularAbertura(campos: CamposAbertura): { total: number; detalhe: DetalheSaldoInicial | null } {
  const pix = centavos(campos.pix);
  const notas = centavos(campos.notas);
  const moedas = centavos(campos.moedas);
  const total = pix + notas + moedas;
  return {
    total: total / 100,
    detalhe: total > 0 ? { pix: pix / 100, notas: notas / 100, moedas: moedas / 100 } : null,
  };
}

/** Lê o jsonb do banco. null = caixa sem separação (antigo, só total ou coluna ainda inexistente). */
export function lerDetalheSaldoInicial(valor: unknown): DetalheSaldoInicial | null {
  if (!valor || typeof valor !== "object") return null;
  const { pix, notas, moedas } = valor as Record<string, unknown>;
  if (![pix, notas, moedas].every((v) => typeof v === "number" && Number.isFinite(v))) return null;
  return { pix: pix as number, notas: notas as number, moedas: moedas as number };
}

/** Pix informado na abertura; 0 quando o caixa não tem separação. */
export function pixDaAbertura(caixa: { saldo_inicial_detalhe?: unknown }): number {
  return Math.max(0, lerDetalheSaldoInicial(caixa.saldo_inicial_detalhe)?.pix ?? 0);
}

/**
 * Parte do saldo inicial que está na gaveta: base do dinheiro esperado no
 * fechamento, na prévia e na estimativa da gaveta. Sem Pix separado, devolve o
 * próprio saldo_inicial, sem tocar nele.
 */
export function saldoInicialNaGaveta(caixa: { saldo_inicial: number; saldo_inicial_detalhe?: unknown }): number {
  const pix = pixDaAbertura(caixa);
  if (pix === 0) return caixa.saldo_inicial;
  return Math.max(0, Math.round(Number(caixa.saldo_inicial) * 100) - Math.round(pix * 100)) / 100;
}

/**
 * Estado do diálogo de abertura. Uma peça só, mudada apenas por
 * reduzirAbertura: trocar de modo nunca depende de efeito nem de render.
 */
export type EstadoAbertura = { modo: ModoAbertura; campos: CamposAbertura; total: number };

export type AcaoAbertura =
  | { tipo: "campo"; parte: keyof CamposAbertura; valor: string }
  | { tipo: "total"; valor: string }
  | { tipo: "modo"; modo: ModoAbertura }
  | { tipo: "limpar" };

export function estadoInicialAbertura(modo: ModoAbertura): EstadoAbertura {
  return { modo, campos: CAMPOS_ABERTURA_VAZIOS, total: 0 };
}

/** O que será gravado agora, no modo em que a pessoa está. */
export function valorDaAbertura(estado: EstadoAbertura): { total: number; detalhe: DetalheSaldoInicial | null } {
  return estado.modo === "separado" ? calcularAbertura(estado.campos) : { total: estado.total, detalhe: null };
}

/**
 * A troca de modo nunca muda o total:
 * - 3 campos -> só o total: o total é a soma atual dos campos;
 * - só o total -> 3 campos: se o total não mudou, os campos voltam como
 *   estavam; se mudou, o valor inteiro vai para Notas e a pessoa redistribui.
 */
export function reduzirAbertura(estado: EstadoAbertura, acao: AcaoAbertura): EstadoAbertura {
  switch (acao.tipo) {
    case "campo":
      return { ...estado, campos: { ...estado.campos, [acao.parte]: acao.valor } };
    case "total":
      return { ...estado, total: Number(acao.valor) || 0 };
    case "limpar":
      return estadoInicialAbertura(estado.modo);
    case "modo": {
      if (acao.modo === estado.modo) return estado;
      const soma = calcularAbertura(estado.campos).total;
      if (acao.modo === "total") return { ...estado, modo: "total", total: soma };
      const campos = estado.total === soma ? estado.campos : { ...CAMPOS_ABERTURA_VAZIOS, notas: estado.total > 0 ? String(estado.total) : "" };
      return { ...estado, modo: "separado", campos };
    }
  }
}

/** true só quando a coluna do detalhe ainda não existe no banco (migration não aplicada). */
export function ehErroColunaDetalheAusente(erro: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (erro?.code !== "PGRST204" && erro?.code !== "42703") return false;
  return (erro.message ?? "").includes("saldo_inicial_detalhe");
}

const CHAVE_MODO = "mecapp:caixa-abertura-modo";

/** Última escolha neste aparelho: quem usa só o total não precisa trocar todo dia. */
export function lerModoAbertura(): ModoAbertura {
  try {
    return localStorage.getItem(CHAVE_MODO) === "total" ? "total" : "separado";
  } catch {
    return "separado";
  }
}

export function guardarModoAbertura(modo: ModoAbertura): void {
  try {
    localStorage.setItem(CHAVE_MODO, modo);
  } catch {
    // Armazenamento bloqueado: a escolha vale só para esta abertura.
  }
}
