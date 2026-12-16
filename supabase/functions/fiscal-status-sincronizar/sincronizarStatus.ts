// Fluxo de fiscal-status-sincronizar (etapa 3): lê no emissor o certificado da
// empresa (chave da própria empresa, decifrada só em memória) e atualiza
// certificado_validade e certificado_status em fiscal_config. Não emite nada.
import {
  autenticarAdmin,
  chaveDaEmpresa,
  comTratamento,
  type DependenciasFiscais,
  estadoDaConfig,
  hojeBrasilia,
  json,
  lerMatrizHomologacao,
} from "../_shared/fiscal/acesso.ts";
import { ErroProvedor, statusDoCertificado } from "../_shared/fiscal/provedor.ts";

export type Dependencias = DependenciasFiscais;

export function criarHandler(deps: Dependencias) {
  const log = deps.log ?? (() => {});
  const hoje = deps.hoje ?? hojeBrasilia;

  return comTratamento("fiscal-status-sincronizar", deps, async (req) => {
    const userId = await autenticarAdmin(req, deps);
    const config = await lerMatrizHomologacao(deps, userId);
    const configId = String(config.id);
    const chave = await chaveDaEmpresa(deps, config);

    let estado;
    try {
      estado = await deps.provedor.lerEmpresa(String(config.spedy_company_id), chave);
    } catch (err) {
      if (!(err instanceof ErroProvedor)) throw err;
      log("leitura no emissor falhou", { configId, motivo: err.motivo, status: err.status });
      return json({ error: err.message }, 502);
    }

    const atualizacao = {
      certificado_validade: estado.certificado?.validade ?? null,
      certificado_status: statusDoCertificado(estado.certificado, hoje()),
    };
    const up = await deps.db.from("fiscal_config").update(atualizacao).eq("id", configId);
    if (up.error) throw new Error(up.error.message);

    log("status sincronizado", { configId, status: atualizacao.certificado_status });
    return json({ config: estadoDaConfig({ ...config, ...atualizacao }) });
  });
}
