import { useEffect, useMemo, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Check, Plus, Settings2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useSugestoesDefeito } from "@/hooks/useSugestoesDefeito";
import {
  alternarItem,
  BUSCA_A_PARTIR_DE,
  CHIPS_INICIAIS,
  filtrarChips,
  itemPresente,
  LIMITE_TEXTO_DEFEITO,
} from "@/lib/ordemServico/sugestoesDefeito";
import { DialogGerenciarSugestoesDefeito } from "./DialogGerenciarSugestoesDefeito";

interface SugestoesDefeitoProps {
  /** id do Textarea do defeito (prefixo dos ids daqui). */
  idCampo: string;
  valor: string;
  onChange: (valor: string) => void;
  campoRef: RefObject<HTMLTextAreaElement>;
}

/**
 * Chips de sugestão abaixo do campo "Defeito Relatado" (assistente e OS simplificada).
 * Clique acrescenta ao texto (", " entre itens); clique de novo tira. Só mexe no texto
 * do campo: o que vai para o banco continua sendo defeito_relatado, como antes.
 */
export function SugestoesDefeito({ idCampo, valor, onChange, campoRef }: SugestoesDefeitoProps) {
  const { t } = useTranslation("servicos");
  const sugestoes = useSugestoesDefeito();
  const { chips, podeGerenciar } = sugestoes;
  const [expandido, setExpandido] = useState(false);
  const [busca, setBusca] = useState("");
  const [avisoLimite, setAvisoLimite] = useState(false);
  const [gerenciarAberto, setGerenciarAberto] = useState(false);

  // O aviso some quando o texto muda (o usuário apagou algo ou tirou um chip).
  useEffect(() => setAvisoLimite(false), [valor]);

  const comBusca = expandido && chips.length >= BUSCA_A_PARTIR_DE;
  const visiveis = useMemo(() => {
    if (!expandido) return chips.slice(0, CHIPS_INICIAIS);
    return comBusca ? filtrarChips(chips, busca) : chips;
  }, [chips, expandido, comBusca, busca]);

  const clicar = (texto: string) => {
    const r = alternarItem(valor, texto);
    if (r.acao === "limite") {
      setAvisoLimite(true);
      return;
    }
    onChange(r.texto);
    // No celular (toque), focar o campo abriria o teclado por cima dos chips a cada toque.
    const toque = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
    if (toque) return;
    requestAnimationFrame(() => {
      const campo = campoRef.current;
      if (!campo) return;
      campo.focus();
      const fim = campo.value.length;
      campo.setSelectionRange(fim, fim);
    });
  };

  const idRotulo = `${idCampo}-sugestoes-rotulo`;
  if (chips.length === 0 && !podeGerenciar) return null;

  return (
    <div className="mt-2 space-y-2" data-testid="sugestoes-defeito">
      <div className="flex items-center justify-between gap-2">
        <span id={idRotulo} className="text-xs font-medium text-muted-foreground">
          {t("sugestoesDefeito.rotulo")}
        </span>
        {podeGerenciar && (
          <button
            type="button"
            onClick={() => setGerenciarAberto(true)}
            className="inline-flex min-h-11 md:min-h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Settings2 className="h-4 w-4" aria-hidden="true" />
            {t("sugestoesDefeito.gerenciar")}
          </button>
        )}
      </div>

      {comBusca && (
        <Input
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder={t("sugestoesDefeito.buscar")}
          aria-label={t("sugestoesDefeito.buscar")}
          className="h-11 md:h-9 rounded-xl"
        />
      )}

      <div role="group" aria-labelledby={idRotulo} className="flex flex-wrap gap-2">
        {visiveis.map((chip) => {
          const marcado = itemPresente(valor, chip.texto);
          return (
            <button
              key={chip.id}
              type="button"
              aria-pressed={marcado}
              onClick={() => clicar(chip.texto)}
              className={cn(
                "inline-flex min-h-11 md:min-h-8 max-w-full items-center gap-1.5 rounded-full border px-3 py-1 text-left text-sm leading-tight transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                marcado
                  ? "border-primary bg-primary/10 font-medium text-primary"
                  : "border-border bg-background text-foreground hover:bg-muted",
              )}
            >
              {marcado ? (
                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Plus className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              )}
              <span className="min-w-0 break-words">{chip.texto}</span>
            </button>
          );
        })}
        {comBusca && visiveis.length === 0 && (
          <p className="text-xs text-muted-foreground">{t("sugestoesDefeito.nenhumaNaBusca")}</p>
        )}
      </div>

      {chips.length > CHIPS_INICIAIS && (
        <button
          type="button"
          aria-expanded={expandido}
          onClick={() => {
            setExpandido((v) => !v);
            setBusca("");
          }}
          className="inline-flex min-h-11 md:min-h-8 items-center rounded-lg px-1 text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {expandido ? t("sugestoesDefeito.verMenos") : t("sugestoesDefeito.verTodas", { total: chips.length })}
        </button>
      )}

      <p role="status" aria-live="polite" className={cn("text-xs text-amber-700 dark:text-amber-400", !avisoLimite && "sr-only")}>
        {avisoLimite ? t("sugestoesDefeito.limiteCampo", { max: LIMITE_TEXTO_DEFEITO }) : ""}
      </p>

      {podeGerenciar && (
        <DialogGerenciarSugestoesDefeito open={gerenciarAberto} onOpenChange={setGerenciarAberto} sugestoes={sugestoes} />
      )}
    </div>
  );
}
