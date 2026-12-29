import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Funcionario } from "@/types/funcionario";
import { cn } from "@/lib/utils";

interface SelectFuncionarioComissaoProps {
  funcionarios: Funcionario[];
  value: string | null;
  onChange: (funcionarioId: string | null) => void;
}

/**
 * "Funcionário (comissão)" da venda avulsa e do serviço avulso: mesma lista e
 * mesmo jeito do vendedor no PDV. Só os ativos, mais o que já está gravado
 * (para não sumir do registro se ele foi desativado). Loja sem funcionário não
 * vê o campo.
 */
export function SelectFuncionarioComissao({ funcionarios, value, onChange }: SelectFuncionarioComissaoProps) {
  const { t } = useTranslation("comum");
  const id = useId();
  const opcoes = funcionarios.filter((f) => f.ativo || f.id === value);
  if (opcoes.length === 0) return null;

  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{t("avulsos.funcionario")}</Label>
      <Select value={value ?? "nenhum"} onValueChange={(v) => onChange(v === "nenhum" ? null : v)}>
        <SelectTrigger id={id}>
          <SelectValue placeholder={t("avulsos.nenhum")} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="nenhum">{t("avulsos.nenhum")}</SelectItem>
          {opcoes.map((f) => {
            const nome = `${f.nome}${f.cargo ? ` (${f.cargo})` : ""}`;
            return <SelectItem key={f.id} value={f.id}>{f.ativo ? nome : t("avulsos.inativo", { nome })}</SelectItem>;
          })}
        </SelectContent>
      </Select>
    </div>
  );
}

/** "Comissão: Fulano" nas listas de avulsos; nada quando não há funcionário. */
export function NomeFuncionarioComissao({ funcionarios, funcionarioId, className }: {
  funcionarios: Funcionario[];
  funcionarioId: string | null | undefined;
  className?: string;
}) {
  const { t } = useTranslation("comum");
  const nome = funcionarioId ? funcionarios.find((f) => f.id === funcionarioId)?.nome : undefined;
  if (!nome) return null;
  return <p className={cn("truncate text-muted-foreground", className)}>{t("avulsos.comissaoDe", { nome })}</p>;
}
