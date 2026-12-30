/**
 * Painel de liberação do fiscal no admin (Parte D, D7): regras puras.
 * Quem decide é o banco (RPCs fiscal_admin_*, só admin); aqui só a tela.
 */
import { FRANQUIA_SPEDY_MES, nivelFranquia, type NivelUso } from "./usoNotas";

/** Palavra que o admin digita para LIGAR a chave geral. */
export const PALAVRA_LIGAR = "LIGAR";

/** Ligar exige digitar LIGAR (maiúsculas, espaços nas pontas ignorados). Desligar só confirma. */
export function podeLigar(texto: string): boolean {
  return texto.trim() === PALAVRA_LIGAR;
}

export const LIMITE_MAXIMO_NOTAS = 100000;

export type LimiteDigitado =
  | { ok: true; valor: number | null }
  | { ok: false; erro: string };

/**
 * Limite digitado no campo. Vazio = sem limite próprio (usa o padrão) quando
 * `vazioVoltaAoPadrao`; senão (limite padrão) vazio é erro. Só inteiro de 0 a 100000.
 */
export function validarLimite(texto: string, vazioVoltaAoPadrao: boolean): LimiteDigitado {
  const t = texto.trim();
  if (t === "") {
    return vazioVoltaAoPadrao ? { ok: true, valor: null } : { ok: false, erro: "Informe um número." };
  }
  if (!/^\d+$/.test(t)) return { ok: false, erro: "Use só números inteiros." };
  const n = Number(t);
  if (n > LIMITE_MAXIMO_NOTAS) return { ok: false, erro: `No máximo ${LIMITE_MAXIMO_NOTAS}.` };
  return { ok: true, valor: n };
}

export interface ResumoFranquia {
  total: number;
  franquia: number;
  percentual: number;
  nivel: NivelUso;
}

/** Soma de todas as lojas contra a franquia da Spedy (alerta a partir de 80%). */
export function resumoFranquia(usos: { usadas: number }[], franquia = FRANQUIA_SPEDY_MES): ResumoFranquia {
  const total = usos.reduce((s, u) => s + (Number.isFinite(u.usadas) && u.usadas > 0 ? u.usadas : 0), 0);
  return {
    total,
    franquia,
    percentual: Math.floor((total * 100) / franquia),
    nivel: nivelFranquia(total, franquia),
  };
}

/** Lojas com número próprio (inclusive 0): continuam limitadas mesmo com o padrão sem limite. */
export const lojasComLimiteProprio = (lojas: { limite_notas_mes: number | null }[]): number =>
  lojas.filter((l) => l.limite_notas_mes !== null).length;

/** "3 lojas têm limite próprio e continuam limitadas."; null quando não há nenhuma. */
export function avisoLimiteProprio(quantas: number): string | null {
  if (quantas === 0) return null;
  return quantas === 1 ? "1 loja tem limite próprio e continua limitada." : `${quantas} lojas têm limite próprio e continuam limitadas.`;
}

/** O que o banco grava em `detalhe` ao marcar "sem limite" (migration 20270101120000). */
const DETALHE_SEM_LIMITE = "sem limite";

/** O que o banco grava em `detalhe` ao decidir a nota de produtos (migration 20270105120000). */
const DETALHE_PRODUTOS = "produtos: ";

/** Vagas de teste e franquia (migration 20270110140000): "teste, externas: N, franquia: M notas". */
const DETALHE_CAPACIDADE = "teste, ";

