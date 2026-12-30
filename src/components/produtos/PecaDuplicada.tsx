import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Info } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import type { ItemEstoque } from "@/types/produto";
import { exigeDecisao, identidadeMudou, procurarDuplicadas, type Duplicidade, type IndiceIdentidade, type ItemIdentificavel } from "@/lib/produtos/identidadePeca";

/** Item já cadastrado, sem custo: quem vê o aviso pode não ter permissão de ver custos. */
function ItemExistente({ duplicidade: { item, nivel }, rotuloUsar, onUsar }: {
  duplicidade: Duplicidade<ItemEstoque>;
  rotuloUsar?: string;
  onUsar?: (item: ItemEstoque) => void;
}) {
  const { t } = useTranslation("servicos");
  const codigo = (item.tipo === "produto" ? item.sku : null) || item.codigo_barras;
  return (
    <li className="flex flex-col gap-2 rounded-md border bg-background p-2.5 text-foreground sm:flex-row sm:items-center sm:justify-between" data-testid="item-duplicado">
      <div className="min-w-0 space-y-1">
        <p className="break-words text-sm font-medium">{item.nome}</p>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <Badge variant="outline" className="text-xs">{t(item.tipo === "peca" ? "pecaDuplicada.peca" : "pecaDuplicada.produto")}</Badge>
          {item.qualidade && <span>{item.qualidade}</span>}
          {codigo && <span className="break-all">{t("pecaDuplicada.codigo", { codigo })}</span>}
          <span>{t("pecaDuplicada.estoque", { quantidade: item.quantidade })}</span>
          <span>{t(`pecaDuplicada.motivo.${nivel}`)}</span>
        </div>
      </div>
      {onUsar && (
        <Button type="button" size="sm" variant="outline" className="h-10 shrink-0 sm:h-9" onClick={() => onUsar(item)} data-testid="usar-existente">
          {rotuloUsar ?? t("pecaDuplicada.usar")}
        </Button>
      )}
    </li>
  );
}

/** Aviso enquanto se digita o cadastro (300 ms depois da última tecla). Não bloqueia nada. */
export function AvisoPecaDuplicada({ alvo, original, indice, rotuloUsar, onUsar }: {
  alvo: ItemIdentificavel;
  /** Item em edição: só avisa se nome, qualidade ou código mudarem. */
  original?: ItemIdentificavel | null;
  indice: IndiceIdentidade<ItemEstoque>;
  rotuloUsar?: string;
  onUsar?: (item: ItemEstoque) => void;
}) {
  const { t } = useTranslation("servicos");
  const { id, nome, qualidade, sku, codigo_barras } = alvo;
  const [parado, setParado] = useState<ItemIdentificavel | null>(null);
  useEffect(() => {
    const espera = setTimeout(() => setParado({ id, nome, qualidade, sku, codigo_barras }), 300);
    return () => clearTimeout(espera);
  }, [id, nome, qualidade, sku, codigo_barras]);
  const achadas = useMemo(
    () => (parado && !(original && !identidadeMudou(original, parado)) ? procurarDuplicadas(parado, indice) : []),
    [parado, original, indice],
  );
  if (achadas.length === 0) return null;
  const forte = achadas.some(exigeDecisao);
  const Icone = forte ? AlertTriangle : Info;
  return (
    <div
      role="status"
      data-testid={forte ? "aviso-duplicada" : "aviso-parecida"}
      className={cn("space-y-2 rounded-md border p-3", forte ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200" : "bg-muted/50 text-muted-foreground")}
    >
      <p className="flex items-start gap-2 text-sm font-medium">
        <Icone className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {t(forte ? "pecaDuplicada.avisoForte" : "pecaDuplicada.avisoLeve")}
      </p>
      <ul className="space-y-2">
        {achadas.map((d) => <ItemExistente key={d.item.id} duplicidade={d} rotuloUsar={rotuloUsar} onUsar={onUsar} />)}
      </ul>
    </div>
  );
}

/** Decisão ao salvar: usar a que já existe, confirmar que é outra ou voltar. */
export function DialogPecaDuplicada({ duplicidades, bloqueada, rotuloUsar, onUsar, onEhOutra, onVoltar }: {
  duplicidades: Duplicidade<ItemEstoque>[];
  bloqueada: boolean;
  rotuloUsar?: string;
  onUsar?: (item: ItemEstoque) => void;
  onEhOutra: () => void;
  onVoltar: () => void;
}) {
  const { t } = useTranslation("servicos");
  return (
    <AlertDialog open onOpenChange={(aberto) => { if (!aberto) onVoltar(); }}>
      <AlertDialogContent className="max-h-[90vh] max-w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-lg" data-testid="dialogo-duplicada">
        <AlertDialogHeader className="text-left">
          <AlertDialogTitle>{t("pecaDuplicada.titulo")}</AlertDialogTitle>
          <AlertDialogDescription>{t(bloqueada ? "pecaDuplicada.textoBloqueada" : "pecaDuplicada.texto")}</AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="space-y-2">
          {duplicidades.map((d) => <ItemExistente key={d.item.id} duplicidade={d} rotuloUsar={rotuloUsar} onUsar={onUsar} />)}
        </ul>
        <AlertDialogFooter className="gap-2 sm:space-x-0">
          <Button type="button" variant="outline" onClick={onVoltar}>{t("pecaDuplicada.voltar")}</Button>
          {!bloqueada && <Button type="button" onClick={onEhOutra} data-testid="eh-outra">{t("pecaDuplicada.ehOutra")}</Button>}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
