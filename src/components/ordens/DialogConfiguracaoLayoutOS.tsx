import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Layout, Save, Image, Eye, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { toast } from "sonner";
import { useConfiguracaoLoja } from "@/hooks/useConfiguracaoLoja";
import { LayoutOSConfig, Layout80mmConfig } from "@/types/configuracao-loja";
import { Preview80mm } from "./Preview80mm";
import { PreviewA4 } from "./PreviewA4";
import { MiniaturaModeloRecibo } from "./recibo-personalizado/MiniaturaModeloRecibo";
import { corCabecalhoDaLoja } from "@/lib/recibo/corCabecalhoRecibo";
import { CAMINHOS_SO_PADRAO, modeloReciboA4, type ModeloReciboA4 } from "@/lib/ordemServico/modeloReciboOS";

interface DialogConfiguracaoLayoutOSProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave?: () => void;
}

const CONFIG_80MM_PADRAO: Layout80mmConfig = {
  mostrar_logo: true,
  mostrar_dados_loja: true,
  mostrar_dados_cliente: true,
  mostrar_dados_dispositivo: true,
  mostrar_defeito: true,
  mostrar_servicos: true,
  mostrar_valor: true,
  mostrar_checklist: false,
  mostrar_avarias: false,
  mostrar_senha: true,
  mostrar_assinaturas: true,
  mostrar_termos_condicoes: false,
  mostrar_forma_pagamento: true,
  mostrar_custos_adicionais: true,
};

const LAYOUT_PADRAO: LayoutOSConfig = {
  mostrar_logo_impressao: true,
  mostrar_logo_whatsapp: true,
  mostrar_checklist: true,
  mostrar_avarias: true,
  mostrar_senha: true,
  mostrar_assinaturas: true,
  mostrar_termos_condicoes: true,
  mostrar_fotos_impressao: false,
  cor_primaria: "#000000",
  tamanho_fonte: "normal",
  formato_papel: "a4",
  versao_layout_a4: "padrao",
  duas_os_por_folha: false,
  duas_os_orientacao: 'horizontal',
  config_80mm: CONFIG_80MM_PADRAO,
};

