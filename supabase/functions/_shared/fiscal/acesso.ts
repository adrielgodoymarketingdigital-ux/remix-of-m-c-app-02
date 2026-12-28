// Partes comuns das Edge Functions fiscais. Autenticação (Parte D, fase D2):
// autenticarDonoLiberado — user_id SEMPRE do token; admin do MecApp (has_role)
// sempre passa; senão só o DONO da loja com o fiscal liberado (chave geral ou
// loja liberada, decidido no banco por fiscal_acesso_dono), nunca funcionário
// nem gerente de filial. Matriz sempre derivada do dono (fiscal_config do
// user_id do token com empresa_id nulo). Criar empresa e enviar certificado: só
// homologação (lerMatrizHomologacao). Produção: só o admin, pela trava de
// nfseAcesso.ts (exigirLiberacaoProducao), inalterada para ele.
import { corsHeaders } from "../cors.ts";
import { decifrar, ErroCifra, pareceCifrado } from "./cifra.ts";
import type { ProvedorFiscal } from "./provedor.ts";
import type { TentativasSenha } from "./tentativasSenha.ts";

/**
 * Resposta de fiscal_acesso_dono(user_id) (migration 20261228120000). Não olha
 * admin. Qualquer outro valor, ou erro de leitura, é tratado como recusa.
 */
export type StatusDonoFiscal = "liberado" | "nao_liberado" | "funcionario" | "gerente";

/** O mínimo para autenticar quem chama uma função fiscal. */
export interface DependenciasAcesso {
  /** user_id dono do JWT, ou null se o token não vale. */
  usuarioDoToken: (token: string) => Promise<string | null>;
  /** has_role(user_id, 'admin'), conferido no servidor. */
  ehAdmin: (userId: string) => Promise<boolean>;
  /** RPC fiscal_acesso_dono(user_id), pela service role. Lança se a leitura falhar. */
  acessoDono: (userId: string) => Promise<StatusDonoFiscal>;
  /** Secret FISCAL_ATIVACAO_DESLIGADA=1: recusa todos os donos (o admin continua). */
  ativacaoDesligada: () => boolean;
  log?: (passo: string, detalhes?: Record<string, unknown>) => void;
}

export interface DependenciasFiscais extends DependenciasAcesso {
  /** Cliente service role (ou o bancoFake dos testes). */
  // deno-lint-ignore no-explicit-any
  db: { from: (tabela: string) => any };
  provedor: ProvedorFiscal;
  /** Chave mestra do secret FISCAL_CIPHER_KEY; lança ErroCifra se faltar/for inválida. */
  chaveMestra: () => Promise<CryptoKey>;
  /** Chave da empresa titular (secret SPEDY_SANDBOX_API_KEY); "" se ausente. Nunca logar. */
  chaveTitular: () => string;
  /** Id da empresa titular no emissor (secret SPEDY_SANDBOX_TITULAR_ID); "" se ausente. */
  titularId: () => string;
  /** Anti força bruta da senha do certificado (D3). Só para dono: ausente = dono recusado. O admin é isento. */
  tentativasSenha?: TentativasSenha;
  /** YYYY-MM-DD de Brasília (injetável nos testes). */
  hoje?: () => string;
}

export type Linha = Record<string, unknown>;

export const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

/** Prefixo da reserva gravada em fiscal_segredos.api_key_cifrada enquanto a empresa é criada. */
export const PREFIXO_RESERVA = "reserva:";

/**
 * Marcador gravado em fiscal_segredos.api_key_cifrada quando a loja foi vinculada
 * à empresa TITULAR da conta do emissor (modo titular). Não é segredo e não é
 * cifrado (pareceCifrado() não o aceita): a chave real vem do secret
 * SPEDY_SANDBOX_API_KEY a cada uso, então trocar a chave no secret vale na hora e
 * nenhuma cópia dela fica no banco. Só vale junto com spedy_company_id igual ao
 * secret SPEDY_SANDBOX_TITULAR_ID (conferido em chaveDaEmpresa).
 */
export const MARCADOR_TITULAR = "titular:v1";

