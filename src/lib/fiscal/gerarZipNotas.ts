import { zipSync } from "fflate";
import type { ArquivoZip, ForaDoZip } from "./listaNotas.ts";

/**
 * Monta o ZIP no navegador. Um arquivo que falha não derruba os outros: vai para `falhas`.
 * Só recebe bytes; nada sai do aparelho. Sem imports "@/" (testado com node --test).
 */
export interface OpcoesZip {
  baixar: (arquivo: ArquivoZip) => Promise<Uint8Array>;
  onProgresso?: (feitos: number, total: number) => void;
  cancelado?: () => boolean;
  paralelos?: number;
  /** Tentativas por arquivo. */
  tentativas?: number;
  /** Um download parado não pode travar a barra para sempre. */
  limiteMs?: number;
}

export interface ResultadoZip {
  /** null = nenhum arquivo entrou, ou foi cancelado. */
  zip: Uint8Array | null;
  incluidos: number;
  falhas: ForaDoZip[];
  cancelado: boolean;
}

function comLimite<T>(promessa: Promise<T>, ms: number): Promise<T> {
  let relogio: ReturnType<typeof setTimeout>;
  const estouro = new Promise<never>((_, recusar) => { relogio = setTimeout(() => recusar(new Error("tempo esgotado")), ms); });
  return Promise.race([promessa, estouro]).finally(() => clearTimeout(relogio));
}

export async function gerarZipNotas(arquivos: ArquivoZip[], o: OpcoesZip): Promise<ResultadoZip> {
  const { paralelos = 4, tentativas = 2, limiteMs = 30_000, cancelado = () => false } = o;
  const baixados = new Map<string, Uint8Array>();
  const falhas = new Set<string>();
  let proximo = 0;
  let feitos = 0;
  o.onProgresso?.(0, arquivos.length);

  const trabalhar = async () => {
    while (proximo < arquivos.length && !cancelado()) {
      const arquivo = arquivos[proximo++];
      for (let i = 1; i <= tentativas && !baixados.has(arquivo.nome); i++) {
        try {
          const bytes = await comLimite(o.baixar(arquivo), limiteMs);
          if (bytes.length > 0) baixados.set(arquivo.nome, bytes);
        } catch {
          // Tenta de novo; na última, o arquivo entra em `falhas`.
        }
      }
      if (!baixados.has(arquivo.nome)) falhas.add(arquivo.nome);
      o.onProgresso?.(++feitos, arquivos.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(paralelos, arquivos.length) }, trabalhar));
  if (cancelado()) return { zip: null, incluidos: 0, falhas: [], cancelado: true };

  // Ordem do plano, não a de chegada. PDF já é comprimido: guarda sem comprimir de novo.
  const entradas = arquivos.filter((a) => baixados.has(a.nome));
  const zip = entradas.length === 0
    ? null
    : zipSync(Object.fromEntries(entradas.map((a) => [a.nome, [baixados.get(a.nome)!, { level: a.nome.endsWith(".pdf") ? 0 : 6 }]])));
  return {
    zip,
    incluidos: entradas.length,
    falhas: arquivos.filter((a) => falhas.has(a.nome)).map((a) => ({ nome: a.nome, motivo: "falha" })),
    cancelado: false,
  };
}
