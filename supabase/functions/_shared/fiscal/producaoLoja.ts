// NFS-e em PRODUÇÃO para o DONO de uma loja liberada (Parte D, D3). O admin/titular
// NUNCA passa por este arquivo: a trava dele é exigirLiberacaoProducao (nfseAcesso.ts).
//
// Travas para EMITIR nota real, nesta ordem (a primeira que falhar responde):
//   1. freio de emergência (secret FISCAL_PRODUCAO_DESLIGADA), antes de ler o banco
//   2. liberação da loja, ou automática com 1 nota de teste autorizada (fiscal_producao_situacao)
//   3. termos de responsabilidade aceitos na versão ATUAL
//   4. empresa de produção ativa (fiscal_empresas_producao)
//   5. certificado de produção válido e não vencido
//   6. CNPJ do cadastro igual ao congelado na ativação
// Depois, em fiscal-nfse-emitir: 7. confirmarNotaReal; 8. limite do mês.
// Qualquer erro de leitura ou resposta estranha RECUSA (503).
//
// Consultar, cancelar e ler status/config pedem só a empresa ativa (4): freio,
// bloqueio e desligamento param a EMISSÃO, não o que já foi emitido.
//
// O dono usa SEMPRE a chave da própria empresa (cifra v2:producao). A chave da
// titular nunca é usada para a nota dele, mesmo com um marcador de titular na linha.
import { type DependenciasFiscais, json, type Linha, MSG as MSG_ACESSO, RespostaPronta } from "./acesso.ts";
import { decifrarProducao, ErroCifra } from "./cifra.ts";
import { aceiteVale, hashTermos, TEXTO_TERMOS_FISCAIS, VERSAO_TERMOS_FISCAIS } from "./termosFiscais.ts";

export interface AcessoProducaoLoja {
  /** Secret FISCAL_PRODUCAO_DESLIGADA (freioProducaoLigado). */
  freioLigado: () => boolean;
  /** RPC fiscal_producao_situacao(user_id). Lança se a leitura falhar. */
  situacao: (userId: string) => Promise<string>;
  /** Texto e versão dos termos (só os testes trocam). */
  termos?: { versao: string; texto: string };
}

/** Qualquer valor diferente de vazio ou "0" liga o freio ("false" e "não" também ligam). */
export function freioProducaoLigado(valor: string | null | undefined): boolean {
  const v = String(valor ?? "").trim();
  return v !== "" && v !== "0";
}

export const MSG_PRODUCAO = {
  freio: "A emissão de nota fiscal real está pausada no momento. As notas já emitidas continuam disponíveis para consulta e cancelamento.",
  naoLiberada: "A emissão de nota fiscal real não está liberada para esta conta.",
  faltaTeste: "Antes da primeira nota real, emita uma NFS-e de teste e espere ela ser autorizada.",
  termos: "Leia e aceite os termos de responsabilidade fiscal na tela Fiscal antes de emitir nota real.",
  semEmpresa: "A loja ainda não está ativada para emitir nota fiscal real.",
  certificado: "O certificado digital da loja não está válido para nota real. Envie um certificado válido na tela Fiscal.",
  cnpj: "O CNPJ do cadastro da loja mudou depois da ativação da nota real. Fale com o suporte antes de emitir.",
  indisponivel: "Não foi possível conferir a liberação da nota fiscal real agora. Nada foi emitido. Tente de novo em instantes.",
} as const;

export type MotivoProducao =
  | "producao_desligada"
  | "producao_nao_liberada"
  | "producao_falta_teste"
  | "termos_pendentes"
  | "producao_sem_empresa"
  | "producao_certificado"
  | "producao_cnpj_mudou"
  | "producao_indisponivel";

/** Empresa real da loja, lida do banco. chaveCifrada nunca sai do servidor. */
export interface EmpresaProducao {
  id: string;
  configId: string;
  userId: string;
  companyId: string;
  cnpj: string;
  chaveCifrada: string;
  certificadoValidade: string | null;
  certificadoStatus: string | null;
}

export type Decisao = { ok: true; empresa: EmpresaProducao } | { ok: false; status: number; motivo: MotivoProducao; error: string };

const recusa = (status: number, motivo: MotivoProducao, error: string) => ({ ok: false as const, status, motivo, error });
const INDISPONIVEL = recusa(503, "producao_indisponivel", MSG_PRODUCAO.indisponivel);

type Banco = Pick<DependenciasFiscais, "db">;

/** Empresa ATIVA da loja, sempre por user_id do token + config da matriz. null = não há. Lança se ilegível. */
export async function lerEmpresaProducao(deps: Banco, userId: string, configId: string): Promise<EmpresaProducao | null> {
  const r = await deps.db.from("fiscal_empresas_producao")
    .select("id,config_id,user_id,cnpj,estado,spedy_company_id,api_key_cifrada,certificado_validade,certificado_status")
    .eq("user_id", userId).eq("config_id", configId).eq("estado", "ativa").maybeSingle();
  if (r.error) throw new Error("fiscal_empresas_producao indisponível");
  const l = r.data as Linha | null;
  if (!l) return null;
  const texto = (k: string) => (typeof l[k] === "string" ? (l[k] as string) : "");
  const e: EmpresaProducao = {
    id: texto("id"),
    configId: texto("config_id"),
    userId: texto("user_id"),
    companyId: texto("spedy_company_id"),
    cnpj: texto("cnpj"),
    chaveCifrada: texto("api_key_cifrada"),
    certificadoValidade: texto("certificado_validade") || null,
    certificadoStatus: texto("certificado_status") || null,
  };
  if (!e.id || e.userId !== userId || e.configId !== configId || !e.companyId || !e.cnpj || !e.chaveCifrada) {
    throw new Error("fiscal_empresas_producao incompleta");
  }
  return e;
}