export const MSG = {
  semConfig: "Salve os dados fiscais da loja antes de conectar ao emissor.",
  soHomologacao: "Nesta fase a conexão com o emissor só é permitida em homologação.",
  configuracaoManualProducao: "Em produção, o certificado e a empresa são configurados à mão. Fale com o suporte.",
  naoConectado: "A loja ainda não está conectada ao emissor. Clique em Conectar primeiro.",
  chaveAusente:
    "A conexão com o emissor está incompleta (a chave de acesso não está salva). Precisa de intervenção do suporte.",
  cifraServidor: "A proteção de dados fiscais não está configurada no servidor. Fale com o suporte.",
  chaveIlegivel: "Não foi possível abrir a chave de acesso guardada. Precisa de intervenção do suporte.",
  titularNaoConfigurada:
    "A empresa titular do emissor não está configurada no servidor. Fale com o suporte.",
  titularInconsistente:
    "O vínculo com a empresa titular do emissor não confere com a configuração do servidor. Precisa de intervenção do suporte.",
  interno: "Não foi possível concluir agora. Tente de novo em instantes.",
} as const;

export class RespostaPronta extends Error {
  constructor(public readonly resposta: Response) {
    super("resposta pronta");
  }
}

export const MSG_LIBERACAO = {
  /** Mesmo texto de antes (dono sem liberação recebia isto como "não admin"). */
  naoLiberado: "Acesso negado",
  soDono: "Só o dono da loja pode usar o módulo fiscal.",
  desligado: "O módulo fiscal está temporariamente indisponível. Tente mais tarde.",
  indisponivel: "Não foi possível conferir a liberação do módulo fiscal agora. Tente de novo em instantes.",
} as const;

/** Quem passou pela autenticação: o admin do MecApp ou um dono liberado. */
export interface AcessoFiscal {
  userId: string;
  papel: "admin" | "dono";
}

/** Valor do secret FISCAL_ATIVACAO_DESLIGADA: só "1" (espaços ignorados) desliga. */
export const ativacaoDesligadaPorSecret = (valor: string | null | undefined): boolean => String(valor ?? "").trim() === "1";

/**
 * Regra pura: dado o resultado do admin, do secret de emergência e do banco,
 * quem passa. Admin sempre (nem o secret o barra). Dono só com 'liberado'.
 */
export function decidirAcessoFiscal(e: {
  ehAdmin: boolean;
  desligada: boolean;
  status: StatusDonoFiscal | "erro" | null;
}): { ok: true; papel: "admin" | "dono" } | { ok: false; status: number; error: string; motivo: string } {
  if (e.ehAdmin) return { ok: true, papel: "admin" };
  if (e.desligada) return { ok: false, status: 403, error: MSG_LIBERACAO.desligado, motivo: "fiscal_desligado" };
  if (e.status === "liberado") return { ok: true, papel: "dono" };
  if (e.status === "funcionario" || e.status === "gerente") {
    return { ok: false, status: 403, error: MSG_LIBERACAO.soDono, motivo: `so_dono_${e.status}` };
  }
  if (e.status === "erro") return { ok: false, status: 503, error: MSG_LIBERACAO.indisponivel, motivo: "liberacao_indisponivel" };
  return { ok: false, status: 403, error: MSG_LIBERACAO.naoLiberado, motivo: "fiscal_nao_liberado" };
}

/**
 * Método/token/quem é. Devolve o acesso ou lança RespostaPronta (405/401/403/503).
 * user_id SEMPRE do token. O secret de emergência é lido ANTES de consultar o
 * banco (desliga mesmo com o banco fora). Falha fechada: erro ou valor estranho
 * vindo de fiscal_acesso_dono nunca libera.
 */
export async function autenticarDonoLiberado(req: Request, deps: DependenciasAcesso): Promise<AcessoFiscal> {
  if (req.method !== "POST") throw new RespostaPronta(json({ error: "Método não permitido" }, 405));
  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) throw new RespostaPronta(json({ error: "Não autorizado" }, 401));
  const userId = await deps.usuarioDoToken(token);
  if (!userId) throw new RespostaPronta(json({ error: "Não autorizado" }, 401));

  const ehAdmin = await deps.ehAdmin(userId);
  const desligada = !ehAdmin && deps.ativacaoDesligada();
  let status: StatusDonoFiscal | "erro" | null = null;
  if (!ehAdmin && !desligada) {
    try {
      const s = await deps.acessoDono(userId);
      status = s === "liberado" || s === "nao_liberado" || s === "funcionario" || s === "gerente" ? s : "erro";
    } catch {
      status = "erro";
    }
  }
  const d = decidirAcessoFiscal({ ehAdmin, desligada, status });
  if (!d.ok) {
    if (d.motivo !== "fiscal_nao_liberado") deps.log?.("acesso recusado", { motivo: d.motivo });
    // Sem liberação: o mesmo corpo de antes ({ error: "Acesso negado" }).
    const corpo = d.motivo === "fiscal_nao_liberado" ? { error: d.error } : { error: d.error, motivo: d.motivo };
    throw new RespostaPronta(json(corpo, d.status));
  }
  return { userId, papel: d.papel };
}

