import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import useEmblaCarousel from "embla-carousel-react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  duracaoDoSlide,
  linkExternoSeguro,
  podeTocarVideo,
  slidesVisiveis,
  usaCarrossel,
  videoDoSlide,
  type SlideBanner as Slide,
} from "./slidesBannerDashboard";

// =====================================================================
// Carrossel de novidades do Dashboard (só o dono da loja vê; todos os planos).
// Os slides, as datas limite e os links ficam em slidesBannerDashboard.ts
// (lá está explicado como remover ou estender cada um).
// Para remover o banner inteiro: apague este arquivo, slidesBannerDashboard.ts
// (e o teste dele), as imagens em public/banners/ e o <BannerNfeEmBreve /> do Dashboard.
// =====================================================================

// Fechar esconde o carrossel inteiro por 7 dias neste aparelho.
// A chave muda a cada novidade que todos precisam ver, para quem tinha fechado
// o carrossel voltar a vê-lo: "banner_nfe_fechado_ate" → _v2 (banner do
// Marketing) → _v3 (banner do Tráfego Pago). Próxima novidade: _v4, ...
const STORAGE_KEY = "banner_dashboard_fechado_ate_v3";
const DIAS_OCULTO_AO_FECHAR = 7;
// A partir daqui usa a imagem de desktop (3:1); abaixo, a de celular (2:1).
const MIDIA_DESKTOP = "(min-width: 768px)";

function fechadoNesteAparelho(): boolean {
  try {
    const ate = Number(localStorage.getItem(STORAGE_KEY));
    return Number.isFinite(ate) && ate > Date.now();
  } catch {
    // Armazenamento indisponível: mostra o banner normalmente
    return false;
  }
}

function useMidia(consulta: string): boolean {
  const [bate, setBate] = useState(() => typeof window !== "undefined" && window.matchMedia(consulta).matches);
  useEffect(() => {
    const mql = window.matchMedia(consulta);
    const aoMudar = () => setBate(mql.matches);
    aoMudar();
    mql.addEventListener("change", aoMudar);
    return () => mql.removeEventListener("change", aoMudar);
  }, [consulta]);
  return bate;
}

