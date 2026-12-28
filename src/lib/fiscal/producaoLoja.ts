/**
 * Nota REAL na loja do dono (Parte D, D3): regras puras da tela. Quem decide é o
 * servidor (fiscal_minha_producao, fiscal-producao-ativar, fiscal-config-salvar).
 * Sem imports "@/": testado com deno test (scripts/testes-fiscal/producaoLojaTela.test.ts).
 */
export interface MinhaProducao {
  situacao: string;
  /** Empresa real no emissor: reservada, incerta, ativa ou null. */
  estado: string | null;
  certificado_status: string | null;
  certificado_validade: string | null;
}

/** ativar = pode começar ou continuar; suporte = parou sem certeza, o dono não repete; nenhuma = não mostra nada. */
export type EtapaProducao = "nenhuma" | "ativar" | "suporte" | "ativa";

export function etapaProducao(p: MinhaProducao | null | undefined): EtapaProducao {
  if (!p) return "nenhuma";
  if (p.estado === "ativa") return "ativa";
  if (p.estado === "incerta") return "suporte";
  return p.situacao === "liberada_admin" || p.situacao === "liberada_automatica" ? "ativar" : "nenhuma";
}

export interface RespostasNumeracao {
  /** null = ainda não respondeu. */
  jaEmitiu: boolean | null;
  serie: string;
  ultimoNumero: string;
}

/**
 * Série e próximo número a partir das respostas. Quem nunca emitiu começa na série 1,
 * número 1; quem já emitiu continua do ÚLTIMO número + 1. null = falta ou é inválido.
 */
export function numeracaoInicial(r: RespostasNumeracao): { serie: string; proximoNumero: number } | null {
  if (r.jaEmitiu === null) return null;
  if (!r.jaEmitiu) return { serie: "1", proximoNumero: 1 };
  const serie = r.serie.trim();
  const ultimo = r.ultimoNumero.trim();
  if (!/^\d{1,5}$/.test(serie) || Number(serie) < 1) return null;
  if (!/^\d{1,9}$/.test(ultimo) || Number(ultimo) < 1 || Number(ultimo) >= 999_999_999) return null;
  return { serie: String(Number(serie)), proximoNumero: Number(ultimo) + 1 };
}

/** Em produção, o dono só salva estes dois (fiscal-config-salvar recusa o resto). */
export function envioEmProducao<T extends { nfse_aliquota_simples: string | null; nfse_atividade_simples: string | null }>(
  completo: T,
): Pick<T, "nfse_aliquota_simples" | "nfse_atividade_simples"> {
  return { nfse_aliquota_simples: completo.nfse_aliquota_simples, nfse_atividade_simples: completo.nfse_atividade_simples };
}

/** Config com o certificado da empresa REAL no lugar do de teste. */
export function comCertificadoReal<T extends { certificado_status: string | null; certificado_validade: string | null }>(
  config: T | null,
  p: MinhaProducao | null | undefined,
): T | null {
  return config && p?.estado === "ativa"
    ? { ...config, certificado_status: p.certificado_status, certificado_validade: p.certificado_validade }
    : config;
}
