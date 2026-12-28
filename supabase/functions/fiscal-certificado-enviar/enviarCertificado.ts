// Fluxo de fiscal-certificado-enviar (etapa 3), com dependências injetadas para os
// testes (enviarCertificado.test.ts).
//
// Recebe multipart/form-data com:
//   certificado  arquivo .pfx/.p12 (até LIMITE_ARQUIVO_BYTES)
//   senha        senha do certificado
// e repassa ao emissor com a chave da PRÓPRIA empresa (decifrada só em memória).
//
// O arquivo e a senha NUNCA são gravados (banco, storage) nem registrados em log:
// existem só nesta requisição. Depois do envio, lê no emissor a validade/status e
// grava SÓ certificado_validade e certificado_status em fiscal_config.
//
// Senha errada (D3): o dono tem 5 tentativas por hora e 10 em 24 horas (tentativasSenha.ts);
// a tentativa é registrada ANTES de falar com o emissor. O admin é isento.
import {
  autenticarDonoLiberado,
  chaveDaEmpresa,
  comTratamento,
  type DependenciasFiscais,
  estadoDaConfig,
  hojeBrasilia,
  json,
  lerMatrizHomologacao,
} from "../_shared/fiscal/acesso.ts";
import { ErroProvedor, statusDoCertificado } from "../_shared/fiscal/provedor.ts";
import { abrirTentativa } from "../_shared/fiscal/tentativasSenha.ts";

export type Dependencias = DependenciasFiscais;

export const LIMITE_ARQUIVO_BYTES = 100 * 1024;
/** Arquivo + senha + envelope do multipart. */
export const LIMITE_CORPO_BYTES = LIMITE_ARQUIVO_BYTES + 16 * 1024;
const LIMITE_SENHA = 128;

export const MSG_CERT = {
  grandeDemais: "O arquivo é grande demais. Um certificado A1 (.pfx) tem poucos KB; confira se escolheu o arquivo certo.",
  formato: "Envie o arquivo do certificado (.pfx ou .p12) e a senha.",
  extensao: "O arquivo precisa ser um certificado A1 com extensão .pfx ou .p12.",
  semSenha: "Informe a senha do certificado.",
  enviadoSemLeitura:
    "O certificado foi enviado, mas não deu para ler a validade agora. Use Atualizar status em instantes.",
} as const;

class CorpoGrande extends Error {}

/** Lê o corpo com teto de tamanho (não confia só no Content-Length). */
async function lerCorpoLimitado(req: Request, limite: number) {
  const declarado = Number(req.headers.get("Content-Length") ?? "0");
  if (declarado > limite) throw new CorpoGrande();
  if (!req.body) return new Uint8Array(0);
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
  return tudo;
}

/** Arquivo e senha do multipart, já conferidos (só em memória), ou a resposta de recusa. Também usado por fiscal-producao-ativar. */
export async function lerFormularioCertificado(req: Request): Promise<{ arquivo: File; senha: string; form: FormData } | Response> {
  const tipo = req.headers.get("Content-Type") ?? "";
  if (!tipo.toLowerCase().startsWith("multipart/form-data")) return json({ error: MSG_CERT.formato }, 400);

  let form: FormData;
  try {
    const bytes = await lerCorpoLimitado(req, LIMITE_CORPO_BYTES);
    form = await new Response(bytes, { headers: { "Content-Type": tipo } }).formData();
  } catch (err) {
    if (err instanceof CorpoGrande) return json({ error: MSG_CERT.grandeDemais }, 413);
    return json({ error: MSG_CERT.formato }, 400);
  }

  const arquivo = form.get("certificado");
  const senha = form.get("senha");
  if (!(arquivo instanceof File) || arquivo.size === 0) return json({ error: MSG_CERT.formato }, 400);
  if (!/\.(pfx|p12)$/i.test(arquivo.name)) return json({ error: MSG_CERT.extensao }, 400);
  if (arquivo.size > LIMITE_ARQUIVO_BYTES) return json({ error: MSG_CERT.grandeDemais }, 413);
  if (typeof senha !== "string" || senha.length === 0 || senha.length > LIMITE_SENHA) {
    return json({ error: MSG_CERT.semSenha }, 400);
  }
  return { arquivo, senha, form };
}

export function criarHandler(deps: Dependencias) {
  const log = deps.log ?? (() => {});
  const hoje = deps.hoje ?? hojeBrasilia;

  return comTratamento("fiscal-certificado-enviar", deps, async (req) => {
    const { userId, papel } = await autenticarDonoLiberado(req, deps);
    const config = await lerMatrizHomologacao(deps, userId);
    const configId = String(config.id);
    const chave = await chaveDaEmpresa(deps, config);

    const lido = await lerFormularioCertificado(req);
    if (lido instanceof Response) return lido;
    const { arquivo, senha } = lido;

    const tentativa = await abrirTentativa(deps, { userId, papel, ambiente: "homologacao" });
    if (!tentativa.ok) return json({ error: tentativa.error, motivo: tentativa.motivo }, tentativa.status);

    const empresaId = String(config.spedy_company_id);
    try {
      await deps.provedor.enviarCertificado(empresaId, chave, { nome: "certificado.pfx", bytes: new Uint8Array(await arquivo.arrayBuffer()) }, senha);
      await tentativa.concluir(null);
    } catch (err) {
      await tentativa.concluir(err);
      if (!(err instanceof ErroProvedor)) throw err;
      // "Já cadastrado" não é falha: segue para ler o estado.
      if (err.motivo !== "certificado_ja_cadastrado") {
        log("emissor recusou o certificado", { configId, motivo: err.motivo, status: err.status });
        const ehDoUsuario = err.motivo.startsWith("senha") || err.motivo.startsWith("certificado") || err.motivo === "validacao";
        return json({ error: err.message, motivo: err.motivo }, ehDoUsuario ? 400 : 502);
      }
    }

    let estado;
    try {
      estado = await deps.provedor.lerEmpresa(empresaId, chave);
    } catch (err) {
      if (!(err instanceof ErroProvedor)) throw err;
      log("certificado enviado, leitura do estado falhou", { configId, motivo: err.motivo, status: err.status });
      return json({ error: MSG_CERT.enviadoSemLeitura }, 502);
    }

    const atualizacao = {
      certificado_validade: estado.certificado?.validade ?? null,
      certificado_status: statusDoCertificado(estado.certificado, hoje()),
    };
    const up = await deps.db.from("fiscal_config").update(atualizacao).eq("id", configId);
    if (up.error) throw new Error(up.error.message);

    log("certificado enviado", { configId, status: atualizacao.certificado_status });
    return json({ config: estadoDaConfig({ ...config, ...atualizacao }) });
  });
}
