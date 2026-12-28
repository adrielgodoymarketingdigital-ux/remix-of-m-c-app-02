import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, PlugZap } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AvisoCidadeAtendida } from "@/components/fiscal/AvisoCidadeAtendida";
import { AvisoPerfilCpf } from "@/components/fiscal/AvisoPerfilCpf";
import { EmpresaPeloCnpj } from "@/components/fiscal/EmpresaPeloCnpj";
import { PendenciasConexao } from "@/components/fiscal/PendenciasConexao";
import { PreviaDadosCnpj } from "@/components/fiscal/PreviaDadosCnpj";
import { RodapePasso } from "@/components/fiscal/ativacao/ProgressoAtivacao";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { PropsPasso } from "@/hooks/useAtivacaoFiscal";
import { useCidadeAtendida } from "@/hooks/useCidadeAtendida";
import { ErroFiscal } from "@/hooks/useConexaoEmissor";
import type { ConfigFiscal } from "@/hooks/useConfigFiscal";
import { useDadosEmpresaFiscal } from "@/hooks/useDadosEmpresaFiscal";
import { dadosAlterados, type DadosEmpresaForm, envioParcial, exigeSuporte, mensagemParaDono, passoConcluido } from "@/lib/fiscal/ativacao";
import { formatarCnpj } from "@/lib/fiscal/cnpj";
import { ROTULO_REGIME } from "@/lib/fiscal/consultaCnpj";

const formDe = (c: ConfigFiscal | null): DadosEmpresaForm => ({
  regime_tributario: c?.regime_tributario ?? "",
  cnae: c?.cnae ?? "",
  codigo_ibge_municipio: c?.codigo_ibge_municipio ?? "",
});

/**
 * Passo 2: dados da empresa e conexão com o emissor. Um botão principal por vez:
 * salvar (se mudou algo) e, com tudo salvo e completo, conectar (com confirmação).
 */
