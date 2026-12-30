/**
 * Abas e seções da tela Configurações (/configuracoes?aba=...&secao=...): quais
 * existem, quem vê cada uma e para onde vão as rotas antigas do Fiscal. Sem
 * React nem navegador (testado em scripts/testes-config-abas/).
 *
 * Nada aqui libera acesso: cada seção segue a MESMA regra da tela de onde veio.
 * As que vieram do PDV, de Vendas, da OS e de Produtos exigem também o módulo de
 * origem; sem isso, um funcionário só com "Configurações" passaria a vê-las.
 */

import { ROTA_NOTAS_FISCAIS } from "../fiscal/listaNotas.ts";

export const ROTA_CONFIGURACOES = "/configuracoes";

export const SECOES_POR_ABA = {
  loja: ["perfil", "logo", "aparencia", "cores", "numeracao"],
  fiscal: ["acesso", "ativacao", "empresa", "csc", "perfis"],
  vendas: ["recibo", "layout", "taxas", "ao-fechar", "estoque"],
  conta: ["notificacoes", "permissoes", "exportacao"],
} as const;

export type AbaConfiguracoes = keyof typeof SECOES_POR_ABA;
export type SecaoConfiguracoes = (typeof SECOES_POR_ABA)[AbaConfiguracoes][number];

export const ABAS_CONFIGURACOES = Object.keys(SECOES_POR_ABA) as AbaConfiguracoes[];

/** Seção aberta ao entrar na aba sem dizer qual. Fiscal: a tela que o menu "Fiscal" abria. */
const SECAO_INICIAL: Record<AbaConfiguracoes, SecaoConfiguracoes> = {
  loja: "perfil",
  fiscal: "empresa",
  vendas: "recibo",
  conta: "notificacoes",
};

/** Outros nomes aceitos na URL para a mesma seção. */
const APELIDOS = new Map<string, SecaoConfiguracoes>([["certificado", "empresa"]]);

/** true/false = decidido; null = ainda carregando. */
type Acesso = boolean | null;

export interface AcessosConfiguracoes {
  /** useFiscalVisivelStatus */
  fiscal: Acesso;
  /** Sem o fiscal, mas com o aviso do plano ou o modo só consulta (useModoFiscal). Ausente = não. */
  fiscalResumo?: boolean;
  /** Pode abrir a tela de origem (plano do dono ou módulo liberado ao funcionário). */
  pdv: boolean;
  vendas: boolean;
  os: boolean;
  produtos: boolean;
  /** useNotaVendaDisponivel().disponivel */
  notaVenda: boolean;
  /** Dono da loja com a tabela configuracao_estoque disponível (useConfiguracaoEstoque). */
  estoqueBaixo: Acesso;
}

function acessoDaSecao(secao: SecaoConfiguracoes, a: AcessosConfiguracoes): Acesso {
  switch (secao) {
    case "acesso":
      return a.fiscal === null ? null : !a.fiscal && a.fiscalResumo === true;
    case "ativacao":
    case "empresa":
    case "csc":
    case "perfis":
      return a.fiscal;
    case "layout":
      return a.pdv || a.vendas;
    case "taxas":
      return a.pdv || a.os;
    case "ao-fechar":
      return a.pdv && a.notaVenda;
    case "estoque":
      return a.produtos && a.estoqueBaixo;
    default:
      return true; // já estavam em Configurações: quem abre a tela vê
  }
}

export function secoesVisiveis(aba: AbaConfiguracoes, acessos: AcessosConfiguracoes): SecaoConfiguracoes[] {
  return (SECOES_POR_ABA[aba] as readonly SecaoConfiguracoes[]).filter((s) => acessoDaSecao(s, acessos) === true);
}

/** Aba sem nenhuma seção visível some. */
export function abasVisiveis(acessos: AcessosConfiguracoes): AbaConfiguracoes[] {
  return ABAS_CONFIGURACOES.filter((aba) => secoesVisiveis(aba, acessos).length > 0);
}

export type LocalConfiguracoes =
  | { situacao: "ok"; aba: AbaConfiguracoes; secao: SecaoConfiguracoes }
  | { situacao: "carregando" }
  /** Pediu o Fiscal sem ter acesso: vai para o Dashboard, como as rotas antigas faziam. */
  | { situacao: "negado" };

