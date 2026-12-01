import { supabase } from "@/integrations/supabase/client";
import {
  PREFIXO_FOTO_V2,
  arquivosParaRemover,
  caminhoMiniatura,
} from "./fotosDispositivoNomes";
import {
  arquivoOriginal,
  avisoDoFallback,
  canvasRecebeuFoto,
  dimensoesAlvo,
  ehHeic,
  type AvisoFoto,
  type ModoEnvioFoto,
  type MotivoFalhaCompressao,
} from "./fotoDispositivoRegras";

const BUCKET = "dispositivos-fotos";

const PRINCIPAL = { ladoMaximo: 1600, qualidade: 0.8, qualidadeMinima: 0.6, metaBytes: 300 * 1024 };
const MINIATURA = { ladoMaximo: 400, qualidade: 0.75, qualidadeMinima: 0.55, metaBytes: 40 * 1024 };

interface Versao {
  ladoMaximo: number;
  qualidade: number;
  qualidadeMinima: number;
  metaBytes: number;
}

/** Falha da compressão: o envio cai no arquivo original (nunca numa imagem em branco). */
export class ErroCompressaoFoto extends Error {
  constructor(readonly motivo: MotivoFalhaCompressao) {
    super(`Compressão da foto falhou: ${motivo}`);
    this.name = "ErroCompressaoFoto";
  }
}

interface ImagemAberta {
  origem: CanvasImageSource;
  largura: number;
  altura: number;
  /** Libera a memória (bitmap/objectURL). Chamar só depois de desenhar. */
  liberar: () => void;
}

/**
 * Abre a foto. Preferência: createImageBitmap com a orientação EXIF aplicada;
 * se não existir ou recusar o arquivo, <img> (que também aplica o EXIF nos
 * navegadores atuais). O objectURL do <img> só é revogado depois do desenho.
 */
async function abrirImagem(file: File): Promise<ImagemAberta> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { origem: bitmap, largura: bitmap.width, altura: bitmap.height, liberar: () => bitmap.close() };
    } catch {
      // segue para o <img>: alguns navegadores abrem por ali o que o bitmap recusa
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { origem: img, largura: img.naturalWidth, altura: img.naturalHeight, liberar: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new ErroCompressaoFoto("decodificacao");
  }
}

/** Canvas do tamanho final, SEM fundo: o fundo branco só entra após conferir que a foto foi desenhada. */
function desenhar(origem: CanvasImageSource, largura: number, altura: number, ladoMaximo: number): HTMLCanvasElement {
  const alvo = dimensoesAlvo(largura, altura, ladoMaximo);
  const canvas = document.createElement("canvas");
  canvas.width = alvo.largura;
  canvas.height = alvo.altura;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ErroCompressaoFoto("canvas_indisponivel");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(origem, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Lê todos os pixels (só da miniatura: ≤ 400×400) e confere se a foto chegou ao canvas. */
function conferirDesenho(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ErroCompressaoFoto("canvas_indisponivel");
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  if (!canvasRecebeuFoto(data)) throw new ErroCompressaoFoto("canvas_vazio");
}

/** Fundo branco ATRÁS da foto: PNG com transparência não vira preto no JPEG. */
function fundoBranco(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ErroCompressaoFoto("canvas_indisponivel");
  ctx.globalCompositeOperation = "destination-over";
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = "source-over";
}

function paraJpeg(canvas: HTMLCanvasElement, qualidade: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new ErroCompressaoFoto("jpeg"))),
      "image/jpeg",
      qualidade,
    );
  });
}

/** Comprime baixando a qualidade aos poucos até ficar abaixo da meta (ou no mínimo). */
async function comprimir(canvas: HTMLCanvasElement, v: Versao): Promise<Blob> {
  let qualidade = v.qualidade;
  let blob = await paraJpeg(canvas, qualidade);
  while (blob.size > v.metaBytes && qualidade - 0.05 >= v.qualidadeMinima - 1e-9) {
    qualidade -= 0.05;
    blob = await paraJpeg(canvas, qualidade);
  }
  return blob;
}

