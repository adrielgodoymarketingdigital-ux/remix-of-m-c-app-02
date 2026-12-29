import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { motivoDaFalha } from "@/hooks/useNotaVenda";
import type { NotaVendaDisponivel } from "@/hooks/useNotaVendaDisponivel";
import { OPCOES_PDV_AO_FECHAR, type PdvAoFechar } from "@/lib/fiscal/pdvNota";

/** Configurações do PDV › "Ao fechar a venda". Grava na hora, pelo servidor (fiscal-config-salvar). */
export function DialogAoFecharVenda({ fiscal, onFechar }: { fiscal: NotaVendaDisponivel; onFechar: () => void }) {
  const { t } = useTranslation("pdv");
  const { salvar, aoFechar } = fiscal;
  const valor = salvar.isPending ? salvar.variables?.pdv_ao_fechar ?? aoFechar : aoFechar;
  const gravar = (opcao: PdvAoFechar) =>
    salvar.mutate({ pdv_ao_fechar: opcao }, {
      onSuccess: () => toast.success(t("aoFechar.salvo")),
      onError: (err) => toast.error(motivoDaFalha(err, t("pagina.toast.erro"))),
    });

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && onFechar()}>
      <DialogContent className="flex flex-col gap-4 sm:max-w-md" data-testid="pdv-ao-fechar">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>{t("aoFechar.titulo")}</DialogTitle>
          <DialogDescription>{t("aoFechar.descricao")}</DialogDescription>
        </DialogHeader>
        <RadioGroup value={valor} onValueChange={(v) => gravar(v as PdvAoFechar)} disabled={salvar.isPending} aria-label={t("aoFechar.titulo")}>
          {OPCOES_PDV_AO_FECHAR.map((opcao) => (
            <label key={opcao} htmlFor={`pdv-ao-fechar-${opcao}`} className="flex cursor-pointer items-start gap-3 rounded-xl border p-3 hover:bg-accent">
              <RadioGroupItem value={opcao} id={`pdv-ao-fechar-${opcao}`} className="mt-0.5 shrink-0" data-testid={`pdv-ao-fechar-${opcao}`} />
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{t(`aoFechar.${opcao}`)}</span>
                <span className="block text-xs text-muted-foreground">{t(`aoFechar.${opcao}Ajuda`)}</span>
              </span>
            </label>
          ))}
        </RadioGroup>
      </DialogContent>
    </Dialog>
  );
}
