/**
 * NFS-e da OS (fase 4) no navegador: checklist da tela Fiscal e o que a tela da
 * OS mostra. A regra que vale é a do servidor (supabase/functions/_shared/fiscal/
 * nfseRegras.ts › pendenciasNfse); esta cópia só desenha a lista. Se mudar uma,
 * mude a outra.
 */

export interface CamposChecklistNfse {
  spedy_company_id?: string | null;
  certificado_status?: string | null;
  certificado_validade?: string | null;
  regime_tributario?: string | null;
  nfse_codigo_tributacao_nacional?: string | null;
  nfse_aliquota_simples?: number | string | null;
  nfse_revisado_contador?: boolean | null;
}

export type ItemChecklistNfse = "conexao" | "certificado" | "codigos" | "aliquota" | "revisado";

/** Itens do checklist com ok/pendente. "aliquota" só aparece no Simples Nacional. hoje = YYYY-MM-DD. */
export function checklistNfse(c: CamposChecklistNfse | null, hoje: string): { item: ItemChecklistNfse; ok: boolean }[] {
  const validade = c?.certificado_validade ?? "";
  const itens: { item: ItemChecklistNfse; ok: boolean }[] = [
    { item: "conexao", ok: !!c?.spedy_company_id },
    { item: "certificado", ok: c?.certificado_status === "valido" && !(validade && validade < hoje) },
    { item: "codigos", ok: !!(c?.nfse_codigo_tributacao_nacional ?? "").trim() },
  ];
  if (c?.regime_tributario === "simples_nacional") itens.push({ item: "aliquota", ok: Number(c?.nfse_aliquota_simples) > 0 });
  itens.push({ item: "revisado", ok: c?.nfse_revisado_contador === true });
  return itens;
}

/** Fiscal pronto para mostrar o botão na OS: conectado e em homologação. */
export function fiscalConectado(c: { spedy_company_id?: string | null; ambiente?: string | null } | null): boolean {
  return !!c?.spedy_company_id && c?.ambiente === "homologacao";
}

export type StatusNfse = "processando" | "autorizada" | "rejeitada" | "cancelada" | "erro";

export interface NotaNfseOS {
  id: string;
  status: StatusNfse;
  tentativa: number;
  numero: string | null;
  motivo_erro: string | null;
  incerto: boolean;
  xml_url: string | null;
  pdf_url: string | null;
  created_at: string;
}

/** O que a tela da OS oferece para a nota mais recente (ou nenhuma). */
export function acoesNfse(nota: NotaNfseOS | null): { emitir: boolean; atualizar: boolean; tentarDeNovo: boolean; baixar: boolean } {
  if (!nota) return { emitir: true, atualizar: false, tentarDeNovo: false, baixar: false };
  const arquivos = !!nota.xml_url && !!nota.pdf_url;
  return {
    emitir: false,
    atualizar: nota.status === "processando" || (nota.status === "autorizada" && !arquivos),
    tentarDeNovo: nota.status === "rejeitada" || nota.status === "erro",
    baixar: nota.status === "autorizada" && (!!nota.xml_url || !!nota.pdf_url),
  };
}
