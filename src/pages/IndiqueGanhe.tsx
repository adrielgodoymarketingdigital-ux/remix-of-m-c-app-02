import { Link } from "react-router-dom";
import { toast } from "sonner";
import { ChevronRight, Copy, Gift, House, Info, RefreshCw } from "lucide-react";
import { FaWhatsapp } from "react-icons/fa";
import { AppLayout } from "@/components/layout/AppLayout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { useIndicacao } from "@/hooks/useIndicacao";
import {
  FAIXAS_INDICACAO,
  PERCENTUAL_MAXIMO,
  faixaPorAtivos,
  faltamParaProximaFaixa,
  linkIndicacao,
  linkWhatsAppConvite,
} from "@/lib/indicacao/resumo";

/**
 * Indique e ganhe (/indique-e-ganhe) — programa de indicação, FASE 1:
 * mostra o link, os indicados (só "ativo/inativo", nunca dados deles) e a
 * faixa calculada. NENHUM desconto é aplicado ainda.
 * App Android (TWA, fase 3): esta rota entra em URLS_OCULTAS_NO_APP_ANDROID e
 * ROTAS_TELA_NEUTRA_NO_APP quando feat/twa-sem-preco for integrada.
 */
export default function IndiqueGanhe() {
  const { data, isLoading, isError, refetch, isFetching } = useIndicacao();

  const copiar = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Link copiado!");
    } catch {
      toast.error("Não foi possível copiar. Selecione o link e copie manualmente.");
    }
  };

  const ativos = data?.ativos ?? 0;
  const faltam = faltamParaProximaFaixa(ativos);
  const proximaFaixa = faixaPorAtivos(ativos + faltam);

  return (
    <AppLayout>
      <div className="mx-auto w-full max-w-[1100px] space-y-5 p-4 sm:p-6 lg:px-8">
        <nav aria-label="Navegação" className="flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground">
          <Link
            to="/dashboard"
            aria-label="Início"
            className="rounded-sm transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <House className="h-4 w-4" />
          </Link>
          <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate font-medium text-foreground" aria-current="page">Indique e ganhe</span>
        </nav>

        <div className="flex items-center gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:h-14 sm:w-14">
            <Gift className="h-6 w-6 sm:h-7 sm:w-7" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight sm:text-[28px]">Indique e ganhe</h1>
            <p className="text-sm text-muted-foreground">
              Indique o MecApp para outras lojas e acompanhe seu desconto de até {PERCENTUAL_MAXIMO}%.
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            Prévia do programa: a faixa abaixo já é calculada, mas o desconto <strong>ainda não é aplicado</strong> nas
            suas cobranças. Avisaremos quando começar a valer.
          </p>
        </div>

        {isLoading ? (
          <div className="grid gap-5 lg:grid-cols-2">
            <Skeleton className="h-48 w-full" />
            <Skeleton className="h-48 w-full" />
            <Skeleton className="h-40 w-full lg:col-span-2" />
          </div>
        ) : isError ? (
          <Card>
            <CardContent className="flex flex-col items-start gap-3 p-6">
              <p className="text-sm text-muted-foreground">Não foi possível carregar suas indicações.</p>
              <Button variant="outline" onClick={() => refetch()} disabled={isFetching}>
                <RefreshCw className="mr-2 h-4 w-4" />
                Tentar de novo
              </Button>
            </CardContent>
          </Card>
        ) : !data?.codigo ? (
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">
              O programa de indicação está disponível só para o dono da loja.
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Seu link de indicação</CardTitle>
                <CardDescription>
                  Quem se cadastrar por este link fica ligado a você. Código: <strong className="font-mono">{data.codigo}</strong>
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <Input
                  readOnly
                  value={linkIndicacao(data.codigo)}
                  aria-label="Seu link de indicação"
                  onFocus={(e) => e.currentTarget.select()}
                  className="font-mono text-sm"
                />
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => copiar(linkIndicacao(data.codigo!))}>
                    <Copy className="mr-2 h-4 w-4" />
                    Copiar link
                  </Button>
                  <Button variant="outline" asChild>
                    <a href={linkWhatsAppConvite(data.codigo)} target="_blank" rel="noopener noreferrer">
                      <FaWhatsapp className="mr-2 h-4 w-4 text-[#25D366]" />
                      Enviar no WhatsApp
                    </a>
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Sua faixa</CardTitle>
                <CardDescription>
                  {ativos} {ativos === 1 ? "indicado ativo" : "indicados ativos"} de {data.total}{" "}
                  {data.total === 1 ? "indicado" : "indicados"}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-4xl font-bold tracking-tight">{data.faixaPercentual}%</p>
                <Progress value={(Math.min(ativos, 3) / 3) * 100} aria-label="Progresso até a faixa máxima" />
                <p className="text-sm text-muted-foreground">
                  {faltam > 0
                    ? `Falta${faltam > 1 ? "m" : ""} ${faltam} ${faltam === 1 ? "indicado ativo" : "indicados ativos"} para ${proximaFaixa}%.`
                    : `Você está na faixa máxima de ${PERCENTUAL_MAXIMO}%.`}
                </p>
                <ul className="grid grid-cols-3 gap-2 text-center text-xs">
                  {FAIXAS_INDICACAO.map((f) => (
                    <li
                      key={f.ativos}
                      className={`rounded-md border p-2 ${ativos >= f.ativos ? "border-primary bg-primary/10 text-foreground" : "text-muted-foreground"}`}
                    >
                      <span className="block text-base font-semibold">{f.percentual}%</span>
                      {f.ativos === 3 ? "3 ou mais" : f.ativos} {f.ativos === 1 ? "ativo" : "ativos"}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-lg">Seus indicados</CardTitle>
                <CardDescription>
                  Conta como ativo quem tem assinatura paga e em dia. Teste grátis, assinatura cancelada ou vencida não conta.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {data.indicados.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Ninguém se cadastrou pelo seu link ainda. Envie para outras lojas!
                  </p>
                ) : (
                  <ul className="divide-y rounded-md border">
                    {data.indicados.map((i) => (
                      <li key={i.ordem} className="flex items-center justify-between px-4 py-3 text-sm">
                        <span>Indicado {i.ordem}</span>
                        {i.ativo ? (
                          <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">Ativo</Badge>
                        ) : (
                          <Badge variant="secondary">Inativo</Badge>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