/** Devolve a memória do canvas na hora (no iOS ela só volta no coletor de lixo). */
function liberarCanvas(canvas: HTMLCanvasElement | null): void {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

/**
 * Gera a foto principal (≤1600px) e a miniatura (≤400px) em JPEG.
 * Lança ErroCompressaoFoto se a foto não abrir ou não chegar ao canvas.
 * Nenhum canvas passa de 1600×1600 (bem abaixo do limite de área do iOS);
 * a miniatura sai da principal já reduzida.
 */
export async function gerarVersoesFoto(file: File): Promise<{ principal: Blob; miniatura: Blob }> {
  const imagem = await abrirImagem(file);
  let canvasPrincipal: HTMLCanvasElement | null = null;
  let canvasMiniatura: HTMLCanvasElement | null = null;
  try {
    if (!(imagem.largura > 0 && imagem.altura > 0)) throw new ErroCompressaoFoto("dimensao_invalida");
    canvasPrincipal = desenhar(imagem.origem, imagem.largura, imagem.altura, PRINCIPAL.ladoMaximo);
    canvasMiniatura = desenhar(canvasPrincipal, canvasPrincipal.width, canvasPrincipal.height, MINIATURA.ladoMaximo);
    // A miniatura vem da principal: se uma das duas ficou vazia, ela fica vazia.
    conferirDesenho(canvasMiniatura);
    fundoBranco(canvasPrincipal);
    fundoBranco(canvasMiniatura);
    const [principal, miniatura] = await Promise.all([
      comprimir(canvasPrincipal, PRINCIPAL),
      comprimir(canvasMiniatura, MINIATURA),
    ]);
    return { principal, miniatura };
  } finally {
    imagem.liberar();
    liberarCanvas(canvasPrincipal);
    liberarCanvas(canvasMiniatura);
  }
}

function idAleatorio(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function enviar(caminho: string, corpo: Blob | File, contentType?: string): Promise<void> {
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(caminho, corpo, contentType ? { contentType } : undefined);
  if (error) throw error;
}

function urlPublica(caminho: string): string {
  return supabase.storage.from(BUCKET).getPublicUrl(caminho).data.publicUrl;
}

export interface ResultadoEnvioFoto {
  /** URL pública da foto principal — o que vai para o banco, como antes. */
  url: string;
  modo: ModoEnvioFoto;
  /** Algo que o usuário precisa saber (HEIC, foto que o navegador não abriu). */
  aviso: AvisoFoto | null;
}

/**
 * Envia uma foto de dispositivo para a raiz do bucket (mesmo lugar de sempre).
 *
 * Caminho normal: miniatura "v2-<id>_thumb.jpg" e depois principal "v2-<id>.jpg".
 * Se a compressão falhar (inclusive canvas que ficou em branco) → envia o
 * arquivo original com o nome antigo. Se o envio da miniatura falhar → envia
 * só a principal comprimida, com o nome antigo (sem "v2-"). Nunca perde a foto.
 * Console: só etapa, tipo e tamanho (nada do cliente).
 */
export async function enviarFotoDispositivo(file: File): Promise<ResultadoEnvioFoto> {
  let versoes: { principal: Blob; miniatura: Blob } | null = null;
  let motivo: MotivoFalhaCompressao | null = null;
  try {
    versoes = await gerarVersoesFoto(file);
  } catch (erro) {
    motivo = erro instanceof ErroCompressaoFoto ? erro.motivo : "decodificacao";
    console.warn("[fotos-dispositivo] Compressão falhou; enviando a foto original.", {
      etapa: motivo,
      tipo: file.type || "(vazio)",
      bytes: file.size,
    });
  }

  if (!versoes) {
    const original = arquivoOriginal(file.name, file.type, String(Math.random()));
    await enviar(original.caminho, file, original.contentType);
    return {
      url: urlPublica(original.caminho),
      modo: "original",
      aviso: avisoDoFallback(motivo ?? "decodificacao", ehHeic(file.name, file.type)),
    };
  }

  const id = idAleatorio();
  const caminhoPrincipal = `${PREFIXO_FOTO_V2}${id}.jpg`;
  const caminhoThumb = caminhoMiniatura(caminhoPrincipal);

  try {
    await enviar(caminhoThumb, versoes.miniatura, "image/jpeg");
  } catch {
    console.warn("[fotos-dispositivo] Envio da miniatura falhou; enviando só a foto comprimida.", {
      etapa: "miniatura",
      bytes: versoes.miniatura.size,
    });
    const caminho = `${Math.random()}.jpg`;
    await enviar(caminho, versoes.principal, "image/jpeg");
    return { url: urlPublica(caminho), modo: "comprimida_sem_miniatura", aviso: null };
  }

  try {
    await enviar(caminhoPrincipal, versoes.principal, "image/jpeg");
  } catch (erro) {
    // Sem a principal a miniatura fica órfã: apaga e repassa o erro (como hoje)
    await supabase.storage.from(BUCKET).remove([caminhoThumb]).catch(() => undefined);
    throw erro;
  }
  return { url: urlPublica(caminhoPrincipal), modo: "comprimida", aviso: null };
}

/** Apaga a foto do bucket e, se for v2, a miniatura junto. */
export async function removerFotoDispositivo(url: string): Promise<void> {
  const arquivos = arquivosParaRemover(url);
  if (arquivos.length === 0) return;
  await supabase.storage.from(BUCKET).remove(arquivos);
}
