import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { X, ChevronLeft, ChevronRight, ImageOff } from "lucide-react";
import { direcaoDoArrasto, textoPosicaoFoto } from "@/lib/dispositivos/fotosCartaoDispositivo";

interface VisualizadorFotosProps {
  fotos: string[];
  nome: string;
  initialIndex: number;
  open: boolean;
  onClose: () => void;
  /** Para onde o foco volta ao fechar (padrão do Radix: o elemento focado antes de abrir). */
  onCloseAutoFocus?: (event: Event) => void;
}

/**
 * Foto ampliada em tela cheia, com setas (botões e teclado), bolinhas, Esc e
 * arrasto para o lado no celular. Foto que o navegador não abre (ex.: HEIC no
 * Chrome) vira o aviso "Não foi possível exibir esta foto"; as setas seguem.
 * Usado no catálogo (CardCatalogo), no acompanhamento da OS (CardStatusOS) e
 * no cartão de Dispositivos (CardDispositivo).
 */
export function VisualizadorFotos({ fotos, nome, initialIndex, open, onClose, onCloseAutoFocus }: VisualizadorFotosProps) {
  const [current, setCurrent] = useState(initialIndex);
  // Fotos que não carregaram nesta abertura (só a exibição muda; nada é alterado)
  const [falhas, setFalhas] = useState<ReadonlySet<string>>(() => new Set());
  const toqueInicio = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setCurrent(initialIndex);
    setFalhas(new Set());
  }, [initialIndex, open]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") setCurrent((i) => Math.max(0, i - 1));
      if (e.key === "ArrowRight") setCurrent((i) => Math.min(fotos.length - 1, i + 1));
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, fotos.length, onClose]);

  const fotoAtual = fotos[current];
  const falhou = fotoAtual !== undefined && falhas.has(fotoAtual);

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      {/*
        Celular (< 640px, onde o DialogContent base vira tela cheia com inset-0):
        centraliza a caixa, entra como no computador (sem deslizar de baixo) e
        esconde o X do DialogContent base — o último filho — porque o visualizador
        tem o seu próprio "Fechar". A partir de 640px nada muda.
      */}
      <DialogContent
        className={[
          "max-w-[95vw] max-h-[95vh] w-fit h-fit p-0 bg-black/95 border-0 flex items-center justify-center overflow-hidden",
          "max-sm:inset-auto max-sm:left-1/2 max-sm:top-1/2 max-sm:-translate-x-1/2 max-sm:-translate-y-1/2 max-sm:rounded-lg",
          "max-sm:data-[state=open]:slide-in-from-left-1/2 max-sm:data-[state=open]:slide-in-from-top-[48%] max-sm:data-[state=open]:zoom-in-95",
          "max-sm:data-[state=closed]:slide-out-to-left-1/2 max-sm:data-[state=closed]:slide-out-to-top-[48%] max-sm:data-[state=closed]:zoom-out-95",
          "max-sm:[&>button:last-child]:hidden",
        ].join(" ")}
        aria-describedby={undefined}
        onCloseAutoFocus={onCloseAutoFocus}
        onTouchStart={(e) => {
          const t = e.touches[0];
          toqueInicio.current = e.touches.length === 1 && t ? { x: t.clientX, y: t.clientY } : null;
        }}
        onTouchEnd={(e) => {
          const inicio = toqueInicio.current;
          const t = e.changedTouches[0];
          toqueInicio.current = null;
          if (!inicio || !t) return;
          const dir = direcaoDoArrasto(t.clientX - inicio.x, t.clientY - inicio.y);
          if (dir !== 0) setCurrent((i) => Math.min(fotos.length - 1, Math.max(0, i + dir)));
        }}
      >
        <DialogTitle className="sr-only">{nome}</DialogTitle>
        <p className="sr-only" aria-live="polite" aria-atomic="true" data-posicao-foto>
          {fotos.length > 0 ? textoPosicaoFoto(current, fotos.length) : ""}
        </p>

        <button
          onClick={onClose}
          className="absolute top-2 right-2 z-50 text-white/80 hover:text-white bg-black/40 rounded-full p-1.5"
          aria-label="Fechar"
        >
          <X className="w-5 h-5" />
        </button>

        {fotos.length > 1 && current > 0 && (
          <button
            onClick={() => setCurrent((i) => i - 1)}
            className="absolute left-2 z-50 text-white/80 hover:text-white bg-black/40 rounded-full p-1.5"
            aria-label="Anterior"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
        )}

        {fotos.length > 1 && current < fotos.length - 1 && (
          <button
            onClick={() => setCurrent((i) => i + 1)}
            className="absolute right-2 z-50 text-white/80 hover:text-white bg-black/40 rounded-full p-1.5"
            aria-label="Próxima"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        )}

        {falhou ? (
          <div
            role="img"
            aria-label={`${nome} - Foto ${current + 1}: não foi possível exibir esta foto`}
            data-foto-quebrada="visualizador"
            className="flex w-[min(90vw,28rem)] h-[min(60vh,20rem)] flex-col items-center justify-center gap-3 px-6 text-center text-white/80"
          >
            <ImageOff className="h-10 w-10" aria-hidden="true" />
            <span className="text-sm font-medium">Não foi possível exibir esta foto</span>
          </div>
        ) : (
          <img
            key={fotoAtual}
            src={fotoAtual}
            alt={`${nome} - Foto ${current + 1}`}
            className="max-w-[90vw] max-h-[90vh] object-contain select-none"
            onError={() => {
              if (fotoAtual !== undefined) setFalhas((f) => new Set(f).add(fotoAtual));
            }}
          />
        )}

        {fotos.length > 1 && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-1.5">
            {fotos.map((_, i) => (
              <button
                key={i}
                onClick={() => setCurrent(i)}
                className={`w-2 h-2 rounded-full transition-all ${
                  i === current ? "bg-white" : "bg-white/40 hover:bg-white/60"
                }`}
                aria-label={`Foto ${i + 1}`}
              />
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
