// Adaptador da Spedy para NFC-e e NF-e (fase 5C). SÓ SANDBOX: não há opção de
// ambiente; a produção é a etapa 5D. Rotas (openapi v1, lido em 2026-12-28):
//   GET/PUT /companies/{id}/settings            blocos consumerInvoice (NFC-e) e productInvoice (NF-e)
//   POST    /consumer-invoices | /product-invoices
//   GET     .../{id} | .../{id}/xml | .../{id}/pdf | ...?integrationId=
// /companies exige a chave TITULAR; as rotas das notas usam a da própria empresa.
//
// "production" no bloco emite nota REAL até dentro do sandbox: configurar() nunca
// grava esse valor e não mexe num bloco que já esteja assim.
import { AMBIENTE_HOMOLOGACAO, AMBIENTE_PRODUCAO } from "./nfse.ts";
import type { ModeloNotaProdutos } from "./notaProdutosOS.ts";
import type { AjusteProdutos, ConfigProdutosEmpresa, NotaProdutosEmissor, ProvedorProdutos } from "./produtos.ts";
import { ErroProvedor } from "./provedor.ts";
import { criarChamada, erroNfse, notaDoEmissor, xmlDoCancelamento } from "./spedyNfse.ts";

type Bloco = Record<string, unknown>;
const ROTA: Record<ModeloNotaProdutos, string> = { nfce: "/consumer-invoices", nfe: "/product-invoices" };
const BLOCO: Record<ModeloNotaProdutos, string> = { nfce: "consumerInvoice", nfe: "productInvoice" };

const semEnvelope = (c: unknown): unknown =>
  c && typeof c === "object" && !Array.isArray(c) && "result" in c ? (c as { result: unknown }).result : c;
const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);

function notaDeProdutos(corpo: unknown): NotaProdutosEmissor {
  const base = notaDoEmissor(corpo);
  const n = semEnvelope(corpo) as Bloco;
  const serie = n.series;
  return {
    ...base,
    serie: typeof serie === "number" || typeof serie === "string" ? String(serie) : null,
    chave: texto(n.accessKey),
  };
}

function blocoDoModelo(corpo: unknown, modelo: ModeloNotaProdutos): Bloco {
  const raiz = semEnvelope(corpo);
  if (!raiz || typeof raiz !== "object" || Array.isArray(raiz)) throw erroNfse("resposta_invalida", false);
  const b = (raiz as Bloco)[BLOCO[modelo]];
  return b && typeof b === "object" && !Array.isArray(b) ? (b as Bloco) : {};
}

/** Pura. O PUT substitui o bloco inteiro: devolve o atual só com o necessário trocado. */
export function blocoProdutosSandbox(atual: Bloco, ajuste: AjusteProdutos): Bloco {
  const serie = atual.series;
  const temSerie = (typeof serie === "string" && serie.trim() !== "") || (typeof serie === "number" && serie > 0);
  return {
    ...atual,
    environmentType: AMBIENTE_HOMOLOGACAO,
    series: temSerie ? serie : ajuste.serie,
    nextNumber: typeof atual.nextNumber === "number" && atual.nextNumber > 0 ? atual.nextNumber : 1,
    ...(ajuste.csc ? { tokenId: ajuste.csc.tokenId, csc: ajuste.csc.token } : {}),
  };
}

export function criarSpedyProdutos(op: { fetch: typeof fetch; tempoLimiteMs?: number }): ProvedorProdutos {
  const chamar = criarChamada({ ...op, ambiente: "homologacao" });
  const id = encodeURIComponent;
  const settings = (empresaId: string) => `/companies/${id(empresaId)}/settings`;
  /** O bloco lido/gravado tem o CSC: o texto de erro do emissor nunca sai daqui. */
  const semDetalhe = async <T>(f: () => Promise<T>): Promise<T> => {
    try {
      return await f();
    } catch (err) {
      if (err instanceof ErroProvedor) throw erroNfse(err.motivo, err.resultadoIncerto);
      throw erroNfse("rede", true);
    }
  };

  return {
    lerConfig: (modelo, empresaId, chaveTitular) =>
      semDetalhe(async (): Promise<ConfigProdutosEmpresa> => {
        const b = blocoDoModelo((await chamar("GET", settings(empresaId), chaveTitular)).json, modelo);
        return {
          ambiente: texto(b.environmentType),
          serie: typeof b.series === "number" ? String(b.series) : texto(b.series),
          proximoNumero: typeof b.nextNumber === "number" ? b.nextNumber : null,
          tokenId: typeof b.tokenId === "number" ? String(b.tokenId) : texto(b.tokenId),
          temCsc: texto(b.csc) !== null,
        };
      }),
    configurar: (modelo, empresaId, chaveTitular, ajuste) =>
      semDetalhe(async () => {
        const atual = blocoDoModelo((await chamar("GET", settings(empresaId), chaveTitular)).json, modelo);
        if (atual.environmentType === AMBIENTE_PRODUCAO) return "producao" as const;
        // Só o bloco deste modelo: NFS-e e o outro modelo não são enviados, então não mudam.
        await chamar("PUT", settings(empresaId), chaveTitular, JSON.stringify({ [BLOCO[modelo]]: blocoProdutosSandbox(atual, ajuste) }));
        return "configurada" as const;
      }),
    async emitir(modelo, chave, corpo) {
      return notaDeProdutos((await chamar("POST", ROTA[modelo], chave, JSON.stringify(corpo))).json);
    },
    async consultar(modelo, chave, notaId) {
      const r = await chamar("GET", `${ROTA[modelo]}/${id(notaId)}`, chave);
      try {
        return notaDeProdutos(r.json);
      } catch {
        throw erroNfse("resposta_invalida", false); // leitura: nada mudou no emissor
      }
    },
    async buscarPorIntegracao(modelo, chave, integrationId) {
      const r = semEnvelope((await chamar("GET", `${ROTA[modelo]}?integrationId=${id(integrationId)}&page=1&pageSize=10`, chave)).json);
      const itens = Array.isArray(r) ? r : (r && typeof r === "object" && Array.isArray((r as Bloco).items) ? (r as { items: unknown[] }).items : null);
      if (!itens) throw erroNfse("resposta_invalida", false);
      const doMesmo = itens.filter((x) => (x as Bloco | null)?.integrationId === integrationId);
      if (doMesmo.length > 1) throw erroNfse("resposta_invalida", false);
      return doMesmo.length === 1 ? notaDeProdutos(doMesmo[0]) : null;
    },
    async baixarXml(modelo, chave, notaId) {
      return { bytes: (await chamar("GET", `${ROTA[modelo]}/${id(notaId)}/xml`, chave, undefined, true)).bytes! };
    },
    async baixarPdf(modelo, chave, notaId) {
      return { bytes: (await chamar("GET", `${ROTA[modelo]}/${id(notaId)}/pdf`, chave, undefined, true)).bytes! };
    },
    baixarXmlCancelamento: (modelo, chave, notaId) => xmlDoCancelamento(chamar, `${ROTA[modelo]}/${id(notaId)}`, chave),
  };
}
