// Linha do tempo dos links públicos de acompanhamento (CardStatusOS, usado por
// AcompanharOS e AcompanharCliente). Sem React: testada em
// scripts/testes-acompanhamento-etapas/.
//
// Só 4 etapas. Até dez/2026 havia uma 5ª, "Aguard. Peça", que nenhum status do
// menu de OS usa (STATUS_PADRAO em useOSStatusConfig.ts) — e "finalizado"
// (progresso 3 de 5) acendia justamente ela.

export const ETAPAS_ACOMPANHAMENTO = [
  { key: "recebida", label: "Recebida" },
  { key: "em_reparo", label: "Em Reparo" },
  { key: "pronto", label: "Pronto" },
  { key: "entregue", label: "Entregue" },
] as const;

/** Etapa atual (1..4) por status; 0 = nenhuma etapa acesa. */
const PROGRESSO: Record<string, number> = {
  aberta: 1, // legado: não está no menu de OS, mas o card sempre aceitou
  aguardando_aprovacao: 1,
  em_andamento: 2,
  // Legado: OS antiga (ou status personalizado) com esse slug não quebra —
  // conta como "Em Reparo", sem etapa própria.
  aguardando_peca: 2,
  finalizado: 3,
  aguardando_retirada: 3,
  garantia: 3,
  entregue: 4,
  cancelada: 0, // o card troca a linha do tempo pelo aviso de cancelada
  estornado: 0,
};

/**
 * Status personalizado da loja (os_status_config) que não está no mapa: a OS
 * existe, então pelo menos foi recebida.
 */
export const ETAPA_PADRAO_DESCONHECIDO = 1;

export const etapaDoStatus = (status: string | null | undefined): number => {
  const s = (status ?? "").trim();
  if (!s) return ETAPA_PADRAO_DESCONHECIDO;
  return Object.prototype.hasOwnProperty.call(PROGRESSO, s) ? PROGRESSO[s] : ETAPA_PADRAO_DESCONHECIDO;
};

/** Largura (0..100, em %) da linha preenchida entre a 1ª etapa e a atual. */
export const larguraProgresso = (etapa: number): number => {
  const total = ETAPAS_ACOMPANHAMENTO.length;
  if (etapa <= 1) return 0;
  if (etapa >= total) return 100;
  return ((etapa - 1) / (total - 1)) * 100;
};

// Filtro de status do link por cliente (AcompanharCliente): opções fixas na
// ordem abaixo + qualquer outro status presente nas OS carregadas (personalizado
// da loja ou legado). "aguardando_peca" saiu da lista fixa (não existe no menu
// de OS); uma OS antiga com ele ainda vira opção pela parte dinâmica.
export const STATUS_FILTRO_ORDEM = [
  "aberta", "aguardando_aprovacao", "em_andamento",
  "finalizado", "aguardando_retirada", "entregue", "garantia", "cancelada",
] as const;

export const slugsFiltroStatus = (statusDasOS: (string | null | undefined)[]): string[] => {
  const slugs: string[] = [...STATUS_FILTRO_ORDEM];
  statusDasOS.forEach((s) => {
    if (s && !slugs.includes(s)) slugs.push(s);
  });
  return slugs;
};
