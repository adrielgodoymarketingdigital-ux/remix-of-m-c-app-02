import { lazy, Suspense } from "react";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { RedirecionarRotaAntiga } from "@/components/configuracoes/RedirecionarRotaAntiga";
import { BarraAbas, BarraSecoes } from "@/components/configuracoes/NavegacaoConfiguracoes";
import { FormularioPerfilLoja } from "@/components/configuracoes/FormularioPerfilLoja";
import { UploadLogoLoja } from "@/components/configuracoes/UploadLogoLoja";
import { AssinaturaLojaConfig } from "@/components/configuracoes/AssinaturaLojaConfig";
import { CardProgressoPerfil, CardStatusPerfil } from "@/components/configuracoes/ProgressoPerfil";
import { PreviewRecibo } from "@/components/configuracoes/PreviewRecibo";
import { AtalhoPersonalizarReciboVenda } from "@/components/vendas/recibo-config/AcessoPersonalizarReciboVenda";
import { SeletorTema } from "@/components/configuracoes/SeletorTema";
import { SeletorIdioma } from "@/components/configuracoes/SeletorIdioma";
import { PersonalizacaoCores } from "@/components/configuracoes/PersonalizacaoCores";
import { ConfiguracaoTaxasCartao } from "@/components/configuracoes/ConfiguracaoTaxasCartao";
import { SecaoAoFecharVenda, SecaoLayoutImpressao } from "@/components/configuracoes/SecoesVendasPdv";
import { ConfiguracaoEstoqueBaixo } from "@/components/produtos/ConfiguracaoEstoqueBaixo";
import { NotificationSettings } from "@/components/pwa/NotificationSettings";
import { VersaoApp } from "@/components/pwa/VersaoApp";
import { ConfiguracaoNumeracaoOS } from "@/components/configuracoes/ConfiguracaoNumeracaoOS";
import { ConfiguracaoPermissoes } from "@/components/configuracoes/ConfiguracaoPermissoes";
import { ExportacaoDados } from "@/components/configuracoes/ExportacaoDados";
import { CardComecarDoZero } from "@/components/configuracoes/comecar-do-zero/CardComecarDoZero";

import { CartaoAtiveNotas } from "@/components/fiscal/CartaoAtiveNotas";
import { useAcessosConfiguracoes } from "@/hooks/useAcessosConfiguracoes";
import { useConfiguracaoLoja } from "@/hooks/useConfiguracaoLoja";
import {
  type AbaConfiguracoes,
  abasVisiveis,
  destinoSecaoXmlCompra,
  localDaUrl,
  paramsDoLocal,
  secaoInicial,
  type SecaoConfiguracoes,
  secoesVisiveis,
} from "@/lib/configuracoes/abasConfiguracoes";
import { useToast } from "@/hooks/use-toast";
import { useEmpresa } from "@/contexts/EmpresaContext";
import { ConfiguracaoLoja } from "@/types/configuracao-loja";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Building2, Eye, Loader2 } from "lucide-react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AppLayout } from "@/components/layout/AppLayout";
import { cn } from "@/lib/utils";
import type { SecaoTelaFiscal } from "./ConfiguracaoFiscal";

// Só baixa para quem abre a aba Fiscal.
const ConfiguracaoFiscal = lazy(() => import("./ConfiguracaoFiscal"));
const AtivacaoFiscal = lazy(() => import("./AtivacaoFiscal"));
const AcessoFiscal = lazy(() => import("@/components/fiscal/ativacao/AcessoFiscal").then((m) => ({ default: m.AcessoFiscal })));

const BOTAO_CONTORNO =
  "inline-flex h-10 shrink-0 items-center gap-2 rounded-lg border bg-card px-4 text-sm font-medium text-foreground shadow-sm transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/**
 * "Ver minha loja": página pública da loja com os dados que o config já traz
 * (select * em configuracoes_loja). Landing page ativa > catálogo ativo >
 * tela /catalogo, onde a loja é configurada.
 */
function BotaoVerLoja({ config }: { config: ConfiguracaoLoja | null }) {
  const { t } = useTranslation("configuracoes");
  const extra = config as (ConfiguracaoLoja & {
    catalogo_slug?: string | null;
    catalogo_ativo?: boolean | null;
    landing_page_ativa?: boolean | null;
  }) | null;
  const slug = extra?.catalogo_slug;
  const destino = slug && extra?.landing_page_ativa ? `/lp/${slug}` : slug && extra?.catalogo_ativo ? `/c/${slug}` : null;
  const conteudo = (
    <>
      <Eye className="h-4 w-4" aria-hidden="true" />
      {t("verMinhaLoja")}
    </>
  );
  return destino ? (
    <a href={destino} target="_blank" rel="noopener noreferrer" className={BOTAO_CONTORNO}>
      {conteudo}
    </a>
  ) : (
    <Link to="/catalogo" className={BOTAO_CONTORNO} title={t("verMinhaLojaDica")}>
      {conteudo}
    </Link>
  );
}

