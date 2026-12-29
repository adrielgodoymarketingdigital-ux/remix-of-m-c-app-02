import { Link, Navigate } from "react-router-dom";
import { ChevronRight, Loader2, ShieldAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AppLayout } from "@/components/layout/AppLayout";
import { AssistenteAtivacao } from "@/components/fiscal/ativacao/AssistenteAtivacao";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useFiscalVisivelStatus } from "@/hooks/useFiscalVisivel";
import { useIdentidade } from "@/hooks/useResolvedUserId";

/**
 * /configuracoes/fiscal/ativacao: assistente de ativação (Parte D, D5). Mesma
 * regra da tela Fiscal (useFiscalVisivel): quem não vê o fiscal vai para o
 * Dashboard e nada do assistente é montado. Filial só vê o aviso.
 * `embutido`: dentro da aba Fiscal de Configurações, sem a moldura da página.
 */
export default function AtivacaoFiscal({ embutido = false }: { embutido?: boolean } = {}) {
  const { t } = useTranslation("configuracoes");
  const { visivel, carregando } = useFiscalVisivelStatus();
  const { isFilial, carregando: carregandoIdentidade } = useIdentidade();

  if (!carregando && !visivel) return <Navigate to="/dashboard" replace />;
  if (carregando || carregandoIdentidade) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  const conteudo = isFilial ? (
    <Alert variant="destructive" data-testid="ativacao-filial">
      <ShieldAlert className="h-4 w-4" />
      <AlertTitle>{t("ativacaoFiscal.filialTitulo")}</AlertTitle>
      <AlertDescription>{t("ativacaoFiscal.filialDescricao")}</AlertDescription>
    </Alert>
  ) : (
    <AssistenteAtivacao />
  );
  if (embutido) return <div className="max-w-xl space-y-5">{conteudo}</div>;

  return (
    <AppLayout>
      <main className="flex-1 p-4 sm:p-6 overflow-auto">
        <div className="mx-auto max-w-xl space-y-5">
          <div className="lg:pt-6">
            <nav className="flex items-center gap-1 text-sm text-muted-foreground">
              <Link to="/configuracoes/fiscal" className="hover:text-foreground">Fiscal</Link>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
              <span className="text-foreground">{t("ativacaoFiscal.titulo")}</span>
            </nav>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-[28px]">{t("ativacaoFiscal.titulo")}</h1>
          </div>
          {conteudo}
        </div>
      </main>
    </AppLayout>
  );
}
