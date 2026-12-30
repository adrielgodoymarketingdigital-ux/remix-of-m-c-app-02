/**
 * Prazo normal de cancelamento da NFC-e/NF-e, só para INFORMAR na tela: nada aqui impede
 * cancelar. Prazo e horas vêm do banco (fiscal_prazo_cancelamento); a hora do aparelho não
 * entra na conta.
 */
export interface DadosPrazoCancelamento {
  /** Hora real da autorização. null = desconhecida: não se mostra tempo. */
  autorizada_em: string | null;
  /** Prazo cadastrado. null = sem prazo numérico (NFS-e). */
  minutos: number | null;
  /** Hora do servidor. */
  agora: string;
}

export type SituacaoPrazo = { tipo: "minutos" | "horas"; valor: number } | { tipo: "encerrado" };

const MINUTO = 60_000;
/** Autorização "no futuro" além disto = hora não confiável. */
const DIFERENCA_ACEITA_MS = 5 * MINUTO;

/** null = sem informação confiável. Arredonda para baixo: nunca promete mais tempo do que há. */
export function situacaoPrazo(d: DadosPrazoCancelamento | null | undefined): SituacaoPrazo | null {
  if (!d?.autorizada_em || !d.minutos) return null;
  const passado = Date.parse(d.agora) - Date.parse(d.autorizada_em);
  if (Number.isNaN(passado) || passado < -DIFERENCA_ACEITA_MS) return null;
  const restante = d.minutos * MINUTO - Math.max(0, passado);
  if (restante <= 0) return { tipo: "encerrado" };
  const minutos = Math.max(1, Math.floor(restante / MINUTO));
  return minutos < 120 ? { tipo: "minutos", valor: minutos } : { tipo: "horas", valor: Math.floor(minutos / 60) };
}

/**
 * Textos do servidor (_shared/fiscal/produtos.ts e spedyNfse.ts) que a tela sabe traduzir.
 * Se mudar um lado, mude o outro.
 */
const TRADUZIVEIS = {
  "Prazo de cancelamento encerrado. O prazo da Sefaz para cancelar esta nota já passou. Fale com seu contador.":
    "nfse.os.cancelamento.prazo.recusaSefaz",
  "Prazo de cancelamento encerrado. O prazo definido pelo município para cancelar esta nota já passou. Fale com seu contador.":
    "nfse.os.cancelamento.prazo.recusaMunicipio",
} as const;

export type ChaveRecusaPrazo = (typeof TRADUZIVEIS)[keyof typeof TRADUZIVEIS];

/** `t` do namespace "configuracoes". Texto desconhecido volta como veio. */
export function textoDaRecusa(mensagem: string, t: (chave: ChaveRecusaPrazo) => string): string {
  return mensagem in TRADUZIVEIS ? t(TRADUZIVEIS[mensagem as keyof typeof TRADUZIVEIS]) : mensagem;
}
