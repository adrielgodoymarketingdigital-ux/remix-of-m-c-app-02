import { CheckCircle2, Info, Loader2, MapPin, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useCidadeAtendida } from "@/hooks/useCidadeAtendida";
import { apresentacaoCidade, podeVerificarCidade } from "@/lib/fiscal/cidadeAtendida";
import { cn } from "@/lib/utils";

interface Props {
  /** Código IBGE JÁ SALVO na configuração fiscal. */
  codigoIbge: string | null | undefined;
  /** Regime JÁ SALVO (só Simples Nacional/MEI vão para a função). */
  regime: string | null | undefined;
  habilitado: boolean;
}

/**
 * Aviso "Sua cidade é atendida?" da tela Fiscal. Só informa: não bloqueia
 * conexão, certificado nem emissão. Sem código IBGE válido salvo, não aparece.
 */
export function AvisoCidadeAtendida({ codigoIbge, regime, habilitado }: Props) {
  const { t } = useTranslation("configuracoes");
  const consulta = useCidadeAtendida(codigoIbge, regime, habilitado);
  if (!habilitado || !podeVerificarCidade(codigoIbge)) return null;

  // Primeira busca (sem resultado ainda). Ao tentar de novo, só o botão gira.
  if (consulta.isPending) {
    return (
      <div className="flex items-center gap-2 rounded-xl border p-3 text-sm text-muted-foreground" data-testid="aviso-cidade" data-status="verificando">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> {t("cidadeAtendida.verificando")}
      </div>
    );
  }

  const r = consulta.isError ? null : consulta.data ?? null;
  const a = apresentacaoCidade(r);
  const Icone = a.tom === "verde" ? CheckCircle2 : a.tom === "ambar" ? MapPin : Info;
  const lugar = [r?.municipio?.nome, r?.municipio?.uf].filter(Boolean).join(" / ");

  return (
    <div role="status" className={cn("flex items-start gap-3 rounded-xl border p-3", a.classes)} data-testid="aviso-cidade" data-status={r?.status ?? "indisponivel"}>
      <Icone className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-sm font-semibold">
          {t(`cidadeAtendida.${a.titulo}`)}
          {lugar && <span className="font-normal opacity-80"> · {lugar}</span>}
        </p>
        <p className="text-sm opacity-90">{t(`cidadeAtendida.${a.descricao}`)}</p>
      </div>
      {a.tentarDeNovo && (
        <Button type="button" variant="outline" size="sm" className="shrink-0" disabled={consulta.isFetching} onClick={() => void consulta.refetch()}>
          {consulta.isFetching ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
          {t("cidadeAtendida.tentarDeNovo")}
        </Button>
      )}
    </div>
  );
}
