// Nota de PRODUTOS da OS (fase 5C; produção no Fiscal 8): contrato do emissor para
// NFC-e e NF-e, montagem do corpo e textos em português. Sem rede nem banco.
//
// Campos conforme docs.spedy.com.br / openapi v1 (lidos em 2026-12-28):
//   POST /v1/consumer-invoices (NFC-e, modelo 65) e POST /v1/product-invoices
//   (NF-e, modelo 55): mesma forma de corpo. O AMBIENTE não vai na nota: é
//   settings.consumerInvoice / settings.productInvoice .environmentType da empresa.
//   integrationId (máx. 36) é idempotente por empresa, enquanto a nota não estiver
//   autorizada, denegada ou cancelada.
//   Crédito do Simples (CSOSN 101 e 201), em items[].taxes.icms (lido em 2026-12-29):
//   snCreditRate = alíquota em % [pCredSN]; snCreditAmount = valor em R$ [vCredICMSSN].
//   ICMS-ST (CSOSN 201 e 202), no mesmo bloco: baseTaxStModality [modBCST, 0 a 6],
//   baseTaxSt [vBCST], stRate [pICMSST] e stAmount [vICMSST]. Os totais (total.*) não
//   são enviados: a documentação diz que o valor da nota é calculado a partir dos itens.
//   Desconto (Fiscal 9): items[].discountAmount [vDesc], com totalAmount [vProd] bruto.
//   payments é uma lista, então aceita mais de uma forma; não existe campo de troco.
import { type ArquivoBaixado, INTEGRATION_ID_MAX, type NotaServicoEmissor, uuidDeterministico } from "./nfse.ts";
import {
  type ClienteNotaProdutos,
  creditoIcmsItem,
  CSOSN_COM_CREDITO,
  CSOSN_COM_ST,
  type DadosFiscaisItemNota,
  type ItemNotaProdutosOS,
  type ModeloNotaProdutos,
  type PagamentoNota,
  type PerfilTributarioNota,
} from "./notaProdutosOS.ts";
import { apartirDe, cnpjValido, cpfValido } from "./reformaTributaria.ts";

/** Bloco consumerInvoice / productInvoice da empresa no emissor. O CSC nunca vem aqui: só se existe. */
export interface ConfigProdutosEmpresa {
  /** environmentType: "development" é homologação. */
  ambiente: string | null;
  serie: string | null;
  proximoNumero: number | null;
  /** ID do CSC (não é segredo). Só NFC-e. */
  tokenId: string | null;
  temCsc: boolean;
}

export interface NotaProdutosEmissor extends NotaServicoEmissor {
  serie: string | null;
  /** Chave de acesso (44 dígitos). */
  chave: string | null;
  /** Protocolo do CANCELAMENTO, quando houver (cancellation.protocol). */
  protocoloCancelamento?: string | null;
}

export interface AjusteProdutos {
  /** Usada só se o emissor ainda não tiver série. */
  serie: string;
  /** Só NFC-e. Token em claro: existe só durante o envio. */
  csc?: { tokenId: string; token: string };
}

/** Produção (Fiscal 8): numeração só na primeira configuração; CSC só na NFC-e. */
export interface AjusteProdutosProducao {
  numeracao?: { serie: string; proximoNumero: number };
  csc?: { tokenId: string; token: string };
}

export type ResultadoProdutosProducao =
  | { resultado: "configurada" }
  /** O emissor já está em produção, nesta série, com um número maior: nada foi gravado. */
  | { resultado: "numero_menor"; proximo: number }
  /** Pedido só do CSC, mas o bloco não está em produção: nada foi gravado. */
  | { resultado: "fora_de_producao" };

