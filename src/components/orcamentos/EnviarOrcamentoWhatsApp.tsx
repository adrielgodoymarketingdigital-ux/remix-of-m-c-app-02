// Enviar o orçamento pelo WhatsApp: botão (linha da tabela, cartão do celular e
// Visualizar) + diálogo curto com o número, a prévia da mensagem e o envio.
//
// O wa.me não anexa arquivo. Por isso:
//  - celular com navigator.canShare({files}) → menu nativo de compartilhar com
//    o PDF + a mensagem (o usuário escolhe o WhatsApp e o contato);
//  - senão → abre o wa.me com a mensagem e baixa o PDF para anexar.
// O PDF é preparado quando o diálogo abre: o compartilhar precisa sair direto do
// toque (o iOS recusa navigator.share depois de uma espera longa).
//
// Sem banco: o número digitado vale só para este envio e o status do orçamento
// não muda. Regras puras em src/lib/orcamentos/whatsappOrcamento.ts.
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, MessageCircle, Share2, Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { buscarConfiguracaoLojaPorEmpresa } from "@/hooks/useConfiguracaoLoja";
import { useFormatadores } from "@/hooks/useFormatadores";
import { gerarOrcamentoPDFBlob } from "@/lib/gerarOrcamentoPDF";
import {
  linkWhatsAppOrcamento,
  modoEnvio,
  montarMensagemOrcamento,
  nomeArquivoPDFOrcamento,
  situacaoTelefone,
  type ChaveMensagem,
} from "@/lib/orcamentos/whatsappOrcamento";
import { cn } from "@/lib/utils";
import type { ConfiguracaoLoja } from "@/types/configuracao-loja";
import type { Orcamento } from "@/types/orcamento";

type Variante = "tabela" | "cartao" | "largo";

interface BotaoEnviarOrcamentoWhatsAppProps {
  orcamento: Orcamento;
  variante: Variante;
  /** Configuração da loja já carregada (Visualizar); sem ela o diálogo busca pela empresa do orçamento. */
  lojaConfig?: ConfiguracaoLoja | null;
  className?: string;
}

export function BotaoEnviarOrcamentoWhatsApp({ orcamento, variante, lojaConfig, className }: BotaoEnviarOrcamentoWhatsAppProps) {
  const { t } = useTranslation("comum", { keyPrefix: "orcamentos.whatsapp" });
  const [aberto, setAberto] = useState(false);
  const rotulo = t("botaoRotulo", { numero: orcamento.numero_orcamento });

  return (
    <>
      {variante === "largo" ? (
        <Button
          type="button"
          variant="outline"
          className={cn("h-11 w-full gap-2", className)}
          onClick={() => setAberto(true)}
          aria-label={rotulo}
        >
          <MessageCircle className="h-4 w-4 text-green-600 dark:text-green-500" aria-hidden="true" />
          {t("botao")}
        </Button>
      ) : (
        <Button
          type="button"
          variant={variante === "tabela" ? "outline" : "ghost"}
          size="icon"
          className={cn(variante === "tabela" ? "h-9 w-9 rounded-lg" : "h-11 w-11", className)}
          onClick={() => setAberto(true)}
          aria-label={rotulo}
          title={t("botao")}
        >
          <MessageCircle className="h-4 w-4 text-green-600 dark:text-green-500" aria-hidden="true" />
        </Button>
      )}
      {aberto && (
        <DialogEnviarOrcamentoWhatsApp orcamento={orcamento} lojaConfig={lojaConfig} onFechar={() => setAberto(false)} />
      )}
    </>
  );
}

/** Celular/tablet: tela de toque ou sistema móvel (o iPad se apresenta como Mac). */
function ehCelular(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(pointer: coarse)").matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

function podeCompartilharPDF(): boolean {
  try {
    const teste = new File([""], "teste.pdf", { type: "application/pdf" });
    return typeof navigator.canShare === "function" && navigator.canShare({ files: [teste] });
  } catch {
    return false;
  }
}

function baixarArquivo(arquivo: File) {
  const url = URL.createObjectURL(arquivo);
  const link = document.createElement("a");
  link.href = url;
  link.download = arquivo.name;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    link.remove();
    URL.revokeObjectURL(url);
  }, 10000);
}

interface DialogEnviarOrcamentoWhatsAppProps {
  orcamento: Orcamento;
  lojaConfig?: ConfiguracaoLoja | null;
  onFechar: () => void;
}

