import { useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { createPortal } from "react-dom";
import { ImpressaoA4Personalizado } from "./ImpressaoA4Personalizado";
import { CSS_MEDICAO_RECIBO_PERSONALIZADO } from "./cssReciboPersonalizado";
import {
  NIVEL_FOTOS_MENORES,
  NIVEL_MAXIMO_COMPACTACAO,
  NIVEL_ZOOM,
  SEM_COMPACTACAO,
  alturaEmMm,
  confirmarZoom,
  decidirCompactacao,
  type DecisaoCompactacao,
  type MedidasCompactacao,
  type NivelCompactacao,
} from "@/lib/ordemServico/compactacaoReciboPersonalizado";
import { LARGURA_UTIL_MM, TEMPO_MAXIMO_IMAGEM_MS, TEMPO_MAXIMO_MEDICAO_MS } from "@/lib/ordemServico/paginasReciboPersonalizado";

/**
 * Mede o recibo PERSONALIZADO para decidir se ele precisa compactar para caber
 * em uma folha (regra em lib/ordemServico/compactacaoReciboPersonalizado).
 *
 * Monta uma cópia escondida por nível (0 a 4), com as medidas da impressão
 * (.osr-medicao), numa área própria no <body> — FORA do #print-root: não entra
 * na impressão do computador (.no-print), nem na cópia do Android, nem no PDF
 * do iPhone. Espera logo, assinaturas e fotos carregarem (ou falharem) e as
 * fontes, mede, mede de novo e só decide se as duas medidas baterem.
 * Nível 5 (zoom): a cópia do nível 4 é desenhada de novo já reduzida e medida
 * outra vez; o zoom só vale se a altura REAL reduzida couber (confirmarZoom).
 * Qualquer erro, tempo esgotado ou medida instável = recibo de sempre (nível 0).
 */

// Passou de TEMPO_MAXIMO_MEDICAO_MS sem decidir: recibo de sempre (o botão "Imprimir Agora"
// não fica preso). Fica em paginasReciboPersonalizado, derivado da espera das imagens.
export { TEMPO_MAXIMO_MEDICAO_MS };
/** Duas medidas seguidas podem diferir no máximo isto (mm); senão mede outra vez. */
const TOLERANCIA_MEDIDA_MM = 0.5;
const TENTATIVAS_MEDIDA = 3;

const NIVEIS = Array.from({ length: NIVEL_MAXIMO_COMPACTACAO + 1 }, (_, i) => i as NivelCompactacao);

type PropsRecibo = Omit<ComponentProps<typeof ImpressaoA4Personalizado>, "compactacao" | "medicao" | "paraCaptura">;

interface Props extends PropsRecibo {
  onDecidir: (decisao: DecisaoCompactacao) => void;
}

function doisQuadros(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

function esperarImagem(img: HTMLImageElement): Promise<void> {
  if (img.complete) return Promise.resolve();
  return new Promise((resolve) => {
    const fim = () => {
      clearTimeout(id);
      resolve();
    };
    const id = setTimeout(fim, TEMPO_MAXIMO_IMAGEM_MS);
    img.addEventListener("load", fim, { once: true });
    img.addEventListener("error", fim, { once: true });
  });
}

/** Espera todas as imagens terminarem (carregar ou falhar); repete se a lista mudar (ex.: logo que falhou some). */
async function esperarImagensEstaveis(area: HTMLElement): Promise<boolean> {
  for (let i = 0; i < 4; i++) {
    const imgs = Array.from(area.querySelectorAll("img"));
    await Promise.all(imgs.map(esperarImagem));
    await doisQuadros();
    const depois = Array.from(area.querySelectorAll("img"));
    if (depois.length === imgs.length && depois.every((img, j) => img === imgs[j]) && depois.every((img) => img.complete)) return true;
  }
  return false;
}

/** Medidas (mm) das cópias. Qualquer coisa estranha vira null — e a regra decide pelo recibo de sempre. */
function medirCopias(area: HTMLElement): MedidasCompactacao {
  // Escala pela largura da ÁREA (largura útil da folha), não do recibo: vale também
  // para uma cópia reduzida, que encolhe na largura junto com a altura.
  const larguraArea = area.getBoundingClientRect().width;
  const alturasPorNivel = NIVEIS.map((nivel) => {
    const recibo = area.querySelector<HTMLElement>(`[data-nivel="${nivel}"] > .impressao-ordem-container`);
    if (!recibo) return null;
    return alturaEmMm(recibo.getBoundingClientRect(), larguraArea, LARGURA_UTIL_MM);
  });

  let alturaFinalMm: number | null | undefined;
  let alturaAnteriorEFinalMm: number | null | undefined;
  const base = area.querySelector<HTMLElement>(`[data-nivel="0"] > .impressao-ordem-container`);
  if (base) {
    const caixa = base.getBoundingClientRect();
    const pxPorMm = caixa.width / LARGURA_UTIL_MM;
    const blocos = Array.from(base.children).filter((filho) => filho.tagName !== "STYLE");
    const inicioFim = blocos.findIndex((b) => b.classList.contains("osr-assinaturas") || !!b.querySelector(".osr-termo"));
    if (inicioFim < 0) {
      alturaFinalMm = null; // sem termo nem assinaturas
    } else if (pxPorMm > 0) {
      const fundo = blocos[blocos.length - 1].getBoundingClientRect().bottom;
      alturaFinalMm = (fundo - blocos[inicioFim].getBoundingClientRect().top) / pxPorMm;
      alturaAnteriorEFinalMm = inicioFim > 0 ? (fundo - blocos[inicioFim - 1].getBoundingClientRect().top) / pxPorMm : undefined;
    }
  }
  return { alturasPorNivel, alturaFinalMm, alturaAnteriorEFinalMm };
}

/** Altura (mm) da cópia de um nível, pela largura da área de medição. */
function medirNivel(area: HTMLElement, nivel: number): number | null {
  const recibo = area.querySelector<HTMLElement>(`[data-nivel="${nivel}"] > .impressao-ordem-container`);
  if (!recibo) return null;
  return alturaEmMm(recibo.getBoundingClientRect(), area.getBoundingClientRect().width, LARGURA_UTIL_MM);
}

/** Espera a cópia do nível 4 aparecer reduzida (classe do nível 5) e mede até duas medidas baterem. */
async function medirReduzido(area: HTMLElement, ativo: () => boolean): Promise<number | null> {
  const seletor = `[data-nivel="${NIVEL_FOTOS_MENORES}"] > .impressao-ordem-container.osr-nivel-${NIVEL_ZOOM}`;
  for (let i = 0; i < 30 && ativo() && !area.querySelector(seletor); i++) await doisQuadros();
  if (!area.querySelector(seletor)) return null;
  await doisQuadros();
  let anterior = medirNivel(area, NIVEL_FOTOS_MENORES);
  for (let i = 0; i < TENTATIVAS_MEDIDA && ativo(); i++) {
    await doisQuadros();
    const atual = medirNivel(area, NIVEL_FOTOS_MENORES);
    if (anterior !== null && atual !== null && Math.abs(anterior - atual) <= TOLERANCIA_MEDIDA_MM) return atual;
    anterior = atual;
  }
  return null;
}

function medidasIguais(a: MedidasCompactacao, b: MedidasCompactacao): boolean {
  const perto = (x: number | null | undefined, y: number | null | undefined) =>
    x === y || (typeof x === "number" && typeof y === "number" && Math.abs(x - y) <= TOLERANCIA_MEDIDA_MM);
  return a.alturasPorNivel.every((x, i) => perto(x, b.alturasPorNivel[i]))
    && perto(a.alturaFinalMm, b.alturaFinalMm)
    && perto(a.alturaAnteriorEFinalMm, b.alturaAnteriorEFinalMm);
}

export function MedicaoReciboPersonalizado({ onDecidir, ...recibo }: Props) {
  const area = useMemo(() => {
    const el = document.createElement("div");
    el.className = "no-print osr-area-medicao";
    el.setAttribute("aria-hidden", "true");
    Object.assign(el.style, {
      position: "fixed", left: "-10000px", top: "0", width: `${LARGURA_UTIL_MM}mm`,
      visibility: "hidden", pointerEvents: "none", zIndex: "-1",
    });
    return el;
  }, []);
  const decidir = useRef(onDecidir);
  decidir.current = onDecidir;
  // Fator em conferência: a cópia do nível 4 passa a ser desenhada reduzida (nível 5).
  const [fatorConferencia, setFatorConferencia] = useState<number | null>(null);

  useEffect(() => {
    document.body.appendChild(area);
    let ativo = true;
    let concluido = false;
    const concluir = (decisao: DecisaoCompactacao) => {
      if (!ativo || concluido) return;
      concluido = true;
      decidir.current(decisao);
    };
    const limite = setTimeout(() => concluir(SEM_COMPACTACAO), TEMPO_MAXIMO_MEDICAO_MS);

    (async () => {
      try {
        await doisQuadros();
        if (!(await esperarImagensEstaveis(area))) return concluir(SEM_COMPACTACAO);
        if (document.fonts?.ready) await document.fonts.ready;
        let anterior = medirCopias(area);
        for (let i = 0; i < TENTATIVAS_MEDIDA && ativo; i++) {
          await doisQuadros();
          const atual = medirCopias(area);
          if (medidasIguais(anterior, atual)) {
            const decisao = decidirCompactacao(atual);
            if (decisao.nivel !== NIVEL_ZOOM) return concluir(decisao);
            // Zoom: reduz a cópia do nível 4 e mede DE NOVO; só vale se a altura real couber.
            setFatorConferencia(decisao.fator ?? null);
            const alturaReduzida = await medirReduzido(area, () => ativo);
            return concluir(confirmarZoom(decisao, alturaReduzida, atual));
          }
          anterior = atual;
        }
        concluir(SEM_COMPACTACAO); // não estabilizou
      } catch (erro) {
        console.error("[MedicaoReciboPersonalizado] medição falhou — vale o recibo de sempre.", erro);
        concluir(SEM_COMPACTACAO);
      }
    })();

    return () => {
      ativo = false;
      clearTimeout(limite);
      area.remove();
    };
  }, [area]);

  return createPortal(
    <>
      <style>{CSS_MEDICAO_RECIBO_PERSONALIZADO}</style>
      {NIVEIS.map((nivel) => (
        <div key={nivel} data-nivel={nivel}>
          <ImpressaoA4Personalizado
            {...recibo}
            medicao
            compactacao={nivel === NIVEL_FOTOS_MENORES && fatorConferencia !== null
              ? { nivel: NIVEL_ZOOM, agrupamento: "nenhum", fator: fatorConferencia }
              : { nivel, agrupamento: "nenhum" }}
          />
        </div>
      ))}
    </>,
    area,
  );
}
