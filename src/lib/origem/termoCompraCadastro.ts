// Termo de compra gerado logo após "Registrar compra" (Origem de Dispositivos).
// Funções puras com dependências injetáveis (testes em Deno); as reais ficam em
// dependenciasTermoCompra.ts. Caso real (dez/2026): vendedor criado dentro do
// diálogo não estava na lista da página, o termo era pulado em silêncio e o ícone
// verde "Termo" não aparecia.

export type FaltaTermoCompra = "vendedor" | "aparelho" | "loja";

export interface ErroEtapaTermo {
  etapa: string;
  erro: unknown;
}

export interface DependenciasReunirTermo<P extends { id: string }, D extends { id: string }, L> {
  /** Listas que a página já tem em memória (podem estar velhas ou incompletas). */
  pessoasDaTela: readonly P[];
  dispositivosDaTela: readonly D[];
  lojaDaTela: L | null | undefined;
  /** Leituras no banco, usadas só quando o item não está em memória. */
  buscarPessoa: (id: string) => Promise<P | null>;
  buscarDispositivo: (id: string) => Promise<D | null>;
  buscarLoja: () => Promise<L | null>;
}

export type DadosTermoReunidos<P, D, L> =
  | { ok: true; pessoa: P; dispositivo: D; loja: L; erros: ErroEtapaTermo[] }
  | { ok: false; faltando: FaltaTermoCompra[]; motivo: string; erros: ErroEtapaTermo[] };

const DESCRICAO_FALTA: Record<FaltaTermoCompra, string> = {
  vendedor: "dados do vendedor não encontrados",
  aparelho: "aparelho não encontrado",
  loja: "dados da loja não carregados",
};

/** "a, b e c" na ordem vendedor → aparelho → loja. */
export function motivoDaFalta(faltando: readonly FaltaTermoCompra[]): string {
  const partes = faltando.map((f) => DESCRICAO_FALTA[f]);
  if (partes.length <= 1) return partes[0] ?? "";
  return `${partes.slice(0, -1).join(", ")} e ${partes[partes.length - 1]}`;
}

export function mensagemTermoNaoGerado(motivo: string): string {
  return `Compra registrada, mas não foi possível gerar o termo: ${motivo}. Use o botão Gerar na lista de compras.`;
}

export const MENSAGEM_TERMO_NAO_SALVO_NA_COMPRA = "O termo foi baixado, mas não ficou salvo na compra; use Gerar na lista";

async function lerOuNulo<T>(etapa: string, ler: () => Promise<T | null>, erros: ErroEtapaTermo[]): Promise<T | null> {
  try {
    return (await ler()) ?? null;
  } catch (erro) {
    erros.push({ etapa, erro });
    return null;
  }
}

/**
 * Reúne vendedor, aparelho e loja para o termo. Usa primeiro o que a página tem em
 * memória; o que faltar é lido do banco. Nunca lança: se algo continuar faltando,
 * devolve o motivo (para o aviso) e os erros de leitura (para o log).
 */
export async function reunirDadosTermoCompra<P extends { id: string }, D extends { id: string }, L>(
  ids: { pessoaId: string; dispositivoId: string | null | undefined },
  deps: DependenciasReunirTermo<P, D, L>,
): Promise<DadosTermoReunidos<P, D, L>> {
  const erros: ErroEtapaTermo[] = [];

  let pessoa: P | null = deps.pessoasDaTela.find((p) => p.id === ids.pessoaId) ?? null;
  if (!pessoa && ids.pessoaId) pessoa = await lerOuNulo("ler vendedor", () => deps.buscarPessoa(ids.pessoaId), erros);

  const dispositivoId = ids.dispositivoId ?? "";
  let dispositivo: D | null = dispositivoId ? deps.dispositivosDaTela.find((d) => d.id === dispositivoId) ?? null : null;
  if (!dispositivo && dispositivoId) dispositivo = await lerOuNulo("ler aparelho", () => deps.buscarDispositivo(dispositivoId), erros);

  let loja: L | null = deps.lojaDaTela ?? null;
  if (!loja) loja = await lerOuNulo("ler dados da loja", () => deps.buscarLoja(), erros);

  if (pessoa && dispositivo && loja) return { ok: true, pessoa, dispositivo, loja, erros };

  const faltando: FaltaTermoCompra[] = [];
  if (!pessoa) faltando.push("vendedor");
  if (!dispositivo) faltando.push("aparelho");
  if (!loja) faltando.push("loja");
  return { ok: false, faltando, motivo: motivoDaFalta(faltando), erros };
}

export interface DependenciasGravarTermo<Pdf> {
  salvar: (pdf: Pdf, compraId: string) => Promise<string>;
  /** Devolve quantas linhas foram atualizadas. */
  atualizarTermo: (compraId: string, url: string) => Promise<number>;
  baixar: (pdf: Pdf) => void;
}

export type ResultadoGravarTermo =
  | { situacao: "salvo"; url: string }
  /** Baixado, mas termo_pdf_url não foi gravado (ícone não fica verde). */
  | { situacao: "nao_salvo_na_compra"; url: string; erro: unknown }
  /** Storage falhou: nada baixado nem gravado (como antes, que caía no erro geral). */
  | { situacao: "falha_storage"; erro: unknown };

/** Mesma ordem de sempre: storage → termo_pdf_url na compra → download. */
export async function gravarTermoDaCompra<Pdf>(pdf: Pdf, compraId: string, deps: DependenciasGravarTermo<Pdf>): Promise<ResultadoGravarTermo> {
  let url: string;
  try {
    url = await deps.salvar(pdf, compraId);
  } catch (erro) {
    return { situacao: "falha_storage", erro };
  }

  let erroAtualizar: unknown = null;
  try {
    const linhas = await deps.atualizarTermo(compraId, url);
    if (linhas !== 1) erroAtualizar = new Error(`termo_pdf_url atualizou ${linhas} linha(s)`);
  } catch (erro) {
    erroAtualizar = erro ?? new Error("falha ao atualizar termo_pdf_url");
  }

  deps.baixar(pdf);
  return erroAtualizar ? { situacao: "nao_salvo_na_compra", url, erro: erroAtualizar } : { situacao: "salvo", url };
}
