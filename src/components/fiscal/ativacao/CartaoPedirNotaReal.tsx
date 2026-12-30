import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Ban, Clock, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ItemSituacao } from "@/components/fiscal/ativacao/PassoVerificacao";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import type { AtivacaoFiscal } from "@/hooks/useAtivacaoFiscal";
import { ErroFiscal } from "@/hooks/useConexaoEmissor";
import { usePedirNotaReal } from "@/hooks/useMeuPainelFiscal";
import { useProducaoProdutos } from "@/hooks/useProducaoProdutos";
import { certificadoOk, mensagemParaDono } from "@/lib/fiscal/ativacao";
import { checklistNfse } from "@/lib/fiscal/nfse";
import {
  etapaFinal, faltaParaPedir, type PainelDono, podePedirProdutos, TIPOS_NOTA_PEDIDO, tiposIniciais, type TipoNotaPedido,
} from "@/lib/fiscal/painelDono";

const ehTipo = (t: string): t is TipoNotaPedido => (TIPOS_NOTA_PEDIDO as readonly string[]).includes(t);

/**
 * Fim do assistente (Fiscal simples): o dono pede a nota real, vê que está em análise ou o
 * motivo da recusa. Loja que já emite serviço usa o mesmo cartão para pedir produtos. Quem
 * aprova é o admin; quem confere os requisitos de verdade é o servidor.
 */
export function CartaoPedirNotaReal({ ativacao, painel }: { ativacao: AtivacaoFiscal; painel: PainelDono }) {
  const { t } = useTranslation("configuracoes");
  const ativa = painel.empresa_real === "ativa";
  const produtos = useProducaoProdutos(ativa);
  const etapa = etapaFinal(painel);
  const emAnalise = painel.pedido_status === "pendente";

  if (etapa === "bloqueada" && !ativa) {
    return (
      <Alert variant="destructive" data-testid="pedido-bloqueado">
        <Ban className="h-4 w-4" />
        <AlertTitle>{t("fiscalSimples.pedir.bloqueadaTitulo")}</AlertTitle>
        <AlertDescription>{t("fiscalSimples.pedir.bloqueada")}</AlertDescription>
      </Alert>
    );
  }
  if (emAnalise && (ativa || etapa === "analise")) {
    return (
      <Alert className="border-amber-400 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100" data-testid="pedido-analise">
        <Clock className="h-4 w-4" />
        <AlertTitle>{t("fiscalSimples.pedir.analiseTitulo")}</AlertTitle>
        <AlertDescription className="space-y-2">
          <p>{t("fiscalSimples.pedir.analise")}</p>
          <p className="font-medium">{t("fiscalSimples.pedir.analisePedido")}:</p>
          <ul className="list-disc pl-5">
            {painel.pedido_tipos.filter(ehTipo).map((tipo) => <li key={tipo}>{t(`fiscalSimples.pedir.tipos.${tipo}`)}</li>)}
          </ul>
        </AlertDescription>
      </Alert>
    );
  }
  if (ativa ? !podePedirProdutos(painel, produtos.dados?.decisao) : etapa === "ativar" || etapa === "suporte") return null;
  return <Formulario ativacao={ativacao} painel={painel} soProdutos={ativa} />;
}

