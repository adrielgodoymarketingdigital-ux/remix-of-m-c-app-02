import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  Bell, Building2, CreditCard, Download, Droplet, FileBadge, FileCode, FileText, Hash, Image as ImageIcon,
  KeyRound, Landmark, Layout, PackageSearch, Palette, Rocket, ReceiptText, ShieldCheck, ShoppingCart, Store, User,
  UserCog, type LucideIcon,
} from "lucide-react";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { AbaConfiguracoes, SecaoConfiguracoes } from "@/lib/configuracoes/abasConfiguracoes";
import { cn } from "@/lib/utils";

const ICONE_ABA: Record<AbaConfiguracoes, LucideIcon> = { loja: Store, fiscal: Landmark, vendas: ShoppingCart, conta: UserCog };

const ICONE_SECAO: Record<SecaoConfiguracoes, LucideIcon> = {
  perfil: User, logo: ImageIcon, aparencia: Palette, cores: Droplet, numeracao: Hash,
  ativacao: Rocket, empresa: Building2, csc: KeyRound, perfis: FileBadge, "xml-compra": FileCode,
  recibo: ReceiptText, layout: Layout, taxas: CreditCard, "ao-fechar": FileText, estoque: PackageSearch,
  notificacoes: Bell, permissoes: ShieldCheck, exportacao: Download,
};

/** As abas principais: cabem todas na largura do celular, sem rolar. Rótulo: grupos.<aba>. */
export function BarraAbas({ abas }: { abas: AbaConfiguracoes[] }) {
  const { t } = useTranslation("configuracoes");
  return (
    <TabsList aria-label={t("titulo")} className="flex h-auto w-full items-stretch gap-1 rounded-xl bg-muted/70 p-1.5">
      {abas.map((aba) => {
        const Icone = ICONE_ABA[aba];
        return (
          <TabsTrigger
            key={aba}
            value={aba}
            className={cn(
              "h-auto min-h-[52px] min-w-0 flex-1 flex-col gap-1 whitespace-normal rounded-lg px-1 py-2 text-xs font-semibold leading-tight text-muted-foreground",
              "sm:min-h-[44px] sm:flex-row sm:gap-2 sm:px-4 sm:text-sm hover:text-foreground",
              "data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-[0_4px_12px_hsl(var(--primary)/0.25)]",
            )}
          >
            <Icone className="h-4 w-4 shrink-0" aria-hidden="true" />
            {t(`grupos.${aba}`)}
          </TabsTrigger>
        );
      })}
    </TabsList>
  );
}

/** Seções da aba: uma linha que rola na horizontal no celular, com a atual sempre à vista. Rótulo: abas.<secao>. */
export function BarraSecoes({ aba, secoes, atual }: { aba: AbaConfiguracoes; secoes: SecaoConfiguracoes[]; atual: SecaoConfiguracoes }) {
  const { t } = useTranslation("configuracoes");
  const barra = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const lista = barra.current;
    const botao = lista?.querySelector<HTMLElement>('[role="tab"][data-state="active"]');
    if (!lista || !botao) return;
    // Só a barra rola (scrollIntoView moveria a página junto).
    lista.scrollLeft += botao.getBoundingClientRect().left - lista.getBoundingClientRect().left - (lista.clientWidth - botao.offsetWidth) / 2;
  }, [atual, secoes.length]);

  return (
    <TabsList
      ref={barra}
      aria-label={t(`grupos.${aba}`)}
      className="mt-3 flex h-auto w-full justify-start gap-1 overflow-x-auto rounded-none border-b bg-transparent p-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {secoes.map((secao) => {
        const Icone = ICONE_SECAO[secao];
        return (
          <TabsTrigger
            key={secao}
            value={secao}
            className={cn(
              "h-11 shrink-0 gap-2 rounded-none border-b-2 border-transparent bg-transparent px-3 text-[13px] font-medium text-muted-foreground hover:text-foreground sm:px-4",
              "data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-primary data-[state=active]:shadow-none",
            )}
          >
            <Icone className="h-4 w-4" aria-hidden="true" />
            {t(`abas.${secao}`)}
          </TabsTrigger>
        );
      })}
    </TabsList>
  );
}
