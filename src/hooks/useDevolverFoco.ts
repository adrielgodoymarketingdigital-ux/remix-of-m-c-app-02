import { useRef } from "react";

/**
 * Para diálogos abertos por estado (sem DialogTrigger): ao fechar, o foco volta
 * para o elemento que abriu. Sem isso o Radix o deixa no <body>.
 */
export function useDevolverFoco() {
  const origem = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: () => {
      origem.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    },
    onCloseAutoFocus: (evento: Event) => {
      evento.preventDefault();
      origem.current?.focus({ preventScroll: true });
    },
  };
}
