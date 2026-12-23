// Regras puras da NFS-e da OS (fase 4): o que entra na nota, quem é o tomador,
// quando bloquear por ISS retido, pré-requisitos e tradução do motivo de
// rejeição. Sem rede nem banco (testadas em nfseRegras.test.ts).
import { codigoTributacaoNacionalValido } from "./nfse.ts";
import { documentoTomadorValido } from "./reformaTributaria.ts";

// ---------------------------------------------------------------------------
// Mão de obra da OS
// ---------------------------------------------------------------------------

/**
 * Mesma regra de src/lib/ordemServico/totaisPecasOS.ts (duplicada aqui porque a
 * Edge Function não importa de src/): com `peca_repassada`, `preco` é SÓ a mão de
 * obra (a peça é cobrada pelo custo). Sem a flag e sem peça vinculada, `preco` é o
 * serviço inteiro. Sem a flag e COM peça vinculada (regra antiga), o preço tem a
 * peça embutida e não dá para separar: bloqueia em vez de adivinhar.
 * Peças/produtos (produtos_utilizados) são ICMS e nunca entram na NFS-e.
 */
interface LinhaServico {
  nome?: unknown;
  preco?: unknown;
  quantidade?: unknown;
  peca_id?: unknown;
  peca_valor?: unknown;
  peca_repassada?: unknown;
}

export type ResultadoMaoDeObra =
  | { ok: true; valor: number; linhas: { nome: string; quantidade: number; valor: number }[] }
  | { ok: false; motivo: "sem_mao_de_obra" | "peca_embutida" | "desconto" };

const numero = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export function maoDeObraDaOS(avarias: unknown): ResultadoMaoDeObra {
  const a = (avarias && typeof avarias === "object" ? avarias : {}) as {
    servicos_realizados?: unknown;
    dados_pagamento?: { desconto?: unknown } | null;
  };
  const servicos = Array.isArray(a.servicos_realizados) ? (a.servicos_realizados as LinhaServico[]) : [];
  const linhas: { nome: string; quantidade: number; valor: number }[] = [];
  for (const s of servicos) {
    if (!s || typeof s !== "object") continue;
    const temPeca = !!s.peca_id || numero(s.peca_valor) > 0;
    if (temPeca && s.peca_repassada !== true) return { ok: false, motivo: "peca_embutida" };
    const valor = numero(s.preco);
    if (valor <= 0) continue;
    const qtd = Math.max(1, Math.trunc(numero(s.quantidade)) || 1);
    // Nome vazio fica vazio: descricaoDoServico decide o texto (descrição padrão).
    linhas.push({ nome: String(s.nome ?? "").trim(), quantidade: qtd, valor });
  }
  const valor = Math.round(linhas.reduce((t, l) => t + l.valor, 0) * 100) / 100;
  if (valor <= 0) return { ok: false, motivo: "sem_mao_de_obra" };
  // Desconto da OS vale para o total (serviço + peças): nesta fase não rateamos.
  if (numero(a.dados_pagamento?.desconto) > 0) return { ok: false, motivo: "desconto" };
  return { ok: true, valor, linhas };
}

/** Descrição usada quando a OS não tem número nem serviço com nome (sem dados do cliente). */
export const DESCRICAO_PADRAO_SERVICO = "Serviço de conserto e manutenção de aparelho";

/**
 * Discriminação do serviço: número da OS e os serviços com nome (sem dados do cliente).
 * A descrição é obrigatória na NFS-e: sem nenhum serviço com nome, entra `padrao`
 * no lugar dos serviços ("OS 12 - <padrão>", ou só "<padrão>" sem número).
 * `padrao` = DESCRICAO_PADRAO_SERVICO; o parâmetro existe só para o teste do bloqueio.
 */
export function descricaoDoServico(
  numeroOs: unknown,
  linhas: { nome: string; quantidade: number }[],
  padrao: string = DESCRICAO_PADRAO_SERVICO,
): string {
  const itens = linhas
    .map((l) => ({ nome: String(l.nome ?? "").trim(), quantidade: l.quantidade }))
    .filter((l) => l.nome)
    .map((l) => (l.quantidade > 1 ? `${l.nome} (x${l.quantidade})` : l.nome))
    .join("; ");
  const os = String(numeroOs ?? "").trim();
  const servicos = itens || padrao.trim();
  return (os && servicos ? `OS ${os} - ${servicos}` : servicos).slice(0, 2000);
}

// ---------------------------------------------------------------------------
// Tomador e ISS retido
// ---------------------------------------------------------------------------

export interface ClienteOS {
  nome?: unknown;
  cpf?: unknown;
  cnpj?: unknown;
  cidade?: unknown;
  estado?: unknown;
}

