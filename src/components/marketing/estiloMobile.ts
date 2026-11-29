/**
 * Classes do visual MOBILE/PWA do Marketing (abaixo de `sm`, 640px).
 * Tudo com `max-sm:`: do `sm` para cima o layout continua o de antes.
 * Cores do tema (primary/border) para o modo escuro seguir legível; os
 * gradientes com texto branco usam azuis fixos do mockup.
 */
export const CARD_MOBILE =
  "max-sm:rounded-[17px] max-sm:border-primary/15 max-sm:shadow-[0_5px_16px_rgba(27,76,136,0.07)]";

/** Cabeçalho do card: divisor recuado (não encosta na borda) como no mockup. */
export const CABECALHO_CARD_MOBILE = "max-sm:mx-4 max-sm:px-0 max-sm:pb-[19px] max-sm:pt-5";

export const ICONE_CARD_MOBILE = "max-sm:h-[46px] max-sm:w-[46px] max-sm:rounded-xl";

export const TITULO_CARD_MOBILE = "max-sm:text-base max-sm:font-extrabold max-sm:leading-snug max-sm:tracking-[-0.35px]";

export const DESCRICAO_CARD_MOBILE = "max-sm:text-[11px] max-sm:leading-relaxed";

/** Gradiente azul dos botões/pílulas com texto branco. */
export const GRADIENTE_AZUL_MOBILE =
  "max-sm:border-0 max-sm:bg-gradient-to-r max-sm:from-[#076dff] max-sm:to-[#064ad2] max-sm:text-white max-sm:shadow-[0_5px_12px_rgba(7,103,243,0.14)]";
