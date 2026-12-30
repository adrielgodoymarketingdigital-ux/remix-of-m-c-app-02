import { Link } from "react-router-dom";
import { CheckCircle2, Info } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AvisoCidadeAtendida } from "@/components/fiscal/AvisoCidadeAtendida";
import { AvisoUsoNotas } from "@/components/fiscal/AvisoUsoNotas";
import { CartaoPedirNotaReal } from "@/components/fiscal/ativacao/CartaoPedirNotaReal";
import { ItemSituacao, ItensConexao } from "@/components/fiscal/ativacao/PassoVerificacao";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { AtivacaoFiscal } from "@/hooks/useAtivacaoFiscal";
import { checklistNfse } from "@/lib/fiscal/nfse";
import { linkConfiguracoes } from "@/lib/configuracoes/abasConfiguracoes";

interface Props {
  ativacao: AtivacaoFiscal;
  /** Ausente = só leitura (loja em produção). */
  onCadastrarCsc?: () => void;
  /** Abre a ativação da nota REAL ou a troca do certificado (só dono liberado ou ativo). */
  onProducao?: () => void;
}

/** Passo 6: resumo do que está pronto, o que falta para a NFS-e e o uso do mês. */
export function PassoConclusao({ ativacao: a, onCadastrarCsc, onProducao }: Props) {
  const { t } = useTranslation("configuracoes");
  const { config, estado, producao, uso, cscConfigurado } = a;
  // Conexão e certificado já estão na lista de cima.
  const faltaNfse = checklistNfse(config, estado.hoje).filter((i) => !i.ok && i.item !== "conexao" && i.item !== "certificado");
  const { etapa } = a.producaoLoja;
  const donoAtivo = producao && etapa === "ativa";
  const textoCsc = cscConfigurado === null ? "cscNaoConferido" : cscConfigurado ? "cscOk" : "cscFalta";

  return (
    <div className="space-y-4" data-testid="ativacao-conclusao" data-ambiente={producao ? "producao" : "homologacao"}>
      <Alert>
        {producao ? <Info className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
        <AlertDescription>{donoAtivo ? t("ativacaoFiscal.producao.lojaAtiva") : producao ? t("ativacaoFiscal.conclusao.producao") : t("ativacaoFiscal.conclusao.prontaTeste")}</AlertDescription>
      </Alert>

      {onProducao && etapa !== "nenhuma" && (
        <Card className="rounded-2xl border-primary" data-testid="cartao-producao" data-etapa={etapa}>
          <CardContent className="space-y-3 p-4">
            <p className="text-lg font-semibold">{t(`ativacaoFiscal.producao.cartao.${etapa}.titulo`)}</p>
            <p className="text-sm text-muted-foreground">{t(`ativacaoFiscal.producao.cartao.${etapa}.descricao`)}</p>
            {etapa !== "suporte" && (
              <Button type="button" variant={etapa === "ativa" ? "outline" : "default"} className="h-12 w-full text-base" onClick={onProducao}>
                {t(`ativacaoFiscal.producao.cartao.${etapa}.botao`)}
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {a.painelDono && <CartaoPedirNotaReal ativacao={a} painel={a.painelDono} />}

      <AvisoUsoNotas semContagem />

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
              {uso.semLimite ? uso.usadas : t("ativacaoFiscal.conclusao.uso", { usadas: uso.usadas, limite: uso.limite })}
            </p>
            {!producao && <p className="text-sm text-muted-foreground">{t("ativacaoFiscal.conclusao.usoTeste")}</p>}
          </CardContent>
        </Card>
      )}

      <Button asChild className="h-12 w-full text-base">
        <Link to={linkConfiguracoes("fiscal", "empresa")}>{t("ativacaoFiscal.conclusao.abrirFiscal")}</Link>
      </Button>
    </div>
  );
}
