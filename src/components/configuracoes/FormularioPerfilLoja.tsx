import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormDescription,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { ConfiguracaoLoja } from "@/types/configuracao-loja";
import { useToast } from "@/hooks/use-toast";
import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  aplicarMascaraCNPJ,
  aplicarMascaraCPF,
  aplicarMascaraCEP,
  aplicarMascaraTelefone,
  removerMascara,
} from "@/lib/mascaras";
import { buscarCEP } from "@/lib/buscarCEP";
import { PreviaDadosCnpj } from "@/components/fiscal/PreviaDadosCnpj";
import { useConsultaCnpj } from "@/hooks/useConsultaCnpj";
import { useMercado } from "@/hooks/useMercado";
import { cnpjValido, soDigitosCnpj } from "@/lib/fiscal/cnpj";
import {
  alternarSelecao,
  buscarPrevia,
  confirmarPrevia,
  previaLoja,
  type CampoLoja,
  type EstadoBusca,
} from "@/lib/fiscal/consultaCnpj";
import {
  AtSign,
  Building2,
  ChevronDown,
  Contact,
  Facebook,
  FileText,
  Globe,
  Hash,
  Home,
  IdCard,
  Instagram,
  Landmark,
  ListPlus,
  Loader2,
  Mail,
  Map as MapIcon,
  MapPin,
  MapPinned,
  MessageCircle,
  Phone,
  Save,
  Search,
  Signpost,
  Store,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  criarResolverPerfil,
  dadosPerfilParaSalvar,
  tipoDocumentoInicial,
  type FormPerfilLoja,
} from "@/lib/configuracaoLoja/perfilLojaForm";
import type { TipoDocumentoLoja } from "@/lib/documentoLoja";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";

// Mensagens de validação no idioma da tela (perfil.validacao.* do namespace "configuracoes").
// O schema depende do tipo de documento (CNPJ = regras de antes; CPF = razão social opcional).
type FormData = FormPerfilLoja;

// ── Só visual (layout-configuracoes). Locais desta tela: Input/Card do shadcn intocados ──
const CARTAO = "rounded-2xl shadow-sm";
const CAMPO = "h-11 rounded-lg pl-10 focus-visible:ring-2 focus-visible:ring-primary/25 focus-visible:ring-offset-0 focus-visible:border-primary";

/** Cabeçalho de cartão: ícone azul em quadrado arredondado, título e subtítulo. */
function CabecalhoCartao({ icone: Icone, titulo, subtitulo, children }: { icone: LucideIcon; titulo: string; subtitulo: string; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-3.5 px-5 pt-5 sm:px-6 sm:pt-6">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
        <Icone className="h-5 w-5" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1 text-left">
        <h3 className="text-base font-bold leading-tight sm:text-[17px]">{titulo}</h3>
        <p className="mt-1 text-xs font-normal text-muted-foreground">{subtitulo}</p>
      </div>
      {children}
    </div>
  );
}

/** Ícone à esquerda do campo. O FormControl continua envolvendo o Input (id/aria do form). */
function ComIcone({ icone: Icone, children }: { icone: LucideIcon; children: ReactNode }) {
  return (
    <div className="relative">
      <Icone className="pointer-events-none absolute left-3.5 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      {children}
    </div>
  );
}

interface FormularioPerfilLojaProps {
  configuracao: ConfiguracaoLoja | null;
  onSalvar: (dados: Partial<ConfiguracaoLoja>) => Promise<boolean>;
}