/** Texto do histórico, em palavras simples. */
export function descreverEvento(e: {
  tipo: string; ligada: boolean; limite: number | null; nome_loja: string | null; assunto?: string; detalhe?: string | null;
}): string {
  const loja = e.nome_loja ?? "loja sem nome";
  // Produção (D3): o assunto manda; o tipo só diz se é geral ou de uma loja.
  if (e.assunto === "producao_automatica") return e.ligada ? "Produção automática LIGADA" : "Produção automática desligada";
  if (e.assunto === "producao_loja" && e.detalhe === "pedido recusado") return `${loja}: pedido de nota real recusado`;
  // Fiscal 8: nota de produtos usa o mesmo assunto, com "produtos: <decisão>" no detalhe.
  if (e.assunto === "producao_loja" && e.detalhe?.startsWith(DETALHE_PRODUTOS)) {
    const decisao = e.detalhe.slice(DETALHE_PRODUTOS.length);
    return `${loja}: nota de produtos em produção ${(ROTULO_DECISAO[decisao as DecisaoProducao] ?? decisao).toLowerCase()}`;
  }
  if (e.assunto === "producao_loja") return `${loja}: produção ${(ROTULO_DECISAO[e.detalhe as DecisaoProducao] ?? e.detalhe ?? "alterada").toLowerCase()}`;
  if (e.assunto === "producao_vagas" && e.detalhe?.startsWith(DETALHE_CAPACIDADE)) {
    return `Vagas de teste: ${e.limite ?? "—"} (${e.detalhe.slice(DETALHE_CAPACIDADE.length)})`;
  }
  if (e.assunto === "producao_vagas") {
    return e.tipo === "loja" ? `${loja}: ${e.detalhe ?? "vaga alterada"}` : `Teto de vagas: ${e.limite ?? "—"}${e.detalhe ? ` (${e.detalhe})` : ""}`;
  }
  switch (e.tipo) {
    case "global":
      if (e.detalhe === "acesso por plano") return e.ligada ? "Acesso pelo plano LIGADO" : "Acesso pelo plano desligado";
      return e.ligada ? "Chave geral LIGADA" : "Chave geral desligada";
    case "loja":
      if (e.detalhe === "fiscal bloqueado" || e.detalhe === "fiscal desbloqueado") return `${loja}: ${e.detalhe}`;
      return e.ligada ? `${loja}: liberada` : `${loja}: não liberada`;
    case "limite_padrao":
      if (e.detalhe?.startsWith("plano ")) {
        const semLimite = e.detalhe.endsWith(DETALHE_SEM_LIMITE);
        const plano = e.detalhe.includes("ultra") ? "Ultra" : "Profissional";
        return `Plano ${plano}: ${semLimite ? "sem limite de notas" : `${e.limite ?? "—"} notas/mês`}`;
      }
      if (e.detalhe === DETALHE_SEM_LIMITE) return "Limite padrão: sem limite de notas";
      return `Limite padrão: ${e.limite ?? "—"} notas/mês`;
    case "limite_loja":
      if (e.detalhe === DETALHE_SEM_LIMITE) return `${loja}: sem limite de notas`;
      return e.limite === null ? `${loja}: limite volta ao padrão` : `${loja}: limite de ${e.limite} notas/mês`;
    default:
      return e.tipo;
  }
}

// ── Produção por loja (D3) ──

export type DecisaoProducao = "nao_decidida" | "liberada" | "bloqueada";

export const ROTULO_DECISAO: Record<DecisaoProducao, string> = {
  nao_decidida: "Não decidida",
  liberada: "Liberada",
  bloqueada: "Bloqueada",
};

export const PALAVRA_DEVOLVER = "DEVOLVER";
export const podeDevolver = (texto: string): boolean => texto.trim() === PALAVRA_DEVOLVER;

/** "11222333000181" -> "11.222.333/0001-81". Ausente = "sem CNPJ". */
export function formatarCnpj(cnpj: string | null): string {
  return cnpj && cnpj.length === 14 ? cnpj.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, "$1.$2.$3/$4-$5") : "sem CNPJ";
}

export interface LojaProducao {
  decisao: string;
  situacao: string;
  vaga_estado: string | null;
  empresa_criada: boolean;
  em_andamento: boolean;
}

/** Em que pé está a empresa de produção da loja, em palavras simples. */
export function estadoDaEmpresa(l: LojaProducao): string {
  if (l.vaga_estado === "ativa") return "Empresa ativa";
  if (l.vaga_estado === "incerta") return "Vaga INCERTA: conferir na Spedy";
  if (l.vaga_estado === "reservada") {
    if (l.em_andamento) return "Ativação em andamento";
    return l.empresa_criada ? "Empresa criada, falta terminar a ativação" : "Vaga reservada, empresa ainda não criada";
  }
  return "Sem empresa de produção";
}

