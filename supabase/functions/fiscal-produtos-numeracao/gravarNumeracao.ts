// Fluxo de fiscal-produtos-numeracao (Fiscal 8). Corpo: { modelo: "nfce" | "nfe", serie,
// proximo_numero, confirmar: true }. Só produção, com as mesmas travas da emissão real.
//
// Grava uma vez só: depois de confirmada, quem controla o número é o emissor, e gravar de
// novo repetiria número de nota real (409 ja_gravada). Mudança depois disso é feita com o
// suporte, no painel do emissor. Na NFC-e o CSC de produção vai junto, por isso vem antes.
import { autenticarDonoLiberado, comTratamento, hojeBrasilia, json } from "../_shared/fiscal/acesso.ts";
import { lerMatrizNfse, registrarEvento } from "../_shared/fiscal/nfseAcesso.ts";
import type { DependenciasProdutos } from "../_shared/fiscal/produtosAcesso.ts";
import {
  autorizarProdutosProducao,
  configurarProdutosProducao,
  depsProdutosDoAmbiente,
  type ResultadoConfigurar,
  validarNumeracaoProdutos,
} from "../_shared/fiscal/produtosProducao.ts";
import { ErroProvedor } from "../_shared/fiscal/provedor.ts";

export type Dependencias = DependenciasProdutos;

export const MSG_NUMERACAO = {
  corpo: "Informe a nota (NFC-e ou NF-e), a série de 1 a 999 e o próximo número, só com números.",
  confirmar: "Confirme que conferiu a série e o próximo número com seu contador.",
  soProducao: "A numeração de produção só é informada com a loja em produção.",
  incerto: "O emissor não respondeu a tempo. Espere 5 minutos e informe os mesmos dados de novo.",
  falhou: "Não foi possível gravar a numeração no emissor agora. Nada foi emitido. Tente de novo em instantes.",
} as const;

const RECUSA: Record<Extract<ResultadoConfigurar, { ok: false }>["motivo"], string> = {
  em_andamento: "Já há uma gravação de numeração em andamento. Espere alguns minutos.",
  ja_gravada: "A numeração desta nota já foi gravada. Daqui em diante o emissor controla o número. Para mudar, fale com o suporte.",
  sem_numeracao: MSG_NUMERACAO.falhou,
  sem_config: "Salve os dados da empresa na tela Fiscal antes.",
  sem_csc: "Salve o CSC de produção antes de informar a numeração da NFC-e.",
  nota_processando: "Há uma nota desta loja em processamento. Consulte a situação dela e tente de novo.",
  numero_menor: "O emissor já está em um número maior nesta série. Confira o próximo número com seu contador.",
  fora_de_producao: MSG_NUMERACAO.falhou,
};

export function criarHandler(deps: Dependencias) {
  const log = deps.log ?? (() => {});
  return comTratamento("fiscal-produtos-numeracao", deps, async (req) => {
    const acesso = await autenticarDonoLiberado(req, deps);
    const corpo = await req.json().catch(() => null) as Record<string, unknown> | null;
    const modelo = corpo?.modelo;
    const numeracao = validarNumeracaoProdutos(corpo?.serie, corpo?.proximo_numero);
    if ((modelo !== "nfce" && modelo !== "nfe") || !numeracao) return json({ error: MSG_NUMERACAO.corpo }, 400);
    if (corpo?.confirmar !== true) return json({ error: MSG_NUMERACAO.confirmar, motivo: "confirmar" }, 400);

    const { config, ambiente } = await lerMatrizNfse(deps, acesso.userId);
    if (ambiente !== "producao") return json({ error: MSG_NUMERACAO.soProducao, motivo: "so_producao" }, 409);
    const configId = String(config.id);
    const contexto = { funcao: "numeracao", modelo };
    const loja = await autorizarProdutosProducao(deps, acesso, { configId, hoje: deps.hoje ?? hojeBrasilia, contexto });
    const amb = await depsProdutosDoAmbiente(deps, "producao", contexto);
    try {
      const r = await configurarProdutosProducao(amb, { userId: acesso.userId, config, loja, modelo, numeracao });
      if (!r.ok) {
        log("numeração não gravada", { configId, modelo, motivo: r.motivo });
        const detalhe = r.proximo ? ` O emissor está no número ${r.proximo}.` : "";
        return json({ error: RECUSA[r.motivo] + detalhe, motivo: r.motivo }, 409);
      }
    } catch (err) {
      if (!(err instanceof ErroProvedor)) throw err;
      log("numeração não gravada", { configId, modelo, motivo: err.motivo });
      return json({ error: err.resultadoIncerto ? MSG_NUMERACAO.incerto : MSG_NUMERACAO.falhou, motivo: "emissor" }, 502);
    }
    await registrarEvento(deps, null, "produtos.numeracao_gravada", { modelo, serie: numeracao.serie, proximo: numeracao.proximoNumero });
    return json({ gravada: true, modelo, serie: numeracao.serie, proximo_numero: numeracao.proximoNumero });
  });
}
