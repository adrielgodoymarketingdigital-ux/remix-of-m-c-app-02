import { ArrowRight } from "lucide-react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DecisaoAlteracaoCliente,
  InfoConfirmacaoCliente,
  textoConfirmacaoCliente,
} from "@/lib/ordemServico/confirmacaoAlteracaoCliente";

interface DialogConfirmarAlteracaoClienteProps {
  /** null = fechado. */
  info: InfoConfirmacaoCliente | null;
  onDecidir: (decisao: DecisaoAlteracaoCliente) => void;
  /** Volta ao formulário sem salvar nada. */
  onCancelar: () => void;
}

/**
 * Pergunta antes de a OS alterar o cadastro de um cliente que tem outras OS
 * (todas passariam a mostrar os dados novos). Ver confirmacaoAlteracaoCliente.ts.
 */
export function DialogConfirmarAlteracaoCliente({ info, onDecidir, onCancelar }: DialogConfirmarAlteracaoClienteProps) {
  const n = info?.qtdOutrasOS ?? 0;
  return (
    <AlertDialog open={!!info} onOpenChange={(aberto) => !aberto && onCancelar()}>
      <AlertDialogContent className="max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>Alterar o cadastro do cliente?</AlertDialogTitle>
          <AlertDialogDescription>
            {info ? textoConfirmacaoCliente(info.nomeAtual, n) : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {info && (
          <ul className="space-y-1.5 rounded-lg border bg-muted/40 p-3 text-sm max-h-60 overflow-y-auto">
            {info.diferencas.map((d) => (
              <li key={d.campo} className="grid grid-cols-[auto_1fr] gap-x-2">
                <span className="font-medium text-muted-foreground">{d.rotulo}:</span>
                <span className="flex flex-wrap items-center gap-1 break-words min-w-0">
                  <span className="line-through text-muted-foreground">{d.antes || "(vazio)"}</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="font-medium">{d.depois || "(vazio)"}</span>
                </span>
              </li>
            ))}
          </ul>
        )}

        <AlertDialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
          <Button type="button" className="w-full h-auto min-h-10 whitespace-normal" onClick={() => onDecidir("atualizar")}>
            Atualizar o cadastro do cliente (afeta {n} OS)
          </Button>
          <Button type="button" variant="outline" className="w-full h-auto min-h-10 whitespace-normal" onClick={() => onDecidir("novo")}>
            Criar um novo cliente só para esta OS
          </Button>
          <AlertDialogCancel className="w-full mt-0 h-10">Cancelar</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
