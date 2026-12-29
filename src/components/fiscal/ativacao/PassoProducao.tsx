import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, LifeBuoy } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { CaixaTermosFiscais } from "@/components/fiscal/CaixaTermosFiscais";
import { FormCertificadoA1 } from "@/components/fiscal/FormCertificadoA1";
import { ItemSituacao } from "@/components/fiscal/ativacao/PassoVerificacao";
import { RodapePasso } from "@/components/fiscal/ativacao/ProgressoAtivacao";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import type { AtivacaoFiscal } from "@/hooks/useAtivacaoFiscal";
import { ErroFiscal } from "@/hooks/useConexaoEmissor";
import { mensagemParaDono } from "@/lib/fiscal/ativacao";
import { checklistNfse } from "@/lib/fiscal/nfse";
import { numeracaoInicial, type RespostasNumeracao } from "@/lib/fiscal/producaoLoja";
import { linkConfiguracoes } from "@/lib/configuracoes/abasConfiguracoes";

interface Props {
  ativacao: AtivacaoFiscal;
  onVoltar: () => void;
}

/**
 * Nota REAL (D3): o dono liberado ativa a produção ou, com a loja já ativa, troca o
 * certificado. O certificado é enviado de novo porque o MecApp não guarda o arquivo.
 */
export function PassoProducao({ ativacao: a, onVoltar }: Props) {
  const { t } = useTranslation("configuracoes");
  const { producaoLoja } = a;
  const renovando = producaoLoja.etapa === "ativa";
  const [r, setR] = useState<RespostasNumeracao>({ jaEmitiu: null, serie: "", ultimoNumero: "" });
  const [entendi, setEntendi] = useState(false);
  const [erro, setErro] = useState<{ mensagem: string; faltando?: string[] } | null>(null);

  const numeracao = numeracaoInicial(r);
  const faltaNfse = checklistNfse(a.config, a.estado.hoje).filter((i) => !i.ok && i.item !== "conexao" && i.item !== "certificado");
  const enviando = producaoLoja.enviando;

  const enviar = async (arquivo: File, senha: string): Promise<boolean> => {
    setErro(null);
    if (!renovando && !numeracao) return false;
    try {
      await producaoLoja.enviar({ arquivo, senha, numeracao: renovando ? undefined : numeracao ?? undefined });
      toast.success(renovando ? t("ativacaoFiscal.producao.renovado") : t("ativacaoFiscal.producao.ativada"));
      onVoltar();
      return true;
    } catch (err) {
      setErro({ mensagem: mensagemParaDono((err as Error).message), faltando: err instanceof ErroFiscal ? err.faltando : undefined });
      return false;
    }
  };

  const cartaoErro = erro && (
    <Alert variant="destructive" data-testid="producao-erro">
      <AlertTriangle className="h-4 w-4" />
      <AlertTitle>{t("ativacaoFiscal.naoDeuCerto")}</AlertTitle>
      <AlertDescription>
        <p>{erro.mensagem}</p>
        {erro.faltando && erro.faltando.length > 0 && (
          <ul className="mt-2 list-disc pl-5">{erro.faltando.map((f) => <li key={f}>{f}</li>)}</ul>
        )}
      </AlertDescription>
    </Alert>
  );

  if (producaoLoja.etapa === "suporte" || producaoLoja.etapa === "nenhuma") {
    return (
      <div className="space-y-4" data-testid="passo-producao" data-etapa={producaoLoja.etapa}>
        <Alert variant="destructive">
          <LifeBuoy className="h-4 w-4" />
          <AlertTitle>{t("ativacaoFiscal.producao.suporteTitulo")}</AlertTitle>
          <AlertDescription>
            {producaoLoja.etapa === "suporte" ? t("ativacaoFiscal.producao.suporte") : t("ativacaoFiscal.producao.naoLiberada")}
          </AlertDescription>
        </Alert>
        <RodapePasso onVoltar={onVoltar} />
      </div>
    );
  }

  const cabecalho = (
    <div>
      <h2 className="text-xl font-bold">{renovando ? t("ativacaoFiscal.producao.renovarTitulo") : t("ativacaoFiscal.producao.titulo")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {renovando ? t("ativacaoFiscal.producao.renovarDescricao") : t("ativacaoFiscal.producao.descricao")}
      </p>
    </div>
  );

  // Antes de abrir o formulário: termos na versão atual e dados da NFS-e completos.
  if (!renovando && !a.estado.termosAceitos) {
    return (
      <div className="space-y-4 pb-24 lg:pb-0" data-testid="passo-producao" data-etapa="termos">
        {cabecalho}
        <p className="text-sm font-medium">{t("ativacaoFiscal.producao.termosAntes")}</p>
        <CaixaTermosFiscais />
        <RodapePasso onVoltar={onVoltar} />
      </div>
    );
  }
  if (!renovando && faltaNfse.length > 0) {
    return (
      <div className="space-y-4" data-testid="passo-producao" data-etapa="dados">
        {cabecalho}
        <Card className="rounded-2xl border-amber-300 dark:border-amber-800">
          <CardContent className="space-y-3 p-4">
            <p className="font-medium">{t("ativacaoFiscal.producao.dadosAntes")}</p>
            <ul className="space-y-3">
              {faltaNfse.map(({ item }) => <ItemSituacao key={item} ok={false}>{t(`nfse.checklist.${item}`)}</ItemSituacao>)}
            </ul>
            <Link to={linkConfiguracoes("fiscal", "empresa")} className="flex min-h-[44px] items-center font-medium text-primary underline">
              {t("ativacaoFiscal.conclusao.abrirFiscal")}
            </Link>
          </CardContent>
        </Card>
        <RodapePasso onVoltar={onVoltar} />
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="passo-producao" data-etapa={renovando ? "renovar" : "ativar"}>
      {cabecalho}
      {!renovando && (
        <>
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>{t("ativacaoFiscal.producao.avisoTitulo")}</AlertTitle>
            <AlertDescription>
              <ul className="list-disc space-y-1 pl-4">
                <li>{t("ativacaoFiscal.producao.avisoValor")}</li>
                <li>{t("ativacaoFiscal.producao.avisoOsTeste")}</li>
                <li>{t("ativacaoFiscal.producao.avisoSemTeste")}</li>
              </ul>
            </AlertDescription>
          </Alert>

          <Card className="rounded-2xl">
            <CardContent className="space-y-4 p-4">
              <p className="font-medium" id="producao-ja-emitiu">{t("ativacaoFiscal.producao.pergunta")}</p>
              <RadioGroup
                aria-labelledby="producao-ja-emitiu"
                value={r.jaEmitiu === null ? "" : r.jaEmitiu ? "sim" : "nao"}
                onValueChange={(v) => setR((x) => ({ ...x, jaEmitiu: v === "sim" }))}
                disabled={enviando}
              >
                {(["nao", "sim"] as const).map((v) => (
                  <Label key={v} className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-lg border px-3 text-base font-normal">
                    <RadioGroupItem value={v} data-testid={`ja-emitiu-${v}`} /> {t(`ativacaoFiscal.producao.${v}`)}
                  </Label>
                ))}
              </RadioGroup>
              {r.jaEmitiu && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="producao-serie">{t("ativacaoFiscal.producao.serie")}</Label>
                    <Input id="producao-serie" className="h-12 text-base" inputMode="numeric" autoComplete="off" maxLength={5} value={r.serie}
                      disabled={enviando} onChange={(e) => setR((x) => ({ ...x, serie: e.target.value }))} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="producao-ultimo">{t("ativacaoFiscal.producao.ultimo")}</Label>
                    <Input id="producao-ultimo" className="h-12 text-base" inputMode="numeric" autoComplete="off" maxLength={9} value={r.ultimoNumero}
                      disabled={enviando} onChange={(e) => setR((x) => ({ ...x, ultimoNumero: e.target.value }))} />
                  </div>
                </div>
              )}
              {numeracao && (
                <p className="rounded-lg bg-muted p-3 text-base font-medium" data-testid="producao-proximo">
                  {t("ativacaoFiscal.producao.proximo", { numero: numeracao.proximoNumero, serie: numeracao.serie })}
                </p>
              )}
              <p className="text-sm text-amber-700 dark:text-amber-400">{t("ativacaoFiscal.producao.contador")}</p>
            </CardContent>
          </Card>

          <label className="flex min-h-[48px] cursor-pointer items-start gap-3 rounded-lg border p-3 text-base">
            <Checkbox className="mt-1" checked={entendi} disabled={enviando} onCheckedChange={(v) => setEntendi(v === true)} data-testid="producao-entendi" />
            <span>{t("ativacaoFiscal.producao.entendi")}</span>
          </label>
        </>
      )}

      <Card className="rounded-2xl">
        <CardContent className="p-4">
          <FormCertificadoA1
            desabilitado={enviando || (!renovando && (!numeracao || !entendi))}
            enviando={enviando}
            onEnviar={enviar}
            onErroLocal={(m) => setErro(m ? { mensagem: m } : null)}
            classeBotao="h-12 text-base sm:w-full"
            rotuloBotao={renovando ? t("ativacaoFiscal.producao.renovar") : t("ativacaoFiscal.producao.ativar")}
          >
            <p className="text-sm text-muted-foreground">{t("ativacaoFiscal.producao.certificadoDeNovo")}</p>
          </FormCertificadoA1>
          {!renovando && (!numeracao || !entendi) && (
            <p className="mt-2 text-sm text-muted-foreground">{t("ativacaoFiscal.producao.respondaAntes")}</p>
          )}
        </CardContent>
      </Card>
      {enviando && <p className="text-center text-sm font-medium" role="status">{t("ativacaoFiscal.producao.aguarde")}</p>}
      {cartaoErro}
      <RodapePasso onVoltar={onVoltar} desabilitado={enviando} />
    </div>
  );
}
