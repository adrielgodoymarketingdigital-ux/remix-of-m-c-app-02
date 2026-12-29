import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { FileText, ReceiptText, ShoppingCart, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogConfiguracaoLayoutPDV } from "@/components/pdv/DialogConfiguracaoLayoutPDV";
import { DialogAoFecharVenda } from "@/components/pdv/fechamento/DialogAoFecharVenda";
import { DialogConfiguracaoLayoutVendas } from "@/components/vendas/DialogConfiguracaoLayoutVendas";
import { useEmpresa } from "@/contexts/EmpresaContext";
import { useNotaVendaDisponivel } from "@/hooks/useNotaVendaDisponivel";

/**
 * Seções da aba Vendas e PDV que abrem os MESMOS diálogos da engrenagem do PDV
 * e do menu de Vendas (que continuam funcionando lá).
 */

function Cartao({ icone: Icone, titulo, descricao, botao, onAbrir, testId }: {
  icone: LucideIcon; titulo: string; descricao: string; botao: string; onAbrir: () => void; testId: string;
}): ReactNode {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
      <div className="flex min-w-0 items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary" aria-hidden="true">
          <Icone className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h3 className="text-[15px] font-bold leading-tight">{titulo}</h3>
          <p className="mt-1 text-[13px] text-muted-foreground">{descricao}</p>
        </div>
      </div>
      <Button type="button" variant="outline" className="shrink-0" onClick={onAbrir} aria-label={`${botao}: ${titulo}`} data-testid={testId}>
        {botao}
      </Button>
    </div>
  );
}

/** Dois layouts independentes: o do recibo do PDV e o do recibo da tela Vendas. */
export function SecaoLayoutImpressao({ pdv, vendas }: { pdv: boolean; vendas: boolean }) {
  const { t } = useTranslation("configuracoes");
  const { isProprietario, empresas } = useEmpresa();
  const [aberto, setAberto] = useState<"pdv" | "vendas" | null>(null);
  const aoMudar = (qual: "pdv" | "vendas") => (abrir: boolean) => setAberto(abrir ? qual : null);

  // Os diálogos ficam montados fechados, como no PDV e em Vendas: eles leem o
  // que está salvo ao montar, e abrir antes disso mostraria o padrão.
  return (
    <>
      {pdv && (
        <>
          <Cartao icone={ShoppingCart} titulo={t("layoutImpressao.pdv")} descricao={t("layoutImpressao.pdvDescricao")}
            botao={t("layoutImpressao.abrir")} onAbrir={() => setAberto("pdv")} testId="config-layout-pdv" />
          <DialogConfiguracaoLayoutPDV open={aberto === "pdv"} onOpenChange={aoMudar("pdv")} />
        </>
      )}
      {vendas && (
        <>
          <Cartao icone={ReceiptText} titulo={t("layoutImpressao.vendas")} descricao={t("layoutImpressao.vendasDescricao")}
            botao={t("layoutImpressao.abrir")} onAbrir={() => setAberto("vendas")} testId="config-layout-vendas" />
          <DialogConfiguracaoLayoutVendas open={aberto === "vendas"} onOpenChange={aoMudar("vendas")} />
        </>
      )}
      {isProprietario && empresas.length > 0 && (
        <p className="text-xs text-muted-foreground" data-testid="config-layout-matriz">{t("layoutImpressao.soMatriz")}</p>
      )}
    </>
  );
}

export function SecaoAoFecharVenda() {
  const { t } = useTranslation("pdv");
  const { t: tc } = useTranslation("configuracoes");
  const fiscal = useNotaVendaDisponivel();
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <Cartao icone={FileText} titulo={t("aoFechar.titulo")} descricao={t("aoFechar.descricao")}
        botao={tc("layoutImpressao.abrir")} onAbrir={() => setAberto(true)} testId="config-ao-fechar" />
      {aberto && <DialogAoFecharVenda fiscal={fiscal} onFechar={() => setAberto(false)} />}
    </>
  );
}
