import { useTranslation } from "react-i18next";
import type { OrdemServico } from "@/hooks/useOrdensServico";

/** "Comissão: Fulano" no serviço avulso mostrado na lista e nos quadros de OS. */
export function FuncionarioDoAvulso({ ordem }: { ordem: Pick<OrdemServico, "avarias"> }) {
  const { t } = useTranslation("comum");
  const avulso = ordem.avarias as { is_avulso?: boolean; funcionario_nome?: string | null } | null;
  if (!avulso?.is_avulso || !avulso.funcionario_nome) return null;
  return (
    <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{t("avulsos.comissaoDe", { nome: avulso.funcionario_nome })}</p>
  );
}
