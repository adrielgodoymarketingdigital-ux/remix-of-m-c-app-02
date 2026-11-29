import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Copy, ExternalLink, FileText, Info, Link2, Loader2, MessageSquare, RotateCcw, Save, Smartphone, Store, User, type LucideIcon } from "lucide-react";
import { FaWhatsapp } from "react-icons/fa";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { PreviaWhatsAppAvaliacao } from "@/components/marketing/PreviaWhatsAppAvaliacao";
import { buscarConfiguracaoLojaPorEmpresa } from "@/hooks/useConfiguracaoLoja";
import { cn } from "@/lib/utils";
import {
  CABECALHO_CARD_MOBILE,
  CARD_MOBILE,
  DESCRICAO_CARD_MOBILE,
  GRADIENTE_AZUL_MOBILE,
  ICONE_CARD_MOBILE,
  TITULO_CARD_MOBILE,
} from "@/components/marketing/estiloMobile";
import type { ConfiguracaoLoja } from "@/types/configuracao-loja";
import {
  CHAVE_ATIVO_AVALIACAO,
  CHAVE_LINK_AVALIACAO,
  CHAVE_MENSAGEM_AVALIACAO,
  MENSAGEM_AVALIACAO_PADRAO,
  VARIAVEIS_AVALIACAO,
  lerConfigAvaliacaoGoogle,
  montarMensagemAvaliacao,
  validarLinkAvaliacaoGoogle,
} from "@/lib/marketing/avaliacaoGoogle";

interface CardConfigAvaliacaoGoogleProps {
  config: ConfiguracaoLoja | null;
  atualizarConfiguracao: (dados: Partial<ConfiguracaoLoja>) => Promise<boolean>;
  /** Recarrega a configuração depois de salvar. */
  aoSalvar: () => Promise<void> | void;
}

const LINK_EXEMPLO = "https://g.page/r/sua-loja/review";

/** Ícone de cada chip de variável (chave = nome entre as chaves duplas). */
const ICONE_VARIAVEL: Record<string, LucideIcon> = {
  cliente: User,
  loja: Store,
  numero_os: FileText,
  dispositivo: Smartphone,
  link_avaliacao: Link2,
};

const PASSOS_COMO_PEGAR = ["avaliacao.passo1", "avaliacao.passo2", "avaliacao.passo3"] as const;

