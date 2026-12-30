/**
 * Fiscal simples: o que o dono vê, a partir da RPC fiscal_meu_painel. Regras puras; quem
 * decide de verdade é o servidor. Sem painel (carregando, erro, SQL não aplicado, admin):
 * nada novo aparece. Testado com node --test (painelDono.test.ts).
 */
import { type EstadoAtivacao, PASSOS_ATIVACAO, passoAtual } from "./ativacao.ts";

export type TipoNotaPedido = "nfse" | "nfce" | "nfe";
export const TIPOS_NOTA_PEDIDO: readonly TipoNotaPedido[] = ["nfse", "nfce", "nfe"];

export interface PainelDono {
  /** fiscal_acesso_dono: liberado | nao_liberado | funcionario | gerente. */
  acesso: string;
  /** Chave "acesso por plano" ligada. */
  por_plano: boolean;
  bloqueado: boolean;
  /** profissional | ultra | null (motivo em plano_motivo). */
  plano: string | null;
  plano_motivo: string | null;
  conectada: boolean;
  certificado_status: string | null;
  certificado_validade: string | null;
  /** Aceite da versão e do texto atuais (conferido no hook). */
  termosAceitos: boolean;
  csc: boolean;
  /** Tipos com nota de teste autorizada. */
  testes: string[];
  producao_situacao: string;
  /** reservada | incerta | ativa | null. */
  empresa_real: string | null;
  tem_nota_real: boolean;
  pedido_status: string | null;
  pedido_tipos: string[];
  pedido_motivo: string | null;
}

/**
 * completo: vê o fiscal. consulta: perdeu o acesso, mas tem nota real (consulta, baixa, cancela e
 * troca o certificado). aviso_plano: o fiscal é dos planos Profissional e Ultra. nenhum: como sempre.
 */
export type ModoFiscal = "completo" | "consulta" | "aviso_plano" | "nenhum";

export function modoFiscal(visivel: boolean, p: PainelDono | null | undefined): ModoFiscal {
  if (visivel) return "completo";
  if (!p || p.acesso !== "nao_liberado") return "nenhum";
  if (p.empresa_real === "ativa" || p.tem_nota_real) return "consulta";
  return p.por_plano && !p.bloqueado && p.plano_motivo !== "fora_do_brasil" ? "aviso_plano" : "nenhum";
}

/** O que falta depois dos passos obrigatórios. */
export type EtapaFinal = "testar" | "pedir" | "analise" | "recusado" | "ativar" | "suporte" | "bloqueada" | "concluido";

export function etapaFinal(
  p: Pick<PainelDono, "empresa_real" | "producao_situacao" | "pedido_status" | "testes">,
): EtapaFinal {
  if (p.empresa_real === "ativa") return "concluido";
  if (p.empresa_real === "incerta") return "suporte";
  if (p.producao_situacao === "bloqueada") return "bloqueada";
  if (p.producao_situacao !== "nao_liberada") return "ativar";
  if (p.pedido_status === "pendente") return "analise";
  if (p.testes.length === 0) return "testar";
  return p.pedido_status === "recusado" ? "recusado" : "pedir";
}

export interface ProgressoDono {
  atual: number;
  total: number;
  /** Chave do texto: o passo em aberto ou, no último, a etapa final. */
  chave: "termos" | "empresa" | "certificado" | EtapaFinal;
}

/** "Passo X de 6" do cartão. null = concluído. Mesmo passo em que o assistente abre. */
export function progressoDono(p: PainelDono, hoje: string): ProgressoDono | null {
  const etapa = etapaFinal(p);
  if (etapa === "concluido") return null;
  const estado: EstadoAtivacao = {
    termosAceitos: p.termosAceitos,
    dadosCompletos: p.conectada,
    conectada: p.conectada,
    certificadoStatus: p.certificado_status,
    certificadoValidade: p.certificado_validade,
    hoje,
  };
  const passo = passoAtual(estado);
  const chave = passo === "termos" || passo === "empresa" || passo === "certificado" ? passo : etapa;
  return { atual: PASSOS_ATIVACAO.indexOf(passo) + 1, total: PASSOS_ATIVACAO.length, chave };
}

/** O cartão "Ative suas notas fiscais": só com a chave do plano ligada, até concluir. */
export const mostraCartaoAtive = (modo: ModoFiscal, p: PainelDono | null | undefined): boolean =>
  modo === "completo" && !!p && p.por_plano && etapaFinal(p) !== "concluido";

/** Loja que já emite nota real de serviço e ainda não tem a de produtos: pode pedir. */
export function podePedirProdutos(p: PainelDono, produtosDecisao: string | null | undefined): boolean {
  return p.empresa_real === "ativa" && produtosDecisao === "nao_decidida" && p.pedido_status !== "pendente";
}

export interface FaltaParaPedir {
  termos: boolean;
  conexao: boolean;
  certificado: boolean;
  dados: boolean;
  teste: boolean;
  csc: boolean;
}

/** Itens que faltam antes de pedir (o servidor confere tudo de novo). */
export function faltaParaPedir(p: PainelDono, dadosNotaCompletos: boolean, certificadoValido: boolean, tipos: readonly TipoNotaPedido[]): FaltaParaPedir {
  return {
    termos: !p.termosAceitos,
    conexao: !p.conectada,
    certificado: !certificadoValido,
    dados: !dadosNotaCompletos,
    teste: p.testes.length === 0,
    csc: tipos.includes("nfce") && !p.csc,
  };
}

/** Marcados ao abrir: serviço, mais o que a loja já testou. */
export const tiposIniciais = (testes: readonly string[]): TipoNotaPedido[] =>
  TIPOS_NOTA_PEDIDO.filter((t) => t === "nfse" || testes.includes(t));
