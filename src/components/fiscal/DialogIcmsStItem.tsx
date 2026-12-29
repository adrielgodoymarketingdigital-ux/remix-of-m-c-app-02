import { type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { InputDecimal } from "@/components/ui/input-decimal";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ErroDadosFiscaisItem, useIcmsStItem } from "@/hooks/useDadosFiscaisItemAvulso";
import { type ErroCampoSt, formDoIcmsSt, type FormIcmsSt, MODALIDADES_ST, validarIcmsSt } from "@/lib/fiscal/icmsStItem";
import type { ItemNotaProdutosOS } from "@/lib/fiscal/notaProdutosOS";

export interface DialogIcmsStItemProps {
  ordemId: string;
  /** null = fechado. */
  item: ItemNotaProdutosOS | null;
  onFechar: () => void;
}

/** "Informar ICMS-ST" de um item (perfil CSOSN 201/202). Nada vem preenchido nem é calculado aqui. */
export function DialogIcmsStItem({ ordemId, item, onFechar }: DialogIcmsStItemProps) {
  const { t } = useTranslation("configuracoes");
  const gravar = useIcmsStItem(ordemId);
  const [form, setForm] = useState<FormIcmsSt>(formDoIcmsSt(item?.icmsSt));
  const [erros, setErros] = useState<ErroCampoSt[]>([]);
  const [erroServidor, setErroServidor] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    setForm(formDoIcmsSt(item.icmsSt));
    setErros([]);
    setErroServidor(null);
  }, [item]);

  const alterar = (parcial: Partial<FormIcmsSt>) => {
    setForm((f) => ({ ...f, ...parcial }));
    setErros([]);
  };

  const salvar = async () => {
    if (!item) return;
    setErroServidor(null);
    const v = validarIcmsSt(form);
    if ("erros" in v) {
      setErros(v.erros);
      return;
    }
    try {
      await gravar.mutateAsync({ itemId: item.id, dados: v.dados });
      toast.success(t("nfse.os.produtos.icmsSt.salvo"));
      onFechar();
    } catch (err) {
      const codigo = err instanceof ErroDadosFiscaisItem ? err.codigo : "desconhecido";
      setErroServidor(t(`nfse.os.produtos.dadosFiscais.erros.${codigo}`));
    }
  };

  const campo = (nome: keyof FormIcmsSt, controle: ReactNode) => (
    <div className="space-y-1.5">
      <Label htmlFor={`st-${nome}`}>{t(`nfse.os.produtos.icmsSt.campos.${nome}`)}</Label>
      {controle}
      {erros.includes(nome) && <p className="text-xs text-destructive" role="alert" data-erro={nome}>{t(`nfse.os.produtos.icmsSt.erros.${nome}`)}</p>}
    </div>
  );

  return (
    <Dialog open={!!item} onOpenChange={(aberto) => !aberto && !gravar.isPending && onFechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md" data-testid="dialog-icms-st">
        <DialogHeader>
          <DialogTitle>{t("nfse.os.produtos.icmsSt.titulo")}</DialogTitle>
          <DialogDescription>{t("nfse.os.produtos.icmsSt.descricao", { item: item?.nome ?? "" })}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {campo("modalidade",
            <Select value={form.modalidade} onValueChange={(modalidade) => alterar({ modalidade })}>
              <SelectTrigger id="st-modalidade"><SelectValue placeholder={t("perfisFiscais.escolha")} /></SelectTrigger>
              <SelectContent>
                {MODALIDADES_ST.map((m) => <SelectItem key={m} value={m}>{t(`nfse.os.produtos.icmsSt.modalidades.${m}`)}</SelectItem>)}
              </SelectContent>
            </Select>)}
          {campo("base", <InputDecimal id="st-base" value={form.base} onChange={(base) => alterar({ base })} />)}
          {campo("aliquota", <InputDecimal id="st-aliquota" casasDecimais={4} value={form.aliquota} onChange={(aliquota) => alterar({ aliquota })} />)}
          {campo("valor", <InputDecimal id="st-valor" value={form.valor} aria-describedby="st-valor-ajuda" onChange={(valor) => alterar({ valor })} />)}
          <p id="st-valor-ajuda" className="text-xs text-muted-foreground" data-testid="st-valor-ajuda">{t("nfse.os.produtos.icmsSt.ajudaValor")}</p>
          {erros.includes("divergente") && (
            <p className="text-sm text-destructive" role="alert" data-erro="divergente">{t("nfse.os.produtos.icmsSt.erros.divergente")}</p>
          )}
          <p className="text-xs text-muted-foreground">{t("nfse.os.produtos.icmsSt.ajuda")}</p>
          {erroServidor && <p className="text-sm text-destructive" role="alert" data-testid="st-erro">{erroServidor}</p>}
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" disabled={gravar.isPending} onClick={onFechar}>{t("perfisFiscais.cancelar")}</Button>
          <Button type="button" disabled={gravar.isPending} onClick={() => void salvar()} data-testid="st-salvar">
            {gravar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t(gravar.isPending ? "perfisFiscais.salvando" : "nfse.os.produtos.icmsSt.salvar")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
