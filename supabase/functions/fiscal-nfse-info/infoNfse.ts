// Fluxo de fiscal-nfse-info (fase 4): leitura para a tela Fiscal. A consulta do
// município é SÓ informativa (sandbox e produção divergem; não decide nada).
import {
  autenticarAdmin,
  chaveDaEmpresa,
  comTratamento,
  json,
  lerMatrizHomologacao,
} from "../_shared/fiscal/acesso.ts";
import type { ConfigNfseEmpresa, MunicipioNfse } from "../_shared/fiscal/nfse.ts";
import { chaveTitularParaLeitura, type DependenciasNfse } from "../_shared/fiscal/nfseAcesso.ts";
import { ErroProvedor } from "../_shared/fiscal/provedor.ts";

export type Dependencias = DependenciasNfse;

export const MSG_MUNICIPIO_NAO_INTEGRADO = "O emissor não emite NFS-e para este município.";

export function criarHandler(deps: Dependencias) {
  const log = deps.log ?? (() => {});

  return comTratamento("fiscal-nfse-info", deps, async (req) => {
    const userId = await autenticarAdmin(req, deps);
    const config = await lerMatrizHomologacao(deps, userId);
    const erros: { empresa?: string; municipio?: string } = {};

    let empresa: ConfigNfseEmpresa | null = null;
    if (config.spedy_company_id) {
      // Confere o vínculo (marcador da titular, chave guardada), mas a leitura das
      // settings usa a chave TITULAR: a chave da empresa recebe 403 em /companies.
      await chaveDaEmpresa(deps, config);
      const chaveLeitura = chaveTitularParaLeitura(deps);
      try {
        empresa = await deps.nfse.lerConfigNfse(String(config.spedy_company_id), chaveLeitura);
      } catch (err) {
        if (!(err instanceof ErroProvedor)) throw err;
        log("configurações da empresa não lidas", { configId: config.id, motivo: err.motivo, status: err.status });
        erros.empresa = err.message;
      }
    }

    let municipio: MunicipioNfse | null = null;
    const ibge = String(config.codigo_ibge_municipio ?? "");
    if (/^\d{7}$/.test(ibge)) {
      try {
        municipio = await deps.nfse.lerMunicipio(ibge);
        if (!municipio) erros.municipio = MSG_MUNICIPIO_NAO_INTEGRADO;
      } catch (err) {
        if (!(err instanceof ErroProvedor)) throw err;
        erros.municipio = err.message;
      }
    }

    return json({ empresa, municipio, erros });
  });
}
