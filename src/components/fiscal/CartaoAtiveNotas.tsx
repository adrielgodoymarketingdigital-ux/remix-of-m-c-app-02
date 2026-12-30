import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ReceiptText, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ROTA_ATIVACAO_FISCAL } from "@/components/fiscal/ativacao/CartaoAtivacaoFiscal";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useEmpresa } from "@/contexts/EmpresaContext";
import { useModoFiscal } from "@/hooks/useMeuPainelFiscal";
import { dataBrasiliaISO } from "@/lib/dataBrasilia";
import { mostraCartaoAtive, progressoDono } from "@/lib/fiscal/painelDono";
import { cn } from "@/lib/utils";

const CHAVE_ADIADO = "fiscal_ative_adiado_ate";
const SETE_DIAS = 7 * 24 * 60 * 60 * 1000;

function adiado(): boolean {
  try {
    return Number(localStorage.getItem(CHAVE_ADIADO)) > Date.now();
  } catch {
    return false;
  }
}

/**
 * "Ative suas notas fiscais, passo X de 6": Dashboard e Configurações, para o dono com o
 * fiscal pelo plano, na matriz, até a nota real estar ativa. `adiavel`: o X esconde por 7
 * dias neste aparelho (Dashboard); em Configurações o cartão fica.
 */
export function CartaoAtiveNotas({ adiavel = false, className }: { adiavel?: boolean; className?: string }) {
  const { t } = useTranslation("configuracoes");
  const { empresaAtiva, matrizId } = useEmpresa();
  const [fechado, setFechado] = useState(() => adiavel && adiado());
  const naMatriz = !empresaAtiva || empresaAtiva === matrizId;
  const { modo, painel } = useModoFiscal(naMatriz && !fechado);
  const progresso = painel && mostraCartaoAtive(modo, painel) ? progressoDono(painel, dataBrasiliaISO()) : null;
  if (fechado || !naMatriz || !progresso) return null;

  const fechar = () => {
    setFechado(true);
    try {
      localStorage.setItem(CHAVE_ADIADO, String(Date.now() + SETE_DIAS));
    } catch {
      // Sem armazenamento: some só até recarregar a página.
    }
  };

  return (
    <Card className={cn("relative rounded-2xl border-primary/40 bg-primary/5", className)} data-testid="cartao-ative-notas" data-chave={progresso.chave}>
      <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className={cn("flex min-w-0 items-start gap-3", adiavel && "pr-10 sm:pr-0")}>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary" aria-hidden="true">
            <ReceiptText className="h-5 w-5" />
          </span>
          <div className="min-w-0 space-y-2">
            <p className="font-semibold leading-tight">{t("fiscalSimples.ative.titulo", { atual: progresso.atual, total: progresso.total })}</p>
            <div className="flex max-w-xs gap-1.5" aria-hidden="true">
              {Array.from({ length: progresso.total }, (_, i) => (
                <span key={i} className={cn("h-1.5 flex-1 rounded-full", i < progresso.atual ? "bg-primary" : "bg-primary/20")} />
              ))}
            </div>
            <p className="text-sm text-muted-foreground">{t(`fiscalSimples.ative.passo.${progresso.chave}.descricao`)}</p>
          </div>
        </div>
        <Button asChild className={cn("h-11 w-full shrink-0 sm:w-auto", adiavel && "sm:mr-10")}>
          <Link to={ROTA_ATIVACAO_FISCAL}>
            {t(`fiscalSimples.ative.passo.${progresso.chave}.botao`)} <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
          </Link>
        </Button>
        {adiavel && (
          <button
            type="button"
            onClick={fechar}
            aria-label={t("fiscalSimples.ative.fechar")}
            title={t("fiscalSimples.ative.fechar")}
            className="absolute right-1 top-1 flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </CardContent>
    </Card>
  );
}