/**
 * fiscal_config da matriz em homologação (criar empresa, enviar certificado).
 * Lança RespostaPronta se faltar ou não for homologação; em produção, com o
 * aviso de que empresa e certificado são configurados à mão (nada é chamado no emissor).
 */
export async function lerMatrizHomologacao(deps: DependenciasFiscais, userId: string): Promise<Linha> {
  const r = await deps.db.from("fiscal_config").select("*").eq("user_id", userId).is("empresa_id", null).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  if (!r.data) throw new RespostaPronta(json({ error: MSG.semConfig }, 400));
  // Trava de código (não só de tela): nada fora de homologação nesta fase.
  if (r.data.ambiente === "producao") {
    throw new RespostaPronta(json({ error: MSG.configuracaoManualProducao, motivo: "producao_manual" }, 403));
  }
  if (r.data.ambiente !== "homologacao") throw new RespostaPronta(json({ error: MSG.soHomologacao }, 403));
  return r.data as Linha;
}

export async function lerSegredo(deps: DependenciasFiscais, configId: string): Promise<Linha | null> {
  const r = await deps.db.from("fiscal_segredos").select("*").eq("config_id", configId).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  return (r.data as Linha | null) ?? null;
}

/**
 * Chave da própria empresa, decifrada só em memória. Exige empresa conectada.
 * Modo titular (marcador MARCADOR_TITULAR): devolve a chave do secret da titular,
 * mas só se o spedy_company_id gravado for o id da titular do secret; senão,
 * falha fechada (um marcador copiado para outra loja não abre a chave da titular).
 */
export async function chaveDaEmpresa(deps: DependenciasFiscais, config: Linha): Promise<string> {
  if (!config.spedy_company_id) throw new RespostaPronta(json({ error: MSG.naoConectado }, 409));
  const segredo = await lerSegredo(deps, String(config.id));
  const cifrada = segredo?.api_key_cifrada;
  if (cifrada === MARCADOR_TITULAR) {
    const titularId = deps.titularId().trim();
    const chaveTitular = deps.chaveTitular().trim();
    if (!titularId || !chaveTitular) throw new RespostaPronta(json({ error: MSG.titularNaoConfigurada }, 500));
    if (String(config.spedy_company_id) !== titularId) {
      deps.log?.("INTERVENCAO: marcador da titular com spedy_company_id diferente do secret", { configId: config.id });
      throw new RespostaPronta(json({ error: MSG.titularInconsistente }, 409));
    }
    return chaveTitular;
  }
  if (!pareceCifrado(cifrada as string)) throw new RespostaPronta(json({ error: MSG.chaveAusente }, 409));
  let chave: CryptoKey;
  try {
    chave = await deps.chaveMestra();
  } catch (err) {
    if (err instanceof ErroCifra) throw new RespostaPronta(json({ error: MSG.cifraServidor }, 500));
    throw err;
  }
  try {
    return await decifrar(cifrada as string, chave, String(config.id));
  } catch (err) {
    if (err instanceof ErroCifra) throw new RespostaPronta(json({ error: MSG.chaveIlegivel }, 500));
    throw err;
  }
}

/** Só os campos de estado que a tela precisa (fiscal_config não tem segredo, mas é bom ser explícito). */
export const estadoDaConfig = (c: Linha) => ({
  id: c.id,
  ambiente: c.ambiente,
  spedy_company_id: c.spedy_company_id ?? null,
  certificado_validade: c.certificado_validade ?? null,
  certificado_status: c.certificado_status ?? null,
});

export const hojeBrasilia = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

/** Envolve o handler: OPTIONS, RespostaPronta e erro inesperado (500 genérico, log sem detalhe sensível). */
export function comTratamento(
  nome: string,
  deps: Pick<DependenciasFiscais, "log">,
  fluxo: (req: Request) => Promise<Response>,
): (req: Request) => Promise<Response> {
  const log = deps.log ?? (() => {});
  return async (req) => {
    if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
    try {
      return await fluxo(req);
    } catch (err) {
      if (err instanceof RespostaPronta) return err.resposta;
      // Só erros de banco/código chegam aqui (mensagens sem segredo); o corpo da requisição nunca entra em Error.
      log(`${nome}: erro inesperado`, { tipo: err instanceof Error ? err.name : typeof err, message: err instanceof Error ? err.message : undefined });
      return json({ error: MSG.interno }, 500);
    }
  };
}
