import { useTranslation } from "react-i18next";
import { ValorMonetario } from "@/components/ui/valor-monetario";
import type { ComissaoFuncionario } from "@/hooks/useComissoes";

type Avulsos = Pick<ComissaoFuncionario, "vendasAvulsas" | "servicosAvulsos">;

export function temAvulsos(c: Avulsos): boolean {
  return c.vendasAvulsas.quantidade + c.servicosAvulsos.quantidade > 0;
}

/** Linhas "Venda avulsa" / "Serviço avulso" no detalhe da comissão da Equipe. */
export function DetalheAvulsos({ comissao }: { comissao: Avulsos }) {
  const { t } = useTranslation("comum");
  return (
    <>
      {comissao.vendasAvulsas.quantidade > 0 && (
        <p className="text-xs text-muted-foreground">
          {t("avulsos.vendaAvulsa")}: <ValorMonetario valor={comissao.vendasAvulsas.comissao} />
        </p>
      )}
      {comissao.servicosAvulsos.quantidade > 0 && (
        <p className="text-xs text-muted-foreground">
          {t("avulsos.servicoAvulso")}: <ValorMonetario valor={comissao.servicosAvulsos.comissao} />
        </p>
      )}
    </>
  );
}
