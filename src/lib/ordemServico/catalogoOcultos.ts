import { OPCAO_OUTRA, OPCAO_OUTRO_MODELO, OPCAO_OUTRA_COR } from "../../data/catalogoDispositivos.ts";

/**
 * Itens do Catálogo de Dispositivos que a loja OCULTOU da criação de OS
 * (tabela catalogo_dispositivos_ocultos). Funções puras, sem React e sem rede.
 *
 * REGRA DE CHAVE: nivel + tipo + marca + nome, cada parte normalizada
 * (trim, minúsculas, espaços repetidos viram um, sem acento). Assim o item
 * fixo "Samsung" e o personalizado "samsung " são a MESMA chave: ocultar um
 * oculta o outro (são o mesmo texto na tela) e mesclar duplicados não deixa
 * ocultação órfã. tipo/marca entram só onde o nível tem pai:
 *   tipo   → tipo|<nome>
 *   marca  → marca|<tipo>|<nome>
 *   modelo → modelo|<tipo>|<marca>|<nome>   (cor igual, com "cor")
 *
 * HIERARQUIA: guarda-se só o que a loja ocultou; o efeito desce na leitura.
 * Tipo oculto esconde as marcas/modelos/cores dele; marca oculta esconde os
 * modelos/cores dela. Reexibir o pai devolve os filhos que não foram ocultados
 * um a um.
 */

export type NivelCatalogo = "tipo" | "marca" | "modelo" | "cor";

export interface EscopoCatalogo {
  tipoValor?: string | null;
  marcaNome?: string | null;
}

/** Linha da tabela (só os campos que importam aqui). */
export interface LinhaOcultacao {
  nivel: NivelCatalogo;
  nome: string;
  tipo_valor: string | null;
  marca_nome: string | null;
}

/** Conjunto das chaves ocultas (montado uma vez; consultas O(1)). */
export type ConjuntoOcultos = ReadonlySet<string>;

export const CONJUNTO_VAZIO: ConjuntoOcultos = new Set<string>();

/** Opções de digitar à mão: nunca ocultáveis (a lista nunca fica sem saída). */
export const OPCOES_MANUAIS: readonly string[] = [OPCAO_OUTRA, OPCAO_OUTRO_MODELO, OPCAO_OUTRA_COR];

export function ehOpcaoManual(nome: string): boolean {
  return OPCOES_MANUAIS.includes(nome);
}