/** A loja pode emitir nota real hoje? (liberação + empresa ativa; o servidor confere o resto) */
export const emiteProducao = (l: LojaProducao): boolean =>
  l.vaga_estado === "ativa" && (l.situacao === "liberada_admin" || l.situacao === "liberada_automatica");

/** Só vaga sem empresa salva e sem ativação em andamento (o banco confere de novo). */
export const vagaDevolvivel = (l: LojaProducao): boolean =>
  (l.vaga_estado === "incerta" || l.vaga_estado === "reservada") && !l.empresa_criada && !l.em_andamento;

// ── Nota de produtos (NFC-e/NF-e) em produção (Fiscal 8) ──

export const AJUDA_PRODUTOS_PRODUCAO =
  "Libera NFC-e/NF-e com valor fiscal para esta loja. Só libere depois de testar em homologação.";

export interface LojaProdutosProducao {
  user_id: string;
  nome_loja: string | null;
  decisao: string;
  titular: boolean;
  empresa_ativa: boolean;
  csc_enviado: boolean;
  nfce_numerada: boolean;
  nfe_numerada: boolean;
}

/** O que ainda falta para a loja emitir, em palavras simples. Vazio = nada (o servidor confere o resto). */
export function faltaProdutosProducao(l: LojaProdutosProducao): string[] {
  const falta: string[] = [];
  if (!l.empresa_ativa) falta.push("ativar a produção da loja");
  if (!l.csc_enviado) falta.push("CSC de produção (NFC-e)");
  if (!l.nfce_numerada) falta.push("numeração da NFC-e");
  if (!l.nfe_numerada) falta.push("numeração da NF-e");
  return falta;
}

// ── Fila de pedidos de nota real (Fiscal simples) ──

export interface PedidoProducao {
  tipos: string[];
  cnpj_mudou: boolean;
  com_acesso: boolean;
  testes: string[] | null;
  certificado_validade: string | null;
  servico_liberado: boolean;
  produtos_liberados: boolean;
}

export const NOME_TIPO_NOTA: Record<string, string> = { nfse: "NFS-e (serviço)", nfce: "NFC-e (produtos)", nfe: "NF-e (produtos)" };
export const nomesDosTipos = (tipos: readonly string[] | null): string => (tipos ?? []).map((t) => NOME_TIPO_NOTA[t] ?? t).join(", ") || "nenhum";

/** O que vem marcado: o que foi pedido e ainda não está liberado. A loja começa sempre pelo serviço. */
export function marcadosNoPedido(p: Pick<PedidoProducao, "tipos" | "servico_liberado" | "produtos_liberados">): { servico: boolean; produtos: boolean } {
  return {
    servico: !p.servico_liberado,
    produtos: !p.produtos_liberados && (p.tipos.includes("nfce") || p.tipos.includes("nfe")),
  };
}

/** Por que não dá para aprovar (o banco recusa também). null = pode. */
export function impedeAprovar(p: Pick<PedidoProducao, "cnpj_mudou" | "com_acesso">): string | null {
  if (p.cnpj_mudou) return "O CNPJ da loja mudou depois do pedido. Recuse e peça um novo pedido.";
  if (!p.com_acesso) return "A loja não tem mais acesso ao fiscal (plano ou bloqueio).";
  return null;
}

/** Avisos que não impedem, mas pedem atenção. `hoje`: YYYY-MM-DD. */
export function avisosDoPedido(p: Pick<PedidoProducao, "tipos" | "testes" | "certificado_validade">, hoje: string): string[] {
  const avisos: string[] = [];
  const semTeste = p.tipos.filter((t) => !(p.testes ?? []).includes(t));
  if (semTeste.length > 0) avisos.push(`Sem nota de teste autorizada: ${nomesDosTipos(semTeste)}.`);
  if (!p.certificado_validade || p.certificado_validade < hoje) avisos.push("Certificado ausente ou vencido.");
  return avisos;
}
