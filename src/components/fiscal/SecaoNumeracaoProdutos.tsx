import { useState } from "react";
import { useTranslation } from "react-i18next";
import { BadgeCheck, Hash, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useProducaoProdutos } from "@/hooks/useProducaoProdutos";
import type { ModeloNotaProdutos } from "@/lib/fiscal/notaProdutosOS";

const SO_DIGITOS = /\D/g;

function NumeracaoModelo({ modelo, serie, proximo, bloqueio, salvando, onGravar }: {
  modelo: ModeloNotaProdutos;
  /** Série já gravada (uma única vez): só mostra. */
  serie: string | null;
  proximo: number | null;
  bloqueio: string | null;
  salvando: boolean;
  onGravar: (serie: string, proximo: string) => Promise<boolean>;
}) {
  const { t } = useTranslation("configuracoes");
  const [novaSerie, setNovaSerie] = useState("");
  const [numero, setNumero] = useState("");
  const [conferi, setConferi] = useState(false);
  const nome = modelo === "nfe" ? "NF-e" : "NFC-e";
  const valido = Number(novaSerie) >= 1 && Number(numero) >= 1 && conferi && !bloqueio;
  const travado = salvando || !!bloqueio;

  return (
    <div className="space-y-3 rounded-lg border p-3" data-testid={`numeracao-${modelo}`} data-gravada={serie !== null}>
      <p className="text-sm font-semibold">{nome}</p>
      {serie !== null
        ? (
          <p className="flex items-start gap-1.5 text-sm" data-testid={`numeracao-${modelo}-gravada`}>
            <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-green-600" aria-hidden="true" />
            <span>{t("nfse.produtosProducao.gravada", { serie, numero: proximo ?? "" })}</span>
          </p>
        )
        : (
          <>
            {bloqueio && <p className="text-sm text-muted-foreground">{bloqueio}</p>}
            <div className="grid gap-3 sm:grid-cols-[120px_minmax(0,1fr)]">
              <div className="space-y-1.5">
                <Label htmlFor={`numeracao-serie-${modelo}`}>{t("nfse.produtosProducao.serie")}</Label>
                <Input id={`numeracao-serie-${modelo}`} inputMode="numeric" maxLength={3} autoComplete="off" value={novaSerie} disabled={travado}
                  onChange={(e) => { setNovaSerie(e.target.value.replace(SO_DIGITOS, "")); setConferi(false); }} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`numeracao-proximo-${modelo}`}>{t("nfse.produtosProducao.proximo")}</Label>
                <Input id={`numeracao-proximo-${modelo}`} inputMode="numeric" maxLength={9} autoComplete="off" value={numero} disabled={travado}
                  onChange={(e) => { setNumero(e.target.value.replace(SO_DIGITOS, "")); setConferi(false); }} />
              </div>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <Checkbox checked={conferi} disabled={travado} onCheckedChange={(v) => setConferi(v === true)} data-testid={`numeracao-${modelo}-conferi`} />
              <span>{t("nfse.produtosProducao.conferi")}</span>
            </label>
            <div className="flex justify-end">
              <Button type="button" className="h-auto min-h-10 whitespace-normal" disabled={!valido || salvando} data-testid={`numeracao-${modelo}-gravar`}
                onClick={() => void onGravar(novaSerie, numero).then((ok) => !ok && setConferi(false))}>
                {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {salvando ? t("nfse.produtosProducao.gravando") : t("nfse.produtosProducao.gravar", { modelo: nome })}
              </Button>
            </div>
          </>
        )}
    </div>
  );
}

/**
 * Série e próximo número da NFC-e e da NF-e em PRODUÇÃO (Fiscal 8). Gravados no emissor
 * uma única vez; depois ele controla o número. Só aparece com a loja em produção e a
 * nota de produtos em produção liberada (o servidor confere tudo de novo).
 */
export function SecaoNumeracaoProdutos({ habilitado }: { habilitado: boolean }) {
  const { t } = useTranslation("configuracoes");
  const { dados, liberada, gravarNumeracao } = useProducaoProdutos(habilitado);
  if (!liberada || !dados) return null;

  const gravar = (modelo: ModeloNotaProdutos) => async (serie: string, proximo: string) => {
    try {
      await gravarNumeracao.mutateAsync({ modelo, serie, proximo });
      toast.success(t("nfse.produtosProducao.sucesso"));
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("nfse.produtosProducao.erro"));
      return false;
    }
  };
  const salvando = (modelo: ModeloNotaProdutos) => gravarNumeracao.isPending && gravarNumeracao.variables?.modelo === modelo;

  return (
    <Card className="rounded-2xl" data-testid="secao-numeracao-produtos">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Hash className="h-5 w-5 shrink-0" aria-hidden="true" /> {t("nfse.produtosProducao.titulo")}
        </CardTitle>
        <CardDescription>{t("nfse.produtosProducao.descricao")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <NumeracaoModelo modelo="nfce" serie={dados.nfce_serie} proximo={dados.nfce_proximo} salvando={salvando("nfce")} onGravar={gravar("nfce")}
          bloqueio={dados.csc_salvo ? null : t("nfse.produtosProducao.cscAntes")} />
        <NumeracaoModelo modelo="nfe" serie={dados.nfe_serie} proximo={dados.nfe_proximo} salvando={salvando("nfe")} onGravar={gravar("nfe")} bloqueio={null} />
      </CardContent>
    </Card>
  );
}
