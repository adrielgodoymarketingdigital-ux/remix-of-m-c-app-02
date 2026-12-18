import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { ContextoSecaoRecolhivel as ContextoSecao, useSecaoRecolhivel } from "./secaoRecolhivelContexto";

/**
 * Seção recolhível do cadastro de OS (simplificada e completa no PWA).
 * O cabeçalho inteiro é o botão (título à esquerda, "Esconder"/"Mostrar" à
 * direita); recolhida, mostra o resumo de uma linha. O conteúdo continua
 * MONTADO e só fica com `hidden`: o que foi digitado e o que a OS grava não mudam.
 *
 * Uso: <SecaoRecolhivel> … <CabecalhoSecaoRecolhivel/> … <ConteudoSecaoRecolhivel>…</ConteudoSecaoRecolhivel>
 * Fora de uma SecaoRecolhivel, ConteudoSecaoRecolhivel só repassa os filhos e
 * useSecaoRecolhivel() é null (as telas ficam como sempre foram).
 */

interface SecaoRecolhivelProps {
  /** Identificador da seção (vai em data-secao-os, usado para rolar até ela). */
  id: string;
  aberta: boolean;
  onAbertaChange: (aberta: boolean) => void;
  /** Linha mostrada no cabeçalho quando recolhida; vazio = só o título. */
  resumo?: string | null;
  className?: string;
  children: ReactNode;
}

export function SecaoRecolhivel({ id, aberta, onAbertaChange, resumo, className, children }: SecaoRecolhivelProps) {
  return (
    <Collapsible open={aberta} onOpenChange={onAbertaChange} className={className} data-secao-os={id}>
      <ContextoSecao.Provider value={{ aberta, resumo }}>{children}</ContextoSecao.Provider>
    </Collapsible>
  );
}

interface CabecalhoSecaoRecolhivelProps {
  titulo: ReactNode;
  /** Texto de apoio mostrado com a seção aberta (recolhida, mostra o resumo). */
  descricao?: ReactNode;
  icone?: ReactNode;
  className?: string;
  classeTitulo?: string;
}

export function CabecalhoSecaoRecolhivel({ titulo, descricao, icone, className, classeTitulo }: CabecalhoSecaoRecolhivelProps) {
  const secao = useSecaoRecolhivel();
  const { t } = useTranslation("servicos");
  if (!secao) return null;
  const { aberta, resumo } = secao;
  return (
    <h3 className={cn("m-0", className)}>
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="flex w-full min-h-11 items-center gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          {icone}
          <span className="min-w-0 flex-1">
            <span className={cn("block", classeTitulo)}>{titulo}</span>
            {aberta
              ? descricao && <span className="block text-sm font-normal text-muted-foreground">{descricao}</span>
              : resumo && <span className="block truncate text-sm font-normal text-muted-foreground">{resumo}</span>}
          </span>
          <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground">
            {aberta ? t("secaoRecolhivel.esconder") : t("secaoRecolhivel.mostrar")}
            <ChevronDown aria-hidden="true" className={cn("h-4 w-4 transition-transform", aberta && "rotate-180")} />
          </span>
        </button>
      </CollapsibleTrigger>
    </h3>
  );
}

/** Conteúdo da seção: sempre montado; recolhido = `hidden`. */
export function ConteudoSecaoRecolhivel({ children }: { children: ReactNode }) {
  const secao = useSecaoRecolhivel();
  if (!secao) return <>{children}</>;
  return (
    <CollapsibleContent forceMount hidden={!secao.aberta}>
      {/* Componentes de dentro não enxergam a seção (não viram cabeçalho de novo). */}
      <ContextoSecao.Provider value={null}>{children}</ContextoSecao.Provider>
    </CollapsibleContent>
  );
}