export function PassoEmpresa({ ativacao: a, onVoltar, onContinuar }: PropsPasso) {
  const { t } = useTranslation("configuracoes");
  const { config, loja, estado, pendencias, salvar, conexao } = a;
  const [form, setForm] = useState<DadosEmpresaForm>(() => formDe(config));
  const [confirmando, setConfirmando] = useState(false);
  const [erro, setErro] = useState<{ mensagem: string; faltando?: string[] } | null>(null);
  const cidade = useCidadeAtendida(config?.codigo_ibge_municipio, config?.regime_tributario, true);

  useEffect(() => {
    setForm(formDe(config));
  }, [config]);

  const conectando = conexao.conectar.isPending;
  const ocupado = salvar.isPending || conectando;
  const { perfilCpf, propsEmpresa, propsPrevia } = useDadosEmpresaFiscal({
    loja,
    carregandoLoja: a.carregandoLoja,
    atualizarLoja: a.atualizarLoja,
    bloqueado: false,
    desabilitado: ocupado,
    valoresFiscais: form,
    salvarFiscal: async (escolhidos) => {
      await salvar.mutateAsync(envioParcial({ ...form, ...escolhidos }));
    },
  });

  const concluido = passoConcluido("empresa", estado);
  const mudou = dadosAlterados(form, config);
  const alterar = (campo: keyof DadosEmpresaForm, valor: string) => setForm((f) => ({ ...f, [campo]: valor }));

  const handleSalvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    try {
      await salvar.mutateAsync(envioParcial(form));
      toast.success(t("ativacaoFiscal.empresa.salvo"));
    } catch (err) {
      setErro({ mensagem: mensagemParaDono((err as Error).message) });
    }
  };

  const handleConectar = async () => {
    setConfirmando(false);
    setErro(null);
    try {
      await conexao.conectar.mutateAsync();
      toast.success(t("ativacaoFiscal.empresa.conectada"));
      onContinuar();
    } catch (err) {
      setErro({ mensagem: mensagemParaDono((err as Error).message), faltando: err instanceof ErroFiscal ? err.faltando : undefined });
    }
  };

  const resumo = (
    <dl className="grid gap-1 text-left text-sm">
      <dt className="text-muted-foreground">CNPJ</dt>
      <dd className="font-medium">{formatarCnpj(loja?.cnpj)}</dd>
      <dt className="mt-2 text-muted-foreground">{t("ativacaoFiscal.empresa.razaoSocial")}</dt>
      <dd className="break-words font-medium">{loja?.razao_social}</dd>
      <dt className="mt-2 text-muted-foreground">{t("ativacaoFiscal.empresa.regime")}</dt>
      <dd className="font-medium">{ROTULO_REGIME[config?.regime_tributario ?? ""]}</dd>
    </dl>
  );

  const avisoCidade = (
    <div className="space-y-2">
      <AvisoCidadeAtendida codigoIbge={config?.codigo_ibge_municipio} regime={config?.regime_tributario} habilitado />
      {cidade.data?.status === "nao_atendida" && (
        <p className="text-sm text-muted-foreground">{t("ativacaoFiscal.empresa.cidadeContinuar")}</p>
      )}
    </div>
  );

  if (concluido) {
    return (
      <div className="space-y-4">
        <Card className="rounded-2xl">
          <CardContent className="space-y-4 p-4">
            <p className="flex items-start gap-2 text-sm">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              {t("ativacaoFiscal.empresa.jaConectada")}
            </p>
            {resumo}
          </CardContent>
        </Card>
        {avisoCidade}
        <RodapePasso onVoltar={onVoltar} onContinuar={onContinuar} />
      </div>
    );
  }

  const mostrarSalvar = mudou || !config;
  const mostrarConectar = !mostrarSalvar && !estado.conectada && !(erro && exigeSuporte(erro.mensagem));

  return (
    <div className="space-y-4">
      {perfilCpf ? (
        <AvisoPerfilCpf />
      ) : (
        <form onSubmit={handleSalvar} className="space-y-4">
          <Card className="rounded-2xl" id="fiscal-dados-empresa">
            <CardContent className="space-y-4 p-4">
              <EmpresaPeloCnpj {...propsEmpresa} previa={propsPrevia && <PreviaDadosCnpj {...propsPrevia} />} />
              <div className="space-y-1.5">
                <Label htmlFor="ativacao-regime">{t("ativacaoFiscal.empresa.regime")}</Label>
                <Select value={form.regime_tributario} onValueChange={(v) => v && alterar("regime_tributario", v)} disabled={ocupado}>
                  <SelectTrigger id="ativacao-regime" className="h-12 text-base">
                    <SelectValue placeholder={t("ativacaoFiscal.empresa.regimeVazio")} />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(ROTULO_REGIME).map(([valor, rotulo]) => (
                      <SelectItem key={valor} value={valor}>{rotulo}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="ativacao-cnae">{t("ativacaoFiscal.empresa.cnae")}</Label>
                  <Input id="ativacao-cnae" className="h-12 text-base" inputMode="numeric" placeholder="9511-8/00" maxLength={12}
                    value={form.cnae} disabled={ocupado} onChange={(e) => alterar("cnae", e.target.value)} />
                  <p className="text-xs text-muted-foreground">{t("ativacaoFiscal.empresa.cnaeAjuda")}</p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ativacao-ibge">{t("ativacaoFiscal.empresa.ibge")}</Label>
                  <Input id="ativacao-ibge" className="h-12 text-base" inputMode="numeric" placeholder="3550308" maxLength={7}
                    value={form.codigo_ibge_municipio} disabled={ocupado}
                    onChange={(e) => alterar("codigo_ibge_municipio", e.target.value)} />
                  <p className="text-xs text-muted-foreground">{t("ativacaoFiscal.empresa.ibgeAjuda")}</p>
                </div>
              </div>
              {mostrarSalvar && (
                <Button type="submit" className="h-12 w-full text-base" disabled={ocupado || !mudou}>
                  {salvar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {salvar.isPending ? t("ativacaoFiscal.empresa.salvando") : t("ativacaoFiscal.empresa.salvar")}
                </Button>
              )}
            </CardContent>
          </Card>
        </form>
      )}

      {avisoCidade}
      {!mostrarSalvar && !perfilCpf && <PendenciasConexao pendencias={pendencias} />}

      {erro && (
        <Alert variant="destructive" data-testid="ativacao-erro">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>{t("ativacaoFiscal.naoDeuCerto")}</AlertTitle>
          <AlertDescription>
            <p>{erro.mensagem}</p>
            {!!erro.faltando?.length && <ul className="mt-2 list-disc pl-5">{erro.faltando.map((f) => <li key={f}>{f}</li>)}</ul>}
          </AlertDescription>
        </Alert>
      )}

      {mostrarConectar && !perfilCpf && (
        <Button type="button" className="h-12 w-full text-base" disabled={ocupado || !estado.dadosCompletos} onClick={() => setConfirmando(true)}>
          {conectando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <PlugZap className="mr-2 h-4 w-4" />}
          {conectando ? t("ativacaoFiscal.empresa.conectando") : t("ativacaoFiscal.empresa.conectar")}
        </Button>
      )}
      <RodapePasso onVoltar={onVoltar} desabilitado={ocupado} />

      <AlertDialog open={confirmando} onOpenChange={setConfirmando}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("ativacaoFiscal.empresa.confirmarTitulo")}</AlertDialogTitle>
            <AlertDialogDescription>{t("ativacaoFiscal.empresa.confirmarDescricao")}</AlertDialogDescription>
          </AlertDialogHeader>
          {resumo}
          <AlertDialogFooter className="gap-2 sm:gap-0">
            <AlertDialogCancel className="h-12 text-base">{t("ativacaoFiscal.empresa.revisar")}</AlertDialogCancel>
            <AlertDialogAction className="h-12 text-base" onClick={() => void handleConectar()}>
              {t("ativacaoFiscal.empresa.confirmar")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
