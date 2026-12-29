// Envio do CSC da NFC-e (ID + token) às configurações da empresa no emissor, SÓ
// sandbox (fase 5C). O token é aberto só aqui, no instante do envio, e nunca vai
// para log, erro, evento ou resposta. Usado por fiscal-csc-salvar (ao salvar) e por
// fiscal-produtos-emitir (se o envio anterior falhou).
import { type DependenciasFiscais, type Linha, MSG, RespostaPronta, json } from "./acesso.ts";
import { decifrar, ErroCifra } from "./cifra.ts";
import { chaveTitularParaLeitura } from "./nfseAcesso.ts";
import type { ProvedorProdutos } from "./produtos.ts";

type Deps = DependenciasFiscais & { produtos: ProvedorProdutos; agora?: () => string };

export const temCscGuardado = (segredo: Linha | null): boolean => !!segredo?.csc_id && !!segredo?.csc_token_cifrado;

/** "1" e "000001" são o mesmo ID de CSC. */
export const mesmoTokenId = (a: unknown, b: unknown): boolean => /^\d+$/.test(String(a ?? "")) && Number(a) === Number(b);

/**
 * Lança ErroProvedor (sem texto do emissor) se o emissor recusar, ou RespostaPronta se
 * faltar segredo no servidor. "producao" = bloco em produção no emissor; nada mudou.
 */
export async function enviarCscAoEmissor(deps: Deps, config: Linha, segredo: Linha): Promise<"configurada" | "producao"> {
  const configId = String(config.id);
  const cifrado = String(segredo.csc_token_cifrado);
  let token: string;
  try {
    token = await decifrar(cifrado, await deps.chaveMestra(), configId);
  } catch (err) {
    if (err instanceof ErroCifra) throw new RespostaPronta(json({ error: MSG.cifraServidor }, 500));
    throw new Error("CSC: leitura falhou");
  }
  const r = await deps.produtos.configurar("nfce", String(config.spedy_company_id), chaveTitularParaLeitura(deps), {
    serie: String(config.serie_nfce ?? "").trim() || "1",
    csc: { tokenId: String(segredo.csc_id), token },
  });
  if (r === "producao") return r;
  // Só marca se o CSC guardado ainda é o que foi enviado (outra aba pode ter trocado).
  const up = await deps.db.from("fiscal_segredos").update({ csc_enviado_em: (deps.agora ?? (() => new Date().toISOString()))() })
    .eq("config_id", configId).eq("csc_token_cifrado", cifrado);
  if (up.error) deps.log?.("envio do CSC não marcado", { configId }); // a próxima emissão envia de novo
  return r;
}
