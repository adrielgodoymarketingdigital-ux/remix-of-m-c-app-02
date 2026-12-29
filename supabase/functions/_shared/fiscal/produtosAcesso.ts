// Partes comuns de fiscal-produtos-emitir e fiscal-produtos-consultar (fase 5C, SÓ
// homologação): dependências, textos, termos e a leitura dos dados da OS. Acesso,
// limite, chave da empresa e evento são os mesmos da NFS-e (acesso.ts, nfseAcesso.ts,
// limiteNotas.ts); nada daqui muda aquelas funções.
import type { DependenciasFiscais, Linha } from "./acesso.ts";
import type { LeiturasLimite } from "./limiteNotas.ts";
import type { Armazenamento } from "./nfseAcesso.ts";
import {
  type CadastroFiscalItem,
  chaveCadastro,
  type CodigoPendenciaProdutos,
  idsCadastroNotaProdutos,
  perfisLinhaNotaProdutos,
  type PerfilTributarioNota,
  situacaoNotaProdutosOS,
  type SituacaoNotaProdutos,
} from "./notaProdutosOS.ts";
import type { ClienteProdutos, ProvedorProdutos } from "./produtos.ts";
import { aceiteVale, hashTermos, TEXTO_TERMOS_FISCAIS, VERSAO_TERMOS_FISCAIS } from "./termosFiscais.ts";

export type DependenciasProdutos = DependenciasFiscais & LeiturasLimite & {
  produtos: ProvedorProdutos;
  armazenamento: Armazenamento;
  /** ISO do instante atual (injetável nos testes). */
  agora?: () => string;
};

export const TIPOS_PRODUTOS = ["nfce", "nfe"];

export const MSG_PRODUTOS = {
  producao: "A emissão de nota de produtos em produção ainda não liberada.",
  termos: "Leia e aceite os termos de responsabilidade fiscal na tela Fiscal antes de emitir.",
  termosIndisponivel: "Não foi possível conferir o aceite dos termos agora. Tente de novo em instantes.",
  faltaConexao: "Faltam dados na tela Fiscal para emitir a nota de produtos.",
  pendencias: "Faltam dados para emitir a nota de produtos.",
  filial: "Por enquanto a nota de produtos é emitida só pela matriz.",
  empresaProducao: "Esta empresa está em produção no emissor para este tipo de nota. Nada foi enviado. Ajuste no painel do emissor.",
  empresaNaoHomologacao: "Não foi possível colocar a empresa em homologação no emissor para este tipo de nota. Nada foi enviado.",
  configurar: "Não foi possível preparar a empresa no emissor agora. Nada foi enviado. Tente de novo em instantes.",
  ambienteInesperado:
    "Ambiente inesperado: o emissor devolveu a nota fora da homologação. Ela não vale como teste; confira o painel do emissor.",
  incerto: "O emissor não respondeu a tempo. A nota ficou em conferência: clique em Atualizar status em alguns minutos.",
} as const;

/** Textos curtos do que falta (a tela mostra a lista completa, com o que fazer). */
const FALTA: Record<CodigoPendenciaProdutos, string> = {
  sem_itens: "peças ou produtos na OS",
  peca_separada_sem_dados: "dados fiscais da peça separada",
  item_sem_cadastro: "cadastro do item",
  item_sem_ncm: "NCM",
  item_sem_unidade: "unidade",
  item_sem_perfil: "perfil tributário validado",
  item_sem_nota_entrada: "nota fiscal de entrada",
  ncm_invalido: "NCM com 8 dígitos",
  unidade_invalida: "unidade com até 6 letras",
  perfil_incompleto: "perfil tributário completo (CFOP, CSOSN, origem e PIS/COFINS)",
  perfil_incompativel: "perfil tributário do regime e do estado da loja",
  cfop_destino: "perfil tributário com CFOP do destino da venda",
  item_sem_valor: "valor do item",
  loja_sem_regime: "regime tributário da loja",
  loja_regime_nao_suportado: "regime do Simples Nacional ou MEI",
  loja_sem_uf: "estado da loja",
  loja_sem_ie: "Inscrição Estadual da loja",
  loja_sem_serie: "série da nota",
  loja_sem_csc: "CSC da NFC-e",
  cliente_cnpj_sem_endereco: "endereço completo do cliente",
  os_com_desconto: "OS sem desconto",
  pagamento_indefinido: "uma forma de pagamento única na OS",
};

export const textosPendencias = (s: SituacaoNotaProdutos): string[] =>
  s.pendencias.map((p) => (p.itens?.length ? `${FALTA[p.codigo]} (${p.itens.join(", ")})` : FALTA[p.codigo]));

