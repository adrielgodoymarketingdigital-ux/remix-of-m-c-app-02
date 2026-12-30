import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import { AbaEntrada } from "@/components/notas-fiscais/AbaEntrada";
import { AbaSaida } from "@/components/notas-fiscais/AbaSaida";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FormatoMoedaProvider } from "@/components/ui/valor-monetario";
import { useFiscalVisivelStatus } from "@/hooks/useFiscalVisivel";
import { useFormatadores } from "@/hooks/useFormatadores";
import { useImportacaoXmlCompraVisivelStatus } from "@/hooks/useImportacaoXmlCompraVisivel";
import { useSelecaoNotas } from "@/hooks/useSelecaoNotas";
import { abaNotasDaUrl, abasNotasVisiveis, type AbaNotas } from "@/lib/fiscal/listaNotas";

/**
 * /notas-fiscais?aba=saida|entrada: notas que a loja emitiu e notas de compra importadas.
 * Quem abre a tela é decidido antes, na rota (RotaNotasFiscais → useNotasFiscaisVisivel). Aqui, só
 * as abas: Saída segue useFiscalVisivel; Entrada, useImportacaoXmlCompraVisivel. Quem não vê
 * nenhuma vai para o Dashboard, como nas outras rotas fiscais. ?importar=1 abre a importação.
 */
export default function NotasFiscais() {
  const { t } = useTranslation("configuracoes", { keyPrefix: "notasFiscais" });
  const { search, state } = useLocation();
  const navigate = useNavigate();
  const fmt = useFormatadores();
  const fiscal = useFiscalVisivelStatus();
  const xml = useImportacaoXmlCompraVisivelStatus();
  const selecoes = useSelecaoNotas();

  if (fiscal.carregando || xml.carregando) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }
  const params = new URLSearchParams(search);
  const abas = abasNotasVisiveis({ saida: fiscal.visivel, entrada: xml.visivel });
  const aba = abaNotasDaUrl(params.get("aba"), abas);
  if (!aba) return <Navigate to="/dashboard" replace />;

  /** Os outros parâmetros (ex.: ?lang=es) ficam. */
  const ir = (novaAba: AbaNotas, importar: boolean, replace: boolean) => {
    const novos = new URLSearchParams(search);
    novos.set("aba", novaAba);
    if (importar) novos.set("importar", "1");
    else novos.delete("importar");
    navigate({ search: `?${novos}` }, { replace, state });
  };

  return (
    <AppLayout>
      <FormatoMoedaProvider value={fmt.moeda}>
        <main className="flex-1 min-w-0 overflow-auto p-4 sm:p-6">
          <div className="mx-auto max-w-7xl space-y-5 lg:pt-6">
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight sm:text-[28px]">{t("titulo")}</h1>
              <p className="mt-1 text-sm text-muted-foreground">{t("subtitulo")}</p>
            </div>
            {/* replace: trocar de aba não cria passos no "voltar", como em Configurações. */}
            <Tabs value={aba} onValueChange={(v) => ir(v as AbaNotas, false, true)}>
              <TabsList className="h-auto w-full sm:w-auto">
                {abas.map((a) => (
                  <TabsTrigger key={a} value={a} className="h-10 flex-1 px-6 sm:flex-none" data-testid={`aba-${a}`}>{t(`abas.${a}`)}</TabsTrigger>
                ))}
              </TabsList>
              <TabsContent value={aba} className="mt-4">
                {aba === "saida"
                  ? <AbaSaida {...selecoes.saida} />
                  : <AbaEntrada {...selecoes.entrada} importando={params.get("importar") === "1"} onImportando={(v) => ir("entrada", v, !v)} />}
              </TabsContent>
            </Tabs>
          </div>
        </main>
      </FormatoMoedaProvider>
    </AppLayout>
  );
}
