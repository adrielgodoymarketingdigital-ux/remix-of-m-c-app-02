/**
 * Nota de produtos no PDV e em Vendas (Fiscal 9): regras puras da tela. Quem decide é o
 * servidor (fiscal-produtos-emitir). Sem imports "@/": testado com node --test.
 */
import type { AmbienteNfse } from "./nfse.ts";

/** fiscal_config.pdv_ao_fechar */
export type PdvAoFechar = "perguntar" | "emitir" | "so_fechar";
export const OPCOES_PDV_AO_FECHAR: readonly PdvAoFechar[] = ["perguntar", "emitir", "so_fechar"];

/** Os três cartões de "O que fazer após fechar o pedido?". */
export type AcaoFechar = "nota" | "comprovante" | "so_fechar";

/** Coluna ausente (SQL ainda não aplicado) ou valor estranho = perguntar. */
export const lerPdvAoFechar = (v: unknown): PdvAoFechar =>
  OPCOES_PDV_AO_FECHAR.includes(v as PdvAoFechar) ? (v as PdvAoFechar) : "perguntar";

/** Cartão já marcado ao abrir. null = a pessoa escolhe ("emitir" com pendência também: nunca troca a escolha em silêncio). */
export function acaoInicial(opcao: PdvAoFechar, podeNota: boolean): AcaoFechar | null {
  if (opcao === "so_fechar") return "so_fechar";
  return opcao === "emitir" && podeNota ? "nota" : null;
}

export interface CamadasNotaVenda {
  /** Fiscal visível: admin, ou dono de loja liberada (funcionário e gerente nunca). */
  visivel: boolean;
  isAdmin: boolean;
  /** null = loja sem emissor conectado. */
  ambiente: AmbienteNfse | null;
  /** A venda sai pela matriz? Filial ainda não emite. */
  naMatriz: boolean;
  certificado: { status: string | null | undefined; validade: string | null | undefined };
  /** YYYY-MM-DD */
  hoje: string;
  termosAceitos: boolean;
  limiteAtingido: boolean;
  /** Só em produção: nota de produtos liberada e, para o dono, empresa real ativa. */
  produtosLiberados: boolean;
  empresaRealAtiva: boolean;
}

/** A loja tem a nota de produtos disponível? Na dúvida (carregando, erro), não: o PDV segue como sempre. */
export function notaVendaDisponivel(c: CamadasNotaVenda): boolean {
  if (!c.visivel || !c.ambiente || !c.naMatriz) return false;
  if (c.certificado.status !== "valido" || !c.certificado.validade || c.certificado.validade < c.hoje) return false;
  if (!c.isAdmin && (!c.termosAceitos || c.limiteAtingido)) return false;
  return c.ambiente === "homologacao" || (c.produtosLiberados && (c.isAdmin || c.empresaRealAtiva));
}

/** Corpo de fiscal-produtos-emitir para a venda: confirmarNotaReal só vai (true) depois da confirmação forte. */
export function corpoEmissaoVenda(grupoVenda: string, ambiente: AmbienteNfse, entendeNotaReal: boolean): Record<string, unknown> {
  return { grupo_venda: grupoVenda, ...(ambiente === "producao" && entendeNotaReal === true ? { confirmarNotaReal: true } : {}) };
}

export type StatusNotaVenda = "processando" | "autorizada" | "rejeitada" | "cancelada" | "erro";
/** Selo da lista: "erro" aparece como rejeitada (o detalhe diz o motivo). */
export type SeloNota = "sem_nota" | "processando" | "autorizada" | "rejeitada" | "cancelada";
export const seloDaNota = (status: StatusNotaVenda | null | undefined): SeloNota =>
  !status ? "sem_nota" : status === "erro" ? "rejeitada" : status;

/** Nota que impede cancelar a venda. Processando também: ela pode ser autorizada a qualquer momento. */
export const notaImpedeCancelarVenda = (status: string | null | undefined): boolean =>
  status === "autorizada" || status === "processando";
