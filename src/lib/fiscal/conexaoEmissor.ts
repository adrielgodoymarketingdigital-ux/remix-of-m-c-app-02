/**
 * Estado da conexão com o emissor (etapa 3), derivado só de fiscal_config
 * (spedy_company_id, certificado_validade, certificado_status). Puro, para a
 * tela e os testes. A chave da empresa nunca chega ao navegador.
 */
export type EstadoConexao = "nao_conectado" | "falta_certificado" | "pronto";

export interface CamposConexao {
  spedy_company_id: string | null;
  certificado_validade: string | null;
  certificado_status: string | null;
}

/** Aviso quando fiscal-empresa-criar vinculou a empresa titular da conta (modo titular). */
export const AVISO_VINCULADA_TITULAR =
  "Esta é a empresa titular da sua conta no emissor. Foi vinculada sem criar uma empresa nova.";

export function estadoConexao(c: CamposConexao | null | undefined): EstadoConexao {
  if (!c?.spedy_company_id) return "nao_conectado";
  if (c.certificado_status === "valido" && c.certificado_validade) return "pronto";
  return "falta_certificado";
}

/** "2027-03-09" -> "09/03/2027" (sem passar por Date, para não trocar o dia pelo fuso). */
export function formatarData(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

/** Dias até a validade (negativo = vencido). hoje e validade em YYYY-MM-DD. */
export function diasAte(validade: string, hoje: string): number {
  const a = Date.UTC(+hoje.slice(0, 4), +hoje.slice(5, 7) - 1, +hoje.slice(8, 10));
  const b = Date.UTC(+validade.slice(0, 4), +validade.slice(5, 7) - 1, +validade.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

/** Aviso quando o certificado está para vencer (até 30 dias). */
export const DIAS_AVISO_VENCIMENTO = 30;

/** Por que ainda falta certificado (texto simples para a tela). */
export function motivoFaltaCertificado(c: CamposConexao): string {
  if (c.certificado_status === "vencido") {
    const data = formatarData(c.certificado_validade);
    return data ? `O certificado venceu em ${data}. Envie o certificado novo.` : "O certificado está vencido. Envie o certificado novo.";
  }
  if (c.certificado_status === "inativo") return "O certificado enviado não está ativo no emissor. Envie de novo.";
  return "Falta enviar o certificado digital A1 da loja (arquivo .pfx e a senha dele).";
}

export const LIMITE_ARQUIVO_CERTIFICADO = 100 * 1024;

/** Validação antes de enviar (o servidor confere de novo). null = ok. */
export function validarArquivoCertificado(arquivo: { name: string; size: number } | null, senha: string): string | null {
  if (!arquivo) return "Escolha o arquivo do certificado (.pfx).";
  if (!/\.(pfx|p12)$/i.test(arquivo.name)) return "O arquivo precisa ter extensão .pfx ou .p12.";
  if (arquivo.size === 0) return "O arquivo está vazio.";
  if (arquivo.size > LIMITE_ARQUIVO_CERTIFICADO) return "O arquivo é grande demais para ser um certificado A1.";
  if (!senha) return "Informe a senha do certificado.";
  return null;
}
