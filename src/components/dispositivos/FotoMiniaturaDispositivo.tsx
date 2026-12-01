import { useState, type ImgHTMLAttributes } from "react";
import { ImageOff, RefreshCw } from "lucide-react";
import { urlMiniatura } from "@/lib/dispositivos/fotosDispositivoNomes";
import { cn } from "@/lib/utils";

interface FotoMiniaturaDispositivoProps
  extends Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "loading" | "decoding" | "onError"> {
  /** URL da foto principal (a que está salva no banco). */
  src: string;
  /** Se informado, a foto que não carrega vira um botão "toque para reenviar". */
  onReenviar?: () => void;
}

type Estado = "miniatura" | "original" | "falhou";

/**
 * Foto de dispositivo em listas: usa a miniatura quando existe (fotos v2) e
 * carrega sob demanda. Se a miniatura falhar, cai na foto original; se a
 * original também falhar (arquivo que o navegador não abre, como HEIC no
 * Chrome), mostra o aviso "Foto não carregou" no lugar de um quadrado vazio.
 * width/height reservam o espaço (padrão 400×400); o tamanho visível vem do className.
 */
export function FotoMiniaturaDispositivo({
  src,
  width = 400,
  height = 400,
  onReenviar,
  className,
  alt,
  ...props
}: FotoMiniaturaDispositivoProps) {
  const miniatura = urlMiniatura(src);
  // Estado guardado junto do src: se o src mudar, recomeça pela miniatura
  const [estado, setEstado] = useState<{ src: string; etapa: Estado } | null>(null);
  const etapa: Estado = estado?.src === src ? estado.etapa : miniatura !== src ? "miniatura" : "original";

  if (etapa === "falhou") {
    const base = cn(
      "flex w-full h-full flex-col items-center justify-center gap-1 p-2 text-center text-xs text-muted-foreground bg-muted",
      className,
    );
    if (onReenviar) {
      return (
        <button
          type="button"
          onClick={onReenviar}
          data-foto-quebrada="reenviar"
          className={cn(
            base,
            "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
          )}
          aria-label={`${alt ?? "Foto"} não carregou. Toque para reenviar`}
        >
          <ImageOff className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="font-medium text-foreground">Foto não carregou</span>
          <span className="inline-flex items-center gap-1">
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            Toque para reenviar
          </span>
        </button>
      );
    }
    return (
      <div role="img" aria-label={`${alt ?? "Foto"} não carregou`} data-foto-quebrada="aviso" className={base}>
        <ImageOff className="h-5 w-5 shrink-0" aria-hidden="true" />
        <span>Foto não carregou</span>
      </div>
    );
  }

  return (
    <img
      {...props}
      alt={alt}
      className={className}
      src={etapa === "miniatura" ? miniatura : src}
      width={width}
      height={height}
      loading="lazy"
      decoding="async"
      onError={() => {
        if (etapa === "miniatura") {
          console.warn("[fotos-dispositivo] Miniatura não carregou; usando a foto original.");
          setEstado({ src, etapa: "original" });
        } else {
          console.warn("[fotos-dispositivo] Foto não carregou.");
          setEstado({ src, etapa: "falhou" });
        }
      }}
    />
  );
}
