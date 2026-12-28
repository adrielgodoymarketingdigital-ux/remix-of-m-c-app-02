import { Link } from "react-router-dom";
import { CheckCircle2, Info } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AvisoCidadeAtendida } from "@/components/fiscal/AvisoCidadeAtendida";
import { AvisoUsoNotas } from "@/components/fiscal/AvisoUsoNotas";
import { ItemSituacao, ItensConexao } from "@/components/fiscal/ativacao/PassoVerificacao";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { AtivacaoFiscal } from "@/hooks/useAtivacaoFiscal";
import { checklistNfse } from "@/lib/fiscal/nfse";

interface Props {
  ativacao: AtivacaoFiscal;
  /** Ausente = só leitura (loja em produção). */
  onCadastrarCsc?: () => void;
}

/** Passo 6: resumo do que está pronto, o que falta para a NFS-e e o uso do mês. */
export function PassoConclusao({ ativacao: a, onCadastrarCsc }: Props) {
  const { t } = useTranslation("configuracoes");
  const { config, estado, producao, uso, cscConfigurado } = a;
  // Conexão e certificado já estão na lista de cima.
  const faltaNfse = checklistNfse(config, estado.hoje).filter((i) => !i.ok && i.item !== "conexao" && i.item !== "certificado");
  const textoCsc = cscConfigurado === null ? "cscNaoConferido" : cscConfigurado ? "cscOk" : "cscFalta";

  return (
    <div className="space-y-4" data-testid="ativacao-conclusao" data-ambiente={producao ? "producao" : "homologacao"}>
      <Alert>
        {producao ? <Info className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
        <AlertDescription>{producao ? t("ativacaoFiscal.conclusao.producao") : t("ativacaoFiscal.conclusao.prontaTeste")}</AlertDescription>
      </Alert>

      <AvisoUsoNotas />

      <Card className="rounded-2xl">
        <CardContent className="space-y-4 p-4">
          <ul className="space-y-3">
            <ItemSituacao ok={estado.termosAceitos}>
              {estado.termosAceitos ? t("ativacaoFiscal.conclusao.termosOk") : t("ativacaoFiscal.conclusao.termosFalta")}
            </ItemSituacao>
            <ItensConexao estado={estado} />
            <ItemSituacao ok={cscConfigurado === true}>{t(`ativacaoFiscal.conclusao.${textoCsc}`)}</ItemSituacao>
          </ul>
          {onCadastrarCsc && cscConfigurado === false && (
            <Button type="button" variant="outline" className="h-12 w-full text-base" onClick={onCadastrarCsc}>
              {t("ativacaoFiscal.conclusao.cadastrarCsc")}
            </Button>
          )}
        </CardContent>
      </Card>

      <AvisoCidadeAtendida codigoIbge={config?.codigo_ibge_municipio} regime={config?.regime_tributario} habilitado />

      {faltaNfse.length > 0 && (
        <Card className="rounded-2xl border-amber-300 dark:border-amber-800" data-testid="ativacao-falta-nfse">
          <CardContent className="space-y-3 p-4">
            <p className="font-medium">{t("ativacaoFiscal.conclusao.faltaNfseTitulo")}</p>
            <ul className="space-y-3">
              {faltaNfse.map(({ item }) => <ItemSituacao key={item} ok={false}>{t(`nfse.checklist.${item}`)}</ItemSituacao>)}
            </ul>
            <p className="text-sm text-muted-foreground">{t("ativacaoFiscal.conclusao.faltaNfseDica")}</p>
          </CardContent>
        </Card>
      )}

      {uso && (
        <Card className="rounded-2xl">
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">{t("ativacaoFiscal.conclusao.usoTitulo")}</p>
            <p className="text-lg font-semibold" data-testid="ativacao-uso">
              {t("ativacaoFiscal.conclusao.uso", { usadas: uso.usadas, limite: uso.limite })}
            </p>
            {!producao && <p className="text-sm text-muted-foreground">{t("ativacaoFiscal.conclusao.usoTeste")}</p>}
          </CardContent>
        </Card>
      )}

      <Button asChild className="h-12 w-full text-base">
        <Link to="/configuracoes/fiscal">{t("ativacaoFiscal.conclusao.abrirFiscal")}</Link>
      </Button>
    </div>
  );
}
