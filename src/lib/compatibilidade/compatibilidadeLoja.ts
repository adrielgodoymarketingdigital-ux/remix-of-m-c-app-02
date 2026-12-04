/**
 * Compatibilidade cadastrada pela PRÓPRIA loja (compatibilidade_grupos_loja +
 * compatibilidade_modelos_loja), somada aos dados oficiais na busca. Os limites
 * e as regras de texto daqui espelham os do banco (migration
 * 20261204120000_compatibilidade_por_loja.sql), que é quem decide de verdade.
 * Sem dependências do app (testado com Deno em scripts/testes-compat-vidros/).
 */
import { tipoDoGrupo } from "./compatibilidade.ts";
import type { GrupoComModelos, ModeloDoGrupo, TipoCompatibilidade } from "./compatibilidade.ts";

export const LIMITE_GRUPOS_LOJA = 200;
export const LIMITE_MODELOS_POR_GRUPO = 50;
export const MAX_NOME_GRUPO = 80;
export const MAX_MARCA_MODELO = 60;

/** HINT que os triggers do banco põem nos erros de texto/limite (mensagem já em português). */
export const HINT_ERRO_LOJA = "compatibilidade_loja";

/** Grupo depois da união: `daLoja` = cadastrado pela loja (não oficial). */
export type GrupoUnido<G extends GrupoComModelos = GrupoComModelos> = G & { daLoja: boolean };

/** Mesmo modelo (marca + modelo exatos) só uma vez dentro do grupo, na ordem em que aparece. */
function semModeloRepetido(modelos: ModeloDoGrupo[]): ModeloDoGrupo[] {
  const vistos = new Set<string>();
  return modelos.filter((m) => {
    const chave = `${m.marca}\u0000${m.modelo}`;
    if (vistos.has(chave)) return false;
    vistos.add(chave);
    return true;
  });
}

/**
 * Oficiais + da loja numa lista só, para montarOpcoesMarcaModelo e
 * encontrarCompativeis. Oficiais primeiro (ordem de sempre), depois os da loja.
 * Cada grupo segue separado (um modelo nos dois aparece nos dois grupos); só
 * os modelos repetidos DENTRO de um mesmo grupo são tirados.
 */
export function unirGruposOficiaisELoja<G extends GrupoComModelos>(oficiais: G[], daLoja: G[]): GrupoUnido<G>[] {
  return [
    ...oficiais.map((g) => ({ ...g, modelos: semModeloRepetido(g.modelos), daLoja: false })),
    ...daLoja.map((g) => ({ ...g, modelos: semModeloRepetido(g.modelos), daLoja: true })),
  ];
}

/** O modelo aparece em algum grupo da loja (para a etiqueta "Da minha loja" na lista de compatíveis). */
export function modeloEmGrupoDaLoja(grupos: { daLoja?: boolean; modelos: { marca: string; modelo: string }[] }[], marca: string, modelo: string): boolean {
  return grupos.some((g) => g.daLoja === true && g.modelos.some((m) => m.marca === marca && m.modelo === modelo));
}

export type ResultadoValidacao = { ok: true; valor: string } | { ok: false; erro: string };

/** Nome do grupo: trim, não vazio, até 80 caracteres. */
export function validarNomeGrupo(nome: string): ResultadoValidacao {
  const valor = (nome ?? "").trim();
  if (!valor) return { ok: false, erro: "Informe o nome do grupo." };
  if (valor.length > MAX_NOME_GRUPO) return { ok: false, erro: `O nome do grupo pode ter no máximo ${MAX_NOME_GRUPO} caracteres.` };
  return { ok: true, valor };
}

export type ResultadoValidacaoModelo =
  | { ok: true; marca: string; modelo: string }
  | { ok: false; erro: string };

/** Marca e modelo: trim, não vazios, até 60 caracteres cada. */
export function validarMarcaModelo(marca: string, modelo: string): ResultadoValidacaoModelo {
  const m = (marca ?? "").trim();
  const mo = (modelo ?? "").trim();
  if (!m || !mo) return { ok: false, erro: "Informe a marca e o modelo." };
  if (m.length > MAX_MARCA_MODELO || mo.length > MAX_MARCA_MODELO) {
    return { ok: false, erro: `Marca e modelo podem ter no máximo ${MAX_MARCA_MODELO} caracteres cada.` };
  }
  return { ok: true, marca: m, modelo: mo };
}

/** Já existe esse marca+modelo no grupo (mesma comparação do UNIQUE do banco, depois do trim). */
export function modeloJaNoGrupo(grupo: { modelos: { marca: string; modelo: string }[] }, marca: string, modelo: string): boolean {
  const m = marca.trim();
  const mo = modelo.trim();
  return grupo.modelos.some((x) => x.marca === m && x.modelo === mo);
}

interface ErroBanco {
  code?: string;
  message?: string;
  hint?: string | null;
}

/**
 * Tabelas da loja ainda não criadas (front publicado antes do SQL):
 * PGRST205 = tabela fora do cache do schema (PostgREST 12+), 42P01 =
 * undefined_table; PGRST200 = relação do embed (modelos) não encontrada.
 * Só vale se a mensagem citar uma das tabelas novas.
 */
export function ehErroTabelaLojaAusente(erro: ErroBanco | null | undefined): boolean {
  if (!erro) return false;
  if (erro.code !== "PGRST205" && erro.code !== "42P01" && erro.code !== "PGRST200") return false;
  return /compatibilidade_(grupos|modelos)_loja/.test(erro.message ?? "");
}

/**
 * Resposta da leitura dos grupos da loja (select com modelos embutidos):
 * tabela ausente vira { disponivel: false } (tela só com os oficiais e sem o
 * botão); outro erro é lançado; sucesso normaliza tipo e modelos.
 */
export function interpretarRespostaGruposLoja<G extends { tipo?: string | null; modelos?: ModeloDoGrupo[] | null }>(resposta: {
  data: G[] | null;
  error: ErroBanco | null;
}): { disponivel: boolean; grupos: (Omit<G, "modelos"> & { tipo: TipoCompatibilidade; modelos: ModeloDoGrupo[] })[] } {
  if (resposta.error) {
    if (ehErroTabelaLojaAusente(resposta.error)) return { disponivel: false, grupos: [] };
    throw resposta.error;
  }
  return {
    disponivel: true,
    grupos: (resposta.data ?? []).map(({ modelos, ...grupo }) => ({
      ...grupo,
      tipo: tipoDoGrupo(grupo),
      modelos: modelos ?? [],
    })),
  };
}

/** Mensagem em português para erros conhecidos do banco; null = usar a mensagem crua. */
export function mensagemErroLoja(erro: ErroBanco | null | undefined): string | null {
  if (!erro) return null;
  if (erro.hint === HINT_ERRO_LOJA && erro.message) return erro.message;
  if (erro.code === "23505") return "Esse modelo já está neste grupo.";
  if (erro.code === "42501" || /row-level security/i.test(erro.message ?? "")) {
    return "Só o dono da loja pode alterar a compatibilidade da loja.";
  }
  if (ehErroTabelaLojaAusente(erro)) return "A compatibilidade da loja ainda não está disponível. Tente novamente mais tarde.";
  return null;
}
