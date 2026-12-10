// Programa de indicação: link, faixas e leitura da resposta da RPC
// indicacao_meu_resumo. Sem React nem Supabase (testado com node --test).
// Fase 1: a faixa só é CALCULADA e MOSTRADA; nenhum desconto é aplicado.

/** Domínio canônico (appmec.in redireciona para www). */
export const URL_BASE_INDICACAO = "https://www.appmec.in/";

export function linkIndicacao(codigo: string): string {
  return `${URL_BASE_INDICACAO}?ref=${encodeURIComponent(codigo)}`;
}

/** Faixas: 1 ativo = 10%, 2 = 15%, 3 ou mais = 20% (teto). */
export const FAIXAS_INDICACAO = [
  { ativos: 1, percentual: 10 },
  { ativos: 2, percentual: 15 },
  { ativos: 3, percentual: 20 },
] as const;

export const PERCENTUAL_MAXIMO = 20;

/** Mesma regra da RPC (usada para textos e testes; a fonte é o servidor). */
export function faixaPorAtivos(ativos: number): number {
  if (ativos >= 3) return 20;
  if (ativos === 2) return 15;
  if (ativos === 1) return 10;
  return 0;
}

/** Quantos indicados ativos faltam para a próxima faixa (0 = já no teto). */
export function faltamParaProximaFaixa(ativos: number): number {
  const proxima = FAIXAS_INDICACAO.find((f) => f.ativos > ativos);
  return proxima ? proxima.ativos - ativos : 0;
}

export interface IndicadoResumo {
  ordem: number;
  ativo: boolean;
}

export interface ResumoIndicacao {
  /** null para funcionário (só o dono tem código). */
  codigo: string | null;
  total: number;
  ativos: number;
  faixaPercentual: number;
  indicados: IndicadoResumo[];
}

function numero(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** Converte a linha da RPC; aceita só os campos esperados (nada do indicado passa). */
export function interpretarResumo(linha: unknown): ResumoIndicacao {
  const l = (linha && typeof linha === "object" ? linha : {}) as Record<string, unknown>;
  const lista = Array.isArray(l.indicados) ? l.indicados : [];
  return {
    codigo: typeof l.codigo === "string" ? l.codigo : null,
    total: numero(l.total),
    ativos: numero(l.ativos),
    faixaPercentual: numero(l.faixa_percentual),
    indicados: lista
      .filter((i): i is Record<string, unknown> => !!i && typeof i === "object")
      .map((i) => ({ ordem: numero(i.ordem), ativo: i.ativo === true }))
      .sort((a, b) => a.ordem - b.ordem),
  };
}

/** Mensagem pronta para o WhatsApp. */
export function mensagemConvite(codigo: string): string {
  return `Uso o MecApp para organizar minha assistência técnica (OS, estoque, vendas e financeiro). Cadastre-se pelo meu link: ${linkIndicacao(codigo)}`;
}

export function linkWhatsAppConvite(codigo: string): string {
  return `https://wa.me/?text=${encodeURIComponent(mensagemConvite(codigo))}`;
}
