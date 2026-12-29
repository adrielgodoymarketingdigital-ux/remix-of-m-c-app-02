// Fluxo de fiscal-csc-salvar (fase 5b), com dependências injetadas para os testes
// (salvarCsc.test.ts).
//
// Recebe JSON { csc_id, csc_token } e grava em fiscal_segredos da MATRIZ de quem
// chama: csc_id em texto e o token cifrado (cifra.ts, AES-256-GCM, contexto = id
// da fiscal_config).
//
// 5C: em HOMOLOGAÇÃO, com a loja conectada, envia o CSC às configurações da empresa no
// emissor (cscEmissor.ts, só sandbox) logo depois de gravar. O envio falhar não desfaz
// o que foi salvo: a resposta diz "pendente" e a emissão da NFC-e envia de novo.
// Produção: só grava (o envio é a etapa 5D).
//
// O token NUNCA volta ao navegador, NUNCA vai para log, evento, mensagem de erro
// nem corpo de resposta. A resposta de sucesso é só { csc_configurado: true, emissor }.
//
// Acesso: autenticarDonoLiberado (user_id do token; admin do MecApp, ou dono
// com o fiscal liberado — Parte D), só a matriz. Homologação: grava. Produção:
// só o ADMIN e só se estiver em FISCAL_PRODUCAO_USER_IDS (a mesma lista da
// emissão/cancelamento); dono liberado ou fora da lista: 403 em português.
import {
  type AcessoFiscal,
  autenticarDonoLiberado,
  comTratamento,
  type DependenciasFiscais,
  json,
  type Linha,
  MSG,
  RespostaPronta,
} from "../_shared/fiscal/acesso.ts";
import { cifrar, ErroCifra } from "../_shared/fiscal/cifra.ts";
import { enviarCscAoEmissor } from "../_shared/fiscal/cscEmissor.ts";
import type { ProvedorProdutos } from "../_shared/fiscal/produtos.ts";
import { ErroProvedor } from "../_shared/fiscal/provedor.ts";
import { usuarioLiberadoProducao } from "../_shared/fiscal/nfseAcesso.ts";

export type Dependencias = DependenciasFiscais & {
  /** Secret FISCAL_PRODUCAO_USER_IDS (user_ids separados por vírgula); "" se ausente. Nunca logar. */
  usuariosLiberados: () => string;
  /** Emissor de NFC-e (só sandbox). */
  produtos: ProvedorProdutos;
  /** ISO do instante atual (injetável nos testes). */
  agora?: () => string;
};

/** JSON pequeno: dois campos curtos. */
export const LIMITE_CORPO_BYTES = 2 * 1024;

export const MSG_CSC = {
  formato: "Envie o ID do CSC e o CSC (código de segurança).",
  idInvalido: "O ID do CSC deve ter só números (de 1 a 6 dígitos).",
  tokenInvalido: "O CSC deve ter de 16 a 64 caracteres, sem espaços.",
  producaoNaoLiberada:
    "Esta loja está em produção e o cadastro do CSC em produção ainda não está liberado para o seu usuário. Fale com o suporte.",
} as const;

/**
 * Regras mínimas (cada estado gera o CSC de um jeito): id só dígitos (1 a 6);
 * token aparado nas pontas, 16 a 64 caracteres, sem espaço no meio. Pura.
 * Nunca devolve o token numa mensagem.
 */
export function validarCsc(corpo: unknown):
  | { ok: true; cscId: string; token: string }
  | { ok: false; erro: string } {
  if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) return { ok: false, erro: MSG_CSC.formato };
  const c = corpo as Record<string, unknown>;
  const idBruto = typeof c.csc_id === "number" && Number.isInteger(c.csc_id) ? String(c.csc_id) : c.csc_id;
  if (typeof idBruto !== "string" || typeof c.csc_token !== "string") return { ok: false, erro: MSG_CSC.formato };
  const cscId = idBruto.trim();
  if (!/^\d{1,6}$/.test(cscId)) return { ok: false, erro: MSG_CSC.idInvalido };
  const token = c.csc_token.trim();
  if (token.length < 16 || token.length > 64 || /\s/.test(token)) return { ok: false, erro: MSG_CSC.tokenInvalido };
  return { ok: true, cscId, token };
}

class CorpoGrande extends Error {}

