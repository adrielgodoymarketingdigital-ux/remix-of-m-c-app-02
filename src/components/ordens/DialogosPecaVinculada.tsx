import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { ProdutoUtilizado } from "@/types/ordem-servico";
import type { ModoPecaRepetida } from "@/lib/ordemServico/pecaVinculadaServico";
import { EscolhaPecaRepetida } from "./PecaDoEstoqueNoServico";

const CAIXA = "max-h-[90vh] max-w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-lg";

/** Remover da OS um serviço que usa peça do estoque: a peça vai junto ou fica? */
export function DialogRemoverServicoComPeca({ servico, pecas, onRemover, onCancelar }: {
  servico: string;
  pecas: string[];
  onRemover: (comPeca: boolean) => void;
  onCancelar: () => void;
}) {
  const { t } = useTranslation("servicos");
  return (
    <AlertDialog open onOpenChange={(aberto) => { if (!aberto) onCancelar(); }}>
      <AlertDialogContent className={CAIXA} data-testid="remover-servico-peca">
        <AlertDialogHeader className="text-left">
          <AlertDialogTitle>{t("pecaVinculada.removerTitulo")}</AlertDialogTitle>
          <AlertDialogDescription>{t("pecaVinculada.removerTexto", { servico, pecas: pecas.join(", ") })}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2 sm:flex-wrap sm:space-x-0">
          <Button type="button" variant="ghost" onClick={onCancelar}>{t("pecaVinculada.cancelar")}</Button>
          <Button type="button" variant="outline" onClick={() => onRemover(false)}>{t("pecaVinculada.removerSoServico")}</Button>
          <Button type="button" onClick={() => onRemover(true)}>{t("pecaVinculada.removerTudo")}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Serviço do cadastro cuja peça já está na lista desta OS. */
export function DialogPecaDoServicoRepetida({ servico, naOS, onConfirmar, onCancelar }: {
  servico: string;
  naOS: ProdutoUtilizado;
  onConfirmar: (modo: ModoPecaRepetida) => void;
  onCancelar: () => void;
}) {
  const { t } = useTranslation("servicos");
  const [modo, setModo] = useState<ModoPecaRepetida>("usar_existente");
  return (
    <AlertDialog open onOpenChange={(aberto) => { if (!aberto) onCancelar(); }}>
      <AlertDialogContent className={CAIXA}>
        <AlertDialogHeader className="text-left">
          <AlertDialogTitle>{t("pecaVinculada.repetidaTitulo", { servico })}</AlertDialogTitle>
          <AlertDialogDescription>{naOS.nome}</AlertDialogDescription>
        </AlertDialogHeader>
        <EscolhaPecaRepetida naOS={naOS} modo={modo} onModo={setModo} />
        <AlertDialogFooter className="gap-2 sm:space-x-0">
          <Button type="button" variant="outline" onClick={onCancelar}>{t("pecaVinculada.cancelar")}</Button>
          <Button type="button" onClick={() => onConfirmar(modo)}>{t("pecaVinculada.adicionar")}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
