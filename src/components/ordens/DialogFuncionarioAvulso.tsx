import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ValorMonetario } from "@/components/ui/valor-monetario";
import { SelectFuncionarioComissao } from "@/components/equipe/SelectFuncionarioComissao";
import type { ServicoAvulso } from "@/hooks/useServicosAvulsos";
import type { Funcionario } from "@/types/funcionario";

interface DialogFuncionarioAvulsoProps {
  servico: ServicoAvulso | null;
  onOpenChange: (open: boolean) => void;
  funcionarios: Funcionario[];
  onSalvar: (id: string, funcionarioId: string | null) => Promise<boolean>;
}

/**
 * "Editar" de um serviço avulso já lançado: escolhe ou troca quem recebe a
 * comissão. Preço e custo não se editam aqui porque o lançamento já gerou uma
 * conta recebida no financeiro.
 */
export function DialogFuncionarioAvulso({ servico, onOpenChange, funcionarios, onSalvar }: DialogFuncionarioAvulsoProps) {
  const { t } = useTranslation("comum");
  const [funcionarioId, setFuncionarioId] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    setFuncionarioId(servico?.funcionario_id ?? null);
  }, [servico]);

  const salvar = async () => {
    if (!servico) return;
    setSalvando(true);
    const ok = await onSalvar(servico.id, funcionarioId);
    setSalvando(false);
    if (ok) onOpenChange(false);
  };

  return (
    <Dialog open={!!servico} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("avulsos.editarTitulo")}</DialogTitle>
          <DialogDescription>{t("avulsos.editarDescricao")}</DialogDescription>
        </DialogHeader>
        {servico && (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3 rounded-lg border bg-muted/50 p-3 text-sm">
              <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{servico.nome}</span>
              <span className="shrink-0 font-semibold"><ValorMonetario valor={servico.preco} /></span>
            </div>
            <SelectFuncionarioComissao funcionarios={funcionarios} value={funcionarioId} onChange={setFuncionarioId} />
          </div>
        )}
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={salvando}>{t("avulsos.cancelar")}</Button>
          <Button onClick={salvar} disabled={salvando}>{salvando ? t("avulsos.salvando") : t("avulsos.salvar")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
