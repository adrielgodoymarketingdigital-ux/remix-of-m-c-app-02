// Fluxo de fiscal-status-sincronizar (etapa 3): lê no emissor o certificado da
// empresa (chave da própria empresa, decifrada só em memória) e atualiza
// certificado_validade e certificado_status em fiscal_config. Não emite nada.
// Quem chama: admin ou dono liberado (autenticarDonoLiberado). Config em
// produção: admin com a mesma liberação da emissão (FISCAL_PRODUCAO_USER_IDS),
// leitura na URL de produção com a chave da titular de produção. Dono em produção
// (D3): só com a empresa real ativa; grava nela, e fiscal_config (teste) não muda.
import {
  autenticarDonoLiberado,
  comTratamento,
  type DependenciasFiscais,
  estadoDaConfig,
  hojeBrasilia,
  json,
} from "../_shared/fiscal/acesso.ts";
import { comPlanoBDoCertificado } from "../_shared/fiscal/chaveCertificado.ts";
import { type AcessoProducaoNfse, chaveDaEmpresaNoAmbiente, matrizParaLeitura } from "../_shared/fiscal/nfseAcesso.ts";
import { ErroProvedor, statusDoCertificado } from "../_shared/fiscal/provedor.ts";

/** Ausente `producao` = config em produção recusada (409 producao_nao_liberada). */
export type Dependencias = DependenciasFiscais & { producao?: AcessoProducaoNfse };

export function criarHandler(deps: Dependencias) {
  const log = deps.log ?? (() => {});
  const hoje = deps.hoje ?? hojeBrasilia;

  return comTratamento("fiscal-status-sincronizar", deps, async (req) => {
    const acesso = await autenticarDonoLiberado(req, deps);
    const { config, ambiente, amb, loja } = await matrizParaLeitura(deps, acesso, "fiscal-status-sincronizar");
    const configId = String(config.id);
    const daEmpresa = await chaveDaEmpresaNoAmbiente(amb, config, ambiente, loja);
    const ler = (chave: string) => amb.provedor.lerEmpresa(String(config.spedy_company_id), chave);

    let estado;
    try {
      estado = loja
        ? await comPlanoBDoCertificado({ empresa: daEmpresa, titular: amb.chaveTitular() }, ler, log)
        : await ler(daEmpresa);
    } catch (err) {
      if (!(err instanceof ErroProvedor)) throw err;
      log("leitura no emissor falhou", { configId, ambiente, motivo: err.motivo, status: err.status });
      return json({ error: err.message }, 502);
    }

    const atualizacao = {
      certificado_validade: estado.certificado?.validade ?? null,
      certificado_status: statusDoCertificado(estado.certificado, hoje()),
    };
    const up = loja
      ? await deps.db.from("fiscal_empresas_producao").update(atualizacao).eq("id", loja.id)
      : await deps.db.from("fiscal_config").update(atualizacao).eq("id", configId);
    if (up.error) throw new Error(up.error.message);

    log("status sincronizado", { configId, ambiente, status: atualizacao.certificado_status });
    return json({ config: estadoDaConfig({ ...config, ...atualizacao }) });
  });
}