/** trim, minúsculas, espaços repetidos viram um e sem acento. */
export function normalizarParteChave(texto: string | null | undefined): string {
  return (texto || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

export function chaveOcultacao(nivel: NivelCatalogo, nome: string, escopo: EscopoCatalogo = {}): string {
  const n = normalizarParteChave(nome);
  if (nivel === "tipo") return `tipo|${n}`;
  const t = normalizarParteChave(escopo.tipoValor);
  if (nivel === "marca") return `marca|${t}|${n}`;
  return `${nivel}|${t}|${normalizarParteChave(escopo.marcaNome)}|${n}`;
}

export function chaveDaLinha(l: LinhaOcultacao): string {
  return chaveOcultacao(l.nivel, l.nome, { tipoValor: l.tipo_valor, marcaNome: l.marca_nome });
}

export function montarConjuntoOcultos(linhas: readonly LinhaOcultacao[] | null | undefined): ConjuntoOcultos {
  const s = new Set<string>();
  for (const l of linhas ?? []) {
    if (!l || !l.nome || ehOpcaoManual(l.nome)) continue;
    s.add(chaveDaLinha(l));
  }
  return s;
}

/** Oculto pela própria linha (sem olhar o pai). É o estado do controle no diálogo. */
export function ocultoDiretamente(c: ConjuntoOcultos, nivel: NivelCatalogo, nome: string, escopo: EscopoCatalogo = {}): boolean {
  if (!nome || ehOpcaoManual(nome)) return false;
  return c.has(chaveOcultacao(nivel, nome, escopo));
}

export function tipoOculto(c: ConjuntoOcultos, tipo: string | null | undefined): boolean {
  return !!tipo && ocultoDiretamente(c, "tipo", tipo);
}

/** Marca oculta por ela mesma ou pelo tipo. */
export function marcaOculta(c: ConjuntoOcultos, tipo: string | null | undefined, marca: string | null | undefined): boolean {
  if (tipoOculto(c, tipo)) return true;
  return !!marca && ocultoDiretamente(c, "marca", marca, { tipoValor: tipo });
}

/** Oculto na prática (o item ou algum pai). É o que vale na criação de OS. */
export function ocultoEfetivo(c: ConjuntoOcultos, nivel: NivelCatalogo, nome: string, escopo: EscopoCatalogo = {}): boolean {
  if (!nome || ehOpcaoManual(nome)) return false;
  if (c.size === 0) return false;
  if (nivel === "tipo") return tipoOculto(c, nome);
  if (nivel === "marca") return marcaOculta(c, escopo.tipoValor, nome);
  if (marcaOculta(c, escopo.tipoValor, escopo.marcaNome)) return true;
  return ocultoDiretamente(c, nivel, nome, escopo);
}

/** Qual pai esconde o item (para o aviso no diálogo); null = nenhum. */
export function paiQueOculta(c: ConjuntoOcultos, nivel: NivelCatalogo, escopo: EscopoCatalogo = {}): "tipo" | "marca" | null {
  if (nivel === "tipo") return null;
  if (tipoOculto(c, escopo.tipoValor)) return "tipo";
  if ((nivel === "modelo" || nivel === "cor") && ocultoDiretamente(c, "marca", escopo.marcaNome ?? "", { tipoValor: escopo.tipoValor })) {
    return "marca";
  }
  return null;
}

export interface OpcoesFiltradas {
  /** Na ordem original; inclui o valor atual mesmo oculto. */
  visiveis: string[];
  /** Os de `visiveis` que estão ocultos (só pode ser o valor atual): ganham "(oculto)". */
  ocultasMantidas: string[];
}

/**
 * Tira da lista o que está oculto (o item ou o pai). O valor ATUAL fica, mesmo
 * oculto, para a edição de uma OS não zerar o campo (vai em `ocultasMantidas`).
 * Opções manuais nunca saem. Sem ocultação, devolve a mesma lista.
 */
export function filtrarOpcoesOcultas(
  opcoes: readonly string[],
  c: ConjuntoOcultos,
  nivel: NivelCatalogo,
  escopo: EscopoCatalogo = {},
  valorAtual?: string | null,
): OpcoesFiltradas {
  if (c.size === 0) return { visiveis: [...opcoes], ocultasMantidas: [] };
  const visiveis: string[] = [];
  const ocultasMantidas: string[] = [];
  for (const o of opcoes) {
    if (!ocultoEfetivo(c, nivel, o, escopo)) visiveis.push(o);
    else if (valorAtual && o === valorAtual) {
      visiveis.push(o);
      ocultasMantidas.push(o);
    }
  }
  return { visiveis, ocultasMantidas };
}

export interface TipoOpcao {
  value: string;
  label: string;
}

export interface TiposFiltrados {
  fixos: TipoOpcao[];
  custom: { id: string; nome: string }[];
  /** values exibidos que estão ocultos (o atual): ganham "(oculto)". */
  ocultosMantidos: string[];
  /** true quando TODOS os tipos estavam ocultos e a lista voltou inteira (o Tipo não tem opção manual). */
  todosOcultosRestaurados: boolean;
}

/**
 * Tipos do Select da OS (fixos + personalizados). O Tipo não tem "digitar
 * manualmente": se tudo estiver oculto, a lista volta inteira (nunca fica sem
 * saída). O diálogo também não deixa ocultar o último tipo visível.
 */
export function filtrarTiposOcultos(
  fixos: readonly TipoOpcao[],
  custom: readonly { id: string; nome: string }[],
  c: ConjuntoOcultos,
  valorAtual?: string | null,
): TiposFiltrados {
  const vazio = { ocultosMantidos: [] as string[], todosOcultosRestaurados: false };
  if (c.size === 0) return { fixos: [...fixos], custom: [...custom], ...vazio };
  const ocultosMantidos: string[] = [];
  const manter = (value: string) => {
    if (!tipoOculto(c, value)) return true;
    if (valorAtual && value === valorAtual) {
      ocultosMantidos.push(value);
      return true;
    }
    return false;
  };
  const f = fixos.filter((t) => manter(t.value));
  const cu = custom.filter((t) => manter(t.nome));
  const algumVisivelDeVerdade = f.length + cu.length > ocultosMantidos.length;
  if (!algumVisivelDeVerdade) {
    return { fixos: [...fixos], custom: [...custom], ocultosMantidos: [], todosOcultosRestaurados: true };
  }
  return { fixos: f, custom: cu, ocultosMantidos, todosOcultosRestaurados: false };
}

/** Quantos tipos continuariam visíveis se `ocultar` fossem ocultados agora. */
export function tiposVisiveisRestantes(
  todosTipos: readonly string[],
  c: ConjuntoOcultos,
  ocultar: readonly string[],
): number {
  const novos = new Set(ocultar.map((n) => chaveOcultacao("tipo", n)));
  return todosTipos.filter((t) => !c.has(chaveOcultacao("tipo", t)) && !novos.has(chaveOcultacao("tipo", t))).length;
}

/** Linha pronta para gravar (o nome do jeito que aparece; a chave normaliza na leitura). */
export function linhaOcultacao(nivel: NivelCatalogo, nome: string, escopo: EscopoCatalogo = {}): LinhaOcultacao {
  return {
    nivel,
    nome: nome.trim(),
    tipo_valor: nivel === "tipo" ? null : (escopo.tipoValor ?? "").trim() || null,
    marca_nome: nivel === "modelo" || nivel === "cor" ? (escopo.marcaNome ?? "").trim() || null : null,
  };
}

/**
 * Linhas gravadas que casam com a chave (pode haver mais de uma: "Samsung" e
 * "samsung" gravadas em momentos diferentes). Mostrar = apagar todas elas.
 */
export function linhasDaChave<T extends LinhaOcultacao>(linhas: readonly T[], nivel: NivelCatalogo, nome: string, escopo: EscopoCatalogo = {}): T[] {
  const chave = chaveOcultacao(nivel, nome, escopo);
  return linhas.filter((l) => chaveDaLinha(l) === chave);
}

/**
 * Item personalizado EXCLUÍDO ou RENOMEADO: linhas de ocultação que ficariam
 * órfãs e que devem ser apagadas. Fica a do nome antigo quando outro item
 * (fixo ou personalizado) do mesmo escopo ainda tem esse nome; senão sai.
 * Os filhos (marcas/modelos/cores ocultos sob um tipo/marca excluído) saem
 * junto, salvo se o nome do pai continuar existindo.
 */
export function ocultacoesOrfas<T extends LinhaOcultacao>(
  linhas: readonly T[],
  removido: { nivel: NivelCatalogo; nome: string; escopo?: EscopoCatalogo },
  nomeAindaExisteNoEscopo: boolean,
): T[] {
  if (nomeAindaExisteNoEscopo) return [];
  const escopo = removido.escopo ?? {};
  const chave = chaveOcultacao(removido.nivel, removido.nome, escopo);
  const nomeN = normalizarParteChave(removido.nome);
  const tipoN = normalizarParteChave(escopo.tipoValor);
  return linhas.filter((l) => {
    if (chaveDaLinha(l) === chave) return true;
    if (removido.nivel === "tipo") return l.nivel !== "tipo" && normalizarParteChave(l.tipo_valor) === nomeN;
    if (removido.nivel === "marca") {
      return (l.nivel === "modelo" || l.nivel === "cor") &&
        normalizarParteChave(l.tipo_valor) === tipoN &&
        normalizarParteChave(l.marca_nome) === nomeN;
    }
    return false;
  });
}

/** O nome existe nesta lista (fixos + personalizados do escopo), pela mesma regra de chave. */
export function nomeExisteNaLista(nomes: readonly string[], nome: string): boolean {
  const n = normalizarParteChave(nome);
  return nomes.some((x) => normalizarParteChave(x) === n);
}

/** Filtro da busca do diálogo: sem acento e sem caixa, "contém". */
export function casaBusca(nome: string, busca: string): boolean {
  const b = normalizarParteChave(busca);
  return !b || normalizarParteChave(nome).includes(b);
}