/** Emissor de NFC-e/NF-e de UM ambiente (spedyProdutos.ts). */
export interface ProvedorProdutos {
  /** Chave TITULAR (as rotas /companies recusam a da empresa). */
  lerConfig(modelo: ModeloNotaProdutos, empresaId: string, chaveTitular: string): Promise<ConfigProdutosEmpresa>;
  /**
   * Põe o bloco do modelo em homologação e, na NFC-e, grava o CSC. Mantém o resto do
   * bloco. "producao" = o bloco está em produção no emissor: nada é alterado.
   * O erro nunca carrega texto do emissor (poderia repetir o CSC).
   */
  configurar(modelo: ModeloNotaProdutos, empresaId: string, chaveTitular: string, ajuste: AjusteProdutos): Promise<"configurada" | "producao">;
  /**
   * Só no adaptador de PRODUÇÃO: põe o bloco do modelo em produção com a numeração e o
   * CSC, e RELÊ para conferir. Só com a trava de configurarProdutosProducao aberta.
   */
  configurarProducao(modelo: ModeloNotaProdutos, empresaId: string, chaveTitular: string, ajuste: AjusteProdutosProducao): Promise<ResultadoProdutosProducao>;
  /** Pedido de cancelamento (DELETE com { reason }). Assíncrono: pode voltar ainda "authorized". */
  cancelar(modelo: ModeloNotaProdutos, chaveEmpresa: string, notaId: string, motivo: string): Promise<NotaProdutosEmissor>;
  emitir(modelo: ModeloNotaProdutos, chaveEmpresa: string, corpo: Record<string, unknown>): Promise<NotaProdutosEmissor>;
  consultar(modelo: ModeloNotaProdutos, chaveEmpresa: string, notaId: string): Promise<NotaProdutosEmissor>;
  buscarPorIntegracao(modelo: ModeloNotaProdutos, chaveEmpresa: string, integrationId: string): Promise<NotaProdutosEmissor | null>;
  baixarXml(modelo: ModeloNotaProdutos, chaveEmpresa: string, notaId: string): Promise<ArquivoBaixado>;
  baixarPdf(modelo: ModeloNotaProdutos, chaveEmpresa: string, notaId: string): Promise<ArquivoBaixado>;
  /** XML do evento de cancelamento; null se o emissor não tiver (Fiscal 7, D). */
  baixarXmlCancelamento?(modelo: ModeloNotaProdutos, chaveEmpresa: string, notaId: string): Promise<ArquivoBaixado | null>;
}

// ---------------------------------------------------------------------------
// integrationId (nunca igual ao da NFS-e da mesma OS)
// ---------------------------------------------------------------------------

export const integrationIdProdutos = (modelo: ModeloNotaProdutos, osId: string, tentativa: number): Promise<string> => {
  if (!osId || !Number.isInteger(tentativa) || tentativa < 1) throw new Error("integrationIdProdutos: entrada inválida");
  return uuidDeterministico(`produtos:${modelo}:${osId.toLowerCase()}:${tentativa}`);
};

/** O que a linha de notas_fiscais USOU (gravado antes do envio); sem ele, a conta pela tentativa. */
export async function integrationIdDaNotaProdutos(nota: Record<string, unknown>): Promise<string> {
  const enviado = (nota.payload_enviado as Record<string, unknown> | null | undefined)?.integrationId;
  if (typeof enviado === "string" && enviado.length > 0 && enviado.length <= INTEGRATION_ID_MAX) return enviado;
  return await integrationIdProdutos(nota.tipo === "nfe" ? "nfe" : "nfce", String(nota.origem_id ?? ""), Number(nota.tentativa ?? 1));
}

// ---------------------------------------------------------------------------
// Corpo da nota
// ---------------------------------------------------------------------------

/** Com data de emissão a partir daqui, PIS/COFINS no corpo é recusado (SPD008): some da nota. */
export const DATA_SEM_PIS_COFINS = "2027-03-01";
export const NATUREZA_OPERACAO = "Venda de mercadoria";

export interface ClienteProdutos extends ClienteNotaProdutos {
  nome?: string | null;
  complemento?: string | null;
}

export interface DadosNotaProdutos {
  integrationId: string;
  modelo: ModeloNotaProdutos;
  /** ISO do instante do envio. */
  emitidaEm: string;
  /** YYYY-MM-DD de Brasília. */
  dia: string;
  cliente: ClienteProdutos | null;
  itens: ItemNotaProdutosOS[];
  /** Mesma ordem de `itens`. */
  fiscais: DadosFiscaisItemNota[];
  perfis: Record<string, PerfilTributarioNota>;
  /** Uma ou mais formas; a soma tem de ser o total da nota. */
  pagamentos: PagamentoNota[];
}

const digitos = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const texto = (v: unknown) => String(v ?? "").trim();
const arredonda = (v: number, casas: number) => Number(v.toFixed(casas));

