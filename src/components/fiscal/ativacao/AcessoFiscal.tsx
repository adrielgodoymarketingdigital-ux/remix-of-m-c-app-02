import { useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Lock, ReceiptText } from "lucide-react";
import { useTranslation } from "react-i18next";
import { PassoProducao } from "@/components/fiscal/ativacao/PassoProducao";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useAssinatura } from "@/hooks/useAssinatura";
import { useAtivacaoFiscal } from "@/hooks/useAtivacaoFiscal";
import { useModoFiscal } from "@/hooks/useMeuPainelFiscal";
import { destinoUpgradeProfissional } from "@/lib/marketing/upgradeProfissional";

function BotaoPlanos() {
  const { t } = useTranslation("configuracoes");
  const { assinatura } = useAssinatura();
  return (
    <Button asChild className="h-12 w-full text-base">
      <Link to={destinoUpgradeProfissional(assinatura?.plano_tipo)} data-testid="fiscal-ver-planos">{t("fiscalSimples.plano.botao")}</Link>
    </Button>
  );
}

/**
 * Configurações › Fiscal para o dono SEM acesso ao fiscal (Fiscal simples): o aviso de que é
 * dos planos Profissional e Ultra ou, para quem já emitiu nota real, a troca do certificado.
 */
export function AcessoFiscal() {
  const { modo, painel } = useModoFiscal();
  if (modo === "aviso_plano") return <AvisoPlano />;
  if (modo === "consulta" && painel) {
    return <SoConsulta comPlanos={painel.por_plano && !painel.bloqueado && painel.plano_motivo !== "fora_do_brasil"} empresaAtiva={painel.empresa_real === "ativa"} />;
  }
  return null;
}

function AvisoPlano() {
  const { t } = useTranslation("configuracoes");
  return (
    <Card className="max-w-xl rounded-2xl" data-testid="fiscal-aviso-plano">
      <CardContent className="space-y-4 p-5">
        <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary" aria-hidden="true">
          <ReceiptText className="h-6 w-6" />
        </span>
        <div>
          <h2 className="text-xl font-bold">{t("fiscalSimples.plano.titulo")}</h2>
          <p className="mt-1 text-muted-foreground">{t("fiscalSimples.plano.descricao")}</p>
        </div>
        <ul className="space-y-2 text-sm">
          {(["itemServico", "itemProdutos", "itemArquivos"] as const).map((k) => (
            <li key={k} className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>{t(`fiscalSimples.plano.${k}`)}</span>
            </li>
          ))}
        </ul>
        <BotaoPlanos />
      </CardContent>
    </Card>
  );
}

function SoConsulta({ comPlanos, empresaAtiva }: { comPlanos: boolean; empresaAtiva: boolean }) {
  const { t } = useTranslation("configuracoes");
  const [trocando, setTrocando] = useState(false);
  if (trocando) return <div className="max-w-xl"><TrocarCertificado onVoltar={() => setTrocando(false)} /></div>;
  return (
    <Card className="max-w-xl rounded-2xl" data-testid="fiscal-so-consulta">
      <CardContent className="space-y-4 p-5">
        <div className="flex items-start gap-3">
          <Lock className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div className="space-y-2">
            <h2 className="text-xl font-bold">{t("fiscalSimples.consulta.titulo")}</h2>
            <p className="text-muted-foreground">{t("fiscalSimples.consulta.descricao")}</p>
            <p className="text-muted-foreground">{t(comPlanos ? "fiscalSimples.consulta.voltar" : "fiscalSimples.consulta.suporte")}</p>
          </div>
        </div>
        {comPlanos && <BotaoPlanos />}
        {empresaAtiva && (
          <div className="space-y-2 border-t pt-4">
            <p className="text-sm text-muted-foreground">{t("fiscalSimples.consulta.certificado")}</p>
            <Button type="button" variant="outline" className="h-12 w-full text-base" onClick={() => setTrocando(true)} data-testid="consulta-trocar-certificado">
              {t("fiscalSimples.consulta.trocar")}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function TrocarCertificado({ onVoltar }: { onVoltar: () => void }) {
  const ativacao = useAtivacaoFiscal();
  if (ativacao.producaoLoja.carregando) return null;
  return <PassoProducao ativacao={ativacao} onVoltar={onVoltar} />;
}
