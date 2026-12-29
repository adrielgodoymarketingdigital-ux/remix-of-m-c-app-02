// Mudanças FINAIS da nota de produtos (autorizada e cancelada), num lugar só para
// emitir, consultar e cancelar (Fiscal 8).
import type { Linha } from "./acesso.ts";
import { guardarCopias, type ResultadoCopia, type TipoCopia } from "./copiaNotas.ts";
import { registrarEvento } from "./nfseAcesso.ts";
import type { ModeloNotaProdutos } from "./notaProdutosOS.ts";
import type { ProvedorProdutos } from "./produtos.ts";
import type { DependenciasProdutos } from "./produtosAcesso.ts";

/** Emissor e chave do MESMO ambiente da nota. */
export interface EmissorDaNota {
  emissor: ProvedorProdutos;
  chave: string;
}

/**
 * Cópia privada de XML/PDF (Fiscal 7), igual para consultar e cancelar. Só copia nota
 * autorizada ou cancelada; undefined = nada a copiar. Nunca lança nem muda a nota.
 * `abrir` só roda se faltar algum arquivo e entrega emissor e chave do ambiente DA NOTA.
 */
export async function copiarNotaProdutos(
  deps: DependenciasProdutos,
  p: { nota: Linha; userId: string; abrir: () => Promise<EmissorDaNota>; baixados?: Partial<Record<TipoCopia, Uint8Array>> },
): Promise<ResultadoCopia | undefined> {
  const { nota } = p;
  if (!deps.copias || !nota.spedy_id || !["autorizada", "cancelada"].includes(String(nota.status))) return undefined;
  const modelo: ModeloNotaProdutos = nota.tipo === "nfe" ? "nfe" : "nfce";
  return await guardarCopias({
    copias: deps.copias,
    nota,
    userId: p.userId,
    baixados: p.baixados,
    log: deps.log ?? (() => {}),
    evento: (tipo, payload) => registrarEvento(deps, String(nota.id), `produtos.${tipo}`, payload),
    fontes: async () => {
      const { emissor, chave } = await p.abrir();
      const id = String(nota.spedy_id);
      return {
        xml: () => emissor.baixarXml(modelo, chave, id),
        pdf: () => emissor.baixarPdf(modelo, chave, id),
        xml_cancelamento: emissor.baixarXmlCancelamento && (() => emissor.baixarXmlCancelamento!(modelo, chave, id)),
      };
    },
  });
}

/** Só com a confirmação do emissor. Mantém o motivo pedido e os arquivos já guardados. */
export async function marcarCancelada(
  deps: DependenciasProdutos,
  nota: Linha,
  p: { spedyStatus: string; protocolo?: string | null; origem: "emissao" | "consulta" | "cancelamento"; extra?: Linha },
): Promise<void> {
  const agora = deps.agora ?? (() => new Date().toISOString());
  const campos: Linha = {
    ...p.extra,
    status: "cancelada",
    spedy_status: p.spedyStatus,
    cancelada_em: nota.cancelada_em ?? agora(),
    motivo_erro: null,
    ...(p.protocolo ? { retorno: { ...((nota.retorno as Linha | null) ?? {}), cancelamento_protocolo: p.protocolo } } : {}),
  };
  const up = await deps.db.from("notas_fiscais").update(campos).eq("id", nota.id);
  if (up.error) throw new Error(up.error.message);
  Object.assign(nota, campos);
  await registrarEvento(deps, String(nota.id), "produtos.cancelada", { spedy_status: p.spedyStatus, origem: p.origem });
}