export function DialogEnviarOrcamentoWhatsApp({ orcamento, lojaConfig, onFechar }: DialogEnviarOrcamentoWhatsAppProps) {
  const { t } = useTranslation("comum", { keyPrefix: "orcamentos.whatsapp" });
  const { t: tMsg } = useTranslation("comum", { keyPrefix: "orcamentos.whatsapp.mensagem" });
  const formatadores = useFormatadores();
  const telefoneCadastro = (orcamento.cliente_telefone ?? "").trim();
  const [telefone, setTelefone] = useState(telefoneCadastro);
  // undefined = ainda carregando a loja.
  const [loja, setLoja] = useState<ConfiguracaoLoja | null | undefined>(lojaConfig);
  const [pdf, setPdf] = useState<File | null | undefined>(undefined);
  const pdfPromessa = useRef<Promise<File | null> | null>(null);
  const previaRef = useRef<HTMLDivElement>(null);
  const modo = useMemo(() => modoEnvio({ celular: ehCelular(), podeCompartilharArquivo: podeCompartilharPDF() }), []);

  useEffect(() => {
    if (loja !== undefined) return;
    let ativo = true;
    buscarConfiguracaoLojaPorEmpresa(orcamento.empresa_id)
      .catch(() => null)
      .then((c) => {
        if (ativo) setLoja(c);
      });
    return () => {
      ativo = false;
    };
  }, [loja, orcamento.empresa_id]);

  // PDF pronto antes do toque em enviar. A promessa continua viva mesmo se o diálogo
  // fechar (o download do modo "link" espera por ela).
  useEffect(() => {
    if (loja === undefined) return;
    let ativo = true;
    pdfPromessa.current ??= gerarOrcamentoPDFBlob(orcamento, loja)
      .then((blob) => new File([blob], nomeArquivoPDFOrcamento(orcamento.numero_orcamento), { type: "application/pdf" }))
      .catch(() => null);
    void pdfPromessa.current.then((f) => {
      if (ativo) setPdf(f);
    });
    return () => {
      ativo = false;
    };
  }, [loja, orcamento]);

  const mensagem = useMemo(
    () =>
      montarMensagemOrcamento(
        orcamento,
        loja?.nome_loja,
        (chave: ChaveMensagem, vars?: Record<string, string | number>) => tMsg(chave, vars ?? {}) as string,
        { moeda: (v) => formatadores.moeda(v), data: (dia) => formatadores.data(dia) },
      ),
    [orcamento, loja, tMsg, formatadores],
  );

  const situacao = situacaoTelefone(telefone);
  const lojaCarregando = loja === undefined;
  const telefoneId = `orcamento-whatsapp-telefone-${orcamento.id}`;
  const ajudaId = `${telefoneId}-ajuda`;

  const abrirConversa = (baixarPdf: boolean) => {
    // Síncrono no clique: senão o navegador bloqueia a nova aba.
    const janela = window.open(linkWhatsAppOrcamento(telefone, mensagem), "_blank");
    if (!janela) {
      toast.error(t("popupBloqueado"));
      return;
    }
    janela.opener = null;
    if (baixarPdf) {
      const promessa = pdfPromessa.current ?? Promise.resolve(null);
      void promessa.then((arquivo) => {
        if (arquivo) {
          baixarArquivo(arquivo);
          toast.success(t("pdfBaixado"));
        } else {
          toast.error(t("erroPdf"));
        }
      });
    }
    onFechar();
  };

  const compartilhar = async () => {
    if (!pdf) return;
    try {
      await navigator.share({ files: [pdf], text: mensagem, title: t("titulo", { numero: orcamento.numero_orcamento }) });
      onFechar();
    } catch (erro) {
      if (erro instanceof Error && erro.name === "AbortError") return;
      toast.error(t("erroCompartilhar"));
    }
  };

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && onFechar()}>
      {/* content-start: no celular o diálogo ocupa a tela toda e as linhas não esticam.
          Foco inicial na prévia, não no telefone: no celular o teclado cobriria a mensagem. */}
      <DialogContent
        className="max-w-md content-start sm:max-h-[90vh] overflow-y-auto"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          previaRef.current?.focus();
        }}
      >
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2">
            <MessageCircle className="h-5 w-5 shrink-0 text-green-600 dark:text-green-500" aria-hidden="true" />
            <span className="min-w-0 break-words">{t("titulo", { numero: orcamento.numero_orcamento })}</span>
          </DialogTitle>
          <DialogDescription>{t("descricao")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor={telefoneId}>{t("telefone")}</Label>
            <Input
              id={telefoneId}
              type="tel"
              inputMode="tel"
              autoComplete="off"
              value={telefone}
              onChange={(e) => setTelefone(e.target.value)}
              placeholder={t("telefonePlaceholder")}
              aria-describedby={ajudaId}
              aria-invalid={situacao === "invalido"}
              className="h-11"
            />
            <p id={ajudaId} className={cn("text-xs", situacao === "invalido" ? "text-destructive" : "text-muted-foreground")}>
              {situacao === "invalido"
                ? t("telefoneInvalido")
                : telefoneCadastro
                  ? t("telefoneAjudaCadastro")
                  : t("telefoneAjudaVazio")}
            </p>
          </div>

          <div className="space-y-1.5">
            <p className="text-sm font-medium" id={`${telefoneId}-previa`}>
              {t("previa")}
            </p>
            <div
              ref={previaRef}
              tabIndex={0}
              aria-labelledby={`${telefoneId}-previa`}
              className="max-h-56 overflow-y-auto whitespace-pre-wrap break-words rounded-md border bg-muted/40 p-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              data-mensagem-whatsapp
            >
              {mensagem}
            </div>
          </div>
        </div>

        <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
          {modo === "compartilhar" ? (
            <>
              <Button type="button" className="h-11 w-full gap-2" onClick={compartilhar} disabled={!pdf}>
                {pdf === undefined ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                )}
                {pdf === undefined ? t("preparandoPdf") : t("compartilhar")}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-11 w-full gap-2"
                onClick={() => abrirConversa(false)}
                disabled={lojaCarregando || situacao === "invalido"}
              >
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                {t("soMensagem")}
              </Button>
            </>
          ) : (
            <Button
              type="button"
              className="h-11 w-full gap-2"
              onClick={() => abrirConversa(true)}
              disabled={lojaCarregando || situacao === "invalido"}
            >
              {lojaCarregando ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4" aria-hidden="true" />
              )}
              {t("abrirEBaixar")}
            </Button>
          )}
          <Button type="button" variant="ghost" className="h-11 w-full" onClick={onFechar}>
            {t("cancelar")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
