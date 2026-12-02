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

// Data limite do banner "Novo menu Marketing" (1º slide, leva a /marketing).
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

export interface SlideBanner {
  celular: string;
  desktop: string;
  alt: string;
  limite: Date | null;
  /** Rota interna aberta ao clicar no banner (sem href nem hrefExterno, o banner não é clicável). */
  href?: string;
  /** Endereço externo aberto em nova aba. Só vale se for https:// (ver linkExternoSeguro). */
  hrefExterno?: string;
}

// A ordem aqui é a ordem do carrossel: a primeira imagem carrega antes das outras.
export const SLIDES: readonly SlideBanner[] = [
  { celular: "/banners/marketing-celular.webp", desktop: "/banners/marketing-desktop-3x1.webp", alt: "Novo menu Marketing: avaliações no Google, disponível a partir do Plano Profissional", limite: BANNER_MARKETING_DATA_LIMITE, href: "/marketing" },
  { celular: "/banners/trafego-celular-v2.webp", desktop: "/banners/trafego-desktop-3x1.webp", alt: "Serviço profissional de tráfego pago: anuncie sua empresa nos principais canais e atraia clientes qualificados", limite: BANNER_TRAFEGO_DATA_LIMITE, hrefExterno: BANNER_TRAFEGO_LINK },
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
