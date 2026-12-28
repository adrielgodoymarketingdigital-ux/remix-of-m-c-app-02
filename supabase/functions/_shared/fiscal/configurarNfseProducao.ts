// Configuração da NFS-e da empresa REAL da loja (D3, Entrega B): produção, Emissor
// Nacional (annfs), com a série e o próximo número que o DONO informou.
//
//   - Só fiscal-producao-ativar chama, e só ANTES de a loja ficar ativa: depois disso
//     o próximo número é do emissor, e regravar repetiria número de nota real.
//   - Nunca a empresa titular (o id dela é recusado aqui também).
//   - O PUT da Spedy substitui o bloco serviceInvoice inteiro: lê o atual e devolve o
//     MESMO com os 4 campos ajustados. Depois RELÊ: só vale o que a Spedy mostrar.
//   - Chave: a TITULAR de produção (a da empresa recebe 403 em /companies/{id}/settings).
import { AMBIENTE_PRODUCAO, METODO_EMISSOR_NACIONAL } from "./nfse.ts";
import { configDaEmpresa, criarChamada, erroNfse } from "./spedyNfse.ts";

type Bloco = Record<string, unknown>;

export interface NumeracaoNfse {
  serie: string;
  proximoNumero: number;
}

/** Só números: série de 1 a 5 dígitos e próximo número a partir de 1. null = inválido. */
export function validarNumeracao(serie: unknown, proximo: unknown): NumeracaoNfse | null {
  const s = typeof serie === "string" ? serie.trim() : "";
  const n = typeof proximo === "string" ? proximo.trim() : "";
  if (!/^\d{1,5}$/.test(s) || Number(s) < 1 || !/^\d{1,9}$/.test(n) || Number(n) < 1) return null;
  return { serie: String(Number(s)), proximoNumero: Number(n) };
}

export interface OpcoesConfigurarProducao {
  fetch: typeof fetch;
  /** Secret SPEDY_PROD_API_KEY. */
  chaveTitular: string;
  /** Secret SPEDY_PROD_TITULAR_ID: esta empresa nunca é configurada por aqui. */
  titularId: string;
  tempoLimiteMs?: number;
}

/** Lança ErroNfse (ErroProvedor) se a Spedy recusar, não responder ou não confirmar o que foi gravado. */
export async function configurarNfseProducao(op: OpcoesConfigurarProducao, empresaId: string, n: NumeracaoNfse): Promise<void> {
  if (!empresaId || !op.titularId.trim() || empresaId === op.titularId.trim()) throw erroNfse("nao_configurado", false);
  const chamar = criarChamada({ fetch: op.fetch, tempoLimiteMs: op.tempoLimiteMs, ambiente: "producao" });
  const caminho = `/companies/${encodeURIComponent(empresaId)}/settings`;
  const ler = async () => (await chamar("GET", caminho, op.chaveTitular)).json;
  const certo = (corpo: unknown) => {
    const c = configDaEmpresa(corpo);
    return c.ambiente === AMBIENTE_PRODUCAO && c.metodoEmissao === METODO_EMISSOR_NACIONAL && c.serie === n.serie && c.proximoNumero === n.proximoNumero;
  };

  const lido = await ler();
  const raiz = lido && typeof lido === "object" && "result" in lido ? (lido as { result: unknown }).result : lido;
  if (!raiz || typeof raiz !== "object" || Array.isArray(raiz)) throw erroNfse("resposta_invalida", false);
  if (certo(lido)) return;
  const atual = ((raiz as Bloco).serviceInvoice as Bloco | null | undefined) ?? {};
  // Só o bloco da NFS-e: NF-e, NFC-e e geral não são enviados, então não mudam.
  await chamar("PUT", caminho, op.chaveTitular, JSON.stringify({
    serviceInvoice: { ...atual, environmentType: AMBIENTE_PRODUCAO, issueType: METODO_EMISSOR_NACIONAL, series: n.serie, nextNumber: n.proximoNumero },
  }));
  if (!certo(await ler())) throw erroNfse("resposta_invalida", false);
}