function destinatario(modelo: ModeloNotaProdutos, c: ClienteProdutos | null): Record<string, unknown> | null {
  const nome = texto(c?.nome).slice(0, 60);
  if (modelo === "nfe") {
    const doc = [c?.cnpj, c?.cpf].find((d) => cnpjValido(d));
    if (!c || !doc || !nome) throw new Error("NF-e sem destinatário");
    const ie = digitos(c.inscricao_estadual);
    const endereco: Record<string, unknown> = {
      street: texto(c.endereco).slice(0, 60),
      number: texto(c.numero).slice(0, 60),
      district: texto(c.bairro).slice(0, 60),
      postalCode: digitos(c.cep),
      city: { name: texto(c.cidade), state: texto(c.estado).toUpperCase() },
    };
    if (texto(c.complemento)) endereco.additionalInformation = texto(c.complemento).slice(0, 60);
    return { name: nome, federalTaxNumber: digitos(doc), ...(ie ? { stateTaxNumber: ie } : {}), address: endereco };
  }
  // NFC-e: identifica só com CPF válido; sem ele, consumidor não identificado (sem receiver).
  return nome && cpfValido(c?.cpf) ? { name: nome, federalTaxNumber: digitos(c?.cpf) } : null;
}

/**
 * Corpo do POST. Só recebe dados já conferidos (situacaoNotaProdutosOS sem pendência);
 * se faltar algo, lança em vez de completar. Série e número são os da empresa no emissor.
 */
export function montarCorpoProdutos(d: DadosNotaProdutos): Record<string, unknown> {
  if (d.itens.length === 0 || d.itens.length !== d.fiscais.length) throw new Error("itens e dados fiscais não batem");
  const comPisCofins = !apartirDe(d.dia, DATA_SEM_PIS_COFINS);
  const items = d.itens.map((item, i) => {
    const f = d.fiscais[i];
    const p = f.perfilId ? d.perfis[f.perfilId] : undefined;
    if (!p || !p.cfop || !p.csosn_cst || !p.origem || !p.pis_cofins || !f.ncm || !f.unidade) throw new Error("item sem dado fiscal");
    const credito = creditoIcmsItem(p, item.valor);
    if (CSOSN_COM_CREDITO.includes(p.csosn_cst) && !credito) throw new Error("item sem alíquota de crédito");
    const st = CSOSN_COM_ST.includes(p.csosn_cst) ? item.icmsSt : null;
    if (CSOSN_COM_ST.includes(p.csosn_cst) && !st) throw new Error("item sem valores do ICMS-ST");
    // Com desconto (venda do PDV), unitário e total vão BRUTOS e o desconto no campo próprio.
    const desconto = item.desconto ?? 0;
    const bruto = arredonda(item.valor + desconto, 2);
    const unitario = arredonda(bruto / item.quantidade, 10);
    return {
      code: (item.pecaOrigemId ?? item.id).slice(0, 60),
      description: item.nome.slice(0, 120),
      ncm: f.ncm,
      ...(f.cest ? { cest: f.cest } : {}),
      cfop: Number(p.cfop),
      unit: f.unidade.toUpperCase(),
      quantity: item.quantidade,
      unitAmount: unitario,
      unitTax: f.unidade.toUpperCase(),
      quantityTax: item.quantidade,
      unitTaxAmount: unitario,
      totalAmount: bruto,
      ...(desconto > 0 ? { discountAmount: desconto } : {}),
      taxes: {
        icms: {
          origin: Number(p.origem),
          csosn: Number(p.csosn_cst),
          ...(st ? { baseTaxStModality: st.modalidade, baseTaxSt: st.base, stRate: st.aliquota, stAmount: st.valor } : {}),
          ...(credito ? { snCreditRate: credito.aliquota, snCreditAmount: credito.valor } : {}),
        },
        ...(comPisCofins ? { pis: { cst: Number(p.pis_cofins) }, cofins: { cst: Number(p.pis_cofins) } } : {}),
      },
    };
  });
  const centavos = (lista: { valor: number }[]) => lista.reduce((t, x) => t + Math.round(x.valor * 100), 0);
  if (d.pagamentos.length === 0 || centavos(d.pagamentos) !== centavos(d.itens)) throw new Error("pagamento não fecha com os itens");
  const receiver = destinatario(d.modelo, d.cliente);
  return {
    integrationId: d.integrationId,
    issue: true,
    sendEmailToCustomer: false,
    effectiveDate: d.emitidaEm,
    operationNature: NATUREZA_OPERACAO,
    isFinalCustomer: true,
    ...(receiver ? { receiver } : {}),
    payments: d.pagamentos.map((p) => ({ method: p.metodo, amount: p.valor })),
    items,
  };
}

