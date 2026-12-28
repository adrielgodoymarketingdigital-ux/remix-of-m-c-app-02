import { useEffect, useRef, useState } from "react";
import { FlaskConical, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { PassoCertificado } from "@/components/fiscal/ativacao/PassoCertificado";
import { PassoConclusao } from "@/components/fiscal/ativacao/PassoConclusao";
import { PassoCsc } from "@/components/fiscal/ativacao/PassoCsc";
import { PassoEmpresa } from "@/components/fiscal/ativacao/PassoEmpresa";
import { PassoProducao } from "@/components/fiscal/ativacao/PassoProducao";
import { PassoTermos } from "@/components/fiscal/ativacao/PassoTermos";
import { PassoVerificacao } from "@/components/fiscal/ativacao/PassoVerificacao";
import { ProgressoAtivacao } from "@/components/fiscal/ativacao/ProgressoAtivacao";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { type AtivacaoFiscal, useAtivacaoFiscal } from "@/hooks/useAtivacaoFiscal";
import { type PassoAtivacao, passoAtual, passoVizinho } from "@/lib/fiscal/ativacao";

/**
 * Assistente de ativação do fiscal (Parte D, D5). Abre no passo que o estado do
 * servidor indicar. No fim, o dono liberado pode ativar a nota REAL (PassoProducao).
 */
export function AssistenteAtivacao() {
  const { t } = useTranslation("configuracoes");
  const ativacao = useAtivacaoFiscal();
  // Depois da primeira leitura completa, uma releitura não derruba o passo aberto.
  const [pronto, setPronto] = useState(false);
  const [abriuProducao, setAbriuProducao] = useState(false);
  const leu = !ativacao.carregando && !ativacao.erro;
  useEffect(() => {
    if (leu) setPronto(true);
  }, [leu]);

  if (!pronto) {
    if (ativacao.carregando || leu) {
      return (
        <div className="flex justify-center py-16" data-testid="ativacao-carregando">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      );
    }
    return (
      <Alert variant="destructive" data-testid="ativacao-erro-carregar">
        <AlertDescription className="space-y-3">
          <p>{t("ativacaoFiscal.erroCarregar")}</p>
          <Button type="button" variant="outline" className="h-12 w-full text-base" onClick={() => void ativacao.buscar()}>
            {t("ativacaoFiscal.tentarDeNovo")}
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (abriuProducao) return <PassoProducao ativacao={ativacao} onVoltar={() => setAbriuProducao(false)} />;
  const onProducao = () => setAbriuProducao(true);
  if (ativacao.producao) return <PassoConclusao ativacao={ativacao} onProducao={onProducao} />;
  return <Passos ativacao={ativacao} onProducao={onProducao} />;
}

function Passos({ ativacao, onProducao }: { ativacao: AtivacaoFiscal; onProducao: () => void }) {
  const { t } = useTranslation("configuracoes");
  const [passo, setPasso] = useState<PassoAtivacao>(() => passoAtual(ativacao.estado));
  const titulo = useRef<HTMLHeadingElement>(null);
  const trocou = useRef(false);

  // Ao trocar de passo, volta ao topo (e o leitor de tela lê o título novo).
  useEffect(() => {
    if (trocou.current) titulo.current?.focus();
  }, [passo]);

  const ir = (p: PassoAtivacao) => {
    trocou.current = true;
    setPasso(p);
  };
  const comuns = { ativacao, onVoltar: () => ir(passoVizinho(passo, -1)), onContinuar: () => ir(passoVizinho(passo, 1)) };

  return (
    <div className="space-y-4">
      <ProgressoAtivacao passo={passo} />
      <div>
        <h2 ref={titulo} tabIndex={-1} className="scroll-mt-24 text-xl font-bold outline-none">{t(`ativacaoFiscal.passos.${passo}.titulo`)}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t(`ativacaoFiscal.passos.${passo}.descricao`)}</p>
      </div>
      <Alert className="border-amber-400 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100" data-testid="ativacao-aviso-teste">
        <FlaskConical className="h-4 w-4" />
        <AlertDescription className="font-medium">{t("ativacaoFiscal.avisoTeste")}</AlertDescription>
      </Alert>
      {passo === "termos" && <PassoTermos {...comuns} />}
      {passo === "empresa" && <PassoEmpresa {...comuns} />}
      {passo === "certificado" && <PassoCertificado {...comuns} />}
      {passo === "verificacao" && <PassoVerificacao {...comuns} />}
      {passo === "csc" && <PassoCsc {...comuns} />}
      {passo === "conclusao" && <PassoConclusao ativacao={ativacao} onCadastrarCsc={() => ir("csc")} onProducao={onProducao} />}
    </div>
  );
}
