/**
 * Valor inicial do caixa separado em Pix, notas e moedas (caixas.saldo_inicial_detalhe).
 *
 * A separação é só INFORMAÇÃO: caixas.saldo_inicial continua sendo o TOTAL e é
 * o único valor usado nas contas (fechamento, histórico, relatórios).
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