export function CardConfigAvaliacaoGoogle({ config, atualizarConfiguracao, aoSalvar }: CardConfigAvaliacaoGoogleProps) {
  const { t } = useTranslation("marketing");
  const salvo = useMemo(() => lerConfigAvaliacaoGoogle(config?.mensagens_whatsapp_os), [config]);

  const [link, setLink] = useState("");
  const [ativo, setAtivo] = useState(true);
  const [mensagem, setMensagem] = useState(MENSAGEM_AVALIACAO_PADRAO);
  const [mostrarErro, setMostrarErro] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const inputLinkRef = useRef<HTMLInputElement>(null);

  // Preenche com o que está salvo sempre que a configuração (re)carrega.
  useEffect(() => {
    setLink(salvo.link);
    setAtivo(salvo.ativo);
    setMensagem(salvo.mensagem || MENSAGEM_AVALIACAO_PADRAO);
    setMostrarErro(false);
  }, [salvo]);

  const validacao = useMemo(() => validarLinkAvaliacaoGoogle(link), [link]);
  const linkValido = "url" in validacao ? validacao.url : null;
  // "in" em vez de .ok: sem strictNullChecks o TS não estreita pela flag.
  const motivoErro = "motivo" in validacao ? validacao.motivo : null;
  const erroLink = motivoErro && motivoErro !== "vazio" ? t(`avaliacao.erros.${motivoErro}`) : null;

  const nomeLojaPrevia = config?.nome_loja || t("avaliacao.exemploLoja");
  const linkPrevia = linkValido ?? LINK_EXEMPLO;
  const previa = montarMensagemAvaliacao(mensagem, {
    cliente: t("avaliacao.exemploCliente"),
    loja: nomeLojaPrevia,
    link: linkPrevia,
    numeroOS: "000125",
    dispositivo: t("avaliacao.exemploDispositivo"),
  });

  const inserirVariavel = (variavel: string) => {
    const el = textareaRef.current;
    const inicio = el?.selectionStart ?? mensagem.length;
    const fim = el?.selectionEnd ?? mensagem.length;
    const novo = mensagem.slice(0, inicio) + variavel + mensagem.slice(fim);
    setMensagem(novo);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      const pos = inicio + variavel.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const testarLink = () => {
    // Só o link validado (https + host do Google) é aberto.
    if (!linkValido) return;
    window.open(linkValido, "_blank", "noopener,noreferrer");
  };

  // Botão de copiar dentro do campo (só no celular). Copia só o link validado.
  const copiarLink = async () => {
    if (!linkValido) return;
    try {
      await navigator.clipboard.writeText(linkValido);
      toast.success(t("avaliacao.linkCopiado"));
    } catch {
      // Área de transferência bloqueada: deixa o texto selecionado para copiar à mão.
      inputLinkRef.current?.focus();
      inputLinkRef.current?.select();
      toast.error(t("avaliacao.erroCopiar"));
    }
  };

  const handleSalvar = async () => {
    const vazio = !link.trim();
    if (!vazio && !linkValido) {
      setMostrarErro(true);
      toast.error(t("avaliacao.linkInvalidoSalvar"));
      return;
    }
    const linkParaGravar = vazio ? "" : (linkValido as string);
    // Mensagem igual à padrão grava vazia: segue a padrão se ela mudar.
    const mensagemParaGravar = mensagem.trim() === MENSAGEM_AVALIACAO_PADRAO ? "" : mensagem;
    const ativoParaGravar = ativo ? "1" : "0";

    setSalvando(true);
    try {
      // Grava só as chaves marketing_*; atualizarConfiguracao mescla sobre o valor
      // do banco (modelos de status e os_tracking ficam intactos).
      const ok = await atualizarConfiguracao({
        mensagens_whatsapp_os: {
          [CHAVE_LINK_AVALIACAO]: linkParaGravar,
          [CHAVE_MENSAGEM_AVALIACAO]: mensagemParaGravar,
          [CHAVE_ATIVO_AVALIACAO]: ativoParaGravar,
        },
      });
      if (!ok) {
        toast.error(t("avaliacao.salvoErro"));
        return;
      }
      // UPDATE barrado por RLS não dá erro (0 linhas): confere relendo do banco.
      const relida = await buscarConfiguracaoLojaPorEmpresa(null);
      const gravado = lerConfigAvaliacaoGoogle(relida?.mensagens_whatsapp_os);
      const conferiu = gravado.link === linkParaGravar && gravado.mensagem === mensagemParaGravar && gravado.ativo === ativo;
      if (!conferiu) {
        toast.error(t("avaliacao.salvoSemPermissao"));
        return;
      }
      setLink(linkParaGravar);
      toast.success(t("avaliacao.salvoSucesso"));
      await aoSalvar();
    } catch {
      toast.error(t("avaliacao.salvoErro"));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="grid items-start gap-6 min-[1250px]:grid-cols-[minmax(0,1.35fr)_minmax(340px,0.85fr)]">
      <Card className={cn("overflow-hidden rounded-2xl", CARD_MOBILE)}>
        <CardHeader className={cn("border-b p-4 sm:p-6", CABECALHO_CARD_MOBILE)}>
          <div className="flex items-center gap-3 sm:gap-4">
            <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary", ICONE_CARD_MOBILE)}>
              <Link2 className="h-5 w-5 max-sm:h-6 max-sm:w-6" aria-hidden="true" />
            </span>
            <div className="min-w-0 space-y-1">
              <CardTitle className={cn("text-lg", TITULO_CARD_MOBILE)}>{t("avaliacao.configTitulo")}</CardTitle>
              <CardDescription className={DESCRICAO_CARD_MOBILE}>{t("avaliacao.configDescricao")}</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-6 p-4 pt-5 sm:p-6 max-sm:pt-[19px]">
          {/* a) Link */}
          <div className="space-y-2">
            <Label htmlFor="link-avaliacao-google" className="font-semibold max-sm:text-xs max-sm:font-bold">{t("avaliacao.campoLink")}</Label>
            <div className="flex flex-col gap-2 sm:flex-row max-sm:gap-[11px]">
              <div className="relative flex-1">
                <ExternalLink className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground max-sm:hidden" aria-hidden="true" />
                <Link2 className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground sm:hidden" aria-hidden="true" />
                <Input
                  id="link-avaliacao-google"
                  ref={inputLinkRef}
                  inputMode="url"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={t("avaliacao.placeholderLink")}
                  value={link}
                  maxLength={600}
                  onChange={(e) => setLink(e.target.value)}
                  onBlur={() => setMostrarErro(true)}
                  aria-invalid={mostrarErro && !!erroLink}
                  className="h-11 rounded-lg bg-muted/30 pl-10 max-sm:h-[52px] max-sm:rounded-[11px] max-sm:border-primary/20 max-sm:bg-primary/[0.03] max-sm:pr-[54px] max-sm:text-ellipsis"
                />
                <button
                  type="button"
                  onClick={copiarLink}
                  disabled={!linkValido}
                  aria-label={t("avaliacao.copiarLink")}
                  title={t("avaliacao.copiarLink")}
                  className="absolute right-1 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-[9px] bg-primary/10 text-primary transition-colors hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40 sm:hidden"
                >
                  <Copy className="h-[18px] w-[18px]" aria-hidden="true" />
                </button>
              </div>
              <Button type="button" variant="outline" onClick={testarLink} disabled={!linkValido} className={cn("h-11 shrink-0 gap-2 rounded-lg font-semibold max-sm:h-12 max-sm:gap-[9px] max-sm:rounded-[10px] max-sm:text-[13px] max-sm:font-bold max-sm:hover:text-white max-sm:hover:brightness-110", GRADIENTE_AZUL_MOBILE)}>
                <ExternalLink className="h-4 w-4 max-sm:h-[18px] max-sm:w-[18px]" />
                {t("avaliacao.testarLink")}
              </Button>
            </div>
            {mostrarErro && erroLink && <p className="text-sm text-destructive">{erroLink}</p>}

            <div className="mt-3 rounded-xl border border-primary/15 bg-primary/5 p-4 text-sm max-sm:mt-[17px] max-sm:rounded-[14px] max-sm:border-primary/20 max-sm:bg-gradient-to-br max-sm:from-primary/[0.07] max-sm:to-primary/[0.13] max-sm:px-3.5 max-sm:pb-3.5 max-sm:pt-[17px]">
              <p className="mb-2 flex items-center gap-2 font-semibold text-foreground max-sm:mb-[17px] max-sm:gap-[9px] max-sm:font-extrabold max-sm:text-[#0753c7] max-sm:dark:text-primary">
                <Info className="h-4 w-4 shrink-0 text-primary max-sm:h-5 max-sm:w-5 max-sm:text-current" aria-hidden="true" />
                {t("avaliacao.comoPegarTitulo")}
              </p>
              {/* No celular: círculos numerados ligados por uma linha (o número da lista vem do <ol>). */}
              <ol className="list-decimal space-y-1 pl-11 text-muted-foreground max-sm:list-none max-sm:space-y-0 max-sm:pl-0">
                {PASSOS_COMO_PEGAR.map((chave, i) => {
                  const ultimo = i === PASSOS_COMO_PEGAR.length - 1;
                  return (
                    <li key={chave} className={cn("relative max-sm:flex max-sm:gap-3", !ultimo && "max-sm:pb-[15px]")}>
                      {!ultimo && <span aria-hidden="true" className="absolute bottom-0 left-[15px] top-[31px] w-0.5 bg-primary/35 sm:hidden" />}
                      <span aria-hidden="true" className="relative z-[1] hidden h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#39baff] to-[#1067e9] text-sm font-extrabold text-white max-sm:grid">
                        {i + 1}
                      </span>
                      <span className={cn("max-sm:flex-1 max-sm:pb-[13px] max-sm:pt-1 max-sm:text-xs max-sm:leading-[1.55] max-sm:text-foreground/85", !ultimo && "max-sm:border-b max-sm:border-primary/20")}>
                        {t(chave)}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          </div>

          {/* b) Liga/desliga */}
          <div className="flex items-center gap-3 border-t pt-5 sm:gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#25D366]/15">
              <FaWhatsapp className="h-6 w-6 text-[#1DA851]" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 space-y-0.5">
              <Label htmlFor="oferecer-avaliacao-entrega" className="text-sm font-semibold leading-snug">{t("avaliacao.oferecerTitulo")}</Label>
              <p className="text-xs text-muted-foreground">{t("avaliacao.oferecerDescricao")}</p>
            </div>
            <Switch id="oferecer-avaliacao-entrega" checked={ativo} onCheckedChange={setAtivo} className="shrink-0" />
          </div>

          {/* c) Mensagem */}
          <div className="space-y-3 border-t pt-5">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <MessageSquare className="h-[18px] w-[18px]" aria-hidden="true" />
              </span>
              <div className="min-w-0 space-y-0.5">
                <Label htmlFor="mensagem-avaliacao" className="font-semibold">{t("avaliacao.mensagemTitulo")}</Label>
                <p className="text-xs text-muted-foreground">{t("avaliacao.mensagemDescricao")}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {VARIAVEIS_AVALIACAO.map((v) => {
                const nome = v.slice(2, -2);
                const IconeVariavel = ICONE_VARIAVEL[nome] ?? Link2;
                return (
                  <button
                    key={v}
                    type="button"
                    onClick={() => inserirVariavel(v)}
                    title={v}
                    className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1.5 max-sm:px-3.5 text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-primary/5 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
                  >
                    <IconeVariavel className="h-3.5 w-3.5" aria-hidden="true" />
                    {t(`avaliacao.variaveis.${nome}`)}
                  </button>
                );
              })}
            </div>
            <Textarea
              id="mensagem-avaliacao"
              ref={textareaRef}
              value={mensagem}
              onChange={(e) => setMensagem(e.target.value)}
              rows={5}
              maxLength={450}
              className="resize-y rounded-xl bg-muted/30 leading-relaxed"
            />
          </div>

          {/* d) Restaurar + Salvar */}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
            <Button type="button" variant="ghost" className="gap-2 self-start text-muted-foreground hover:text-foreground max-sm:h-11" onClick={() => setMensagem(MENSAGEM_AVALIACAO_PADRAO)}>
              <RotateCcw className="h-4 w-4" />
              {t("avaliacao.restaurarPadrao")}
            </Button>
            <Button type="button" onClick={handleSalvar} disabled={salvando || !config} className="h-11 gap-2 rounded-lg px-6 font-semibold">
              {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {salvando ? t("avaliacao.salvando") : t("avaliacao.salvarAlteracoes")}
            </Button>
          </div>
        </CardContent>
      </Card>

      <PreviaWhatsAppAvaliacao
        texto={previa}
        link={linkPrevia}
        nomeLoja={nomeLojaPrevia}
        logoUrl={config?.logo_url}
      />
    </div>
  );
}
