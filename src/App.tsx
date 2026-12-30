import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { BrowserRouter, Routes, Route, useLocation } from "react-router-dom";
import { GuardaUtmify } from "@/components/GuardaUtmify";
import { VincularIndicacaoPendente } from "@/components/indicacao/VincularIndicacaoPendente";
import { useSessionRestore } from "@/hooks/useSessionRestore";
import { liberarPushPendente } from "@/hooks/useNotificacoes";
import { useThemeColorSync } from "@/hooks/useThemeColorSync";
import { ThemeProvider } from "next-themes";
import { lazy, Suspense, useEffect } from "react";
import { initPixel } from "@/lib/pixel";
import { trackPageView } from "@/lib/tracking";
const importarLanding = () => import("./pages/Landing");
const importarLandingLP1 = () => import("./pages/LandingLP1");
const importarLandingLP2 = () => import("./pages/LandingLP2");
const importarLandingES = () => import("./pages/LandingES");
const Landing = lazy(importarLanding);
const Auth = lazy(() => import("./pages/Auth"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
import { TrialEndWarning } from "./components/trial/TrialEndWarning";
import { ComVerificacaoPlano } from "./components/auth/ComVerificacaoPlano";
import { PlanoSoDoDono } from "./components/auth/PlanoSoDoDono";
import { ComVerificacaoFuncionario } from "./components/auth/ComVerificacaoFuncionario";
import { ProtectedAppRoute } from "./components/auth/ProtectedAppRoute";
import { RedirecionarRotaAntiga } from "@/components/configuracoes/RedirecionarRotaAntiga";
import { RotaNotasFiscais } from "@/components/notas-fiscais/RotaNotasFiscais";
import { InstallPrompt } from "./components/pwa/InstallPrompt";
import { PWAUpdateBanner } from "./components/pwa/PWAUpdateBanner";
import AuthCallback from "@/components/AuthCallback";
import { EmpresaProvider } from "@/contexts/EmpresaContext";
import { OSStatusConfigProvider } from "@/contexts/OSStatusConfigContext";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { aplicarIdioma } from "@/lib/i18n/instancia";
import { IDIOMA_PADRAO } from "@/lib/i18n/idiomas";

// Lazy-loaded pages — split into per-route bundles so o app inicial fica leve no mobile
const LandingLP1 = lazy(importarLandingLP1);
const LandingLP2 = lazy(importarLandingLP2);
const LandingES = lazy(importarLandingES);
const Funcionalidades = lazy(() => import("./pages/Funcionalidades"));
const Termos = lazy(() => import("./pages/Termos"));
const Privacidade = lazy(() => import("./pages/Privacidade"));
const VideoBoasVindas = lazy(() => import("./pages/VideoBoasVindas"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const Obrigado = lazy(() => import("./pages/Obrigado"));
const PDV = lazy(() => import("./pages/PDV"));
const OrdemServico = lazy(() => import("./pages/OrdemServico"));
const Produtos = lazy(() => import("./pages/Produtos"));
const Servicos = lazy(() => import("./pages/Servicos"));
const Dispositivos = lazy(() => import("./pages/Dispositivos"));
const CatalogoDispositivos = lazy(() => import("./pages/CatalogoDispositivos"));
const CatalogoPublico = lazy(() => import("./pages/CatalogoPublico"));
const LandingPagePublica = lazy(() => import("./pages/LandingPagePublica"));
const OrigemDispositivos = lazy(() => import("./pages/OrigemDispositivos"));
const Fornecedores = lazy(() => import("./pages/Fornecedores"));
const Contas = lazy(() => import("./pages/Contas"));
const Clientes = lazy(() => import("./pages/Clientes"));
const Plano = lazy(() => import("./pages/Plano"));
const Financeiro = lazy(() => import("./pages/Financeiro"));
const Extrato = lazy(() => import("./pages/Extrato"));
const Relatorios = lazy(() => import("./pages/Relatorios"));
const RelatorioDoDia = lazy(() => import("./pages/RelatorioDoDia"));
const Vendas = lazy(() => import("./pages/Vendas"));
const Configuracoes = lazy(() => import("./pages/Configuracoes"));
const NotasFiscais = lazy(() => import("./pages/NotasFiscais"));
const Suporte = lazy(() => import("./pages/Suporte"));
const Ajuda = lazy(() => import("./pages/Ajuda"));
const AjudaDetalhe = lazy(() => import("./pages/AjudaDetalhe"));
const AdminUsuarios = lazy(() => import("./pages/AdminUsuarios"));
const AdminNotificacoes = lazy(() => import("./pages/AdminNotificacoes"));
const AdminAvisos = lazy(() => import("./pages/AdminAvisos"));
const AdminFeedbacks = lazy(() => import("./pages/AdminFeedbacks"));
const AdminChatSuporte = lazy(() => import("./pages/AdminChatSuporte"));
const AdminOnboarding = lazy(() => import("./pages/AdminOnboarding"));
const AdminPushNotifications = lazy(() => import("./pages/AdminPushNotifications"));
const AdminNovidades = lazy(() => import("./pages/AdminNovidades"));
const AdminFinanceiro = lazy(() => import("./pages/AdminFinanceiro"));
const AdminCupons = lazy(() => import("./pages/AdminCupons"));
const AdminAlteracoesCorrecoes = lazy(() => import("./pages/AdminAlteracoesCorrecoes"));
const AdminCompatibilidadePelicula = lazy(() => import("./pages/AdminCompatibilidadePelicula"));
const AdminFiscalLiberacao = lazy(() => import("./pages/AdminFiscalLiberacao"));
const AdminMarketing = lazy(() => import("./pages/AdminMarketing"));
const CompatibilidadePelicula = lazy(() => import("./pages/CompatibilidadePelicula"));
const CompletarCadastro = lazy(() => import("./pages/CompletarCadastro"));
const CadastroPlano = lazy(() => import("./pages/CadastroPlano"));
const Novidades = lazy(() => import("./pages/Novidades"));
const OnboardingObrigatorio = lazy(() => import("./pages/OnboardingObrigatorio"));
const InstalarApp = lazy(() => import("./pages/InstalarApp"));
const Tutoriais = lazy(() => import("./pages/Tutoriais"));
const Equipe = lazy(() => import("./pages/Equipe"));
// Marketing da loja (/marketing). O de admin é /admin/marketing (AdminMarketing).
const Marketing = lazy(() => import("./pages/Marketing"));
// Programa de indicação (só dono; fase 1 sem desconto).
const IndiqueGanhe = lazy(() => import("./pages/IndiqueGanhe"));
const Orcamentos = lazy(() => import("./pages/Orcamentos"));
const Fidelidade = lazy(() => import("./pages/Fidelidade"));
const MultiEmpresas = lazy(() => import("./pages/MultiEmpresas"));
const Precificador = lazy(() => import("./pages/Precificador"));
const Pedidos = lazy(() => import("./pages/Pedidos"));
const NotFound = lazy(() => import("./pages/NotFound"));
const AcompanharOS = lazy(() => import("./pages/AcompanharOS"));
const AcompanharCliente = lazy(() => import("./pages/AcompanharCliente"));
const BaixarApp = lazy(() => import("./pages/BaixarApp"));
const TeamOnboarding = lazy(() => import("./pages/TeamOnboarding"));
const RenovacaoAssinatura = lazy(() => import("./pages/RenovacaoAssinatura"));
const RemessasCorporativas = lazy(() => import("@/pages/RemessasCorporativas"));
const RemessaDetalhe = lazy(() => import("@/pages/RemessaDetalhe"));
const EntradaCorporativa = lazy(() => import("@/pages/EntradaCorporativa"));

const RouteFallback = () => (
  <div className="min-h-screen bg-background flex items-center justify-center">
    <div className="w-10 h-10 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
  </div>
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,  // 5 min — dados frescos, sem re-fetch ao navegar
      gcTime: 1000 * 60 * 30,    // 30 min — cache em memória para retorno rápido na PWA
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,  // PWA pode reconectar frequentemente — evitar re-fetch automático
      retry: 1,
    },
  },
});

// Troca de usuário na mesma aba (Sair → entrar/cadastrar outra conta, sem
// recarregar): limpa o cache, senão hooks com chave sem user_id seguem usando
// o usuário anterior — ex.: o card "Primeiros passos" gravava com o id antigo,
// a RLS recusava e o card não respondia. SIGNED_IN ao focar a aba é o mesmo
// usuário, então não limpa. O idioma volta ao pt-BR até o AppLayout aplicar o
// da nova conta (já em pt-BR, não faz nada).
let usuarioDoCache: string | null | undefined;
supabase.auth.onAuthStateChange((_event, session) => {
  const id = session?.user?.id ?? null;
  if (usuarioDoCache !== undefined && id !== usuarioDoCache) {
    queryClient.clear();
    void aplicarIdioma(IDIOMA_PADRAO);
  }
  usuarioDoCache = id;
});

// Rotas que não precisam aguardar restauração de sessão
const PUBLIC_ROUTES_NO_WAIT = [
  "/team-onboarding",
  "/instalar-app",
  "/video-boas-vindas",
  "/onboarding-inicial",
  "/auth",
  "/reset-password",
  "/obrigado",
  "/completar-cadastro",
  "/cadastro-plano",
  "/es",
  "/funcionalidades",
  "/termos",
  "/privacidade",
];

// Landings do funil (anúncios). O pedaço da página aberta já começa a baixar
// aqui, junto com o pacote principal, em vez de esperar o React montar.
const LANDINGS: Record<string, () => Promise<unknown>> = {
  "/": importarLanding,
  "/lp1": importarLandingLP1,
  "/lp2": importarLandingLP2,
  "/es": importarLandingES,
};
const normalizarCaminho = (caminho: string) => (caminho.length > 1 ? caminho.replace(/\/+$/, "") : caminho);
LANDINGS[normalizarCaminho(window.location.pathname)]?.();

// Visitante sem sessão guardada não tem o que restaurar: nas landings ele não
// espera o useSessionRestore ("Carregando..."). Com sessão guardada a espera
// continua igual a antes.
const temSessaoGuardada = (() => {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const chave = localStorage.key(i);
      if (chave?.startsWith("sb-") && chave.endsWith("-auth-token")) return true;
    }
    return false;
  } catch {
    return false;
  }
})();

