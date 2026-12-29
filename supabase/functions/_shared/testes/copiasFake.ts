// Bucket notas-fiscais-arquivos e tabela notas_fiscais_arquivos em memória (Fiscal 7, D).
import type { ArmazenamentoCopias, LinhaCopia } from "../fiscal/copiaNotas.ts";

export function copiasFake(op: { falharGravar?: boolean; falharLeitura?: boolean; falharRegistro?: boolean } = {}) {
  const arquivos = new Map<string, { bytes: Uint8Array; mime: string }>();
  const linhas: LinhaCopia[] = [];
  const copias: ArmazenamentoCopias = {
    existentes: (id) => (op.falharLeitura ? Promise.reject(new Error("fora")) : Promise.resolve(linhas.filter((l) => l.nota_id === id).map((l) => l.tipo))),
    gravar: (caminho, bytes, mime) => {
      if (op.falharGravar) return Promise.reject(new Error("storage fora"));
      if (!arquivos.has(caminho)) arquivos.set(caminho, { bytes, mime });
      return Promise.resolve(arquivos.get(caminho)!.bytes);
    },
    registrar: (l) => {
      if (op.falharRegistro) return Promise.reject(new Error("banco fora"));
      if (!linhas.some((x) => x.nota_id === l.nota_id && x.tipo === l.tipo)) linhas.push(l);
      return Promise.resolve();
    },
  };
  return { copias, arquivos, linhas, op };
}