/** CNPJ da matriz no cadastro de hoje; "" se for CPF ou faltar. Mesma linha que a criação da empresa usa. */
async function cnpjDoCadastro(deps: Banco, userId: string): Promise<string> {
  const r = await deps.db.from("configuracoes_loja").select("*").eq("user_id", userId).is("empresa_id", null)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (r.error) throw new Error("configuracoes_loja indisponível");
  const l = (r.data as Linha | null) ?? {};
  if (String(l.tipo_documento ?? "").trim() === "cpf") return "";
  return String(l.cnpj ?? "").replace(/[^0-9A-Za-z]/g, "").toUpperCase();
}

/** Travas 1 a 3 (freio, liberação, termos): valem para emitir e para ATIVAR a produção. Nunca lança. */
export async function conferirLiberacaoDono(
  deps: Banco,
  loja: AcessoProducaoLoja | undefined,
  userId: string,
): Promise<{ ok: true } | Extract<Decisao, { ok: false }>> {
  if (!loja) return recusa(409, "producao_nao_liberada", MSG_PRODUCAO.naoLiberada);
  try {
    // 1
    if (loja.freioLigado() !== false) return recusa(503, "producao_desligada", MSG_PRODUCAO.freio);
    // 2
    const s = await loja.situacao(userId);
    if (s === "aguardando_teste") return recusa(409, "producao_falta_teste", MSG_PRODUCAO.faltaTeste);
    if (s === "nao_liberada" || s === "bloqueada") return recusa(409, "producao_nao_liberada", MSG_PRODUCAO.naoLiberada);
    if (s !== "liberada_admin" && s !== "liberada_automatica") return INDISPONIVEL;
    // 3
    const termos = loja.termos ?? { versao: VERSAO_TERMOS_FISCAIS, texto: TEXTO_TERMOS_FISCAIS };
    const atual = { versao: termos.versao, hash: await hashTermos(termos.texto) };
    const a = await deps.db.from("fiscal_aceites").select("versao,hash_sha256")
      .eq("user_id", userId).eq("versao", atual.versao).eq("hash_sha256", atual.hash).maybeSingle();
    if (a.error) return INDISPONIVEL;
    if (!aceiteVale(a.data, atual)) return recusa(409, "termos_pendentes", MSG_PRODUCAO.termos);
    return { ok: true };
  } catch {
    return INDISPONIVEL;
  }
}

/** Travas 1 a 6 para o dono emitir nota real. Nunca lança; nunca chama o emissor. */
export async function conferirProducaoDono(
  deps: Banco,
  loja: AcessoProducaoLoja | undefined,
  p: { userId: string; configId: string; hoje: () => string },
): Promise<Decisao> {
  const liberacao = await conferirLiberacaoDono(deps, loja, p.userId);
  if (!liberacao.ok) return liberacao;
  try {
    // 4
    const empresa = await lerEmpresaProducao(deps, p.userId, p.configId);
    if (!empresa) return recusa(409, "producao_sem_empresa", MSG_PRODUCAO.semEmpresa);
    // 5
    if (empresa.certificadoStatus !== "valido" || !empresa.certificadoValidade || empresa.certificadoValidade < p.hoje()) {
      return recusa(409, "producao_certificado", MSG_PRODUCAO.certificado);
    }
    // 6
    if (await cnpjDoCadastro(deps, p.userId) !== empresa.cnpj) return recusa(409, "producao_cnpj_mudou", MSG_PRODUCAO.cnpj);
    return { ok: true, empresa };
  } catch {
    return INDISPONIVEL;
  }
}

/** Consultar, cancelar, status e info: só a empresa ativa da própria loja. */
export async function conferirLeituraProducaoDono(deps: Banco, p: { userId: string; configId: string }): Promise<Decisao> {
  try {
    const empresa = await lerEmpresaProducao(deps, p.userId, p.configId);
    // Mesmo motivo para a tela de hoje; o evento registra que faltou a empresa.
    return empresa ? { ok: true, empresa } : recusa(409, "producao_nao_liberada", MSG_PRODUCAO.semEmpresa);
  } catch {
    return INDISPONIVEL;
  }
}

/** A config da matriz com a empresa e o certificado de PRODUÇÃO no lugar dos de teste (só em memória). */
export const configComEmpresaProducao = (config: Linha, e: EmpresaProducao): Linha => ({
  ...config,
  spedy_company_id: e.companyId,
  certificado_validade: e.certificadoValidade,
  certificado_status: e.certificadoStatus,
});

/** Chave da empresa real da loja, aberta só em memória. Nunca a da titular. */
export async function chaveDaLojaEmProducao(deps: DependenciasFiscais, e: EmpresaProducao): Promise<string> {
  // Linha apontando para a empresa titular: nunca abrir.
  if (e.companyId === deps.titularId().trim()) {
    deps.log?.("INTERVENCAO: empresa de produção de loja com o id da titular", { empresaProducaoId: e.id });
    throw new RespostaPronta(json({ error: MSG_ACESSO.titularInconsistente }, 409));
  }
  let mestra: CryptoKey;
  try {
    mestra = await deps.chaveMestra();
  } catch (err) {
    if (err instanceof ErroCifra) throw new RespostaPronta(json({ error: MSG_ACESSO.cifraServidor }, 500));
    throw err;
  }
  try {
    return await decifrarProducao(e.chaveCifrada, mestra, { configId: e.configId, lojaId: e.userId, empresaId: e.companyId });
  } catch (err) {
    if (err instanceof ErroCifra) throw new RespostaPronta(json({ error: MSG_ACESSO.chaveIlegivel }, 500));
    throw err;
  }
}