// ---------------------------------------------------------------------------
// Textos
// ---------------------------------------------------------------------------

/** Tira do texto do emissor CPF/CNPJ (com ou sem pontuação) e os textos pedidos (ex.: nome do cliente). */
export function semDadosPessoais(bruto: string | null | undefined, ocultar: (string | null | undefined)[] = []): string | null {
  if (!bruto) return null;
  let t = bruto;
  for (const o of ocultar) {
    const alvo = texto(o);
    if (alvo.length >= 3) t = t.split(alvo).join("[oculto]");
  }
  return t.replace(/\d[\d.\-/]*\d/g, (m) => ([11, 14].includes(digitos(m).length) ? "[documento]" : m)).slice(0, 500);
}

export const MOTIVO_GENERICO_PRODUTOS =
  "A Secretaria da Fazenda recusou a nota. Confira os dados fiscais dos itens com seu contador e tente de novo.";

/** A primeira regra que casar vence. Ampliar com rejeições reais da homologação. */
const REGRAS: { codigo?: string; palavras?: RegExp; mensagem: string; producao?: string }[] = [
  { codigo: "SPD003", mensagem: "O emissor recusou os dados antes de enviar. Confira os dados fiscais dos itens e do cliente." },
  { codigo: "SPD004", mensagem: "Esta nota já estava autorizada no emissor. Clique em Consultar situação." },
  { codigo: "SPD999", mensagem: "O emissor não conseguiu falar com a Secretaria da Fazenda. Clique em Consultar situação em alguns minutos." },
  { palavras: /\bcsc\b|qr-?\s?code|tokenid/, mensagem: "O CSC da NFC-e foi recusado. Confira o ID e o código do ambiente de teste (homologação) na tela Fiscal.",
    producao: "O CSC da NFC-e foi recusado. Confira o ID e o código do ambiente de PRODUÇÃO na tela Fiscal, iguais aos do portal da Sefaz." },
  { palavras: /certificad/, mensagem: "Houve um problema com o certificado digital. Confira o certificado na tela Fiscal." },
  { palavras: /\bcest\b/, mensagem: "O CEST de um item foi recusado ou está faltando. Preencha o CEST no cadastro da peça ou do produto com seu contador." },
  { palavras: /\bncm\b/, mensagem: "O NCM de um item foi recusado. Confira o código no cadastro com seu contador." },
  { palavras: /\bcfop\b/, mensagem: "O CFOP do perfil tributário foi recusado para esta venda. Confira o perfil do item com seu contador." },
  { palavras: /substituicao tributaria|icms.?st\b/, mensagem: "Os valores do ICMS-ST foram recusados. Confira base, alíquota e valor do item com seu contador." },
  { palavras: /csosn|\bcst\b/, mensagem: "O código de imposto do perfil tributário (CSOSN, PIS ou COFINS) foi recusado. Confira o perfil do item com seu contador." },
  { palavras: /duplicidade|duplicad/, mensagem: "A numeração da nota já foi usada. Ajuste a sequência no painel do emissor e tente de novo." },
  { palavras: /(inscricao estadual|\bie\b).*emitente|emitente.*(inscricao estadual|\bie\b|credenciad|habilitad)/, mensagem: "A Inscrição Estadual da loja foi recusada ou não está habilitada para esta nota. Confira com seu contador." },
  { palavras: /destinatari/, mensagem: "Os dados do cliente foram recusados. Confira nome, documento, Inscrição Estadual e endereço no cadastro do cliente." },
  { palavras: /emitente.*(habilitad|credenciad|autorizad)|nao (habilitad|credenciad)/, mensagem: "A loja não está habilitada na Secretaria da Fazenda para este tipo de nota. Peça ao seu contador para conferir o credenciamento." },
  { palavras: /\b(gtin|ean)\b/, mensagem: "O código de barras de um item foi recusado. Confira o cadastro do item." },
  { palavras: /data.*emissao|horario de emissao/, mensagem: "A data ou o horário da nota foi recusado. Tente emitir de novo; se continuar, fale com o suporte." },
  { palavras: /(total|somatorio).*(difere|diferente|invalid)/, mensagem: "Os valores da nota não fecharam para a Secretaria da Fazenda. Confira os itens e o pagamento." },
  { palavras: /pagamento/, mensagem: "A forma de pagamento da nota foi recusada. Confira o pagamento." },
];