function AppRoutes() {
  const { isRestoring } = useSessionRestore();
  const location = useLocation();
  useThemeColorSync();

  useEffect(() => {
    initPixel()
  }, [])

  useEffect(() => {
    trackPageView(window.location.href)
  }, [location.pathname])

  // Push (OneSignal) do usuário logado: se a sessão foi restaurada numa landing,
  // a identificação fica pendente até ele navegar para fora dela.
  useEffect(() => {
    liberarPushPendente(location.pathname);
  }, [location.pathname]);

  const skipWait =
    PUBLIC_ROUTES_NO_WAIT.some(r => location.pathname.startsWith(r)) ||
    (!temSessaoGuardada && normalizarCaminho(location.pathname) in LANDINGS);

  if (isRestoring && !skipWait) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
          <p className="text-muted-foreground text-sm">Carregando...</p>
        </div>
      </div>
    );
  }

  return (
    <>
      <InstallPrompt />
      <PWAUpdateBanner />
      <TrialEndWarning />
      <Suspense fallback={<RouteFallback />}>
      <Routes>
          {/* Rotas públicas */}
          <Route path="/" element={<Landing />} />
          <Route path="/funcionalidades" element={<Funcionalidades />} />
          <Route path="/termos" element={<Termos />} />
          <Route path="/privacidade" element={<Privacidade />} />
          <Route path="/lp1" element={<LandingLP1 />} />
          <Route path="/lp2" element={<LandingLP2 />} />
          <Route path="/es" element={<LandingES />} />
          <Route path="/auth/callback" element={<AuthCallback />} />
      <Route path="/auth" element={<Auth />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/obrigado" element={<Obrigado />} />
          <Route path="/completar-cadastro" element={<CompletarCadastro />} />
          <Route path="/cadastro-plano" element={<CadastroPlano />} />
          <Route path="/instalar-app" element={<InstalarApp />} />
          <Route path="/video-boas-vindas" element={<VideoBoasVindas />} />
          <Route path="/onboarding-inicial" element={<OnboardingObrigatorio />} />
          <Route path="/team-onboarding" element={<TeamOnboarding />} />
          <Route path="/renovar" element={<RenovacaoAssinatura />} />
          {/* Rotas legadas - redirecionar para auth */}
          <Route path="/cadastro-trial" element={<Auth />} />
          <Route path="/ativar-trial" element={<Auth />} />
          <Route path="/c/:slug" element={<CatalogoPublico />} />
          <Route path="/lp/:slug" element={<LandingPagePublica />} />
          <Route path="/acompanhar/:token" element={<AcompanharOS />} />
          <Route path="/acompanhar-cliente/:token" element={<AcompanharCliente />} />
          <Route path="/entrada/:itemId" element={<EntradaCorporativa />} />

          {/* Rotas protegidas - exigem autenticação + onboarding + trial/assinatura + permissão funcionário */}
          <Route path="/dashboard" element={
            <ProtectedAppRoute>
              <Dashboard />
            </ProtectedAppRoute>
          } />
          <Route path="/novidades" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="novidades">
                <Novidades />
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          <Route path="/pdv" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="pdv">
                <ComVerificacaoPlano modulo="pdv">
                  <PDV />
                </ComVerificacaoPlano>
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          <Route path="/os" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="ordem_servico">
                <ComVerificacaoPlano modulo="ordem_servico">
                  <OrdemServico />
                </ComVerificacaoPlano>
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          <Route path="/produtos" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="produtos_pecas">
                <ComVerificacaoPlano modulo="produtos_pecas">
                  <Produtos />
                </ComVerificacaoPlano>
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          <Route path="/servicos" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="servicos">
                <ComVerificacaoPlano modulo="servicos">
                  <Servicos />
                </ComVerificacaoPlano>
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          <Route path="/dispositivos" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="dispositivos">
                <ComVerificacaoPlano modulo="dispositivos">
                  <Dispositivos />
                </ComVerificacaoPlano>
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          <Route path="/catalogo" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="catalogo">
                <ComVerificacaoPlano modulo="dispositivos">
                  <CatalogoDispositivos />
                </ComVerificacaoPlano>
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          <Route path="/origem-dispositivos" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="origem_dispositivos">
                <ComVerificacaoPlano modulo="dispositivos">
                  <OrigemDispositivos />
                </ComVerificacaoPlano>
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          <Route path="/fornecedores" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="fornecedores">
                <ComVerificacaoPlano modulo="fornecedores">
                  <Fornecedores />
                </ComVerificacaoPlano>
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          <Route path="/contas" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="contas">
                <ComVerificacaoPlano modulo="contas">
                  <Contas />
                </ComVerificacaoPlano>
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          <Route path="/clientes" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="clientes">
                <ComVerificacaoPlano modulo="clientes">
                  <Clientes />
                </ComVerificacaoPlano>
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          <Route path="/fidelidade" element={
            <ProtectedAppRoute>
              <Fidelidade />
            </ProtectedAppRoute>
          } />
          <Route path="/multi-empresas" element={
            <ProtectedAppRoute>
              <MultiEmpresas />
            </ProtectedAppRoute>
          } />
          <Route path="/plano" element={
            <ProtectedAppRoute>
              <Plano />
            </ProtectedAppRoute>
          } />
          <Route path="/indique-e-ganhe" element={
            <ProtectedAppRoute>
              <IndiqueGanhe />
            </ProtectedAppRoute>
          } />
          <Route path="/remessas" element={
            <ProtectedAppRoute>
              <RemessasCorporativas />
            </ProtectedAppRoute>
          } />
          <Route path="/remessas/:id" element={
            <ProtectedAppRoute>
              <RemessaDetalhe />
            </ProtectedAppRoute>
          } />
          <Route path="/vendas" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="vendas">
                <ComVerificacaoPlano modulo="vendas">
                  <Vendas />
                </ComVerificacaoPlano>
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          <Route path="/relatorios" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="relatorios">
                <ComVerificacaoPlano modulo="vendas">
                  <Relatorios />
                </ComVerificacaoPlano>
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          {/* Funcionário: só a permissão própria (não depende de "relatorios"). */}
          <Route path="/relatorio-do-dia" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="relatorio_do_dia">
                <PlanoSoDoDono modulo="vendas">
                  <RelatorioDoDia />
                </PlanoSoDoDono>
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          <Route path="/financeiro" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="financeiro">
                <ComVerificacaoPlano modulo="financeiro">
                  <Financeiro />
                </ComVerificacaoPlano>
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          <Route path="/extrato" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="financeiro">
                <ComVerificacaoPlano modulo="financeiro">
                  <Extrato />
                </ComVerificacaoPlano>
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          <Route path="/configuracoes" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="configuracoes">
                <ComVerificacaoPlano modulo="configuracoes">
                  <Configuracoes />
                </ComVerificacaoPlano>
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          {/* Só quem passa em useNotasFiscaisVisivel (hoje, admin do MecApp) + as mesmas travas de Configurações */}
          <Route path="/notas-fiscais" element={
            <ProtectedAppRoute>
              <RotaNotasFiscais>
                <ComVerificacaoFuncionario modulo="configuracoes">
                  <ComVerificacaoPlano modulo="configuracoes">
                    <NotasFiscais />
                  </ComVerificacaoPlano>
                </ComVerificacaoFuncionario>
              </RotaNotasFiscais>
            </ProtectedAppRoute>
          } />
          {/* Rotas do Fiscal de antes das abas de Configurações: só redirecionam */}
          <Route path="/configuracoes/fiscal" element={
            <ProtectedAppRoute>
              <RedirecionarRotaAntiga rota="/configuracoes/fiscal" />
            </ProtectedAppRoute>
          } />
          <Route path="/configuracoes/fiscal/ativacao" element={
            <ProtectedAppRoute>
              <RedirecionarRotaAntiga rota="/configuracoes/fiscal/ativacao" />
            </ProtectedAppRoute>
          } />
          <Route path="/configuracoes/fiscal/xml-compra" element={
            <ProtectedAppRoute>
              <RedirecionarRotaAntiga rota="/configuracoes/fiscal/xml-compra" />
            </ProtectedAppRoute>
          } />
          <Route path="/orcamentos" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="orcamentos">
                <ComVerificacaoPlano modulo="orcamentos">
                  <Orcamentos />
                </ComVerificacaoPlano>
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          <Route path="/pedidos" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="pedidos">
                <ComVerificacaoPlano modulo="pedidos">
                  <Pedidos />
                </ComVerificacaoPlano>
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          <Route path="/suporte" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="suporte">
                <Suporte />
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          <Route path="/ajuda" element={
            <ProtectedAppRoute>
              <Ajuda />
            </ProtectedAppRoute>
          } />
          <Route path="/ajuda/:slug" element={
            <ProtectedAppRoute>
              <AjudaDetalhe />
            </ProtectedAppRoute>
          } />
          <Route path="/equipe" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="equipe">
                <Equipe />
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          <Route path="/marketing" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="marketing">
                <ComVerificacaoPlano modulo="marketing">
                  <Marketing />
                </ComVerificacaoPlano>
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          <Route path="/tutoriais" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="tutoriais">
                <Tutoriais />
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />
          <Route path="/baixar-app" element={
            <ProtectedAppRoute>
              <BaixarApp />
            </ProtectedAppRoute>
          } />
          <Route path="/precificador" element={
            <ProtectedAppRoute>
              <ComVerificacaoFuncionario modulo="precificador">
                <ComVerificacaoPlano modulo="precificador">
                  <Precificador />
                </ComVerificacaoPlano>
              </ComVerificacaoFuncionario>
            </ProtectedAppRoute>
          } />

          {/* Rotas admin - também protegidas */}
          <Route path="/admin/financeiro" element={
            <ProtectedAppRoute>
              <AdminFinanceiro />
            </ProtectedAppRoute>
          } />
          <Route path="/admin/usuarios" element={
            <ProtectedAppRoute>
              <AdminUsuarios />
            </ProtectedAppRoute>
          } />
          <Route path="/admin/notificacoes" element={
            <ProtectedAppRoute>
              <AdminNotificacoes />
            </ProtectedAppRoute>
          } />
          <Route path="/admin/avisos" element={
            <ProtectedAppRoute>
              <AdminAvisos />
            </ProtectedAppRoute>
          } />
          <Route path="/admin/feedbacks" element={
            <ProtectedAppRoute>
              <AdminFeedbacks />
            </ProtectedAppRoute>
          } />
          <Route path="/admin/chat" element={
            <ProtectedAppRoute>
              <AdminChatSuporte />
            </ProtectedAppRoute>
          } />
          <Route path="/admin/onboarding" element={
            <ProtectedAppRoute>
              <AdminOnboarding />
            </ProtectedAppRoute>
          } />
          <Route path="/admin/push" element={
            <ProtectedAppRoute>
              <AdminPushNotifications />
            </ProtectedAppRoute>
          } />
          <Route path="/admin/novidades" element={
            <ProtectedAppRoute>
              <AdminNovidades />
            </ProtectedAppRoute>
          } />
          <Route path="/admin/cupons" element={
            <ProtectedAppRoute>
              <AdminCupons />
            </ProtectedAppRoute>
          } />
          <Route path="/admin/alteracoes-correcoes" element={
            <ProtectedAppRoute>
              <AdminAlteracoesCorrecoes />
            </ProtectedAppRoute>
          } />
          <Route path="/admin/compatibilidade-pelicula" element={
            <ProtectedAppRoute>
              <AdminCompatibilidadePelicula />
            </ProtectedAppRoute>
          } />
          <Route path="/admin/fiscal-liberacao" element={
            <ProtectedAppRoute>
              <AdminFiscalLiberacao />
            </ProtectedAppRoute>
          } />
          <Route path="/admin/marketing" element={
            <ProtectedAppRoute>
              <AdminMarketing />
            </ProtectedAppRoute>
          } />

          {/* Compatibilidade de Película - base global, acessível a todos os usuários autenticados */}
          <Route path="/compatibilidade-pelicula" element={
            <ProtectedAppRoute>
              <CompatibilidadePelicula />
            </ProtectedAppRoute>
          } />

          {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </>
  );
}

const App = () => (
  <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
        <TooltipProvider>
          <EmpresaProvider>
            <OSStatusConfigProvider>
              <Toaster />
              <Sonner />
              <BrowserRouter>
                <VincularIndicacaoPendente />
                <GuardaUtmify>
                  <AppRoutes />
                </GuardaUtmify>
              </BrowserRouter>
            </OSStatusConfigProvider>
          </EmpresaProvider>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  </ErrorBoundary>
);

export default App;