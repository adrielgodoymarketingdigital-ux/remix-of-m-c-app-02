// Adaptador da Spedy para a empresa REAL de uma loja (D3): procurar por CNPJ, criar,
// enviar e ler o certificado, na URL de PRODUÇÃO. Separado de criarSpedy (sandbox)
// de propósito: nenhum parâmetro transforma um no outro. Só fiscal-producao-ativar
// usa, depois de reservar a vaga.
//
// NUNCA EXCLUIR EMPRESA POR CÓDIGO. Não criar aqui (nem em lugar nenhum) rota,
// função ou botão que exclua empresa na Spedy: excluir faz as notas autorizadas
// deixarem de poder ser consultadas, e recadastrar o CNPJ não traz o histórico
// (confirmado pela Spedy). Quando for mesmo preciso, o admin exclui à mão no painel
// da Spedy, só empresa SEM nenhuma nota (procedimento da vaga incerta em
// fiscal-producao-ativar/ativar.ts).
//
// chaveTitular = secret SPEDY_PROD_API_KEY.
import { type ClienteEmpresa, criarClienteEmpresa, type OpcoesSpedy, urlSpedy } from "./spedy.ts";
import { criarChamada, erroNfse } from "./spedyNfse.ts";

/** Sem atualizarConfiguracoes: a NFS-e de produção é configurada só por configurarNfseProducao.ts. */
export type ProvedorEmpresaProducao = Omit<ClienteEmpresa, "atualizarConfiguracoes"> & {
  /** Já existe empresa com este CNPJ na conta? Só leitura. Não conseguiu ver a lista INTEIRA: lança. */
  existeCnpj(cnpj: string): Promise<boolean>;
};

const MAX_PAGINAS = 20;
const limpo = (v: unknown) => String(v ?? "").replace(/[^0-9A-Za-z]/g, "").toUpperCase();

export function criarSpedyEmpresaProducao(op: OpcoesSpedy): ProvedorEmpresaProducao {
  const { atualizarConfiguracoes: _fora, ...cliente } = criarClienteEmpresa(urlSpedy("producao"), op);
  const chamar = criarChamada({ fetch: op.fetch, tempoLimiteMs: op.tempoLimiteMs, ambiente: "producao" });
  return {
    ...cliente,
    async existeCnpj(cnpj) {
      // A API não filtra por CNPJ (documentação lida em 2026-12-28): percorre as páginas.
      for (let page = 1; page <= MAX_PAGINAS; page++) {
        const { json } = await chamar("GET", `/companies?page=${page}&pageSize=100`, op.chaveTitular);
        const corpo = (json && typeof json === "object" && "result" in json ? json.result : json) as { items?: unknown; hasNext?: unknown } | unknown[] | null;
        const itens = Array.isArray(corpo) ? corpo : corpo?.items;
        if (!Array.isArray(itens)) throw erroNfse("resposta_invalida", false);
        if (itens.some((e) => limpo((e as { federalTaxNumber?: unknown } | null)?.federalTaxNumber) === cnpj)) return true;
        if (itens.length === 0 || (!Array.isArray(corpo) && corpo?.hasNext === false)) return false;
      }
      throw erroNfse("resposta_invalida", false);
    },
  };
}
