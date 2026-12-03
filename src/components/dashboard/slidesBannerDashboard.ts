// =====================================================================
// Slides do carrossel de novidades do Dashboard (componente em BannerNfeEmBreve.tsx).
// Cada slide da lista SLIDES tem uma data limite própria (campo limite):
// depois dela o slide some sozinho para todo mundo; null = sem limite.
// Para remover UM slide: apague a linha dele em SLIDES, a constante de
// data limite dele (se houver) e as imagens dele em public/banners/.
// Os outros slides continuam. Com um slide só, aparece sem carrossel.
// Arquivo sem JSX para poder ser testado com node --test.
// =====================================================================

// ⚠️  DATA LIMITE DO BANNER "NF-e EM BREVE"  ⚠️
// Para estender a divulgação, altere a data abaixo.
// Para remover: linha "nfe" em SLIDES + imagens public/banners/nfe-*.webp.
export const BANNER_NFE_DATA_LIMITE = new Date("2026-12-14T23:59:59-03:00");

// Data limite do banner "Disponível nas lojas oficiais".
// null = sem limite. Para definir: new Date("2027-01-31T23:59:59-03:00") (horário de Brasília).
export const BANNER_LOJAS_DATA_LIMITE: Date | null = null;

// Data limite do banner "Novo menu Marketing" (3º slide, leva a /marketing).
// null = sem limite. Para encerrar numa data: new Date("2027-01-31T23:59:59-03:00")
// (horário de Brasília); para estender, troque a data (ou volte para null).
// Para remover: linha "marketing" em SLIDES + imagens public/banners/marketing-*.webp.
export const BANNER_MARKETING_DATA_LIMITE: Date | null = null;

// Data limite do banner "Tráfego Pago" (2º slide, abre o WhatsApp em nova aba).
// null = sem limite. Para encerrar numa data: new Date("2027-01-31T23:59:59-03:00")
// (horário de Brasília); para estender, troque a data (ou volte para null).
// Para remover: linha "trafego" em SLIDES + imagens public/banners/trafego-celular-v2.webp
// e public/banners/trafego-desktop-3x1.webp
// (e a constante BANNER_TRAFEGO_LINK, se ninguém mais usar).
export const BANNER_TRAFEGO_DATA_LIMITE: Date | null = null;

// Link externo do banner "Tráfego Pago". Só https:// vira link (ver linkExternoSeguro).
// Não coloque dados do usuário/loja aqui (e-mail, nome, telefone, id).
export const BANNER_TRAFEGO_LINK =
  "https://wa.me/5519994710700?text=Ol%C3%A1!%20Vim%20pelo%20MecApp%20e%20quero%20saber%20sobre%20o%20servi%C3%A7o%20de%20Tr%C3%A1fego%20Pago";

// Data limite do banner "Criação de sites" (1º slide, vídeo; abre o WhatsApp em nova aba).
// null = sem limite. Para encerrar numa data: new Date("2027-01-31T23:59:59-03:00")
// (horário de Brasília); para estender, troque a data (ou volte para null).
// Para remover: linha "sites" em SLIDES + public/banners/sites-*-v1.mp4 e
// public/banners/sites-capa-*-v1.webp (e a constante BANNER_SITES_LINK).
// Para trocar o vídeo: arquivo novo com -v2 no nome (o -v1 evita cache velho).
export const BANNER_SITES_DATA_LIMITE: Date | null = null;

// Link externo do banner "Criação de sites": mesmo WhatsApp do Tráfego Pago.
// Só https:// vira link (ver linkExternoSeguro). Sem dados do usuário/loja.
export const BANNER_SITES_LINK =
  "https://wa.me/5519994710700?text=Ol%C3%A1!%20Vim%20pelo%20MecApp%20e%20quero%20saber%20sobre%20a%20cria%C3%A7%C3%A3o%20de%20sites";

/** Tempo padrão de cada slide no carrossel. */
export const INTERVALO_PADRAO_MS = 5000;

/** Vídeo de um slide: um arquivo para celular (2:1) e outro para desktop (3:1). Sem áudio. */
export interface VideoSlide {
  celular: string;
  desktop: string;
}

export interface SlideBanner {
  /** Imagem do celular (2:1). Em slide com vídeo, é a capa (aparece antes e no lugar do vídeo). */
  celular: string;
  /** Imagem do desktop (3:1). Em slide com vídeo, é a capa. */
  desktop: string;
  alt: string;
  limite: Date | null;
  /** Rota interna aberta ao clicar no banner (sem href nem hrefExterno, o banner não é clicável). */
  href?: string;
  /** Endereço externo aberto em nova aba. Só vale se for https:// (ver linkExternoSeguro). */
  hrefExterno?: string;
  /** Vídeo mudo tocado por cima da capa enquanto o slide está ativo (ver podeTocarVideo). */
  video?: VideoSlide;
  /** Quanto tempo o slide fica na tela; sem isso, INTERVALO_PADRAO_MS. */
  duracaoMs?: number;
}