const ehAba = (v: string | null): v is AbaConfiguracoes => (ABAS_CONFIGURACOES as string[]).includes(v ?? "");

/** Onde a URL aponta, já considerando o que a pessoa pode ver. */
export function localDaUrl(params: URLSearchParams, acessos: AcessosConfiguracoes): LocalConfiguracoes {
  const pedida = params.get("secao");
  const secao = pedida === null ? null : APELIDOS.get(pedida) ?? pedida;
  const abaPedida = params.get("aba");
  const abaDaSecao = ABAS_CONFIGURACOES.find((a) => (SECOES_POR_ABA[a] as readonly string[]).includes(secao ?? ""));
  const aba: AbaConfiguracoes = ehAba(abaPedida) ? abaPedida : abaDaSecao ?? "loja";
  const valida = abaDaSecao === aba ? (secao as SecaoConfiguracoes) : null;

  const alvo = valida ?? SECAO_INICIAL[aba];
  const acesso = acessoDaSecao(alvo, acessos);
  if (acesso === null) return { situacao: "carregando" };
  if (acesso) return { situacao: "ok", aba, secao: alvo };
  if (aba === "fiscal" && secoesVisiveis("fiscal", acessos).length === 0) return { situacao: "negado" };
  return { situacao: "ok", aba, secao: secaoInicial(aba, acessos) };
}

/** Seção que abre ao tocar na aba (a inicial ou, se a pessoa não a vê, a primeira que vê). */
export function secaoInicial(aba: AbaConfiguracoes, acessos: AcessosConfiguracoes): SecaoConfiguracoes {
  const visiveis = secoesVisiveis(aba, acessos);
  return visiveis.includes(SECAO_INICIAL[aba]) ? SECAO_INICIAL[aba] : visiveis[0];
}

/** Parâmetros com a aba/seção trocadas; os outros (ex.: ?lang=es) ficam. */
export function paramsDoLocal(atuais: URLSearchParams, aba: AbaConfiguracoes, secao?: SecaoConfiguracoes): URLSearchParams {
  const novos = new URLSearchParams(atuais);
  novos.set("aba", aba);
  if (secao) novos.set("secao", secao);
  else novos.delete("secao");
  return novos;
}

/** Link para uma aba/seção. */
export function linkConfiguracoes(aba: AbaConfiguracoes, secao?: SecaoConfiguracoes): string {
  return `${ROTA_CONFIGURACOES}?${paramsDoLocal(new URLSearchParams(), aba, secao)}`;
}

/** A importação de XML de compra saiu daqui para Notas fiscais › Entrada. */
const XML_COMPRA = "xml-compra";

/** Rotas que existiam antes das abas e a seção que cada uma abre agora. */
export const ROTAS_ANTIGAS = {
  "/configuracoes/fiscal": "empresa",
  "/configuracoes/fiscal/ativacao": "ativacao",
  "/configuracoes/fiscal/xml-compra": XML_COMPRA,
} as const satisfies Record<string, SecaoConfiguracoes | typeof XML_COMPRA>;

/** Destino de uma rota antiga: mantém os outros parâmetros e a âncora. */
export function destinoRotaAntiga(secao: SecaoConfiguracoes | typeof XML_COMPRA, search: string, hash: string) {
  const params = new URLSearchParams(search);
  if (secao !== XML_COMPRA) return { pathname: ROTA_CONFIGURACOES, search: `?${paramsDoLocal(params, "fiscal", secao)}`, hash };
  params.delete("secao");
  params.set("aba", "entrada");
  return { pathname: ROTA_NOTAS_FISCAIS, search: `?${params}`, hash };
}

/** /configuracoes?aba=fiscal&secao=xml-compra (link de quando a seção existia): para onde vai agora. null = não é ela. */
export function destinoSecaoXmlCompra(search: string, hash: string) {
  const params = new URLSearchParams(search);
  const aba = params.get("aba");
  if (params.get("secao") !== XML_COMPRA || (ehAba(aba) && aba !== "fiscal")) return null;
  return destinoRotaAntiga(XML_COMPRA, search, hash);
}
