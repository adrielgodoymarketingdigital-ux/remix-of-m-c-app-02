/**
 * Verificação de cidade atendida pela NFS-e (Edge Function fiscal-cidade-verificar,
 * só leitura, consulta a PRODUÇÃO da Spedy). Aqui só a parte pura: quando dá para
 * verificar e como cada status aparece na tela. Só informa; não bloqueia nada.
 */

export type StatusCidade = "atendida" | "nao_atendida" | "indisponivel";

export interface RespostaCidade {
  status: StatusCidade;
  motivo?: "sem_emissor_nacional" | "cidade_nao_integrada" | "regime_nao_suportado" | "limite";
  mensagem: string;
  municipio: { nome: string | null; uf: string | null } | null;
  regime: string | null;
}

/** Mesmo formato que a função aceita: 7 dígitos, começando pela região (1 a 5). */
export const IBGE_MUNICIPIO = /^[1-5]\d{6}$/;

export const podeVerificarCidade = (ibge: string | null | undefined): ibge is string =>
  typeof ibge === "string" && IBGE_MUNICIPIO.test(ibge.trim());

/** Regime enviado à função: só os que a NFS-e emite; outro valor vai como ausente (a função lê da configuração). */
export const regimeParaVerificar = (regime: string | null | undefined): "simples_nacional" | "mei" | undefined =>
  regime === "simples_nacional" || regime === "mei" ? regime : undefined;

export type TomAviso = "verde" | "ambar" | "neutro";

export interface ApresentacaoCidade {
  tom: TomAviso;
  /** Chaves em configuracoes.cidadeAtendida (locales pt-BR e es). */
  titulo: string;
  descricao: string;
  /** Botão "Verificar de novo". */
  tentarDeNovo: boolean;
  classes: string;
}

const CLASSES: Record<TomAviso, string> = {
  verde: "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100",
  ambar: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100",
  neutro: "border-border bg-muted/40 text-foreground",
};

/** Status (ou erro na chamada, que vira indisponivel) -> texto e cor. */
export function apresentacaoCidade(r: Pick<RespostaCidade, "status" | "motivo"> | null): ApresentacaoCidade {
  if (r?.status === "atendida") {
    return { tom: "verde", titulo: "atendida.titulo", descricao: "atendida.descricao", tentarDeNovo: false, classes: CLASSES.verde };
  }
  if (r?.status === "nao_atendida") {
    const descricao = r.motivo === "regime_nao_suportado"
      ? "naoAtendida.descricaoRegime"
      : r.motivo === "cidade_nao_integrada"
        ? "naoAtendida.descricaoNaoIntegrada"
        : "naoAtendida.descricao";
    return { tom: "ambar", titulo: "naoAtendida.titulo", descricao, tentarDeNovo: false, classes: CLASSES.ambar };
  }
  return {
    tom: "neutro",
    titulo: "indisponivel.titulo",
    descricao: r?.motivo === "limite" ? "indisponivel.descricaoLimite" : "indisponivel.descricao",
    tentarDeNovo: true,
    classes: CLASSES.neutro,
  };
}