// A ordem aqui é a ordem do carrossel: a primeira imagem carrega antes das outras.
export const SLIDES: readonly SlideBanner[] = [
  { celular: "/banners/sites-capa-celular-v1.webp", desktop: "/banners/sites-capa-desktop-v1.webp", alt: "Criação de sites profissionais para o seu negócio", limite: BANNER_SITES_DATA_LIMITE, hrefExterno: BANNER_SITES_LINK, video: { celular: "/banners/sites-celular-1080x540-v1.mp4", desktop: "/banners/sites-desktop-1920x640-v1.mp4" }, duracaoMs: 7000 },
  { celular: "/banners/trafego-celular-v2.webp", desktop: "/banners/trafego-desktop-3x1.webp", alt: "Serviço profissional de tráfego pago: anuncie sua empresa nos principais canais e atraia clientes qualificados", limite: BANNER_TRAFEGO_DATA_LIMITE, hrefExterno: BANNER_TRAFEGO_LINK },
  { celular: "/banners/marketing-celular.webp", desktop: "/banners/marketing-desktop-3x1.webp", alt: "Novo menu Marketing: avaliações no Google, disponível a partir do Plano Profissional", limite: BANNER_MARKETING_DATA_LIMITE, href: "/marketing" },
  { celular: "/banners/nfe-celular.webp", desktop: "/banners/nfe-desktop-3x1.webp", alt: "Em breve: emissão de notas fiscais no sistema", limite: BANNER_NFE_DATA_LIMITE },
  { celular: "/banners/lojas-celular.webp", desktop: "/banners/lojas-desktop-3x1.webp", alt: "Em breve: aplicativo disponível nas lojas oficiais", limite: BANNER_LOJAS_DATA_LIMITE },
];

/** Devolve o endereço só se for uma URL https:// válida; qualquer outra coisa vira null (slide sem link). */
export function linkExternoSeguro(valor: string | undefined): string | null {
  if (!valor) return null;
  try {
    return new URL(valor).protocol === "https:" ? valor : null;
  } catch {
    return null;
  }
}

export const dentroDoPrazo = (limite: Date | null, agora: number = Date.now()) =>
  limite === null || agora <= limite.getTime();

/** Slides que aparecem agora, na ordem de SLIDES. */
export function slidesVisiveis(slides: readonly SlideBanner[] = SLIDES, agora: number = Date.now()): SlideBanner[] {
  return slides.filter((s) => dentroDoPrazo(s.limite, agora));
}

/** Com 2 slides ou mais: carrossel com pontinhos abaixo da imagem. Com 1: só a imagem. */
export const usaCarrossel = (quantidade: number) => quantidade >= 2;

/** Tempo do slide na tela: duracaoMs (se for um número razoável, 1 s a 60 s) ou o padrão de 5 s. */
export function duracaoDoSlide(slide: SlideBanner | undefined): number {
  const d = slide?.duracaoMs;
  return typeof d === "number" && Number.isFinite(d) && d >= 1000 && d <= 60000 ? d : INTERVALO_PADRAO_MS;
}

/** Conexões em que o vídeo não é baixado (fica só a capa). */
export const CONEXOES_LENTAS: readonly string[] = ["slow-2g", "2g"];

export interface CondicoesVideo {
  /** prefers-reduced-motion: reduce */
  reduzirMovimento: boolean;
  /** navigator.connection.saveData (economia de dados ligada) */
  economiaDados: boolean;
  /** navigator.connection.effectiveType ("slow-2g", "2g", "3g", "4g"; ausente em Safari/Firefox) */
  tipoConexao?: string;
}

/** Vídeo só com movimento liberado, sem economia de dados e fora de conexão muito lenta. */
export function podeTocarVideo(c: CondicoesVideo): boolean {
  if (c.reduzirMovimento || c.economiaDados) return false;
  return !(c.tipoConexao !== undefined && CONEXOES_LENTAS.includes(c.tipoConexao));
}

/** O único vídeo a baixar para a tela atual (mesmo corte das imagens), ou null se o slide não tem vídeo. */
export function videoDoSlide(slide: SlideBanner, desktop: boolean): string | null {
  if (!slide.video) return null;
  return desktop ? slide.video.desktop : slide.video.celular;
}
