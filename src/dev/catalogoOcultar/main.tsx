/**
 * Página de teste de "ocultar itens do Catálogo de Dispositivos" — SÓ
 * desenvolvimento (dev/catalogo-dispositivos-ocultar.html, fora do build).
 * Componentes REAIS; o Supabase é simulado pelo Playwright
 * (scripts/testes-catalogo-ocultar/tela.playwright.mjs). Dados 100% fictícios.
 *   ?cena=dialogo       → DialogConfiguracaoCatalogoDispositivos (&aba=marcas|modelos|cores)
 *   ?cena=os            → etapa Dispositivo do assistente de OS (nova; &editar=1 = OS com valores)
 *   ?cena=adicional     → EditorDispositivoAdicional (aparelho 2)
 *   ?cena=simplificada  → DialogOrdemServicoSimplificada
 *   &tema=escuro  &idioma=es
 */
import "@/index.css";
import { aplicarIdioma } from "@/lib/i18n/instancia";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { EmpresaProvider } from "@/contexts/EmpresaContext";
import { OSStatusConfigProvider } from "@/contexts/OSStatusConfigContext";
import { Toaster as ToasterSonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { DialogConfiguracaoCatalogoDispositivos } from "@/components/ordens/DialogConfiguracaoCatalogoDispositivos";
import { EtapaDispositivo } from "@/components/ordens/ordem-servico-wizard/EtapaDispositivo";
import { EditorDispositivoAdicional } from "@/components/ordens/ordem-servico-wizard/EditorDispositivoAdicional";
import { DialogOrdemServicoSimplificada } from "@/components/ordens/DialogOrdemServicoSimplificada";
import { novoDispositivoAdicionalForm, type DispositivoAdicionalForm } from "@/lib/ordemServico/gravacaoDispositivosAdicionaisOS";
import type { FormData } from "@/components/ordens/ordem-servico-wizard/tipos";

const params = new URLSearchParams(location.search);
const cena = params.get("cena") ?? "dialogo";
if (params.get("tema") === "escuro") document.documentElement.classList.add("dark");
if (params.get("idioma") === "es") void aplicarIdioma("es");

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });

const editar = params.get("editar") === "1";
const FORM_INICIAL = {
  dispositivoTipo: editar ? "Celular" : "",
  dispositivoMarca: editar ? "Apple" : "",
  dispositivoModelo: editar ? "iPhone 13" : "",
  dispositivoCor: editar ? "Azul" : "",
  dispositivoNumeroSerie: "",
  dispositivoIMEI: "",
  dispositivoSistema: "",
  dispositivoFabricante: "",
  dispositivoSubtipo: "",
  fotosDispositivo: [],
  senhaDesbloqueio: null,
  checklist: { entrada: {}, saida: {} },
  avarias: [],
} as unknown as FormData;

function CenaOS() {
  const [formData, setFormData] = useState<FormData>(FORM_INICIAL);
  return (
    <div className="mx-auto max-w-3xl p-4">
      <EtapaDispositivo formData={formData} setFormData={setFormData} campoComErro={null} />
      <pre className="mt-6 rounded bg-muted p-2 text-xs" data-valores>
        {JSON.stringify({ tipo: formData.dispositivoTipo, marca: formData.dispositivoMarca, modelo: formData.dispositivoModelo, cor: formData.dispositivoCor })}
      </pre>
    </div>
  );
}

function CenaAdicional() {
  const base = novoDispositivoAdicionalForm("ap-2");
  const [aparelho, setAparelho] = useState<DispositivoAdicionalForm | null>(
    editar ? { ...base, dispositivo_tipo: "Celular", dispositivo_marca: "Apple", dispositivo_modelo: "iPhone 13", dispositivo_cor: "Azul" } : base,
  );
  return <EditorDispositivoAdicional aparelho={aparelho} titulo="Dispositivo 2" onSalvar={() => setAparelho(null)} onCancelar={() => setAparelho(null)} />;
}

function Pagina() {
  const [aberto, setAberto] = useState(true);
  return (
    <div className="min-h-screen bg-background text-foreground">
      {cena === "os" ? (
        <CenaOS />
      ) : cena === "adicional" ? (
        <CenaAdicional />
      ) : cena === "simplificada" ? (
        <DialogOrdemServicoSimplificada open={aberto} onOpenChange={setAberto} onSuccess={() => undefined} />
      ) : (
        <DialogConfiguracaoCatalogoDispositivos open={aberto} onOpenChange={setAberto} />
      )}
    </div>
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <MemoryRouter initialEntries={["/os"]}>
          <EmpresaProvider>
            <OSStatusConfigProvider>
              <Pagina />
              <Toaster />
              <ToasterSonner />
            </OSStatusConfigProvider>
          </EmpresaProvider>
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
);
