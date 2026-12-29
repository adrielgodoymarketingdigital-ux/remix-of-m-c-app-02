import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { type CamposConexao, estadoConexao } from "@/lib/fiscal/conexaoEmissor";
import { ambienteConfigFiscal } from "@/lib/fiscal/nfse";
import { linkConfiguracoes } from "@/lib/configuracoes/abasConfiguracoes";

export const ROTA_ATIVACAO_FISCAL = linkConfiguracoes("fiscal", "ativacao");

/** Entrada do assistente de ativação na tela Fiscal (só quem vê a tela o vê). */
export function CartaoAtivacaoFiscal({ config }: { config: (CamposConexao & { ambiente?: string | null }) | null }) {
  const { t } = useTranslation("configuracoes");
  const producao = ambienteConfigFiscal(config?.ambiente) === "producao";
  const acao = producao || estadoConexao(config) === "pronto" ? "verSituacao" : config ? "continuar" : "comecar";
  return (
    <Card className="rounded-2xl" data-testid="cartao-ativacao-fiscal">
      <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="space-y-1">
          <p className="text-lg font-semibold">{t("ativacaoFiscal.titulo")}</p>
          <p className="text-sm text-muted-foreground">
            {producao ? t("ativacaoFiscal.cartao.descricaoProducao") : t("ativacaoFiscal.cartao.descricao")}
          </p>
        </div>
        <Button asChild className="h-12 w-full shrink-0 text-base sm:w-auto">
          <Link to={ROTA_ATIVACAO_FISCAL}>
            {t(`ativacaoFiscal.cartao.${acao}`)} <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
