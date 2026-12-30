// Adaptador da Spedy para NFC-e e NF-e (fase 5C; produção no Fiscal 8). Sem a opção
// `ambiente` é o SANDBOX. Rotas (openapi v1, lido em 2026-12-28 e 2026-12-29):
//   GET/PUT /companies/{id}/settings            blocos consumerInvoice (NFC-e) e productInvoice (NF-e)
//   POST    /consumer-invoices | /product-invoices
//   DELETE  .../{id} { reason }                 cancelamento assíncrono até "canceled"
//   GET     .../{id} | .../{id}/xml | .../{id}/pdf | ...?integrationId=
// /companies exige a chave TITULAR; as rotas das notas usam a da própria empresa.
//
// "production" no bloco emite nota REAL até dentro do sandbox: configurar() nunca
// grava esse valor e não mexe num bloco que já esteja assim. Só configurarProducao()
// grava, e só no adaptador criado com ambiente "producao".
import { dataDaSefaz } from "./autorizacao.ts";
import { AMBIENTE_HOMOLOGACAO, AMBIENTE_PRODUCAO } from "./nfse.ts";
import type { ModeloNotaProdutos } from "./notaProdutosOS.ts";
import {
  type AjusteProdutos,
  type AjusteProdutosProducao,
  type ConfigProdutosEmpresa,
  type NotaProdutosEmissor,
  type ProvedorProdutos,
  traduzirRecusaCancelamento,
} from "./produtos.ts";
import { ErroProvedor } from "./provedor.ts";
import type { AmbienteSpedy } from "./spedy.ts";
import { criarChamada, ErroNfse, erroNfse, notaDoEmissor, xmlDoCancelamento } from "./spedyNfse.ts";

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
  const autorizadaEm = dataDaSefaz((n.authorization as Bloco | null | undefined)?.date);
  return {
    ...base,
    ...(autorizadaEm && { autorizadaEm }),
    serie: typeof serie === "number" || typeof serie === "string" ? String(serie) : null,
    chave: texto(n.accessKey),
    protocoloCancelamento: texto((n.cancellation as Bloco | null | undefined)?.protocol),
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

/** Pura. Bloco de PRODUÇÃO: o atual inteiro, com numeração e/ou CSC trocados. */
export function blocoProdutosProducao(atual: Bloco, ajuste: AjusteProdutosProducao): Bloco {
  return {
    ...atual,
    environmentType: AMBIENTE_PRODUCAO,
    ...(ajuste.numeracao ? { series: ajuste.numeracao.serie, nextNumber: ajuste.numeracao.proximoNumero } : {}),
    ...(ajuste.csc ? { tokenId: ajuste.csc.tokenId, csc: ajuste.csc.token } : {}),
  };
}

export function criarSpedyProdutos(op: { fetch: typeof fetch; tempoLimiteMs?: number; ambiente?: AmbienteSpedy }): ProvedorProdutos {
  const producao = op.ambiente === "producao";
  const chamar = criarChamada({ ...op, ambiente: producao ? "producao" : "homologacao" });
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
        if (producao) throw erroNfse("nao_configurado", false);
        const atual = blocoDoModelo((await chamar("GET", settings(empresaId), chaveTitular)).json, modelo);
        if (atual.environmentType === AMBIENTE_PRODUCAO) return "producao" as const;
        // Só o bloco deste modelo: NFS-e e o outro modelo não são enviados, então não mudam.
        await chamar("PUT", settings(empresaId), chaveTitular, JSON.stringify({ [BLOCO[modelo]]: blocoProdutosSandbox(atual, ajuste) }));
        return "configurada" as const;
      }),
    configurarProducao: (modelo, empresaId, chaveTitular, ajuste) =>
      semDetalhe(async () => {
        if (!producao || !empresaId || (modelo === "nfe" && ajuste.csc)) throw erroNfse("nao_configurado", false);
        const ler = async () => blocoDoModelo((await chamar("GET", settings(empresaId), chaveTitular)).json, modelo);
        const numero = (b: Bloco) => (typeof b.nextNumber === "number" ? b.nextNumber : 0);
        const mesma = (a: unknown, b: unknown) => a !== null && a !== undefined && String(a).trim() !== "" && Number(a) === Number(b);
        const atual = await ler();
        const emProducao = atual.environmentType === AMBIENTE_PRODUCAO;
        const n = ajuste.numeracao;
        if (!n && !emProducao) return { resultado: "fora_de_producao" as const };
        // Voltar o número repetiria nota real: nunca.
        if (n && emProducao && mesma(atual.series, n.serie) && numero(atual) > n.proximoNumero) {
          return { resultado: "numero_menor" as const, proximo: numero(atual) };
        }
        // Só o bloco deste modelo: NFS-e e o outro modelo não são enviados, então não mudam.
        await chamar("PUT", settings(empresaId), chaveTitular, JSON.stringify({ [BLOCO[modelo]]: blocoProdutosProducao(atual, ajuste) }));
        const depois = await ler();
        const certo = depois.environmentType === AMBIENTE_PRODUCAO &&
          (n ? mesma(depois.series, n.serie) && numero(depois) === n.proximoNumero : mesma(depois.series, atual.series) && numero(depois) >= numero(atual)) &&
          (!ajuste.csc || (mesma(depois.tokenId, ajuste.csc.tokenId) && texto(depois.csc) !== null));
        if (!certo) throw erroNfse("resposta_invalida", false);
        return { resultado: "configurada" as const };
      }),
    async cancelar(modelo, chave, notaId, motivo) {
      let r: { json: unknown };
      try {
        r = await chamar("DELETE", `${ROTA[modelo]}/${id(notaId)}`, chave, JSON.stringify({ reason: motivo }));
      } catch (err) {
        // Recusa: mensagem própria do cancelamento; o texto bruto segue em `detalhe` (só para o evento).
        if (err instanceof ErroNfse && err.motivo === "validacao") {
          throw new ErroNfse("validacao", traduzirRecusaCancelamento(err.detalhe, err.codigos), false, err.status, err.detalhe, err.codigos);
        }
        throw err;
      }
      return notaDeProdutos(r.json); // 200 sem nota reconhecível: incerto, quem chama confere
    },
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