export function DialogConfiguracaoLayoutOS({
  open,
  onOpenChange,
  onSave,
}: DialogConfiguracaoLayoutOSProps) {
  const { config, atualizarConfiguracao } = useConfiguracaoLoja();
  const [layout, setLayout] = useState<LayoutOSConfig>(LAYOUT_PADRAO);
  const [salvando, setSalvando] = useState(false);

  const config80mm: Layout80mmConfig = layout.config_80mm || CONFIG_80MM_PADRAO;
  const is80mm = layout.formato_papel === "80mm";
  const versaoAtual = layout.versao_layout_a4 || "padrao";
  const { t } = useTranslation("servicos");
  // Ausente/nulo = Padrão. A chave só vai para o banco se já existia ou se a loja clicar num cartão.
  const modeloAtual = modeloReciboA4(layout);
  const escolherModelo = (modelo: ModeloReciboA4) => setLayout((prev) => ({ ...prev, modelo_recibo_a4: modelo }));

  useEffect(() => {
    if (config?.layout_os_config) {
      setLayout({
        mostrar_logo_impressao: config.layout_os_config.mostrar_logo_impressao ?? true,
        mostrar_logo_whatsapp: config.layout_os_config.mostrar_logo_whatsapp ?? true,
        mostrar_checklist: config.layout_os_config.mostrar_checklist ?? true,
        mostrar_avarias: config.layout_os_config.mostrar_avarias ?? true,
        mostrar_senha: config.layout_os_config.mostrar_senha ?? true,
        mostrar_assinaturas: config.layout_os_config.mostrar_assinaturas ?? true,
        mostrar_termos_condicoes: config.layout_os_config.mostrar_termos_condicoes ?? true,
        mostrar_fotos_impressao: config.layout_os_config.mostrar_fotos_impressao ?? false,
        cor_primaria: config.layout_os_config.cor_primaria || "#000000",
        tamanho_fonte: config.layout_os_config.tamanho_fonte || "normal",
        formato_papel: config.layout_os_config.formato_papel || "a4",
        versao_layout_a4: config.layout_os_config.versao_layout_a4 || "padrao",
        duas_os_por_folha: config.layout_os_config.duas_os_por_folha ?? false,
        duas_os_orientacao: config.layout_os_config.duas_os_orientacao ?? 'horizontal',
        ...(config.layout_os_config.modelo_recibo_a4 != null
          ? { modelo_recibo_a4: config.layout_os_config.modelo_recibo_a4 }
          : {}),
        // Ausente = desligada; a chave só vai para o banco se já existia ou se a loja mexer.
        ...(config.layout_os_config.juntar_peca_separada_recibo != null
          ? { juntar_peca_separada_recibo: config.layout_os_config.juntar_peca_separada_recibo }
          : {}),
        config_80mm: {
          ...CONFIG_80MM_PADRAO,
          ...(config.layout_os_config as any).config_80mm,
        },
      });
    }
  }, [config]);

  const handleSalvar = async () => {
    setSalvando(true);
    try {
      // Só os campos desta tela: atualizarConfiguracao mescla sobre o valor relido
      // do banco, preservando etiqueta_config, tecnico_obrigatorio_os e o resto.
      const sucesso = await atualizarConfiguracao({
        layout_os_config: layout,
      });
      if (sucesso) {
        toast.success("Configurações de layout salvas com sucesso!");
        onSave?.();
        onOpenChange(false);
      } else {
        toast.error("Erro ao salvar configurações de layout");
      }
    } catch (error) {
      toast.error("Erro ao salvar configurações de layout");
    } finally {
      setSalvando(false);
    }
  };

  const handleToggle = (campo: keyof LayoutOSConfig) => {
    setLayout((prev) => ({
      ...prev,
      [campo]: !prev[campo],
    }));
  };

  const handleToggle80mm = (campo: keyof Layout80mmConfig) => {
    setLayout((prev) => ({
      ...prev,
      config_80mm: {
        ...CONFIG_80MM_PADRAO,
        ...prev.config_80mm,
        [campo]: !(prev.config_80mm?.[campo] ?? CONFIG_80MM_PADRAO[campo]),
      },
    }));
  };

  const secoes80mm: { id: keyof Layout80mmConfig; label: string; desc: string }[] = [
    { id: "mostrar_logo", label: "Logo da loja", desc: "Exibe o logo no topo do cupom" },
    { id: "mostrar_dados_loja", label: "Dados da loja", desc: "Nome, CNPJ, telefone, endereço" },
    { id: "mostrar_dados_cliente", label: "Dados do cliente", desc: "Nome e telefone do cliente" },
    { id: "mostrar_dados_dispositivo", label: "Dados do dispositivo", desc: "Marca, modelo, IMEI" },
    { id: "mostrar_defeito", label: "Defeito relatado", desc: "Descrição do problema" },
    { id: "mostrar_servicos", label: "Serviços realizados", desc: "Lista de serviços e valores" },
    { id: "mostrar_checklist", label: "Checklist de entrada", desc: "Lista de verificação (ocupa espaço)" },
    { id: "mostrar_avarias", label: "Avarias visuais", desc: "Silhueta com marcações (ocupa espaço)" },
    { id: "mostrar_senha", label: "Senha de desbloqueio", desc: "Senha/padrão do dispositivo" },
    { id: "mostrar_custos_adicionais", label: "Custos adicionais", desc: "Frete, brindes e outros custos" },
    { id: "mostrar_forma_pagamento", label: "Forma de pagamento", desc: "PIX, cartão, dinheiro, etc." },
    { id: "mostrar_valor", label: "Valor total", desc: "Valor total do serviço em destaque" },
    { id: "mostrar_termos_condicoes", label: "Termo de garantia", desc: "Texto de garantia (ocupa espaço)" },
    { id: "mostrar_assinaturas", label: "Assinaturas", desc: "Campos para assinatura cliente/loja" },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl sm:max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Layout className="h-5 w-5" />
            Configurações de Layout da OS
          </DialogTitle>
          <DialogDescription>
            Personalize quais informações aparecem na impressão e no PDF enviado via WhatsApp.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-6">
          {/* Modelo do recibo A4 (Padrão / Personalizado) — só aparece quando A4 está selecionado */}
          {!is80mm && (
            <>
              <div className="space-y-3">
                <div className="text-sm font-medium">{t("layoutOS.modeloTitulo")}</div>
                <div className="grid grid-cols-2 gap-3">
                  {(["padrao", "personalizado"] as const).map((modelo) => {
                    const ativo = modeloAtual === modelo;
                    return (
                      <button
                        key={modelo}
                        type="button"
                        aria-pressed={ativo}
                        onClick={() => escolherModelo(modelo)}
                        className={`relative rounded-lg border-2 p-2 text-left transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          ativo ? "border-primary shadow-sm" : "border-border hover:border-muted-foreground/40"
                        }`}
                      >
                        {ativo && <CheckCircle2 className="absolute top-2 right-2 h-4 w-4 text-primary" />}
                        <div className="mb-2 text-xs font-semibold text-foreground">
                          {modelo === "padrao" ? t("layoutOS.modeloPadrao") : t("layoutOS.modeloPersonalizado")}
                        </div>
                        <MiniaturaModeloRecibo modelo={modelo} corCabecalho={corCabecalhoDaLoja(config)} />
                        <p className="mt-2 text-xs text-muted-foreground">
                          {modelo === "padrao" ? t("layoutOS.modeloPadraoDescricao") : t("layoutOS.modeloPersonalizadoDescricao")}
                        </p>
                      </button>
                    );
                  })}
                </div>
                {modeloAtual === "personalizado" && (
                  <div className="rounded-md border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
                    <div className="font-medium text-foreground">{t("layoutOS.soPadraoTitulo")}</div>
                    <ul className="mt-1 list-disc pl-4 space-y-0.5">
                      {CAMINHOS_SO_PADRAO.map((caminho) => (
                        <li key={caminho}>{t(`layoutOS.soPadrao.${caminho}`)}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
              <Separator />
            </>
          )}

          {/* Seletor de versão A4 — só aparece quando A4 está selecionado */}
          {!is80mm && (
            <>
              <div className="space-y-3">
                <div className="space-y-0.5">
                  <div className="text-sm font-medium">{t("layoutOS.versaoTitulo")}</div>
                  <p className="text-xs text-muted-foreground">{t("layoutOS.versaoDescricao")}</p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {/* Opção Padrão */}
                  <button
                    type="button"
                    onClick={() => setLayout((prev) => ({ ...prev, versao_layout_a4: "padrao" }))}
                    className={`relative rounded-lg border-2 p-2 text-left transition-all focus:outline-none ${
                      versaoAtual === "padrao"
                        ? "border-primary shadow-sm"
                        : "border-border hover:border-muted-foreground/40"
                    }`}
                  >
                    {versaoAtual === "padrao" && (
                      <CheckCircle2 className="absolute top-2 right-2 h-4 w-4 text-primary" />
                    )}
                    <div className="mb-2 text-xs font-semibold text-foreground">Padrão</div>
                    <div className="overflow-hidden rounded shadow-sm border border-border bg-white">
                      <PreviewA4
                        config={{ ...layout, versao_layout_a4: "padrao" }}
                        nomeLoja={config?.nome_loja || "Minha Loja"}
                        versao="padrao"
                      />
                    </div>
                  </button>

                  {/* Opção Tech */}
                  <button
                    type="button"
                    onClick={() => setLayout((prev) => ({ ...prev, versao_layout_a4: "tech" }))}
                    className={`relative rounded-lg border-2 p-2 text-left transition-all focus:outline-none ${
                      versaoAtual === "tech"
                        ? "border-primary shadow-sm"
                        : "border-border hover:border-muted-foreground/40"
                    }`}
                  >
                    {versaoAtual === "tech" && (
                      <CheckCircle2 className="absolute top-2 right-2 h-4 w-4 text-primary" />
                    )}
                    <div className="mb-2 text-xs font-semibold text-foreground">{t("layoutOS.versaoTech")}</div>
                    <div className="overflow-hidden rounded shadow-sm border border-border bg-white">
                      <PreviewA4
                        config={{ ...layout, versao_layout_a4: "tech" }}
                        nomeLoja={config?.nome_loja || "Minha Loja"}
                        versao="tech"
                      />
                    </div>
                  </button>
                </div>
              </div>
              <Separator />
            </>
          )}

          <div className="flex flex-col md:flex-row gap-6">
            {/* Left side - Settings */}
            <div className="flex-1 space-y-6 min-w-0">
              {/* Formato do papel */}
              <div className="space-y-4">
                <div className="text-sm font-medium">Aparência</div>

                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label htmlFor="formatoPapel" className="text-sm">
                      Formato do papel
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      A4 (padrão) ou 80mm (cupom/NFe)
                    </p>
                  </div>
                  <Select
                    value={layout.formato_papel || "a4"}
                    onValueChange={(value: "a4" | "80mm") =>
                      setLayout({ ...layout, formato_papel: value })
                    }
                  >
                    <SelectTrigger className="w-40">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="a4">A4 (Padrão)</SelectItem>
                      <SelectItem value="80mm">80mm (Cupom/NFe)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {!is80mm && (
                  <div className="flex items-center justify-between">
                    <div className="space-y-0.5">
                      <Label htmlFor="tamanhoFonte" className="text-sm">
                        Tamanho da fonte
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        Ajusta o tamanho do texto na impressão
                      </p>
                    </div>
                    <Select
                      value={layout.tamanho_fonte}
                      onValueChange={(value: "pequeno" | "normal" | "grande") =>
                        setLayout({ ...layout, tamanho_fonte: value })
                      }
                    >
                      <SelectTrigger className="w-32">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="pequeno">Pequeno</SelectItem>
                        <SelectItem value="normal">Normal</SelectItem>
                        <SelectItem value="grande">Grande</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {!is80mm && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="space-y-0.5">
                        <Label htmlFor="duasOsPorFolha" className="text-sm">
                          2 OS por folha A4
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          Imprime duas cópias da OS na mesma folha para cortar ao meio
                        </p>
                      </div>
                      <Switch
                        id="duasOsPorFolha"
                        checked={layout.duas_os_por_folha ?? false}
                        onCheckedChange={() => handleToggle("duas_os_por_folha")}
                      />
                    </div>

                    {(layout.duas_os_por_folha ?? false) && (
                      <div className="flex items-center justify-between pl-4 border-l-2 border-muted">
                        <div className="space-y-0.5">
                          <Label htmlFor="duasOsOrientacao" className="text-sm">
                            Orientação
                          </Label>
                          <p className="text-xs text-muted-foreground">
                            Folha deitada ou em pé
                          </p>
                        </div>
                        <Select
                          value={layout.duas_os_orientacao ?? 'horizontal'}
                          onValueChange={(value: 'horizontal' | 'vertical') =>
                            setLayout({ ...layout, duas_os_orientacao: value })
                          }
                        >
                          <SelectTrigger className="w-40">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="horizontal">Horizontal (folha deitada)</SelectItem>
                            <SelectItem value="vertical">Vertical (folha em pé)</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <Separator />

              {/* Seções */}
              {is80mm ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <Eye className="h-4 w-4" />
                    Seções visíveis no cupom 80mm
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Escolha o que aparece na impressão. Menos seções = cupom mais curto.
                  </p>
                  {secoes80mm.map((secao) => (
                    <div key={secao.id} className="flex items-center justify-between">
                      <div className="space-y-0.5">
                        <Label htmlFor={`80mm-${secao.id}`} className="text-sm">
                          {secao.label}
                        </Label>
                        <p className="text-xs text-muted-foreground">{secao.desc}</p>
                      </div>
                      <Switch
                        id={`80mm-${secao.id}`}
                        checked={config80mm[secao.id] ?? true}
                        onCheckedChange={() => handleToggle80mm(secao.id)}
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <>
                  <div className="space-y-4">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <Image className="h-4 w-4" />
                      Logo da Loja
                    </div>

                    <div className="flex items-center justify-between">
                      <div className="space-y-0.5">
                        <Label htmlFor="logoImpressao" className="text-sm">
                          Mostrar logo na impressão
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          Exibe o logo da loja no cabeçalho da OS impressa
                        </p>
                      </div>
                      <Switch
                        id="logoImpressao"
                        checked={layout.mostrar_logo_impressao}
                        onCheckedChange={() => handleToggle("mostrar_logo_impressao")}
                      />
                    </div>

                    <div className="flex items-center justify-between">
                      <div className="space-y-0.5">
                        <Label htmlFor="logoWhatsapp" className="text-sm">
                          Mostrar logo no PDF (WhatsApp)
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          Inclui o logo da loja no PDF enviado via WhatsApp
                        </p>
                      </div>
                      <Switch
                        id="logoWhatsapp"
                        checked={layout.mostrar_logo_whatsapp}
                        onCheckedChange={() => handleToggle("mostrar_logo_whatsapp")}
                      />
                    </div>
                  </div>

                  <Separator />

                  <div className="space-y-4">
                    <div className="text-sm font-medium">Seções da OS</div>

                    <div className="flex items-center justify-between">
                      <div className="space-y-0.5">
                        <Label htmlFor="checklist" className="text-sm">Checklist de entrada</Label>
                        <p className="text-xs text-muted-foreground">Lista de verificação do dispositivo na entrada</p>
                      </div>
                      <Switch id="checklist" checked={layout.mostrar_checklist} onCheckedChange={() => handleToggle("mostrar_checklist")} />
                    </div>

                    <div className="flex items-center justify-between">
                      <div className="space-y-0.5">
                        <Label htmlFor="avarias" className="text-sm">Avarias visuais</Label>
                        <p className="text-xs text-muted-foreground">Mapa visual de avarias no dispositivo</p>
                      </div>
                      <Switch id="avarias" checked={layout.mostrar_avarias} onCheckedChange={() => handleToggle("mostrar_avarias")} />
                    </div>

                    <div className="flex items-center justify-between">
                      <div className="space-y-0.5">
                        <Label htmlFor="senha" className="text-sm">Senha de desbloqueio</Label>
                        <p className="text-xs text-muted-foreground">Exibe a senha/padrão de desbloqueio</p>
                      </div>
                      <Switch id="senha" checked={layout.mostrar_senha} onCheckedChange={() => handleToggle("mostrar_senha")} />
                    </div>

                    <div className="flex items-center justify-between">
                      <div className="space-y-0.5">
                        <Label htmlFor="assinaturas" className="text-sm">Assinaturas</Label>
                        <p className="text-xs text-muted-foreground">Área para assinaturas de entrada e saída</p>
                      </div>
                      <Switch id="assinaturas" checked={layout.mostrar_assinaturas} onCheckedChange={() => handleToggle("mostrar_assinaturas")} />
                    </div>

                    <div className="flex items-center justify-between">
                      <div className="space-y-0.5">
                        <Label htmlFor="termos" className="text-sm">Termo de garantia</Label>
                        <p className="text-xs text-muted-foreground">Exibe o termo de garantia do serviço</p>
                      </div>
                      <Switch id="termos" checked={layout.mostrar_termos_condicoes} onCheckedChange={() => handleToggle("mostrar_termos_condicoes")} />
                    </div>

                    <div className="flex items-center justify-between">
                      <div className="space-y-0.5">
                        <Label htmlFor="fotos-impressao" className="text-sm">Fotos do aparelho</Label>
                        <p className="text-xs text-muted-foreground">Já deixa marcada a opção "Incluir fotos na impressão" (A4 e PDF; até 6 fotos)</p>
                      </div>
                      <Switch id="fotos-impressao" checked={!!layout.mostrar_fotos_impressao} onCheckedChange={() => handleToggle("mostrar_fotos_impressao")} />
                    </div>
                  </div>
                </>
              )}

              {/* Vale para A4, 80mm, PDF e recibo: fica fora da escolha de formato. */}
              <Separator />
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <Label htmlFor="juntar-peca-recibo" className="text-sm">{t("layoutOS.juntarPecaTitulo")}</Label>
                  <p className="text-xs text-muted-foreground">{t("layoutOS.juntarPecaDescricao")}</p>
                </div>
                <Switch
                  id="juntar-peca-recibo"
                  checked={layout.juntar_peca_separada_recibo === true}
                  onCheckedChange={() => handleToggle("juntar_peca_separada_recibo")}
                />
              </div>
            </div>

            {/* Right side - Preview 80mm only (A4 previews ficam no seletor acima) */}
            {is80mm && (
              <div className="flex-shrink-0 pt-4 flex justify-center md:justify-start">
                <Preview80mm
                  config={config80mm}
                  nomeLoja={config?.nome_loja || "Minha Loja"}
                />
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-4 border-t">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={handleSalvar} disabled={salvando}>
            <Save className="h-4 w-4 mr-2" />
            {salvando ? "Salvando..." : "Salvar"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
