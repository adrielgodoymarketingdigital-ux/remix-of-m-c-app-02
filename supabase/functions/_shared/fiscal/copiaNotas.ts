// Cópia privada do XML e do PDF das notas autorizadas e canceladas (Fiscal 7, D).
// Bucket privado notas-fiscais-arquivos + tabela notas_fiscais_arquivos (tamanho e
// SHA-256), migration 20270104130000. A guarda fiscal é obrigação do lojista: esta
// cópia existe porque o emissor só mantém os arquivos enquanto a conta existe.
//
// guardarCopias NUNCA lança e NUNCA muda a nota: o que falhou volta em `pendentes`,
// vira o evento "copia_pendente" e é tentado de novo na próxima consulta. Um arquivo
// já guardado nunca é sobrescrito. O conteúdo nunca vai para log, evento ou resposta.
import type { Linha } from "./acesso.ts";
import { type ArquivoBaixado, arquivoReal } from "./nfse.ts";
import { ErroProvedor } from "./provedor.ts";

export type TipoCopia = "xml" | "pdf" | "xml_cancelamento";

/** Mesmo limite do bucket e do CHECK de tamanho_bytes. */
export const LIMITE_COPIA_BYTES = 10 * 1024 * 1024;

export interface LinhaCopia {
  nota_id: string;
  user_id: string;
  tipo: TipoCopia;
  caminho: string;
  tamanho_bytes: number;
  sha256: string;
}

export interface ArmazenamentoCopias {
  /** Tipos já registrados para a nota. Lança se não der para ler. */
  existentes(notaId: string): Promise<string[]>;
  /**
   * Grava sem sobrescrever e devolve o que ficou guardado: se o arquivo já existia
   * (duas consultas ao mesmo tempo, ou queda antes do registro), os bytes DELE.
   */
  gravar(caminho: string, bytes: Uint8Array, mime: string): Promise<Uint8Array>;
  /** Registra na tabela. Linha repetida (nota_id, tipo) = já registrada, não é erro. */
  registrar(linha: LinhaCopia): Promise<void>;
}

export interface FontesCopia {
  xml: () => Promise<ArquivoBaixado>;
  pdf: () => Promise<ArquivoBaixado>;
  /** null = o emissor não tem XML do cancelamento. Ausente = o adaptador não sabe buscar. */
  xml_cancelamento?: () => Promise<ArquivoBaixado | null>;
}

export interface ResultadoCopia {
  pendentes: TipoCopia[];
  /** Nota cancelada sem XML de cancelamento disponível no emissor (não é falha). */
  sem_xml_cancelamento: boolean;
}

export const caminhoCopia = (userId: string, notaId: string, tipo: TipoCopia) =>
  `${userId}/${notaId}/${tipo}.${tipo === "pdf" ? "pdf" : "xml"}`;

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function guardarCopias(p: {
  copias: ArmazenamentoCopias;
  /** Já com o status final: só autorizada e cancelada são copiadas. */
  nota: Linha;
  userId: string;
  /** Só é chamada se faltar algum arquivo. Pode lançar (chave ou ambiente indisponível). */
  fontes: () => Promise<FontesCopia>;
  /** Arquivos já baixados nesta consulta: não baixa duas vezes. */
  baixados?: Partial<Record<TipoCopia, Uint8Array>>;
  log: (passo: string, detalhes?: Record<string, unknown>) => void;
  evento: (tipo: string, payload: Record<string, unknown>) => Promise<void>;
}): Promise<ResultadoCopia> {
  const notaId = String(p.nota.id);
  const tipos: TipoCopia[] = p.nota.status === "cancelada" ? ["xml", "pdf", "xml_cancelamento"] : ["xml", "pdf"];
  const motivos: Record<string, string> = {};
  let semXmlCancelamento = false;
  const motivoDe = (err: unknown) => (err instanceof ErroProvedor ? err.motivo : "gravacao");

  let faltam = tipos;
  try {
    const ja = await p.copias.existentes(notaId);
    faltam = tipos.filter((t) => !ja.includes(t));
    if (faltam.length === 0) return { pendentes: [], sem_xml_cancelamento: false };
    const fontes = await p.fontes();
    await Promise.all(faltam.map(async (tipo) => {
      try {
        let bytes: Uint8Array | undefined = p.baixados?.[tipo];
        if (!bytes) {
          const baixado = await fontes[tipo]?.();
          if (!baixado) {
            semXmlCancelamento = true;
            return;
          }
          bytes = arquivoReal(baixado.bytes, tipo === "pdf" ? "pdf" : "xml") ?? undefined;
        }
        if (!bytes) return void (motivos[tipo] = "irreconhecivel");
        if (bytes.length > LIMITE_COPIA_BYTES) return void (motivos[tipo] = "grande_demais");
        const caminho = caminhoCopia(p.userId, notaId, tipo);
        const guardado = await p.copias.gravar(caminho, bytes, tipo === "pdf" ? "application/pdf" : "application/xml");
        await p.copias.registrar({
          nota_id: notaId,
          user_id: p.userId,
          tipo,
          caminho,
          tamanho_bytes: guardado.length,
          sha256: await sha256Hex(guardado),
        });
      } catch (err) {
        motivos[tipo] = motivoDe(err);
      }
    }));
  } catch (err) {
    // Sem leitura do que já existe, ou sem chave/ambiente para falar com o emissor.
    for (const t of faltam) motivos[t] ??= motivoDe(err);
  }

  const pendentes = faltam.filter((t) => motivos[t]);
  if (pendentes.length > 0) {
    p.log("copia pendente", { notaId, motivos });
    await p.evento("copia_pendente", { tipos: pendentes, motivos }).catch(() => {});
  }
  return { pendentes, sem_xml_cancelamento: semXmlCancelamento };
}
