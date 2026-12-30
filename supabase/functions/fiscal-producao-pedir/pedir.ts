// Fluxo de fiscal-producao-pedir (Fiscal simples): o dono pede para emitir nota REAL.
// Não ativa nada e não chama o emissor: cria um pedido na fila do admin.
//
// Corpo: { tipos: ("nfse" | "nfce" | "nfe")[] }. O usuário vem do token.
//   1. só o dono com acesso ao fiscal; nunca o admin (a titular é configurada à mão)
//   2. termos na versão atual, empresa conectada, dados da empresa e da nota completos e
//      revisados pelo contador, certificado válido e, para NFC-e, o CSC
//   3. o banco confere o que é dele (acesso, bloqueio, CNPJ, nota de teste autorizada,
//      pedido repetido) e grava, em uma transação (fiscal_producao_pedir)
//   4. avisa o admin, sem segurar a resposta
// Falta algo: 400 com `faltando` em português. Nada é gravado.
import {
  autenticarDonoLiberado,
  comTratamento,
  type DependenciasFiscais,
  hojeBrasilia,
  json,
  lerSegredo,
  type Linha,
  MARCADOR_TITULAR,
} from "../_shared/fiscal/acesso.ts";
import { AVISO_PEDIDO, type DependenciasAviso, mandarDepois } from "../_shared/fiscal/avisosAdmin.ts";
import { lerMatrizNfse } from "../_shared/fiscal/nfseAcesso.ts";
import { pendenciasNfse } from "../_shared/fiscal/nfseRegras.ts";
import { configComEmpresaProducao, lerEmpresaProducao } from "../_shared/fiscal/producaoLoja.ts";
import { aceiteVale, hashTermos, VERSAO_TERMOS_FISCAIS } from "../_shared/fiscal/termosFiscais.ts";
import { montarDadosEmpresa } from "../fiscal-empresa-criar/montarDados.ts";

export const TIPOS_PEDIDO = ["nfse", "nfce", "nfe"] as const;
export type TipoPedido = (typeof TIPOS_PEDIDO)[number];

export interface Dependencias extends DependenciasFiscais {
  /** RPC fiscal_producao_pedir. Lança se falhar. */
  pedir: (userId: string, tipos: TipoPedido[]) => Promise<string>;
  avisos: DependenciasAviso;
}

export const MSG_PEDIR = {
  soDono: "O pedido é só para lojas. A empresa titular é configurada à mão.",
  tipos: "Escolha pelo menos um tipo de nota.",
  faltando: "Falta concluir a configuração antes de pedir a nota real.",
  termos: "Aceitar os termos de responsabilidade fiscal",
  csc: "Cadastrar o CSC da NFC-e",
  teste: "Emitir uma nota de teste e esperar ela ser autorizada",
} as const;

const RECUSAS: Record<string, { status: number; error: string }> = {
  sem_acesso: { status: 403, error: "Sua loja não tem acesso ao módulo fiscal no momento." },
  bloqueada: { status: 409, error: "A nota real está bloqueada para esta loja. Fale com o suporte." },
  ja_liberada: { status: 409, error: "Sua loja já está liberada para este tipo de nota. Atualize a página." },
  sem_cnpj: { status: 400, error: "Para emitir nota real é preciso ter um CNPJ válido em Dados da loja." },
};

async function lerTipos(req: Request): Promise<TipoPedido[] | null> {
  try {
    const t = (await req.json())?.tipos;
    if (!Array.isArray(t) || t.length === 0 || t.some((x) => !TIPOS_PEDIDO.includes(x))) return null;
    return TIPOS_PEDIDO.filter((x) => t.includes(x));
  } catch {
    return null;
  }
}

export function criarHandler(deps: Dependencias) {
  const hoje = deps.hoje ?? hojeBrasilia;
  return comTratamento("fiscal-producao-pedir", deps, async (req) => {
    // 1
    const { userId, papel } = await autenticarDonoLiberado(req, deps);
    if (papel !== "dono") return json({ error: MSG_PEDIR.soDono, motivo: "so_dono" }, 403);
    const tipos = await lerTipos(req);
    if (!tipos) return json({ error: MSG_PEDIR.tipos, motivo: "tipos" }, 400);

    // 2
    const { config: salva, ambiente } = await lerMatrizNfse(deps, userId);
    const configId = String(salva.id);
    const segredo = await lerSegredo(deps, configId);
    if (segredo?.api_key_cifrada === MARCADOR_TITULAR) return json({ error: MSG_PEDIR.soDono, motivo: "so_dono" }, 403);
    // Loja já ativa que agora quer produtos: vale o certificado da empresa real.
    const real = ambiente === "producao" ? await lerEmpresaProducao(deps, userId, configId) : null;
    const config = real ? configComEmpresaProducao(salva, real) : salva;

    const [aceite, loja] = await Promise.all([
      deps.db.from("fiscal_aceites").select("versao,hash_sha256").eq("user_id", userId).eq("versao", VERSAO_TERMOS_FISCAIS).maybeSingle(),
      deps.db.from("configuracoes_loja").select("*").eq("user_id", userId).is("empresa_id", null)
        .order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (aceite.error || loja.error) throw new Error("leitura do cadastro indisponível");
    const montagem = montarDadosEmpresa(config, (loja.data as Linha | null) ?? null);
    const faltando = [
      ...(aceiteVale(aceite.data, { versao: VERSAO_TERMOS_FISCAIS, hash: await hashTermos() }) ? [] : [MSG_PEDIR.termos]),
      ...(montagem.ok ? [] : montagem.faltando),
      ...pendenciasNfse(config, hoje()),
      ...(tipos.includes("nfce") && !(texto(segredo?.csc_id) && texto(segredo?.csc_token_cifrado)) ? [MSG_PEDIR.csc] : []),
    ];
    if (faltando.length > 0) return json({ error: MSG_PEDIR.faltando, motivo: "pendencias", faltando: [...new Set(faltando)] }, 400);

    // 3
    const resultado = await deps.pedir(userId, tipos);
    if (resultado === "falta_teste") return json({ error: MSG_PEDIR.faltando, motivo: "falta_teste", faltando: [MSG_PEDIR.teste] }, 400);
    const recusa = RECUSAS[resultado];
    if (recusa) {
      deps.log?.("pedido recusado", { configId, resultado });
      return json({ error: recusa.error, motivo: resultado }, recusa.status);
    }
    if (resultado !== "criado" && resultado !== "ja_pendente") throw new Error("fiscal_producao_pedir: resposta inesperada");

    // 4
    if (resultado === "criado") {
      deps.log?.("pedido de nota real criado", { configId, tipos });
      mandarDepois(deps.avisos, () => deps.avisos.enviar(AVISO_PEDIDO));
    }
    return json({ status: "pendente", novo: resultado === "criado" });
  });
}

const texto = (v: unknown) => String(v ?? "").trim();