const semAcento = (v: unknown) => texto(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function traduzirMotivoProdutos(m: { codigo?: string | null; mensagem?: string | null; producao?: boolean }): string {
  const t = semAcento(m.mensagem);
  const codigo = texto(m.codigo).toUpperCase();
  const regra = REGRAS.find((r) => (r.codigo && r.codigo === codigo) || (r.palavras && t && r.palavras.test(t)));
  return (m.producao && regra?.producao) || regra?.mensagem || MOTIVO_GENERICO_PRODUTOS;
}

export const MOTIVO_GENERICO_CANCELAMENTO =
  "O cancelamento foi recusado. O cancelamento tem prazo e regras da Sefaz; se a dúvida continuar, fale com seu contador.";

/** Texto igual em src/lib/fiscal/prazoCancelamento.ts (a tela o traduz): se mudar um, mude o outro. */
export const MSG_PRAZO_ENCERRADO_SEFAZ =
  "Prazo de cancelamento encerrado. O prazo da Sefaz para cancelar esta nota já passou. Fale com seu contador.";

/** cStat da Sefaz para "Prazo de cancelamento superior ao previsto na legislação". */
const CODIGOS_PRAZO = ["501", "220"];
/** O mesmo código dentro do texto: "Rejeição 501: ...", "cStat 501" ou "501 - ..." no começo de um trecho. */
const CODIGO_PRAZO_NO_TEXTO = /(rejeicao|cstat|codigo)\W{0,4}(501|220)\b|(^|\| )\s*(501|220)\s*([-:|]|$)/;

const recusaPorPrazo = (texto: string, codigos: (string | null | undefined)[]) =>
  codigos.some((c) => CODIGOS_PRAZO.includes(String(c ?? "").trim())) || CODIGO_PRAZO_NO_TEXTO.test(texto) ||
  /prazo|intempestiv|extemporane/.test(texto);

/** Recusa do CANCELAMENTO: primeiro o código da Sefaz; sem ele, o texto devolvido. */
export function traduzirRecusaCancelamento(mensagem: string | null | undefined, codigos: (string | null | undefined)[] = []): string {
  const t = semAcento(mensagem);
  if (recusaPorPrazo(t, codigos)) return MSG_PRAZO_ENCERRADO_SEFAZ;
  if (/contingenc/.test(t)) return "Esta nota ainda está em contingência e só pode ser cancelada depois da autorização definitiva. Consulte a situação mais tarde.";
  if (/circulacao|mdf-?e|ct-?e|vinculad/.test(t)) return "A Sefaz não deixa cancelar esta nota porque ela já tem outro registro ligado a ela. Fale com seu contador.";
  if (/justificativa|motivo/.test(t)) return "O motivo do cancelamento foi recusado. Escreva o motivo com mais detalhes e tente de novo.";
  if (/certificad/.test(t)) return "Houve um problema com o certificado digital. Confira o certificado na tela Fiscal.";
  return MOTIVO_GENERICO_CANCELAMENTO;
}

/**
 * Texto da recusa de um cancelamento já pedido, quando o emissor mantém a nota autorizada
 * e explica no processamento. null = sem recusa reconhecível (continua aguardando).
 */
export function recusaDeCancelamento(r: { codigoProcessamento: string | null; mensagemProcessamento: string | null }): string | null {
  const t = semAcento(r.mensagemProcessamento);
  if (CODIGOS_PRAZO.includes(texto(r.codigoProcessamento))) return MSG_PRAZO_ENCERRADO_SEFAZ;
  if (texto(r.codigoProcessamento).toUpperCase() === "SPD002" || !/cancel/.test(t) || !/rejei|recusad|prazo|nao (permitid|autorizad)/.test(t)) return null;
  return traduzirRecusaCancelamento(r.mensagemProcessamento);
}
