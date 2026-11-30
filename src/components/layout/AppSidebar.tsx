import { NavLink } from "@/components/NavLink";
import { useLocation, useNavigate } from "react-router-dom";
import { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { SIDEBAR_GRUPOS_EXPANDIDOS_KEY } from "@/lib/sessionStorage";
import logoMec from "@/assets/logo-mec-icone.png";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  Wrench,
  Package,
  LogOut,
  Receipt,
  Users,
  HelpCircle,
  Shield,
  PanelLeftClose,
  PanelLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Megaphone,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useLogout } from "@/hooks/useLogout";
import { useAdminBadges } from "@/hooks/useAdminBadges";
import { useCorMenuAplicada } from "@/hooks/useCorMenu";
import { useEtiquetaNovoMenu } from "@/hooks/useEtiquetaNovoMenu";
import { EtiquetaNovo, PontoNovo } from "@/components/layout/EtiquetaNovo";
import { useMenuAdminOculto } from "@/hooks/useMenuAdminOculto";
import { useFiscalVisivel } from "@/hooks/useFiscalVisivel";
import { useImportacaoXmlCompraVisivel } from "@/hooks/useImportacaoXmlCompraVisivel";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";
import type { PermissoesModulos } from "@/types/funcionario";
import { SeletorFilial } from "@/components/layout/SeletorFilial";
import { ADMIN_MENU_COM_ICONE, MENU_PRINCIPAL_COM_ICONE } from "@/components/layout/iconesMenu";
import { GRUPOS_MENU, filtrarMenuVisivel, itensDaSecao } from "@/lib/menu/menuPrincipal";
import { useAssinatura } from "@/hooks/useAssinatura";
import { chaveDaRota } from "@/lib/i18n/chaves";

// Menu de Ajuda: sempre visível para todos os usuários logados, sem restrição de permissão/plano
const ajudaItem = { title: "Ajuda", url: "/ajuda", icon: HelpCircle };

// Itens, seções e regra de visibilidade: src/lib/menu/menuPrincipal.ts (os mesmos
// do menu do celular/PWA, MobileMenuDrawer). Ícones: ./iconesMenu.
const menuItems = MENU_PRINCIPAL_COM_ICONE;

// Ícone de cada seção do Menu Principal (só exibição; a ordem dos itens dentro
// de cada seção vem de GRUPOS_MENU; o rótulo, de grupos.<key> no namespace
// "menu"). `icon` reaproveita, quando possível, o ícone de um item da própria
// seção (Package = "Produtos e Peças", Users = "Clientes"/"Equipe", Receipt =
// "Contas", HelpCircle = "Suporte"). Wrench (Atendimento) segue o sentido do
// emoji 🛠️ original; Megaphone (Marketing), o do 📣 do celular.
const ROTULOS_GRUPOS: Record<string, { icon: LucideIcon }> = {
  atendimento: { icon: Wrench },
  estoque: { icon: Package },
  pessoas: { icon: Users },
  marketing: { icon: Megaphone },
  administrativo: { icon: Receipt },
  "conta-suporte": { icon: HelpCircle },
};
const GRUPOS_MENU_SIDEBAR = GRUPOS_MENU.map((g) => ({ ...g, ...ROTULOS_GRUPOS[g.key] }));
// Sem label visível — Configurações é renderizada solta, sem cabeçalho de seção.
// Fiscal (só com useFiscalVisivel) e Importar XML de compra (só com
// useImportacaoXmlCompraVisivel) ficam logo abaixo, também soltos.
const GRUPO_CONFIGURACOES = { key: "configuracoes", urls: ["/configuracoes", "/configuracoes/fiscal", "/configuracoes/fiscal/xml-compra"] };

const adminMenuItems = ADMIN_MENU_COM_ICONE;

