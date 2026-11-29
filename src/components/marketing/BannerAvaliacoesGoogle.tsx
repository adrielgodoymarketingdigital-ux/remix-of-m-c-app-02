import { useTranslation } from "react-i18next";
import { Star, Store } from "lucide-react";

/**
 * Banner da seção Avaliações no Google. A nota à direita é só ILUSTRAÇÃO
 * (aria-hidden, com o selo "Exemplo"): não é a nota real da loja.
 * Sem logotipo do Google (não há asset no repositório): usa uma estrela.
 *
 * No celular/PWA (abaixo de `sm`) entra o "hero" azul-marinho (BannerMobile);
 * do `sm` para cima fica o banner de sempre.
 */
export function BannerAvaliacoesGoogle() {
  const { t } = useTranslation("marketing");

  return (
    // Um só filho no space-y da seção: o banner escondido não gera margem extra.
    <div>
      <BannerMobile />
      <section className="relative overflow-hidden rounded-2xl border bg-gradient-to-r from-primary/10 via-primary/5 to-card shadow-sm max-sm:hidden">
        <div className="flex items-center gap-4 p-4 sm:gap-5 sm:p-6 md:min-h-[136px] md:pr-[340px]">
          <span className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-2xl border bg-card shadow-sm sm:flex">
            <Star className="h-7 w-7 fill-amber-400 text-amber-400" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-lg font-bold tracking-tight sm:text-xl">{t("banner.titulo")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t("banner.descricao")}</p>
          </div>
        </div>

        {/* Ilustração decorativa (dados fictícios). */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-6 hidden w-[310px] items-center md:flex">
          <div className="-rotate-2 rounded-2xl border bg-card px-4 py-2.5 shadow-lg">
            <span className="inline-block rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              {t("banner.exemplo")}
            </span>
            <div className="mt-1 flex items-center gap-2">
              <span className="text-2xl font-bold">{t("banner.notaExemplo")}</span>
              <span className="flex">
                {[0, 1, 2, 3, 4].map((i) => (
                  <Star key={i} className="h-5 w-5 fill-amber-400 text-amber-400" />
                ))}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">{t("banner.totalExemplo")}</p>
          </div>
          <svg viewBox="0 0 100 60" className="ml-1 h-16 w-24 text-primary" fill="none">
            <path
              d="M4 52 C 22 54, 30 30, 46 36 S 70 26, 88 10"
              stroke="currentColor"
              strokeWidth="6"
              strokeLinecap="round"
            />
            <path d="M72 8 L92 6 L88 26" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      </section>
    </div>
  );
}

/**
 * Hero do celular (mockup marketing-avaliacoes-pwa). Ilustração decorativa:
 * cartão com 5 estrelas + quadrado com o ícone de loja (sem logotipo do Google).
 * Fundo escuro fixo nos dois temas; no escuro ganha uma borda para não sumir.
 */
function BannerMobile() {
  const { t } = useTranslation("marketing");

  return (
    <section className="relative isolate min-h-[182px] overflow-hidden rounded-[17px] bg-[radial-gradient(circle_at_100%_110%,rgba(6,140,228,0.67),transparent_47%),linear-gradient(125deg,#17498e,#081e45_70%)] px-[21px] py-6 text-white shadow-[0_9px_20px_rgba(11,64,133,0.11)] dark:ring-1 dark:ring-white/10 sm:hidden">
      <span
        aria-hidden="true"
        className="absolute -right-[115px] -top-20 -z-10 h-[210px] w-[210px] rounded-full border-[35px] border-[#42acff]/[0.08]"
      />
      <h2 className="max-w-[285px] text-[22px] font-extrabold leading-[1.18] tracking-[-0.04em] min-[371px]:text-[25px]">
        {t("banner.tituloMobile")}{" "}
        <span className="mt-1 inline-block rounded-lg bg-gradient-to-r from-[#1b8cff] to-[#0b6cf0] px-2 pb-0.5 text-white shadow-[0_4px_10px_rgba(0,0,0,0.18)]">
          {t("banner.tituloMobileDestaque")}
        </span>
      </h2>
      <p className="mt-3.5 max-w-[calc(100%-108px)] text-xs leading-[1.65] text-[#e4efff] min-[371px]:max-w-[calc(100%-118px)]">
        {t("banner.descricao")}
      </p>

      <div aria-hidden="true" className="absolute bottom-[7px] right-1.5 h-[120px] w-[120px] origin-bottom-right max-[370px]:scale-[0.82]">
        <div className="absolute bottom-0 right-2 grid h-[86px] w-[91px] place-items-center rounded-[11px_11px_7px_7px] border border-white/30 bg-gradient-to-br from-[#148df7] to-[#084ac5] shadow-[0_9px_16px_rgba(0,0,0,0.2)]">
          <Store className="h-[47px] w-[47px] text-white" strokeWidth={1.7} />
        </div>
        <div className="absolute -top-1 right-1 z-[2] flex -rotate-[7deg] gap-0.5 rounded-[10px] bg-white px-[9px] py-[7px] shadow-[0_6px_14px_rgba(0,0,0,0.2)]">
          {[0, 1, 2, 3, 4].map((i) => (
            <Star key={i} className="h-3.5 w-3.5 fill-[#ffc247] text-[#ff9b00]" />
          ))}
        </div>
      </div>
    </section>
  );
}
