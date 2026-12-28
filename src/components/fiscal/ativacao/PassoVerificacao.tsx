import { type ReactNode, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Circle, Loader2, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AvisoCidadeAtendida } from "@/components/fiscal/AvisoCidadeAtendida";
import { RodapePasso } from "@/components/fiscal/ativacao/ProgressoAtivacao";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { AtivacaoFiscal, PropsPasso } from "@/hooks/useAtivacaoFiscal";
import { certificadoOk, mensagemParaDono } from "@/lib/fiscal/ativacao";
import { formatarData } from "@/lib/fiscal/conexaoEmissor";

export function ItemSituacao({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3" data-ok={ok ? "sim" : "nao"}>
      {ok
        ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
        : <Circle className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />}
      <span className={ok ? "" : "text-muted-foreground"}>{children}</span>
    </li>
  );
}

/** Empresa e certificado, em linguagem simples (verificação e conclusão). */
export function ItensConexao({ estado }: Pick<AtivacaoFiscal, "estado">) {
  const { t } = useTranslation("configuracoes");
  const certificado = certificadoOk(estado);
  return (
    <>
      <ItemSituacao ok={estado.conectada}>
        {estado.conectada ? t("ativacaoFiscal.verificacao.empresaOk") : t("ativacaoFiscal.verificacao.empresaFalta")}
      </ItemSituacao>
      <ItemSituacao ok={certificado}>
        {certificado
          ? t("ativacaoFiscal.verificacao.certificadoOk", { data: formatarData(estado.certificadoValidade) })
          : t("ativacaoFiscal.verificacao.certificadoFalta")}
      </ItemSituacao>
    </>
  );
}

/** Passo 4: confere no emissor ao abrir. Cidade não atendida só avisa, não trava. */
export function PassoVerificacao({ ativacao: a, onVoltar, onContinuar }: PropsPasso) {
  const { t } = useTranslation("configuracoes");
  const [erro, setErro] = useState<string | null>(null);
  const conferindo = a.conexao.atualizarStatus.isPending;
  const certificado = certificadoOk(a.estado);

  const conferir = async () => {
    setErro(null);
    try {
      await a.conexao.atualizarStatus.mutateAsync();
    } catch (err) {
      setErro(mensagemParaDono((err as Error).message));
    }
  };

  const jaConferiu = useRef(false);
  useEffect(() => {
    if (jaConferiu.current) return;
    jaConferiu.current = true;
    void conferir();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-4">
      <Card className="rounded-2xl">
        <CardContent className="space-y-4 p-4">
          <ul className="space-y-3">
            <ItensConexao estado={a.estado} />
          </ul>
          <Button type="button" variant="outline" className="h-12 w-full text-base" disabled={conferindo} onClick={() => void conferir()}>
            {conferindo ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
            {conferindo ? t("ativacaoFiscal.verificacao.conferindo") : t("ativacaoFiscal.verificacao.verificarDeNovo")}
          </Button>
        </CardContent>
      </Card>
      {erro && (
        <Alert variant="destructive" data-testid="ativacao-erro">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}
      <AvisoCidadeAtendida codigoIbge={a.config?.codigo_ibge_municipio} regime={a.config?.regime_tributario} habilitado />
      {certificado
        ? <RodapePasso onVoltar={onVoltar} onContinuar={onContinuar} />
        // Voltar já é o passo do certificado.
        : <RodapePasso onContinuar={onVoltar} rotuloContinuar={t("ativacaoFiscal.verificacao.irCertificado")} desabilitado={conferindo} />}
    </div>
  );
}