export function FormularioPerfilLoja({
  configuracao,
  onSalvar,
}: FormularioPerfilLojaProps) {
  const { toast } = useToast();
  const { t } = useTranslation("configuracoes");
  // Resolver lê o tipo do próprio formulário a cada validação (troca CNPJ/CPF sem remontar).
  const resolver = useMemo(() => criarResolverPerfil((k) => t(k)), [t]);
  const [buscandoCEP, setBuscandoCEP] = useState(false);
  const [dadosOpcionaisAberto, setDadosOpcionaisAberto] = useState(false);
  // Busca por CNPJ (só onde há CNPJ: mercado Brasil). Só preenche o formulário;
  // grava no "Salvar" de sempre, com as mesmas regras de hoje.
  const { capacidades } = useMercado();
  const consultaCnpj = useConsultaCnpj();
  const [buscaCnpj, setBuscaCnpj] = useState<EstadoBusca>({ fase: "ocioso" });

  const form = useForm<FormData>({
    resolver,
    defaultValues: {
      tipo_documento: tipoDocumentoInicial(configuracao),
      nome_loja: configuracao?.nome_loja || "",
      razao_social: configuracao?.razao_social || "",
      cnpj: configuracao?.cnpj || "",
      cpf: configuracao?.cpf ? aplicarMascaraCPF(configuracao.cpf) : "",
      cep: configuracao?.cep || "",
      logradouro: configuracao?.logradouro || "",
      numero: configuracao?.numero || "",
      complemento: configuracao?.complemento || "",
      bairro: configuracao?.bairro || "",
      cidade: configuracao?.cidade || "",
      estado: configuracao?.estado || "",
      telefone: configuracao?.telefone || "",
      whatsapp: configuracao?.whatsapp || "",
      email: configuracao?.email || "",
      inscricao_estadual: configuracao?.inscricao_estadual || "",
      inscricao_municipal: configuracao?.inscricao_municipal || "",
      site: configuracao?.site || "",
      horario_funcionamento: configuracao?.horario_funcionamento || "",
      instagram: configuracao?.instagram || "",
      facebook: configuracao?.facebook || "",
    },
  });

  const handleBuscarCEP = async () => {
    const cep = form.getValues("cep");
    const cepLimpo = removerMascara(cep);

    if (cepLimpo.length !== 8) {
      toast({
        title: t("perfil.cepInvalido"),
        description: t("perfil.cepInvalidoDescricao"),
        variant: "destructive",
      });
      return;
    }

    setBuscandoCEP(true);
    const dados = await buscarCEP(cepLimpo);
    setBuscandoCEP(false);

    if (dados) {
      form.setValue("logradouro", dados.logradouro);
      form.setValue("bairro", dados.bairro);
      form.setValue("cidade", dados.cidade);
      form.setValue("estado", dados.estado);
      toast({
        title: t("perfil.cepEncontrado"),
        description: t("perfil.cepEncontradoDescricao"),
      });
    } else {
      toast({
        title: t("perfil.cepNaoEncontrado"),
        description: t("perfil.cepNaoEncontradoDescricao"),
        variant: "destructive",
      });
    }
  };

  const tipoDocumento: TipoDocumentoLoja = form.watch("tipo_documento") === "cpf" ? "cpf" : "cnpj";
  const ehCpf = tipoDocumento === "cpf";
  const cnpjDigitado = form.watch("cnpj") ?? "";
  const podeBuscarCnpj = !ehCpf && capacidades.temFiscal && cnpjValido(cnpjDigitado);

  const trocarTipoDocumento = (novo: TipoDocumentoLoja) => {
    form.setValue("tipo_documento", novo, { shouldDirty: true });
    setBuscaCnpj({ fase: "ocioso" });
    // Limpa os erros do tipo anterior (ex.: "Razão social é obrigatória" ao ir para CPF).
    form.clearErrors(["cnpj", "cpf", "razao_social"]);
  };

  const handleBuscarCNPJ = async () => {
    if (!podeBuscarCnpj) return;
    setBuscaCnpj({ fase: "ocioso" });
    const proximo = await buscarPrevia(
      soDigitosCnpj(cnpjDigitado),
      (c) => consultaCnpj.mutateAsync(c),
      (dados) => previaLoja(form.getValues(), dados),
    );
    setBuscaCnpj(proximo);
  };

  const handleAplicarCNPJ = async () => {
    await confirmarPrevia(buscaCnpj, async (escolha) => {
      for (const [campo, valor] of Object.entries(escolha.loja) as [CampoLoja, string][]) {
        const comMascara = campo === "cep" ? aplicarMascaraCEP(valor) : valor;
        form.setValue(campo, comMascara, { shouldDirty: true, shouldValidate: true });
      }
      return true;
    });
    setBuscaCnpj({ fase: "ocioso" });
    toast({ title: t("perfil.cnpjAplicado"), description: t("perfil.cnpjAplicadoDescricao") });
  };

  const onSubmit = async (data: FormData) => {
    const dadosParaSalvar = dadosPerfilParaSalvar(data, configuracao);

    const sucesso = await onSalvar(dadosParaSalvar);

    if (sucesso) {
      toast({
        title: t("perfil.salvos"),
        description: t("perfil.salvosDescricao"),
      });
    } else {
      toast({
        title: t("perfil.erroSalvar"),
        description: t("perfil.erroSalvarDescricao"),
        variant: "destructive",
      });
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
        {/* Dados Básicos */}
        <Card className={CARTAO}>
          <CabecalhoCartao icone={Contact} titulo={t("perfil.dadosBasicos")} subtitulo={t("perfil.dadosBasicosSub")} />
          <CardContent className="px-5 pb-6 pt-5 sm:px-6">
            <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2 2xl:grid-cols-3">
              <FormField
                control={form.control}
                name="nome_loja"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("perfil.nomeLoja")}</FormLabel>
                    <ComIcone icone={Store}>
                      <FormControl>
                        <Input {...field} placeholder={t("perfil.nomeLojaPlaceholder")} className={CAMPO} />
                      </FormControl>
                    </ComIcone>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="razao_social"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{ehCpf ? t("perfil.nomeCompleto") : t("perfil.razaoSocial")}</FormLabel>
                    <ComIcone icone={Building2}>
                      <FormControl>
                        <Input
                          {...field}
                          value={field.value ?? ""}
                          placeholder={ehCpf ? t("perfil.nomeCompletoPlaceholder") : t("perfil.razaoSocialPlaceholder")}
                          className={CAMPO}
                        />
                      </FormControl>
                    </ComIcone>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="tipo_documento"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("perfil.tipoDocumento")}</FormLabel>
                    <Select value={field.value} onValueChange={(v) => trocarTipoDocumento(v === "cpf" ? "cpf" : "cnpj")}>
                      <FormControl>
                        <SelectTrigger className="h-11 rounded-lg" data-testid="perfil-tipo-documento">
                          <SelectValue>{ehCpf ? t("perfil.tipoDocumentoCpf") : t("perfil.tipoDocumentoCnpj")}</SelectValue>
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="cnpj">{t("perfil.tipoDocumentoCnpj")}</SelectItem>
                        <SelectItem value="cpf">{t("perfil.tipoDocumentoCpf")}</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {ehCpf ? (
              <FormField
                key="cpf"
                control={form.control}
                name="cpf"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("perfil.cpf")}</FormLabel>
                    <ComIcone icone={IdCard}>
                      <FormControl>
                        <Input
                          {...field}
                          value={field.value ?? ""}
                          inputMode="numeric"
                          placeholder="000.000.000-00"
                          className={CAMPO}
                          data-testid="perfil-cpf"
                          onChange={(e) => field.onChange(aplicarMascaraCPF(e.target.value))}
                        />
                      </FormControl>
                    </ComIcone>
                    <FormMessage />
                  </FormItem>
                )}
              />
              ) : (
              <FormField
                key="cnpj"
                control={form.control}
                name="cnpj"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("perfil.cnpj")}</FormLabel>
                    <div className="flex gap-2.5">
                      <div className="min-w-0 flex-1">
                        <ComIcone icone={IdCard}>
                          <FormControl>
                            <Input
                              {...field}
                              placeholder="00.000.000/0000-00"
                              className={CAMPO}
                              onChange={(e) => {
                                field.onChange(aplicarMascaraCNPJ(e.target.value));
                                if (buscaCnpj.fase !== "ocioso") setBuscaCnpj({ fase: "ocioso" });
                              }}
                            />
                          </FormControl>
                        </ComIcone>
                      </div>
                      {capacidades.temFiscal && (
                        <Button
                          type="button"
                          variant="outline"
                          className="h-11 shrink-0 rounded-lg px-4"
                          onClick={() => void handleBuscarCNPJ()}
                          disabled={!podeBuscarCnpj || consultaCnpj.isPending}
                          title={t("perfil.buscarDadosCnpjDica")}
                        >
                          {consultaCnpj.isPending ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Search className="h-4 w-4" />
                          )}
                          {t("perfil.buscarDadosCnpj")}
                        </Button>
                      )}
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />
              )}
            </div>
            {buscaCnpj.fase === "erro" && (
              <p className="mt-4 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive" role="alert">
                {buscaCnpj.mensagem}
              </p>
            )}
            {buscaCnpj.fase === "previa" && (
              <div className="mt-4">
                <PreviaDadosCnpj
                  dados={buscaCnpj.dados}
                  itens={buscaCnpj.itens}
                  selecionados={buscaCnpj.selecionados}
                  onAlternar={(chave) =>
                    setBuscaCnpj((b) => (b.fase === "previa" ? { ...b, selecionados: alternarSelecao(b.selecionados, chave) } : b))}
                  onAplicar={() => void handleAplicarCNPJ()}
                  onCancelar={() => setBuscaCnpj({ fase: "ocioso" })}
                  textoAplicar={t("perfil.aplicarNoFormulario")}
                />
              </div>
            )}
          </CardContent>
        </Card>

        {/* Endereço */}
        <Card className={CARTAO}>
          <CabecalhoCartao icone={MapPin} titulo={t("perfil.endereco")} subtitulo={t("perfil.enderecoSub")} />
          <CardContent className="px-5 pb-6 pt-5 sm:px-6">
            <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-6">
              <div className="flex gap-2.5 md:col-span-6 2xl:col-span-2">
                <FormField
                  control={form.control}
                  name="cep"
                  render={({ field }) => (
                    <FormItem className="flex-1">
                      <FormLabel>{t("perfil.cep")}</FormLabel>
                      <ComIcone icone={MapPinned}>
                        <FormControl>
                          <Input
                            {...field}
                            placeholder="00000-000"
                            className={CAMPO}
                            onChange={(e) =>
                              field.onChange(aplicarMascaraCEP(e.target.value))
                            }
                          />
                        </FormControl>
                      </ComIcone>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className="flex items-end">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 rounded-lg px-4"
                    onClick={handleBuscarCEP}
                    disabled={buscandoCEP}
                  >
                    {buscandoCEP ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Search className="h-4 w-4" />
                    )}
                    {t("perfil.buscar")}
                  </Button>
                </div>
              </div>

              <FormField
                control={form.control}
                name="logradouro"
                render={({ field }) => (
                  <FormItem className="md:col-span-4 2xl:col-span-3">
                    <FormLabel>{t("perfil.logradouro")}</FormLabel>
                    <ComIcone icone={Signpost}>
                      <FormControl>
                        <Input {...field} placeholder={t("perfil.logradouroPlaceholder")} className={CAMPO} />
                      </FormControl>
                    </ComIcone>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="numero"
                render={({ field }) => (
                  <FormItem className="md:col-span-2 2xl:col-span-1">
                    <FormLabel>{t("perfil.numero")}</FormLabel>
                    <ComIcone icone={Hash}>
                      <FormControl>
                        <Input {...field} placeholder="123" className={CAMPO} />
                      </FormControl>
                    </ComIcone>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="complemento"
                render={({ field }) => (
                  <FormItem className="md:col-span-4 2xl:col-span-2">
                    <FormLabel>{t("perfil.complemento")}</FormLabel>
                    <ComIcone icone={Home}>
                      <FormControl>
                        <Input {...field} placeholder={t("perfil.complementoPlaceholder")} className={CAMPO} />
                      </FormControl>
                    </ComIcone>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="bairro"
                render={({ field }) => (
                  <FormItem className="md:col-span-2 2xl:col-span-2">
                    <FormLabel>{t("perfil.bairro")}</FormLabel>
                    <ComIcone icone={MapPin}>
                      <FormControl>
                        <Input {...field} placeholder={t("perfil.bairroPlaceholder")} className={CAMPO} />
                      </FormControl>
                    </ComIcone>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="cidade"
                render={({ field }) => (
                  <FormItem className="md:col-span-4 2xl:col-span-1">
                    <FormLabel>{t("perfil.cidade")}</FormLabel>
                    <ComIcone icone={Landmark}>
                      <FormControl>
                        <Input {...field} placeholder={t("perfil.cidadePlaceholder")} className={CAMPO} />
                      </FormControl>
                    </ComIcone>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="estado"
                render={({ field }) => (
                  <FormItem className="md:col-span-2 2xl:col-span-1">
                    <FormLabel>{t("perfil.estado")}</FormLabel>
                    <ComIcone icone={MapIcon}>
                      <FormControl>
                        <Input
                          {...field}
                          placeholder="SP"
                          maxLength={2}
                          className={CAMPO}
                          onChange={(e) =>
                            field.onChange(e.target.value.toUpperCase())
                          }
                        />
                      </FormControl>
                    </ComIcone>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
          </CardContent>
        </Card>

        {/* Contatos */}
        <Card className={CARTAO}>
          <CabecalhoCartao icone={Phone} titulo={t("perfil.contatos")} subtitulo={t("perfil.contatosSub")} />
          <CardContent className="px-5 pb-6 pt-5 sm:px-6">
            <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2 2xl:grid-cols-3">
              <FormField
                control={form.control}
                name="telefone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("perfil.telefone")}</FormLabel>
                    <ComIcone icone={Phone}>
                      <FormControl>
                        <Input
                          {...field}
                          placeholder="(00) 0000-0000"
                          className={CAMPO}
                          onChange={(e) =>
                            field.onChange(aplicarMascaraTelefone(e.target.value))
                          }
                        />
                      </FormControl>
                    </ComIcone>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="whatsapp"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>WhatsApp</FormLabel>
                    <ComIcone icone={MessageCircle}>
                      <FormControl>
                        <Input
                          {...field}
                          placeholder="(00) 00000-0000"
                          className={CAMPO}
                          onChange={(e) =>
                            field.onChange(aplicarMascaraTelefone(e.target.value))
                          }
                        />
                      </FormControl>
                    </ComIcone>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem className="md:col-span-2 2xl:col-span-1">
                    <FormLabel>{t("perfil.email")}</FormLabel>
                    <ComIcone icone={Mail}>
                      <FormControl>
                        <Input {...field} type="email" placeholder={t("perfil.emailPlaceholder")} className={CAMPO} />
                      </FormControl>
                    </ComIcone>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
          </CardContent>
        </Card>

        {/* Dados Opcionais */}
        <Collapsible
          open={dadosOpcionaisAberto}
          onOpenChange={setDadosOpcionaisAberto}
        >
          <Card className={CARTAO}>
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="w-full rounded-2xl pb-5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:pb-6"
              >
                <CabecalhoCartao
                  icone={ListPlus}
                  titulo={t("perfil.dadosOpcionais")}
                  subtitulo={t("perfil.dadosOpcionaisSub")}
                >
                  <span className="flex shrink-0 items-center gap-1.5 text-sm text-muted-foreground">
                    {dadosOpcionaisAberto ? t("perfil.ocultar") : t("perfil.mostrar")}
                    <ChevronDown
                      className={cn("h-4 w-4 transition-transform", dadosOpcionaisAberto && "rotate-180")}
                      aria-hidden="true"
                    />
                  </span>
                </CabecalhoCartao>
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <CardContent className="px-5 pb-6 pt-0 sm:px-6">
                <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2 2xl:grid-cols-3">
                  <FormField
                    control={form.control}
                    name="inscricao_estadual"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("perfil.inscricaoEstadual")}</FormLabel>
                        <ComIcone icone={FileText}>
                          <FormControl>
                            <Input {...field} placeholder="000.000.000.000" className={CAMPO} />
                          </FormControl>
                        </ComIcone>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="inscricao_municipal"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("perfil.inscricaoMunicipal")}</FormLabel>
                        <ComIcone icone={FileText}>
                          <FormControl>
                            <Input {...field} placeholder="000000" className={CAMPO} />
                          </FormControl>
                        </ComIcone>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="site"
                    render={({ field }) => (
                      <FormItem className="md:col-span-2 2xl:col-span-1">
                        <FormLabel>{t("perfil.site")}</FormLabel>
                        <ComIcone icone={Globe}>
                          <FormControl>
                            <Input {...field} placeholder={t("perfil.sitePlaceholder")} className={CAMPO} />
                          </FormControl>
                        </ComIcone>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="horario_funcionamento"
                    render={({ field }) => (
                      <FormItem className="md:col-span-2 2xl:col-span-3">
                        <FormLabel>{t("perfil.horario")}</FormLabel>
                        <FormControl>
                          <Textarea
                            {...field}
                            placeholder={t("perfil.horarioPlaceholder")}
                            rows={3}
                            className="rounded-lg focus-visible:ring-2 focus-visible:ring-primary/25 focus-visible:ring-offset-0 focus-visible:border-primary"
                          />
                        </FormControl>
                        <FormDescription>
                          {t("perfil.horarioAjuda")}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="instagram"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Instagram</FormLabel>
                        <ComIcone icone={Instagram}>
                          <FormControl>
                            <Input {...field} placeholder={t("perfil.instagramPlaceholder")} className={CAMPO} />
                          </FormControl>
                        </ComIcone>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="facebook"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Facebook</FormLabel>
                        <ComIcone icone={Facebook}>
                          <FormControl>
                            <Input {...field} placeholder={t("perfil.facebookPlaceholder")} className={CAMPO} />
                          </FormControl>
                        </ComIcone>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </CardContent>
            </CollapsibleContent>
          </Card>
        </Collapsible>

        <div className="flex justify-end pt-1">
          <Button
            type="submit"
            size="lg"
            className="h-11 gap-2 rounded-lg bg-[linear-gradient(110deg,#246BFF,#079FD0)] px-6 text-white shadow-[0_5px_15px_rgba(36,107,255,0.18)] hover:brightness-105"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            {t("perfil.salvarAlteracoes")}
          </Button>
        </div>
      </form>
    </Form>
  );
}