const digitos = (v: unknown) => (typeof v === "string" ? v.replace(/\D/g, "") : "");

/** Tomador com nome e CPF/CNPJ do cadastro; null sem nome ou sem documento válido (dígitos verificadores). */
export function tomadorDoCliente(c: ClienteOS | null): { nome: string; documento: string; tipo: "cpf" | "cnpj" } | null {
  if (!c) return null;
  const nome = String(c.nome ?? "").trim();
  if (!nome) return null;
  const cnpj = digitos(c.cnpj);
  const cpf = digitos(c.cpf);
  // Ordem de preferência; só vale documento com dígitos verificadores certos
  // (inválido não vai ao emissor: antes de 2027 a nota sai sem tomador).
  const candidatos: [string, "cpf" | "cnpj"][] = [[cnpj, "cnpj"], [cpf, cpf.length === 14 ? "cnpj" : "cpf"]];
  for (const [documento, tipo] of candidatos) {
    if (documentoTomadorValido(documento)) return { nome: nome.slice(0, 115), documento, tipo };
  }
  return null;
}

const normalizado = (v: unknown) =>
  String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * OS da matriz: empresa_id null (conta sem multiempresa / gravação antiga) OU
 * igual ao id da matriz do dono (resolverLojaGravacao grava o id da matriz
 * quando o dono não escolhe filial). Qualquer outro id é filial. Falha fechada:
 * empresa_id preenchido e matriz desconhecida (null) = não é da matriz.
 */
export function osEhDaMatriz(empresaIdOs: unknown, matrizId: string | null): boolean {
  if (empresaIdOs === null || empresaIdOs === undefined) return true;
  return matrizId !== null && empresaIdOs === matrizId;
}

/**
 * Decisão de 2026-12-16: tomador CNPJ do MESMO município da loja pode ter ISS
 * retido -> não emitir. Cidade/UF do cliente ou da loja desconhecida também
 * bloqueia. CPF ou sem documento: segue.
 */
export function issPodeSerRetido(
  tomador: { tipo: "cpf" | "cnpj" } | null,
  cliente: ClienteOS | null,
  loja: { cidade?: unknown; estado?: unknown } | null,
): boolean {
  if (!tomador || tomador.tipo !== "cnpj") return false;
  const cc = normalizado(cliente?.cidade);
  const cu = normalizado(cliente?.estado);
  const lc = normalizado(loja?.cidade);
  const lu = normalizado(loja?.estado);
  if (!cc || !cu || !lc || !lu) return true;
  return cc === lc && cu === lu;
}

// ---------------------------------------------------------------------------
// Pré-requisitos (seção "NFS-e (serviço)" da tela Fiscal)
// ---------------------------------------------------------------------------

/** Lista do que falta, em português. Vazia = pode emitir. hoje = YYYY-MM-DD de Brasília. */
export function pendenciasNfse(c: Record<string, unknown>, hoje: string): string[] {
  const falta: string[] = [];
  const texto = (k: string) => String(c[k] ?? "").trim();
  if (!c.spedy_company_id) falta.push("Conectar a loja ao emissor");
  const validade = texto("certificado_validade");
  if (c.certificado_status !== "valido" || (validade && validade < hoje)) falta.push("Certificado digital válido");
  if (!texto("regime_tributario")) falta.push("Regime tributário");
  if (!codigoTributacaoNacionalValido(texto("nfse_codigo_tributacao_nacional"))) falta.push("Código de tributação nacional (6 dígitos)");
  if (c.regime_tributario === "simples_nacional" && !(Number(c.nfse_aliquota_simples) > 0)) {
    falta.push("Alíquota do Simples Nacional sobre serviços (%)");
  }
  if (c.nfse_revisado_contador !== true) falta.push("Marcar que o contador revisou os dados da NFS-e");
  return falta;
}

// ---------------------------------------------------------------------------
// Motivo de rejeição -> português simples
// ---------------------------------------------------------------------------

export const MOTIVO_GENERICO = "A prefeitura recusou a nota. Veja o detalhe e corrija o cadastro.";
export const MOTIVO_DOCUMENTO_TOMADOR = "Informe o CPF ou CNPJ do cliente na OS e tente de novo.";
export const MOTIVO_INSCRICAO_MUNICIPAL =
  "Para este município o Emissor Nacional não aceita a inscrição municipal da empresa. Remova a inscrição municipal do cadastro da empresa no painel da Spedy e tente de novo.";
export const MOTIVO_ATIVIDADE_SIMPLES =
  "A nota foi recusada por falta da atividade do Simples Nacional. Configure a atividade do Simples Nacional da sua loja na tela Fiscal (confirme com seu contador).";

