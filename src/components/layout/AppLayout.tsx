import { ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { MobileHeader } from "@/components/layout/MobileHeader";
import { DashboardTopbar } from "@/components/layout/DashboardTopbar";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";
import { useCoresPersonalizadas } from "@/hooks/useCoresPersonalizadas";
import { useCorMenu } from "@/hooks/useCorMenu";
import { TutorialProvider } from "@/components/tutorial/TutorialContext";
import { TutorialOverlay } from "@/components/tutorial/TutorialOverlay";
import { OnboardingWalkthroughHost } from "@/components/onboarding/OnboardingWalkthroughHost";
import { CardLimitesFree } from "@/components/planos/CardLimitesFree";
import { TrialBanner } from "@/components/trial/TrialBanner";
import { FreeTrialTimer } from "@/components/trial/FreeTrialTimer";
import { BannerVencimentoPlano } from "@/components/layout/BannerVencimentoPlano";
import { BannerAtivarNotificacoes } from "@/components/layout/BannerAtivarNotificacoes";
import { PWAUpdateBanner } from "@/components/pwa/PWAUpdateBanner";
import { useAssinatura } from "@/hooks/useAssinatura";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";
import { useIsDesktop } from "@/hooks/use-mobile";
import { OcultarValoresProvider } from "@/contexts/OcultarValoresContext";
import { BotaoOcultarValores } from "@/components/layout/BotaoOcultarValores";
import { useUserPresence } from "@/hooks/useUserPresence";
import { SincronizarIdioma } from "@/components/i18n/SincronizarIdioma";
import { AvisosRetiradaOS } from "@/components/ordens/retirada/AvisosRetiradaOS";

interface AppLayoutProps {
  children: ReactNode;
}

/**
 * Layout principal do app.
 * NOTA: A verificação de fluxo trial agora é feita no ProtectedAppRoute,
 * não mais aqui, para evitar duplicação e loops de verificação.
 */
export function AppLayout({ children }: AppLayoutProps) {
  useCoresPersonalizadas();
  useCorMenu();
  const { assinatura } = useAssinatura();
  const { isFuncionario } = useFuncionarioPermissoes();
  useUserPresence((assinatura as any)?.user_id ?? null);
  const location = useLocation();
  const isDashboard = location.pathname === "/dashboard";
  const isDesktop = useIsDesktop();

  const freeTrialEndsAt = (assinatura as any)?.free_trial_ends_at;
  const trialJaCancelado = (assinatura as any)?.trial_canceled === true;
  const showFreeTrialTimer = !isFuncionario && assinatura?.plano_tipo === 'free' && freeTrialEndsAt && !trialJaCancelado;

  return (
    <OcultarValoresProvider>
      <TutorialProvider>
        <SidebarProvider>
          <div className="flex min-h-screen w-full overflow-x-hidden bg-background flex-col">
            <BannerAtivarNotificacoes />
            <div className="flex flex-1 min-h-0 overflow-x-hidden">
              <AppSidebar />
              <div className="flex min-w-0 flex-1 flex-col min-h-screen overflow-x-hidden">
                {/* Desktop e celular têm cabeçalhos separados: montar um só evita consulta duplicada */}
                {isDesktop ? isDashboard && <DashboardTopbar /> : <MobileHeader />}
                {/* Nova versão do app, no celular (no computador é flutuante, no App) */}
                <PWAUpdateBanner modo="faixa" />
                {isDashboard && <BannerVencimentoPlano somenteUrgente={isDesktop} />}
                <div className="flex min-w-0 flex-1 flex-col overflow-x-hidden pb-[calc(3.5rem+env(safe-area-inset-bottom))] lg:pb-0">
                  <div className="px-4 sm:px-6 pt-3">
                    <TrialBanner />
                    {showFreeTrialTimer && (
                      <FreeTrialTimer freeTrialEndsAt={(assinatura as any).free_trial_ends_at} />
                    )}
                  </div>
                  <CardLimitesFree />
                  {children}
                </div>
              </div>
            </div>
            {/* Navegação inferior apenas em mobile */}
            <MobileBottomNav />
            {/* Botão flutuante ocultar valores */}
            {!isDashboard && <BotaoOcultarValores />}
            {/* Tutorial system */}
            <TutorialOverlay />
            {/* Walkthroughs curtos do onboarding (?walkthrough=<key>) */}
            <OnboardingWalkthroughHost />
            {/* Idioma da conta (hoje só admin; não desenha nada) */}
            <SincronizarIdioma />
            {/* Aviso de retirada prevista das OS (só na área da loja, não no painel admin) */}
            <AvisosRetiradaOS ativo={!location.pathname.startsWith("/admin")} />
          </div>
        </SidebarProvider>
      </TutorialProvider>
    </OcultarValoresProvider>
  );
}