/** Aceite da versão ATUAL dos termos. Lança se a leitura falhar (quem chama recusa). */
export async function termosAceitos(deps: Pick<DependenciasFiscais, "db">, userId: string): Promise<boolean> {
  const atual = { versao: VERSAO_TERMOS_FISCAIS, hash: await hashTermos(TEXTO_TERMOS_FISCAIS) };
  const a = await deps.db.from("fiscal_aceites").select("versao,hash_sha256")
    .eq("user_id", userId).eq("versao", atual.versao).eq("hash_sha256", atual.hash).maybeSingle();
  if (a.error) throw new Error("fiscal_aceites indisponível");
  return aceiteVale(a.data, atual);
}

export interface DadosProdutosOS {
  situacao: SituacaoNotaProdutos;
  cliente: ClienteProdutos | null;
  perfis: Record<string, PerfilTributarioNota>;
}

/**
 * Lê tudo que a nota usa, SEMPRE do próprio usuário, e roda a regra "O que falta".
 * Qualquer erro de leitura lança: nunca emitir na dúvida.
 */
export async function lerDadosProdutos(deps: DependenciasFiscais, p: { userId: string; os: Linha; config: Linha; cscGuardado: boolean }): Promise<DadosProdutosOS> {
  const { userId, os, config } = p;
  const lista = async (q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Linha[]> => {
    const r = await q;
    if (r.error) throw new Error(r.error.message);
    return (r.data as Linha[] | null) ?? [];
  };

  let cliente: ClienteProdutos | null = null;
  if (os.cliente_id) {
    cliente = ((await lista(deps.db.from("clientes")
      .select("id,nome,cpf,cnpj,endereco,numero,complemento,bairro,cidade,estado,cep,inscricao_estadual")
      .eq("id", os.cliente_id).eq("user_id", userId)))[0] as ClienteProdutos | undefined) ?? null;
    // A OS aponta para um cliente que não dá para ler: sem ele o modelo (NFC-e × NF-e) seria chute.
    if (!cliente) throw new Error("cliente da OS não encontrado");
  }
  const loja = (await lista(deps.db.from("configuracoes_loja").select("estado,inscricao_estadual,created_at")
    .eq("user_id", userId).is("empresa_id", null).order("created_at", { ascending: true }).limit(1)))[0] ?? null;

  const ids = idsCadastroNotaProdutos(os.avarias);
  const cadastros: Record<string, CadastroFiscalItem> = {};
  const comXmlEntrada = new Set<string>();
  for (const [tabela, tipo, coluna, doTipo] of [["produtos", "produto", "produto_id", ids.produtos], ["pecas", "peca", "peca_id", ids.pecas]] as const) {
    if (doTipo.length === 0) continue;
    for (const l of await lista(deps.db.from(tabela).select("id,ncm,cest,unidade,perfil_tributario_id,tem_nota_entrada").in("id", doTipo).eq("user_id", userId))) {
      cadastros[chaveCadastro(tipo, String(l.id))] = {
        ncm: l.ncm as string | null,
        cest: l.cest as string | null,
        unidade: l.unidade as string | null,
        perfil_tributario_id: l.perfil_tributario_id as string | null,
        tem_nota_entrada: typeof l.tem_nota_entrada === "boolean" ? l.tem_nota_entrada : null,
      };
    }
    const xml = await lista(deps.db.from("compras_xml_itens").select(`${coluna},importacao_id`).in(coluna, doTipo));
    const importacoes = [...new Set(xml.map((x) => x.importacao_id).filter(Boolean))];
    if (importacoes.length === 0) continue;
    const validas = new Set((await lista(deps.db.from("compras_xml_importadas").select("id,status").in("id", importacoes).eq("user_id", userId)))
      .filter((i) => i.status !== "cancelada").map((i) => i.id));
    for (const x of xml) if (x[coluna] && validas.has(x.importacao_id)) comXmlEntrada.add(chaveCadastro(tipo, String(x[coluna])));
  }

  const idsPerfil = [...new Set([...Object.values(cadastros).map((c) => c.perfil_tributario_id), ...perfisLinhaNotaProdutos(os.avarias)])].filter(Boolean);
  const perfis: Record<string, PerfilTributarioNota> = {};
  if (idsPerfil.length > 0) {
    for (const l of await lista(deps.db.from("fiscal_perfis_tributarios")
      .select("id,ativo,validado_em,regime_tributario,cfop,csosn_cst,origem,pis_cofins,uf,tipo_item").in("id", idsPerfil))) {
      if (l.ativo === true && l.validado_em) perfis[String(l.id)] = l as unknown as PerfilTributarioNota;
    }
  }

  const situacao = situacaoNotaProdutosOS({
    avarias: os.avarias,
    cliente,
    cadastros,
    perfisValidados: new Set(Object.keys(perfis)),
    comXmlEntrada,
    config,
    loja,
    cscConfigurado: p.cscGuardado,
    emissao: { perfis, ufLoja: (loja?.estado as string | null) ?? null, pagamento: os },
  });
  return { situacao, cliente, perfis };
}