/**
 * Tabela inicial (ampliar com rejeições reais do homologação). Casa por código
 * (SPDxxx documentados pela Spedy em "Erros e rejeições") e por palavras do texto.
 * A ordem importa: a primeira regra que casar vence.
 */
const MOTIVO_DADOS_CLIENTE = "Os dados do cliente foram recusados. Confira o nome e o CPF ou CNPJ no cadastro do cliente.";

/**
 * Regras que vencem até a do tomador ausente: o texto cita CNPJ, mas do emitente.
 * E0041 (Emissor Nacional): "O município emissor não corresponde ao município do
 * emitente MEI ou ME/EPP no CNPJ."
 */
const REGRAS_PRIORITARIAS: { codigo?: string; palavras?: RegExp; mensagem: string }[] = [
  {
    codigo: "E0041",
    palavras: /municipio emissor nao corresponde/,
    mensagem: "O município da empresa no emissor não confere com o município do CNPJ. Ajuste o endereço da empresa no painel da Spedy.",
  },
  // E0120 real (Araras, 2026-12): "IM do prestador não deve ser informado" quando o
  // município não tem dados no CNC NFS-e. Resolvido limpando a inscrição municipal
  // no cadastro da empresa na Spedy.
  {
    codigo: "E0120",
    palavras: /(\bim\b|inscricao municipal) do prestador nao deve ser informad/,
    mensagem: MOTIVO_INSCRICAO_MUNICIPAL,
  },
  // Rejeição por falta da atividade do Simples Nacional (obrigatória desde 25/12/2026).
  {
    palavras: /atividade do simples|simplesnacionalactivity|cativsn/,
    mensagem: MOTIVO_ATIVIDADE_SIMPLES,
  },
];

const REGRAS_MOTIVO: { codigo?: string; palavras?: RegExp; exceto?: RegExp; mensagem: string }[] = [
  { codigo: "SPD003", mensagem: "O emissor recusou os dados antes de enviar. Confira os códigos da NFS-e e a alíquota na tela Fiscal." },
  { codigo: "SPD004", mensagem: "Esta nota já estava autorizada no emissor. Clique em Atualizar status." },
  { codigo: "SPD005", mensagem: "O emissor não aceita este tipo de serviço ou operação neste município." },
  { codigo: "SPD999", mensagem: "O emissor não conseguiu falar com a prefeitura. Clique em Atualizar status em alguns minutos." },
  { palavras: /certificad/, mensagem: "Houve um problema com o certificado digital. Confira o certificado na tela Fiscal." },
  { palavras: /aliquota/, mensagem: "A alíquota foi recusada. Confira a alíquota do Simples Nacional com seu contador." },
  { palavras: /tributacao nacional|ctribnac|codigo de tributacao/, mensagem: "O código de tributação nacional foi recusado. Confira com seu contador na tela Fiscal." },
  { palavras: /\bnbs\b/, mensagem: "O código NBS foi recusado. Confira com seu contador na tela Fiscal." },
  { palavras: /(dps|rps|numero).*(utilizad|duplicad|ja existe|existente)/, mensagem: "A numeração da nota já foi usada. Ajuste a sequência no painel do emissor e tente de novo." },
  { palavras: /tomador|receiver/, mensagem: MOTIVO_DADOS_CLIENTE },
  // CPF/CNPJ sozinho só vira "dados do cliente" se o texto não falar do emitente.
  { palavras: /cpf|cnpj/, exceto: /emitente|prestador|emissor/, mensagem: MOTIVO_DADOS_CLIENTE },
];

export function traduzirMotivo(m: { codigo?: string | null; mensagem?: string | null; semTomador?: boolean }): string {
  const texto = normalizado(m.mensagem);
  const codigo = String(m.codigo ?? "").trim().toUpperCase();
  for (const r of REGRAS_PRIORITARIAS) {
    if ((r.codigo && r.codigo === codigo) || (r.palavras && texto && r.palavras.test(texto))) return r.mensagem;
  }
  // Decisão de 2026-12-16: nota sem receiver recusada por falta de tomador.
  // Só quando o texto fala do tomador; "cpf"/"cnpj" sozinhos podem ser do emitente.
  if (m.semTomador && /tomador|receiver/.test(texto)) return MOTIVO_DOCUMENTO_TOMADOR;
  for (const r of REGRAS_MOTIVO) {
    if (r.codigo && r.codigo === codigo) return r.mensagem;
    if (r.palavras && texto && r.palavras.test(texto) && !(r.exceto && r.exceto.test(texto))) return r.mensagem;
  }
  return MOTIVO_GENERICO;
}