function useAbaVisivel(): boolean {
  const [visivel, setVisivel] = useState(() => typeof document === "undefined" || document.visibilityState === "visible");
  useEffect(() => {
    const aoMudar = () => setVisivel(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", aoMudar);
    return () => document.removeEventListener("visibilitychange", aoMudar);
  }, []);
  return visivel;
}

// navigator.connection (Network Information API): só Chromium/Android; Safari e Firefox não têm.
interface ConexaoRede extends EventTarget {
  saveData?: boolean;
  effectiveType?: string;
}

function lerConexao(): ConexaoRede | undefined {
  if (typeof navigator === "undefined") return undefined;
  return (navigator as Navigator & { connection?: ConexaoRede }).connection;
}

function lerRede() {
  const c = lerConexao();
  return { economiaDados: c?.saveData === true, tipoConexao: c?.effectiveType };
}

/** Vídeo liberado? Não com movimento reduzido, economia de dados ou rede 2G (ver podeTocarVideo). */
function useVideoPermitido(): boolean {
  const reduzirMovimento = useMidia("(prefers-reduced-motion: reduce)");
  const [rede, setRede] = useState(lerRede);
  useEffect(() => {
    const c = lerConexao();
    if (!c || typeof c.addEventListener !== "function") return;
    const aoMudar = () => setRede(lerRede());
    c.addEventListener("change", aoMudar);
    return () => c.removeEventListener("change", aoMudar);
  }, []);
  return podeTocarVideo({ reduzirMovimento, ...rede });
}

interface EstadoVideo {
  /** O slide é o que está na tela. */
  ativo: boolean;
  /** Carrossel parado pelo usuário (mouse em cima, foco, dedo segurando). */
  pausado: boolean;
}

/**
 * Vídeo mudo por cima da capa. Só é criado quando o slide fica ativo pela 1ª vez
 * (antes disso nenhum byte de vídeo é baixado) e escolhe UM arquivo, celular ou
 * desktop, pelo mesmo corte das imagens. Sem permissão (movimento reduzido,
 * economia de dados, 2G), com autoplay bloqueado ou com erro, fica só a capa.
 */
function VideoDoSlide({ slide, ativo, pausado }: { slide: Slide } & EstadoVideo) {
  const desktop = useMidia(MIDIA_DESKTOP);
  const permitido = useVideoPermitido();
  const abaVisivel = useAbaVisivel();
  const [jaAtivou, setJaAtivou] = useState(ativo);
  useEffect(() => {
    if (ativo) setJaAtivou(true);
  }, [ativo]);

  const src = permitido ? videoDoSlide(slide, desktop) : null;
  if (!src || !(ativo || jaAtivou)) return null;
  return (
    <TocadorVideo
      key={src}
      src={src}
      capa={desktop ? slide.desktop : slide.celular}
      ativo={ativo}
      tocar={ativo && !pausado && abaVisivel}
    />
  );
}

function TocadorVideo({ src, capa, ativo, tocar }: { src: string; capa: string; ativo: boolean; tocar: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  // Só aparece depois de começar a tocar: até lá (e se o play falhar) fica a capa de baixo.
  const [tocando, setTocando] = useState(false);
  const [falhou, setFalhou] = useState(false);

  // Cada vez que o slide fica ativo, o vídeo recomeça do início.
  useEffect(() => {
    const v = ref.current;
    if (v && ativo) {
      try {
        v.currentTime = 0;
      } catch {
        // Sem metadados ainda: já começa do início
      }
    }
  }, [ativo]);

  useEffect(() => {
    const v = ref.current;
    if (!v || falhou) return;
    if (tocar) {
      v.muted = true; // garantido antes do play (autoplay só é liberado sem som)
      const p = v.play();
      // Autoplay bloqueado ou play interrompido: fica a capa, sem erro no console.
      if (p) p.catch(() => undefined);
    } else {
      v.pause();
    }
  }, [tocar, falhou]);

  if (falhou) return null;
  return (
    <video
      ref={ref}
      src={src}
      poster={capa}
      muted
      loop
      playsInline
      preload="none"
      disablePictureInPicture
      disableRemotePlayback
      aria-hidden="true"
      tabIndex={-1}
      onPlaying={() => setTocando(true)}
      onError={() => setFalhou(true)}
      className={cn(
        "pointer-events-none absolute inset-0 block h-full w-full select-none object-cover",
        tocando ? "opacity-100" : "opacity-0",
      )}
    />
  );
}

// Contorno de foco do banner clicável (link interno ou externo).
const CONTORNO_LINK =
  "block h-full w-full rounded-2xl focus-visible:outline focus-visible:outline-[3px] focus-visible:-outline-offset-4 focus-visible:outline-white";

/**
 * Imagem de um banner: a <picture> escolhe celular (2:1) ou desktop (3:1) pela largura da tela.
 * A primeira imagem visível não é lazy (está no topo da tela); as demais são.
 * Slide com vídeo: o vídeo só é criado depois que a capa terminou de carregar,
 * para não disputar banda com a primeira pintura (quando ele é o 1º slide).
 * Com hrefExterno https://, o banner abre o endereço em nova aba; com href, vira link
 * interno. Arrastar o carrossel não abre nenhum dos dois: o Embla cancela o clique
 * que vem depois de um arrasto.
 */
function ImagemBanner({
  slide,
  onLoad,
  primeira = false,
  video,
}: {
  slide: Slide;
  onLoad?: () => void;
  primeira?: boolean;
  /** Só para slide com vídeo: se ele está na tela e se o carrossel está pausado. */
  video?: EstadoVideo;
}) {
  const [capaCarregou, setCapaCarregou] = useState(false);
  const aoCarregarCapa = () => {
    setCapaCarregou(true);
    onLoad?.();
  };
  const picture = (
    <picture>
      <source media={MIDIA_DESKTOP} srcSet={slide.desktop} width={2000} height={667} />
      <img
        src={slide.celular}
        width={1774}
        height={887}
        loading={primeira ? "eager" : "lazy"}
        decoding="async"
        alt={slide.alt}
        draggable={false}
        onLoad={slide.video ? aoCarregarCapa : onLoad}
        className="block h-full w-full select-none object-cover"
      />
    </picture>
  );
  // Slide com vídeo: a capa (picture) embaixo e o vídeo por cima, na mesma caixa (sem pulo de layout).
  const imagem = slide.video ? (
    <span className="relative block h-full w-full">
      {picture}
      <VideoDoSlide slide={slide} ativo={(video?.ativo ?? true) && capaCarregou} pausado={video?.pausado ?? false} />
    </span>
  ) : (
    picture
  );
  const externo = linkExternoSeguro(slide.hrefExterno);
  if (externo) {
    return (
      <a
        href={externo}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${slide.alt} (abre em nova aba)`}
        draggable={false}
        className={CONTORNO_LINK}
      >
        {imagem}
      </a>
    );
  }
  if (!slide.href) return imagem;
  return (
    <Link to={slide.href} draggable={false} className={CONTORNO_LINK}>
      {imagem}
    </Link>
  );
}

// Proporção fixa (sem pulo de layout): 2:1 no celular, 3:1 no desktop.
// No desktop a largura é limitada a 1020px para a altura não passar de 340px.
// O arredondamento fica na área da imagem (IMAGEM): no carrossel, a faixa dos
// pontinhos fica abaixo dela, fora da arte.
const CAIXA = "relative mx-auto mb-6 w-full md:max-w-[1020px]";
const PROPORCAO = "aspect-[2/1] md:aspect-[3/1]";
const IMAGEM = cn(PROPORCAO, "w-full overflow-hidden rounded-2xl");

interface BannerNfeEmBreveProps {
  /** Só o dono da loja vê (funcionário e gerente de filial não). */
  visivel: boolean;
}

export function BannerNfeEmBreve({ visivel }: BannerNfeEmBreveProps) {
  const [fechado, setFechado] = useState(fechadoNesteAparelho);

  if (!visivel || fechado) return null;

  const slides = slidesVisiveis();
  if (slides.length === 0) return null;

  const fechar = () => {
    setFechado(true);
    try {
      localStorage.setItem(STORAGE_KEY, String(Date.now() + DIAS_OCULTO_AO_FECHAR * 24 * 60 * 60 * 1000));
    } catch {
      // Sem armazenamento: some só até recarregar a página
    }
  };

  return (
    <div className={CAIXA}>
      {usaCarrossel(slides.length) ? (
        <CarrosselBanners slides={slides} />
      ) : (
        <div className={IMAGEM}>
          <ImagemBanner slide={slides[0]} primeira video={{ ativo: true, pausado: false }} />
        </div>
      )}
      <button
        type="button"
        onClick={fechar}
        aria-label="Fechar aviso"
        title="Fechar"
        className="absolute right-2 top-2 z-20 flex h-8 w-8 items-center justify-center rounded-full bg-black/50 text-white transition-colors hover:bg-black/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

const BOTAO_SETA = cn(
  "absolute top-1/2 z-10 hidden h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-black/45 text-white ring-1 ring-white/25 backdrop-blur-[2px] transition md:grid",
  "opacity-0 hover:bg-black/65 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white",
);

/** Estado do carrossel isolado aqui: a troca automática não re-renderiza o Dashboard. */
function CarrosselBanners({ slides }: { slides: Slide[] }) {
  const [emblaRef, emblaApi] = useEmblaCarousel({ loop: true });
  const [atual, setAtual] = useState(0);
  const [segurando, setSegurando] = useState(false);
  const [mouseEmCima, setMouseEmCima] = useState(false);
  const [comFoco, setComFoco] = useState(false);
  const [abaVisivel, setAbaVisivel] = useState(() => typeof document === "undefined" || document.visibilityState === "visible");
  const reduzirMovimento = useMidia("(prefers-reduced-motion: reduce)");
  // A 2ª imagem em diante só baixa depois que a 1ª terminou (não pesa a abertura do Dashboard).
  const [primeiraCarregou, setPrimeiraCarregou] = useState(false);

  useEffect(() => {
    if (!emblaApi) return;
    const aoSelecionar = () => setAtual(emblaApi.selectedScrollSnap());
    const aoApertar = () => setSegurando(true);
    const aoSoltar = () => setSegurando(false);
    aoSelecionar();
    emblaApi.on("select", aoSelecionar).on("reInit", aoSelecionar).on("pointerDown", aoApertar).on("pointerUp", aoSoltar);
    return () => {
      emblaApi.off("select", aoSelecionar).off("reInit", aoSelecionar).off("pointerDown", aoApertar).off("pointerUp", aoSoltar);
    };
  }, [emblaApi]);

  useEffect(() => {
    const aoMudarVisibilidade = () => setAbaVisivel(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", aoMudarVisibilidade);
    return () => document.removeEventListener("visibilitychange", aoMudarVisibilidade);
  }, []);

  const pausado = segurando || mouseEmCima || comFoco || !abaVisivel || reduzirMovimento;
  // O vídeo pausa junto com o carrossel quando o usuário interage (a aba escondida ele confere sozinho).
  const pausadoPeloUsuario = segurando || mouseEmCima || comFoco;
  // Cada slide tem seu tempo (o de vídeo dura o vídeo); o padrão é 5 s.
  const duracao = duracaoDoSlide(slides[atual]);

  useEffect(() => {
    if (!emblaApi || pausado) return;
    const timer = window.setInterval(() => emblaApi.scrollNext(), duracao);
    return () => window.clearInterval(timer);
  }, [emblaApi, pausado, atual, duracao]);

  const irPara = useCallback((i: number) => emblaApi?.scrollTo(i), [emblaApi]);

  return (
    <section
      role="region"
      aria-roledescription="carousel"
      aria-label="Novidades"
      className="group"
      onFocus={() => setComFoco(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setComFoco(false); }}
      // "Mouse em cima" só conta para mouse de verdade: no toque o navegador não avisa a saída.
      onPointerEnter={(e) => { if (e.pointerType === "mouse") setMouseEmCima(true); }}
      onPointerLeave={(e) => { setSegurando(false); if (e.pointerType === "mouse") setMouseEmCima(false); }}
      onPointerCancel={() => setSegurando(false)}
    >
      {/* Área da imagem: as setas ficam centradas nela (não na faixa dos pontinhos) */}
      <div className="relative">
        <div ref={emblaRef} className={cn(IMAGEM, "touch-pan-y")}>
          <div className="flex h-full">
            {slides.map((s, i) => (
              <div
                key={s.celular}
                role="group"
                aria-roledescription="slide"
                aria-label={`${i + 1} de ${slides.length}`}
                className="h-full min-w-0 shrink-0 grow-0 basis-full"
              >
                {i === 0 || primeiraCarregou ? (
                  <ImagemBanner
                    slide={s}
                    primeira={i === 0}
                    onLoad={i === 0 ? () => setPrimeiraCarregou(true) : undefined}
                    video={s.video ? { ativo: atual === i, pausado: pausadoPeloUsuario } : undefined}
                  />
                ) : (
                  <div className="h-full w-full bg-[#0B1429]" aria-hidden="true" />
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Setas (só desktop): aparecem ao passar o mouse e ao focar */}
        <button type="button" onClick={() => emblaApi?.scrollPrev()} aria-label="Banner anterior" className={cn(BOTAO_SETA, "left-3")}>
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <button type="button" onClick={() => emblaApi?.scrollNext()} aria-label="Próximo banner" className={cn(BOTAO_SETA, "right-3")}>
          <ChevronRight className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* Pontinhos numa faixa fixa de 20px logo abaixo da imagem (nunca cobrem a arte).
          Cor do texto do tema: legíveis no claro e no escuro. Alvo de toque de 24px,
          que transborda a faixa sem mudar a altura dela. */}
      <div className="mt-2 flex h-5 items-center justify-center gap-1">
        {slides.map((_, i) => (
          <button
            key={i}
            type="button"
            onClick={() => irPara(i)}
            aria-label={`Ir para o banner ${i + 1}`}
            aria-current={atual === i ? "true" : undefined}
            className="grid h-6 w-6 place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className={cn("block h-2 rounded-full bg-foreground transition-all", atual === i ? "w-5 opacity-100" : "w-2 opacity-50")} />
          </button>
        ))}
      </div>
    </section>
  );
}