function Formulario({ ativacao: a, painel, soProdutos }: { ativacao: AtivacaoFiscal; painel: PainelDono; soProdutos: boolean }) {
  const { t } = useTranslation("configuracoes");
  const pedir = usePedirNotaReal();
  const opcoes = soProdutos ? TIPOS_NOTA_PEDIDO.filter((x) => x !== "nfse") : TIPOS_NOTA_PEDIDO;
  const [tipos, setTipos] = useState<TipoNotaPedido[]>(() => tiposIniciais(painel.testes).filter((x) => opcoes.includes(x)));
  const [erro, setErro] = useState<{ mensagem: string; faltando?: string[] } | null>(null);

  const dadosNota = checklistNfse(a.config, a.estado.hoje).every((i) => i.ok || i.item === "conexao" || i.item === "certificado");
  // O CSC conferido na tela vale na hora; o do painel pode ser de minutos atrás.
  const falta = faltaParaPedir({ ...painel, termosAceitos: a.estado.termosAceitos, csc: painel.csc || a.cscConfigurado === true },
    dadosNota, certificadoOk(a.estado), tipos);
  const itens = (Object.keys(falta) as (keyof typeof falta)[]).filter((k) => falta[k]);

  const enviar = async () => {
    setErro(null);
    try {
      await pedir.mutateAsync(tipos);
      toast.success(t("fiscalSimples.pedir.enviado"));
    } catch (err) {
      setErro({ mensagem: mensagemParaDono((err as Error).message), faltando: err instanceof ErroFiscal ? err.faltando : undefined });
    }
  };

  return (
    <Card className="rounded-2xl border-primary" data-testid="cartao-pedir-nota-real">
      <CardContent className="space-y-4 p-4">
        <div>
          <p className="text-lg font-semibold">{t(soProdutos ? "fiscalSimples.pedir.tituloProdutos" : "fiscalSimples.pedir.titulo")}</p>
          <p className="mt-1 text-sm text-muted-foreground">{t(soProdutos ? "fiscalSimples.pedir.descricaoProdutos" : "fiscalSimples.pedir.descricao")}</p>
        </div>

        {painel.pedido_status === "recusado" && (
          <Alert variant="destructive" data-testid="pedido-recusado">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>{t("fiscalSimples.pedir.recusadoTitulo")}</AlertTitle>
            <AlertDescription>
              <p className="break-words">
                {painel.pedido_motivo ? t("fiscalSimples.pedir.recusadoMotivo", { motivo: painel.pedido_motivo }) : t("fiscalSimples.pedir.recusadoSemMotivo")}
              </p>
              <p>{t("fiscalSimples.pedir.recusadoDeNovo")}</p>
            </AlertDescription>
          </Alert>
        )}

        <fieldset className="space-y-2" disabled={pedir.isPending}>
          <legend className="mb-2 font-medium">{t("fiscalSimples.pedir.quais")}</legend>
          {opcoes.map((tipo) => (
            <label key={tipo} className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-base">
              <Checkbox
                checked={tipos.includes(tipo)}
                onCheckedChange={(v) => setTipos((x) => opcoes.filter((o) => (o === tipo ? v === true : x.includes(o))))}
                data-testid={`pedir-${tipo}`}
              />
              <span>{t(`fiscalSimples.pedir.tipos.${tipo}`)}</span>
            </label>
          ))}
        </fieldset>

        {itens.length > 0 && (
          <div className="space-y-3 rounded-lg border border-amber-300 p-3 dark:border-amber-800" data-testid="pedir-falta">
            <p className="font-medium">{t("fiscalSimples.pedir.falta")}</p>
            <ul className="space-y-3">
              {itens.map((k) => <ItemSituacao key={k} ok={false}>{t(`fiscalSimples.pedir.itens.${k}`)}</ItemSituacao>)}
            </ul>
            {falta.teste && (
              <p className="text-sm text-muted-foreground">
                {t("fiscalSimples.pedir.comoTestar")}{" "}
                <Link to="/os" className="inline-flex min-h-[44px] items-center font-medium text-primary underline">{t("fiscalSimples.pedir.abrirOs")}</Link>
              </p>
            )}
          </div>
        )}

        {erro && (
          <Alert variant="destructive" data-testid="pedir-erro">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>{t("fiscalSimples.pedir.naoEnviou")}</AlertTitle>
            <AlertDescription>
              <p>{erro.mensagem}</p>
              {!!erro.faltando?.length && <ul className="mt-2 list-disc pl-5">{erro.faltando.map((f) => <li key={f}>{f}</li>)}</ul>}
            </AlertDescription>
          </Alert>
        )}

        <Button type="button" className="h-12 w-full text-base" disabled={itens.length > 0 || tipos.length === 0 || pedir.isPending}
          onClick={() => void enviar()} data-testid="pedir-enviar">
          {pedir.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {t(pedir.isPending ? "fiscalSimples.pedir.enviando" : "fiscalSimples.pedir.enviar")}
        </Button>
      </CardContent>
    </Card>
  );
}