export function AppSidebar() {
  const { state } = useSidebar();
  // Com cor do menu escolhida, o hover do "Sair" usa as cores do menu (vermelho fixo pode ficar ilegível).
  const temCorMenu = !!useCorMenuAplicada();
  const location = useLocation();
  const navigate = useNavigate();
  // Rótulos do menu: namespace "menu" (src/locales/<idioma>/menu.ts). Em pt-BR
  // são os mesmos textos de menuPrincipal.ts, letra por letra.
  const { t } = useTranslation("menu");
  const collapsed = state === "collapsed";
  const [isAdmin, setIsAdmin] = useState(false);
  const [expandidos, setExpandidos] = useState<Record<string, boolean>>({});
  // true = seção expandida. Ausente/false = recolhida (padrão a cada novo login,
  // exceto "atendimento" que já começa expandida — ver clearSessionMeta, que apaga
  // essa chave no logout). Persiste em localStorage durante a sessão (sobrevive a
  // F5/navegação/fechar aba), só é limpa no logout.
  const [gruposExpandidos, setGruposExpandidos] = useState<Record<string, boolean>>(() => {
    try {
      const salvo = localStorage.getItem(SIDEBAR_GRUPOS_EXPANDIDOS_KEY);
      return salvo ? JSON.parse(salvo) : { atendimento: true };
    } catch {
      return { atendimento: true };
    }
  });
  const { badges } = useAdminBadges(isAdmin);
  const { menuAdminOculto, alternarMenuAdmin } = useMenuAdminOculto();
  const { temAcessoModulo: temAcessoModuloFuncionario, isFuncionario, carregando: carregandoPermissoes } = useFuncionarioPermissoes();
  const { assinatura, carregando: carregandoAssinatura, temAcessoModulo: temAcessoModuloPlano } = useAssinatura();
  const isUltra = ['profissional_ultra_mensal', 'profissional_ultra_anual'].includes(assinatura?.plano_tipo ?? '');
  const fiscalVisivel = useFiscalVisivel();
  const importacaoXmlVisivel = useImportacaoXmlCompraVisivel();
  const { mostrarNovo } = useEtiquetaNovoMenu();

  useEffect(() => {
    const checkAdmin = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id)
        .eq("role", "admin")
        .maybeSingle();
      setIsAdmin(!!data);
    };
    checkAdmin();
  }, []);

  // Filtrar menus pelas permissões do funcionário E pelo plano (regra em menuPrincipal.ts).
  const menusVisiveis = useMemo(() => filtrarMenuVisivel(menuItems, {
    carregandoPermissoes,
    isFuncionario,
    carregandoAssinatura,
    temAssinatura: !!assinatura,
    isUltra,
    isAdmin,
    fiscalVisivel,
    importacaoXmlVisivel,
    temAcessoPlano: (modulo) => temAcessoModuloPlano(modulo as Parameters<typeof temAcessoModuloPlano>[0]),
    temAcessoFuncionario: (modulo) => temAcessoModuloFuncionario(modulo as keyof PermissoesModulos),
  }), [isFuncionario, temAcessoModuloFuncionario, temAcessoModuloPlano, carregandoPermissoes, carregandoAssinatura, assinatura, isUltra, isAdmin, fiscalVisivel, importacaoXmlVisivel]);

  const sair = useLogout();

  const isActive = (path: string) => location.pathname === path;

  const toggleGrupo = (key: string) => {
    setGruposExpandidos(prev => {
      const novo = { ...prev, [key]: !prev[key] };
      try { localStorage.setItem(SIDEBAR_GRUPOS_EXPANDIDOS_KEY, JSON.stringify(novo)); } catch { /* noop */ }
      return novo;
    });
  };

  // Renderiza um item de menu (com ou sem submenu) — reaproveitado pelos grupos
  // recolhíveis e pelo item solto "Configurações".
  const renderMenuItem = (item: (typeof menuItems)[number]) => {
    const tutorialMap: Record<string, string> = {
      "/os": "sidebar-os",
      "/dispositivos": "sidebar-dispositivos",
      "/vendas": "sidebar-vendas",
      "/pdv": "sidebar-pdv",
      "/financeiro": "sidebar-financeiro",
      "/clientes": "sidebar-clientes",
      "/configuracoes": "sidebar-configuracoes",
    };
    const tutorialAttr = tutorialMap[item.url];
    const temSubmenu = !!(item.items && item.items.length > 0);
    const subRotaAtiva = temSubmenu && item.items!.some(sub => location.pathname === sub.url);
    const estadoManual = expandidos[item.url];
    const expandido = temSubmenu && (estadoManual !== undefined ? estadoManual : subRotaAtiva);
    const isItemActive = !temSubmenu && location.pathname === item.url;
    const novo = !temSubmenu && mostrarNovo(item);
    return (
      <SidebarMenuItem key={item.title} data-tutorial={tutorialAttr}>
        <SidebarMenuButton
          onClick={temSubmenu
            ? () => setExpandidos(prev => ({ ...prev, [item.url]: !expandido }))
            : () => navigate(item.url)
          }
          isActive={isItemActive}
          className={
            (temSubmenu && subRotaAtiva && !expandido) || isItemActive
              ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium border-l-2 border-sidebar-primary [&>svg]:text-sidebar-primary"
              : "text-sidebar-foreground hover:text-sidebar-hover-foreground hover:bg-sidebar-hover"
          }
        >
          {temSubmenu ? (
            <>
              <item.icon className="h-5 w-5 shrink-0" />
              {!collapsed && (
                <>
                  <span className="flex-1 text-left">{t(`itens.${chaveDaRota(item.url)}`)}</span>
                  <ChevronRight className={`h-4 w-4 transition-transform ${expandido ? "rotate-90" : ""}`} />
                </>
              )}
            </>
          ) : (
            <>
              <item.icon className="h-5 w-5 shrink-0" />
              {!collapsed && <span>{t(`itens.${chaveDaRota(item.url)}`)}</span>}
              {!collapsed && novo && <EtiquetaNovo />}
            </>
          )}
        </SidebarMenuButton>
        {/* Barra recolhida: só um pontinho no canto do ícone. Fica fora do botão
            (overflow-hidden), no SidebarMenuItem (relative); ícone 16px em (8,8). */}
        {collapsed && novo && <PontoNovo className="left-[19px] top-[3px]" />}
        {!collapsed && expandido && item.items?.map(sub => (
          <SidebarMenuButton key={sub.url} asChild>
            <NavLink
              to={sub.url}
              end
              className="text-sidebar-foreground hover:text-sidebar-hover-foreground hover:bg-sidebar-hover transition-all pl-8 text-sm"
              activeClassName="bg-sidebar-accent text-sidebar-accent-foreground font-medium border-l-2 border-sidebar-primary"
            >
              <span>{t(`subitens.${chaveDaRota(sub.url)}`)}</span>
            </NavLink>
          </SidebarMenuButton>
        ))}
      </SidebarMenuItem>
    );
  };

  return (
    <Sidebar collapsible="icon" className={`hidden lg:flex border-r border-sidebar-border bg-sidebar ${collapsed ? "w-16" : "w-64"}`}>
      <SidebarContent className="relative">
        <div className={`flex items-center border-b border-sidebar-border ${collapsed ? 'p-2 justify-center flex-col gap-2' : 'p-4 justify-between'}`}>
          {/* Logo é só o ícone; com o menu aberto o nome vai em texto ao lado. */}
          <img
            src={logoMec}
            alt="Méc"
            className="h-8 w-8 flex-shrink-0 rounded-lg object-contain"
          />
          {!collapsed && (
            <span className="ml-2.5 mr-auto text-xl font-bold leading-none tracking-tight text-sidebar-accent-foreground">Méc</span>
          )}
          <SidebarTrigger className="hidden md:flex h-8 w-8 hover:bg-sidebar-hover text-sidebar-foreground hover:text-sidebar-hover-foreground">
            {collapsed ? <PanelLeft className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </SidebarTrigger>
        </div>
        {!collapsed && (
          <div className="px-4 py-2 border-b border-sidebar-border">
            <SeletorFilial />
          </div>
        )}

        {carregandoPermissoes ? (
          <SidebarGroup data-tutorial="sidebar-menu">
            <SidebarGroupContent>
              <SidebarMenu>
                {Array.from({ length: 6 }).map((_, i) => (
                  <SidebarMenuItem key={i}>
                    <div className="flex items-center gap-3 px-3 py-2">
                      <Skeleton className="h-5 w-5 rounded bg-sidebar-hover" />
                      {!collapsed && <Skeleton className="h-4 w-24 bg-sidebar-hover" />}
                    </div>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ) : (
          <>
            {GRUPOS_MENU_SIDEBAR.map((grupo, idx) => {
              // Nenhum item visível (ex.: funcionário sem o módulo): a seção some inteira.
              const itensDoGrupo = itensDaSecao(grupo.urls, menusVisiveis);
              if (itensDoGrupo.length === 0) return null;
              const grupoColapsado = !collapsed && !gruposExpandidos[grupo.key];
              return (
                <SidebarGroup
                  key={grupo.key}
                  data-tutorial={idx === 0 ? "sidebar-menu" : undefined}
                  className={grupoColapsado ? "py-0.5" : undefined}
                >
                  {/* Cabeçalho de seção: só texto (sem painel), tracking largo, SEM feedback
                      de hover (cor estática) — só o cursor-pointer indica que é clicável. */}
                  <SidebarGroupLabel asChild className={`h-auto mt-2 ${collapsed ? "justify-center" : ""}`}>
                    <button
                      type="button"
                      onClick={() => !collapsed && toggleGrupo(grupo.key)}
                      className={`w-full flex items-center gap-1.5 px-2 py-2 cursor-pointer text-sidebar-muted ${collapsed ? "justify-center" : "justify-between"}`}
                    >
                      {!collapsed && (
                        <>
                          <span className="flex items-center gap-1.5 min-w-0">
                            <grupo.icon className="h-3.5 w-3.5 shrink-0 text-sidebar-muted" />
                            <span className="truncate text-[11px] font-bold uppercase tracking-[0.15em] text-sidebar-muted">{t(`grupos.${grupo.key}`)}</span>
                          </span>
                          {/* Seção recolhida com item novo: a etiqueta aparece no cabeçalho. */}
                          {grupoColapsado && itensDoGrupo.some((item) => !item.items?.length && mostrarNovo(item)) && <EtiquetaNovo />}
                          <ChevronRight className={`h-3 w-3 shrink-0 text-sidebar-subtle transition-transform ${grupoColapsado ? "" : "rotate-90"}`} />
                        </>
                      )}
                    </button>
                  </SidebarGroupLabel>
                  {!grupoColapsado && (
                    <SidebarGroupContent>
                      <SidebarMenu>
                        {itensDoGrupo.map(renderMenuItem)}
                      </SidebarMenu>
                    </SidebarGroupContent>
                  )}
                </SidebarGroup>
              );
            })}

            {/* Configurações: item solto, sem cabeçalho/rótulo de seção acima */}
            {(() => {
              const configItens = GRUPO_CONFIGURACOES.urls
                .map(url => menusVisiveis.find(item => item.url === url))
                .filter((item): item is typeof menusVisiveis[number] => !!item);
              if (configItens.length === 0) return null;
              return (
                <SidebarGroup>
                  <SidebarGroupContent>
                    <SidebarMenu>
                      {configItens.map(renderMenuItem)}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </SidebarGroup>
              );
            })()}
          </>
        )}

        {isAdmin && (
          <SidebarGroup>
            {/* Cabeçalho fica visível também no modo ícones, para o botão de olho
                (o padrão do SidebarGroupLabel é sumir com o menu recolhido). */}
            <SidebarGroupLabel className={`text-sidebar-muted group-data-[collapsible=icon]:mt-0 group-data-[collapsible=icon]:opacity-100 ${collapsed ? "justify-center" : "justify-between"}`}>
              {!collapsed && <span className="flex items-center gap-2"><Shield className="h-4 w-4 text-sidebar-primary" /> Admin</span>}
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={alternarMenuAdmin}
                    aria-label={menuAdminOculto ? t("admin.mostrarMenu") : t("admin.verComoUsuario")}
                    aria-pressed={menuAdminOculto}
                    className="flex h-6 w-6 items-center justify-center rounded-md text-sidebar-muted hover:text-sidebar-hover-foreground hover:bg-sidebar-hover"
                  >
                    {menuAdminOculto ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right">{menuAdminOculto ? t("admin.mostrarMenu") : t("admin.verComoUsuario")}</TooltipContent>
              </Tooltip>
            </SidebarGroupLabel>
            {!menuAdminOculto && <SidebarGroupContent>
              <SidebarMenu>
                {adminMenuItems.map((item) => {
                  const badgeCount = item.badgeKey ? badges[item.badgeKey] : 0;
                  return (
                    <SidebarMenuItem key={item.title}>
                      <SidebarMenuButton asChild>
                        <NavLink
                          to={item.url}
                          end
                          className="text-sidebar-foreground hover:text-sidebar-hover-foreground hover:bg-sidebar-hover transition-all relative"
                          activeClassName="bg-sidebar-accent text-sidebar-accent-foreground font-medium border-l-2 border-sidebar-primary [&_svg]:text-sidebar-primary"
                        >
                          <div className="relative">
                            <item.icon className="h-5 w-5" />
                            {badgeCount > 0 && (
                              <Badge 
                                variant="destructive" 
                                className="absolute -top-2 -right-2 h-4 min-w-4 px-1 text-[10px] flex items-center justify-center animate-pulse"
                              >
                                {badgeCount > 9 ? '9+' : badgeCount}
                              </Badge>
                            )}
                          </div>
                          {!collapsed && (
                            <span className="flex items-center gap-2">
                              {t(`admin.itens.${chaveDaRota(item.url)}`)}
                              {badgeCount > 0 && (
                                <Badge variant="destructive" className="text-[10px] h-5 px-1.5">
                                  {badgeCount}
                                </Badge>
                              )}
                            </span>
                          )}
                        </NavLink>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>}
          </SidebarGroup>
        )}

        <div className="mt-auto p-4 border-t border-sidebar-border space-y-1">
          <Button
            variant="ghost"
            className={`w-full ${collapsed ? "justify-center" : "justify-start"} ${location.pathname.startsWith(ajudaItem.url) ? "bg-sidebar-accent text-sidebar-accent-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground font-medium [&>svg]:text-sidebar-primary" :"text-sidebar-foreground hover:text-sidebar-hover-foreground hover:bg-sidebar-hover"}`}
            onClick={() => navigate(ajudaItem.url)}
          >
            <ajudaItem.icon className="h-5 w-5" />
            {!collapsed && <span className="ml-2">{t("ajuda")}</span>}
          </Button>
          <Button
            variant="ghost"
            className={`w-full text-sidebar-foreground ${temCorMenu ? "hover:text-sidebar-hover-foreground hover:bg-sidebar-hover" : "hover:text-red-400 hover:bg-red-500/10"} ${collapsed ? "justify-center" : "justify-start"}`}
            onClick={() => sair()}
          >
            <LogOut className="h-5 w-5" />
            {!collapsed && <span className="ml-2">{t("sair")}</span>}
          </Button>
        </div>
      </SidebarContent>
    </Sidebar>
  );
}
