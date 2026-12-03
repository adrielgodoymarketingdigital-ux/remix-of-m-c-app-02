/**
 * Rótulos legíveis da origem do cliente (ordens_servico.origem_cliente) e do
 * tipo de mídia (ordens_servico.tipo_midia). Fonte única: usada pelo filtro da
 * lista de OS (BuscaOrdemServico) e pela exportação CSV (exportarRelatorioOS).
 * A chave "todos" é só o valor "sem filtro" da lista; não é gravada no banco.
 */
export const ORIGEM_LABELS: Record<string, string> = {
  todos: "Todos",
  instagram: "Instagram",
  tiktok: "TikTok",
  google: "Google",
  facebook: "Facebook",
  youtube: "YouTube",
  chatgpt_ads: "ChatGPT Ads",
  indicacao: "Indicação",
  outro: "Outro",
};

export const MIDIA_LABELS: Record<string, string> = {
  todos: "Todas",
  anuncio: "Anúncio",
  organico: "Orgânico",
};
