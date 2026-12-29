import { useTranslation } from "react-i18next";
import { SecaoCscNfce } from "@/components/fiscal/SecaoCscNfce";
import { RodapePasso } from "@/components/fiscal/ativacao/ProgressoAtivacao";
import type { PropsPasso } from "@/hooks/useAtivacaoFiscal";

/** Passo 5 (opcional): a mesma seção da tela Fiscal, com a opção de pular. */
export function PassoCsc({ ativacao, onVoltar, onContinuar }: PropsPasso) {
  const { t } = useTranslation("configuracoes");
  return (
    <div className="space-y-4">
      <SecaoCscNfce habilitado={!!ativacao.config} producao={ativacao.config?.ambiente === "producao"} />
      <RodapePasso
        onVoltar={onVoltar}
        onContinuar={onContinuar}
        rotuloContinuar={ativacao.cscConfigurado === true ? undefined : t("ativacaoFiscal.csc.pular")}
      />
    </div>
  );
}