/**
 * Empresa, CSC e perfis são partes da MESMA tela, montada uma vez só: trocar
 * entre elas não perde o que foi digitado.
 */
function ConteudoFiscal({ secao }: { secao: SecaoConfiguracoes }) {
  return (
    <Suspense fallback={<Loader2 className="mx-auto my-10 h-8 w-8 animate-spin text-primary" aria-hidden="true" />}>
      {secao === "acesso" ? <AcessoFiscal />
        : secao === "ativacao" ? <AtivacaoFiscal embutido />
        : <ConfiguracaoFiscal secao={secao as SecaoTelaFiscal} />}
    </Suspense>
  );
}

/**
 * /configuracoes?aba=<aba>&secao=<secao>: toda a configuração da loja em um
 * lugar. A URL manda (dá para apontar direto para uma seção); abas, seções e
 * quem vê cada uma em src/lib/configuracoes/abasConfiguracoes.ts.
 */
export default function Configuracoes() {
  const location = useLocation();
  const navigate = useNavigate();
  const acessos = useAcessosConfiguracoes();
  const params = new URLSearchParams(location.search);
  const local = localDaUrl(params, acessos);
  // replace: trocar de aba não cria passos no "voltar", como sempre foi.
  const irPara = (aba: AbaConfiguracoes, secao: SecaoConfiguracoes = secaoInicial(aba, acessos)) =>
    navigate({ search: `?${paramsDoLocal(params, aba, secao)}` }, { replace: true, state: location.state });

  const { isProprietario, empresas, nomeMatriz, empresaAtiva, setEmpresaAtiva } = useEmpresa();

  // empresaId usado para buscar/gravar a config: null = matriz/conta principal.
  // Reaproveita o seletor de filial ativa já existente no app (EmpresaContext).
  const empresaIdConfig = isProprietario ? empresaAtiva : null;

  const { config, loading, atualizarConfiguracao, validarParaRecibos } =
    useConfiguracaoLoja(empresaIdConfig);
  const { toast } = useToast();
  // Textos: namespace "configuracoes".
  const { t } = useTranslation("configuracoes");

  const statusRecibos = validarParaRecibos();

  const handleSalvarDados = async (
    dados: Partial<ConfiguracaoLoja>
  ): Promise<boolean> => {
    return await atualizarConfiguracao(dados);
  };

  const handleUploadLogo = async (url: string) => {
    const sucesso = await atualizarConfiguracao({ logo_url: url });
    if (sucesso) {
      toast({
        title: t("logoAtualizada"),
        description: t("logoAtualizadaDescricao"),
      });
    } else {
      toast({
        title: t("erroAtualizarLogo"),
        description: t("erroAtualizarLogoDescricao"),
        variant: "destructive",
      });
    }
  };

  // Link antigo da importação de XML: Notas fiscais › Entrada para quem vê; Dashboard para os demais.
  if (destinoSecaoXmlCompra(location.search, location.hash)) return <RedirecionarRotaAntiga rota="/configuracoes/fiscal/xml-compra" />;
  if (local.situacao === "negado") return <Navigate to="/dashboard" replace />;

  if (loading || local.situacao === "carregando") {
    return (
      <AppLayout>
        <main className="flex-1 p-4 sm:p-6 overflow-auto">
          <div className="max-w-5xl lg:max-w-none mx-auto">
            <p className="text-center text-muted-foreground">{t("carregando")}</p>
          </div>
        </main>
      </AppLayout>
    );
  }

  const { aba, secao } = local;
  // Os cartões do perfil nunca fizeram parte das telas do Fiscal.
  const comPerfil = aba !== "fiscal";

  return (
    <AppLayout>
      <main className="flex-1 p-4 sm:p-6 overflow-auto">
        <div className="max-w-5xl lg:max-w-none mx-auto space-y-5 sm:space-y-6">
          {/* Cabeçalho. lg:pt-6: o olho flutuante do layout (BotaoOcultarValores,
              fixed top-4 right-4, só no desktop) ficaria por cima de "Ver minha loja" */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between lg:pt-6">
            <div className="min-w-0">
              <h1 className="text-2xl font-extrabold tracking-tight sm:text-[28px]">{t("titulo")}</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {t("subtitulo")}
              </p>
            </div>
            <BotaoVerLoja config={config} />
          </div>

          {isProprietario && empresas.length > 0 && (
            <Card className="rounded-2xl">
              <CardContent className="pt-4 sm:pt-6">
                <div className="flex items-center gap-2 mb-2">
                  <Building2 className="h-4 w-4 text-muted-foreground" />
                  <Label className="text-sm font-medium">{t("editandoDadosDe")}</Label>
                </div>
                <Select
                  value={empresaAtiva ?? "__matriz__"}
                  onValueChange={(value) =>
                    setEmpresaAtiva(value === "__matriz__" ? null : value)
                  }
                >
                  <SelectTrigger className="w-full sm:w-80">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__matriz__">{t("matriz", { nome: nomeMatriz })}</SelectItem>
                    {empresas.map((empresa) => (
                      <SelectItem key={empresa.id} value={empresa.id}>
                        {empresa.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground mt-2">
                  {t("filialDescricao")}
                </p>
              </CardContent>
            </Card>
          )}

          {/* Dono com o fiscal pelo plano que ainda não concluiu a ativação; no assistente seria repetido. */}
          {secao !== "ativacao" && <CartaoAtiveNotas />}

          {/* Status do perfil (mesma porcentagem/campos de validarParaRecibos) */}
          {comPerfil && <CardStatusPerfil status={statusRecibos} />}

          <Tabs value={aba} onValueChange={(v) => irPara(v as AbaConfiguracoes)} className="w-full">
            <BarraAbas abas={abasVisiveis(acessos)} />
            <TabsContent value={aba} className="mt-0">
              <Tabs value={secao} onValueChange={(v) => irPara(aba, v as SecaoConfiguracoes)} className="w-full">
                <BarraSecoes aba={aba} secoes={secoesVisiveis(aba, acessos)} atual={secao} />

                {/* Conteúdo das abas + cartão "Progresso do Perfil" ao lado (1 coluna abaixo do xl) */}
                <div className={cn("mt-5 grid items-start gap-5 sm:mt-6", comPerfil && "xl:grid-cols-[minmax(0,1fr)_300px]")}>
                  <div className="min-w-0">
                    {aba === "fiscal" && (
                      <TabsContent value={secao} className="mt-0">
                        <ConteudoFiscal secao={secao} />
                      </TabsContent>
                    )}

                    <TabsContent value="perfil" className="space-y-4 mt-0">
                      <FormularioPerfilLoja
                        configuracao={config}
                        onSalvar={handleSalvarDados}
                      />
                    </TabsContent>

                    <TabsContent value="logo" className="space-y-4 mt-0">
                      <UploadLogoLoja
                        logoAtual={config?.logo_url}
                        onUploadSuccess={handleUploadLogo}
                      />
                      <AssinaturaLojaConfig
                        assinaturaAtual={config?.assinatura_loja}
                        usarAssinatura={config?.usar_assinatura_loja}
                        onSalvar={handleSalvarDados}
                      />
                    </TabsContent>

                    <TabsContent value="aparencia" className="space-y-4 mt-0">
                      <SeletorTema />
                      {/* Só existe para quem pode ver (useI18nVisivel: hoje, admin); para os demais, nada muda. */}
                      <SeletorIdioma />
                    </TabsContent>

                    <TabsContent value="cores" className="space-y-4 mt-0">
                      <PersonalizacaoCores />
                    </TabsContent>

                    <TabsContent value="numeracao" className="space-y-4 mt-0">
                      <ConfiguracaoNumeracaoOS />
                    </TabsContent>

                    <TabsContent value="notificacoes" className="space-y-4 mt-0">
                      <NotificationSettings />
                    </TabsContent>

                    <TabsContent value="permissoes" className="space-y-4 mt-0">
                      <ConfiguracaoPermissoes />
                    </TabsContent>

                    <TabsContent value="recibo" className="space-y-4 mt-0">
                      {/* Só admin e dono da loja (useTelaPersonalizarReciboVisivel); para os demais, nada muda. */}
                      <AtalhoPersonalizarReciboVenda />
                      <PreviewRecibo configuracao={config} />
                    </TabsContent>

                    <TabsContent value="layout" className="space-y-4 mt-0">
                      <SecaoLayoutImpressao pdv={acessos.pdv} vendas={acessos.vendas} />
                    </TabsContent>

                    <TabsContent value="taxas" className="space-y-4 mt-0">
                      <ConfiguracaoTaxasCartao />
                    </TabsContent>

                    <TabsContent value="ao-fechar" className="space-y-4 mt-0">
                      <SecaoAoFecharVenda />
                    </TabsContent>

                    <TabsContent value="estoque" className="space-y-4 mt-0">
                      <Card className="rounded-2xl">
                        <CardContent className="max-w-xl pt-4 sm:pt-6">
                          <ConfiguracaoEstoqueBaixo />
                        </CardContent>
                      </Card>
                    </TabsContent>

                    <TabsContent value="exportacao" className="space-y-4 mt-0">
                      <div id="exportacao-dados">
                        <ExportacaoDados />
                      </div>
                      {/* Só existe para quem pode ver (useComecarDoZeroVisivel); para os demais, nada muda. */}
                      <CardComecarDoZero idExportacao="exportacao-dados" />
                    </TabsContent>
                  </div>

                  {comPerfil && <CardProgressoPerfil status={statusRecibos} />}
                </div>
              </Tabs>
            </TabsContent>
          </Tabs>

          <VersaoApp />
        </div>
      </main>
    </AppLayout>
  );
}
