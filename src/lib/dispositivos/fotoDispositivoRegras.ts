/**
 * Regras puras do envio de fotos de dispositivo (sem DOM nem Supabase), testadas
 * com Deno em scripts/testes-foto-dispositivo-branca/.
 *
 * Proteção contra JPEG em branco: o canvas é desenhado SEM fundo (transparente).
 * Foto JPEG é opaca; PNG tem ao menos um pixel visível. Se, depois do drawImage,
 * nenhum pixel tem alfa > 0, o canvas não recebeu nada da foto (drawImage falhou
 * em silêncio) → é falha de compressão e vai o arquivo original. O fundo branco
 * só entra depois dessa conferência. Uma foto clara (aparelho branco em fundo
 * branco) passa normalmente: o critério é "algum pixel foi desenhado", não a cor.
 */

/** Por que a compressão foi abandonada (vai no console; nunca dados do cliente). */
export type MotivoFalhaCompressao =
  | "decodificacao" // o navegador não abriu a imagem (HEIC no Chrome, arquivo corrompido)
  | "dimensao_invalida" // imagem aberta com 0×0
  | "canvas_indisponivel" // getContext("2d") devolveu null (ex.: memória de canvas do iOS)
  | "canvas_vazio" // drawImage não desenhou nenhum pixel
  | "jpeg"; // toBlob devolveu null

export type AvisoFoto = "heic" | "nao_abriu";

export type ModoEnvioFoto = "comprimida" | "comprimida_sem_miniatura" | "original";

/** Algum pixel recebeu cor? `rgba` = ImageData.data (4 bytes por pixel). */
export function canvasRecebeuFoto(rgba: ArrayLike<number>): boolean {
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] > 0) return true;
  }
  return false;
}

/** Tamanho final mantendo a proporção, com o maior lado ≤ ladoMaximo (nunca amplia). */
export function dimensoesAlvo(largura: number, altura: number, ladoMaximo: number): { largura: number; altura: number } {
  const escala = Math.min(1, ladoMaximo / Math.max(largura, altura));
  return {
    largura: Math.max(1, Math.round(largura * escala)),
    altura: Math.max(1, Math.round(altura * escala)),
  };
}

function extensao(nome: string): string {
  const ponto = nome.lastIndexOf(".");
  return ponto > 0 && ponto < nome.length - 1 ? nome.slice(ponto + 1).toLowerCase() : "";
}

/** HEIC/HEIF pelo tipo ou, quando o navegador não informa o tipo, pela extensão. */
export function ehHeic(nome: string, tipo: string): boolean {
  if (/^image\/hei[cf](-sequence)?$/i.test(tipo)) return true;
  return ["heic", "heif"].includes(extensao(nome));
}

const TIPO_POR_EXTENSAO: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  heic: "image/heic",
  heif: "image/heif",
};

/**
 * Nome e content-type do arquivo original enviado no fallback. Mantém o nome
 * antigo (aleatório + extensão do arquivo). O content-type vem do navegador ou,
 * se ele não informar (HEIC no Chrome), da extensão — sem isso o storage grava
 * application/octet-stream.
 */
export function arquivoOriginal(nome: string, tipo: string, aleatorio: string): { caminho: string; contentType?: string } {
  const ext = extensao(nome) || "jpg";
  const contentType = tipo || TIPO_POR_EXTENSAO[ext];
  return contentType ? { caminho: `${aleatorio}.${ext}`, contentType } : { caminho: `${aleatorio}.${ext}` };
}

/** Aviso ao usuário quando o original foi enviado porque o navegador não abriu a foto. */
export function avisoDoFallback(motivo: MotivoFalhaCompressao, heic: boolean): AvisoFoto | null {
  if (motivo !== "decodificacao") return null; // canvas/JPEG: o original é uma foto normal
  return heic ? "heic" : "nao_abriu";
}

/** Texto do toast para os avisos de um lote (null = nada a avisar). */
export function mensagemAvisos(avisos: (AvisoFoto | null)[]): { titulo: string; descricao: string } | null {
  const heic = avisos.filter((a) => a === "heic").length;
  const naoAbriu = avisos.filter((a) => a === "nao_abriu").length;
  if (heic === 0 && naoAbriu === 0) return null;
  const partes: string[] = [];
  if (heic > 0) {
    partes.push(
      `${heic === 1 ? "1 foto está" : `${heic} fotos estão`} em HEIC (formato do iPhone), que este navegador não abre. ` +
        `${heic === 1 ? "Ela foi enviada" : "Elas foram enviadas"} como está e pode${heic === 1 ? "" : "m"} não aparecer em computador ou Android. ` +
        "Para evitar: no iPhone, Ajustes > Câmera > Formatos > Mais Compatível, ou envie em JPG.",
    );
  }
  if (naoAbriu > 0) {
    partes.push(
      `${naoAbriu === 1 ? "1 foto não pôde ser aberta" : `${naoAbriu} fotos não puderam ser abertas`} neste aparelho e ` +
        `${naoAbriu === 1 ? "foi enviada" : "foram enviadas"} como está. Se aparecer o aviso "Foto não carregou", toque nela para reenviar.`,
    );
  }
  return { titulo: "Fotos enviadas: confira", descricao: partes.join(" ") };
}
