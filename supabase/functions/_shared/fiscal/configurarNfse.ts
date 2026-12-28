// Configuração automática da NFS-e no SANDBOX (D3, decisão 1). A empresa nasce na
// Spedy com NFS-e em "simulation": a nota de teste não vale como teste de verdade.
// Depois de o DONO conectar a loja, ajusta sozinho: ambiente "development"
// (homologação), Emissor Nacional (annfs), série "1" e próximo número 1.
//
//   - SÓ sandbox: a URL é fixa e o ambiente gravado é sempre "development".
//     "production" emitiria nota REAL até dentro do sandbox; nunca sai daqui.
//   - Nunca a empresa titular nem o admin (quem chama só chama para dono; o id da
//     titular é recusado aqui também).
//   - O PUT da Spedy substitui o bloco serviceInvoice inteiro (campo omitido volta ao
//     padrão): lê o bloco atual e devolve o MESMO, só com os 4 campos ajustados.
//     Série e número já preenchidos ficam como estão. Já certo: não grava nada.
//   - Chave: a TITULAR do sandbox (a da empresa recebe 403 em /companies/{id}/settings).
import { AMBIENTE_EMISSOR_ESPERADO, METODO_EMISSOR_NACIONAL } from "./nfse.ts";
import { criarChamada, erroNfse } from "./spedyNfse.ts";

type Bloco = Record<string, unknown>;

/** Pura. null = já está certo. */
export function blocoNfseSandbox(atual: Bloco | null): Bloco | null {
  const a = atual ?? {};
  const serie = typeof a.series === "string" && a.series.trim() ? a.series : "1";
  const proximo = typeof a.nextNumber === "number" && a.nextNumber > 0 ? a.nextNumber : 1;
  const ambiente = AMBIENTE_EMISSOR_ESPERADO.homologacao;
  if (a.environmentType === ambiente && a.issueType === METODO_EMISSOR_NACIONAL && a.series === serie && a.nextNumber === proximo) return null;
  return { ...a, environmentType: ambiente, issueType: METODO_EMISSOR_NACIONAL, series: serie, nextNumber: proximo };
}

export interface OpcoesConfigurar {
  fetch: typeof fetch;
  /** Secret SPEDY_SANDBOX_API_KEY. */
  chaveTitular: string;
  /** Secret SPEDY_SANDBOX_TITULAR_ID: esta empresa nunca é configurada por aqui. */
  titularId: string;
  tempoLimiteMs?: number;
}

/** Lança ErroNfse (ErroProvedor) se a Spedy recusar ou não responder. */
export async function configurarNfseSandbox(op: OpcoesConfigurar, empresaId: string): Promise<"configurada" | "ja_configurada"> {
  if (!empresaId || !op.titularId.trim() || empresaId === op.titularId.trim()) throw erroNfse("nao_configurado", false);
  const chamar = criarChamada({ fetch: op.fetch, tempoLimiteMs: op.tempoLimiteMs, ambiente: "homologacao" });
  const caminho = `/companies/${encodeURIComponent(empresaId)}/settings`;
  const lido = (await chamar("GET", caminho, op.chaveTitular)).json;
  const raiz = lido && typeof lido === "object" && "result" in lido ? (lido as { result: unknown }).result : lido;
  if (!raiz || typeof raiz !== "object" || Array.isArray(raiz)) throw erroNfse("resposta_invalida", false);
  const bloco = blocoNfseSandbox(((raiz as Bloco).serviceInvoice as Bloco | null | undefined) ?? null);
  if (!bloco) return "ja_configurada";
  // Só o bloco da NFS-e: NF-e, NFC-e e geral não são enviados, então não mudam.
  await chamar("PUT", caminho, op.chaveTitular, JSON.stringify({ serviceInvoice: bloco }));
  return "configurada";
}