async function lerTextoLimitado(req: Request, limite: number): Promise<string> {
  const declarado = Number(req.headers.get("Content-Length") ?? "0");
  if (declarado > limite) throw new CorpoGrande();
  if (!req.body) return "";
  const leitor = req.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.length;
    if (total > limite) {
      await leitor.cancel();
      throw new CorpoGrande();
    }
    partes.push(value);
  }
  const tudo = new Uint8Array(total);
  let pos = 0;
  for (const p of partes) {
    tudo.set(p, pos);
    pos += p.length;
  }
  return new TextDecoder().decode(tudo);
}

/** fiscal_config da matriz; homologação passa, produção só admin com liberação por usuário. */
async function lerMatrizParaCsc(deps: Dependencias, acesso: AcessoFiscal): Promise<Linha> {
  const userId = acesso.userId;
  const r = await deps.db.from("fiscal_config").select("*").eq("user_id", userId).is("empresa_id", null).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  if (!r.data) throw new RespostaPronta(json({ error: MSG.semConfig }, 400));
  const config = r.data as Linha;
  if (config.ambiente === "homologacao") return config;
  if (config.ambiente === "producao") {
    if (acesso.papel === "admin" && usuarioLiberadoProducao(deps.usuariosLiberados(), userId)) return config;
    deps.log?.("bloqueio: produção não liberada para o CSC", { configId: config.id, papel: acesso.papel });
    throw new RespostaPronta(json({ error: MSG_CSC.producaoNaoLiberada, motivo: "producao_nao_liberada" }, 403));
  }
  throw new RespostaPronta(json({ error: MSG.soHomologacao }, 403));
}

export function criarHandler(deps: Dependencias) {
  const log = deps.log ?? (() => {});
  const agora = deps.agora ?? (() => new Date().toISOString());

  /** Nunca lança: o CSC já está salvo. "depois" = loja não conectada ou em produção (nada a enviar agora). */
  const enviar = async (config: Linha, segredo: Linha): Promise<"enviado" | "pendente" | "depois"> => {
    if (config.ambiente !== "homologacao" || !config.spedy_company_id) return "depois";
    try {
      if ((await enviarCscAoEmissor(deps, config, segredo)) === "configurada") return "enviado";
      log("CSC não enviado: empresa em produção no emissor", { configId: config.id });
    } catch (err) {
      log("CSC não enviado ao emissor", { configId: config.id, motivo: err instanceof ErroProvedor ? err.motivo : "interno" });
    }
    return "pendente";
  };

  return comTratamento("fiscal-csc-salvar", deps, async (req) => {
    const acesso = await autenticarDonoLiberado(req, deps);
    const config = await lerMatrizParaCsc(deps, acesso);
    const configId = String(config.id);

    let corpo: unknown;
    try {
      corpo = JSON.parse(await lerTextoLimitado(req, LIMITE_CORPO_BYTES));
    } catch (err) {
      if (err instanceof CorpoGrande) return json({ error: MSG_CSC.formato }, 413);
      return json({ error: MSG_CSC.formato }, 400);
    }
    const v = validarCsc(corpo);
    corpo = null;
    if (!v.ok) return json({ error: v.erro }, 400);

    let cifrado: string;
    try {
      cifrado = await cifrar(v.token, await deps.chaveMestra(), configId);
    } catch (err) {
      if (err instanceof ErroCifra) return json({ error: MSG.cifraServidor }, 500);
      throw err;
    }

    // Só csc_id, csc_token_cifrado e updated_at: api_key_cifrada nunca é tocada.
    // csc_enviado_em NULL: este CSC ainda não foi ao emissor.
    const campos = { csc_id: v.cscId, csc_token_cifrado: cifrado, csc_enviado_em: null, updated_at: agora() };
    const existente = await deps.db.from("fiscal_segredos").select("id").eq("config_id", configId).maybeSingle();
    if (existente.error) throw new Error("fiscal_segredos: leitura falhou");
    if (existente.data) {
      const up = await deps.db.from("fiscal_segredos").update(campos).eq("config_id", configId);
      if (up.error) throw new Error("fiscal_segredos: atualização falhou");
    } else {
      const ins = await deps.db.from("fiscal_segredos").insert({ config_id: configId, ...campos });
      if (ins.error) {
        // Outra aba criou a linha ao mesmo tempo (config_id é UNIQUE): atualiza.
        if (ins.error.code !== "23505") throw new Error("fiscal_segredos: inclusão falhou");
        const up = await deps.db.from("fiscal_segredos").update(campos).eq("config_id", configId);
        if (up.error) throw new Error("fiscal_segredos: atualização falhou");
      }
    }

    log("CSC salvo", { configId, ambiente: config.ambiente });
    return json({ csc_configurado: true, emissor: await enviar(config, { csc_id: v.cscId, csc_token_cifrado: cifrado }) });
  });
}
