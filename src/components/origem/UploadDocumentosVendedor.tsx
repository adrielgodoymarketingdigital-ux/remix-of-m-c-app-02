import { useState, useRef, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { X, FileText, Image, AlertTriangle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { comLimiteDeTempo } from "@/lib/origem/fluxoCompra";
import { enviarArquivoComLimite, envioFalhou, mensagemFalhaEnvio } from "@/lib/origem/formularioCompra";

type LadoDocumento = 'frente' | 'verso';
// Documento até 10 MB: acima disso descarta e libera o Registrar.
const LIMITE_DOCUMENTO_MS = 90_000;
const LIMITE_SESSAO_MS = 15_000;

interface UploadDocumentosVendedorProps {
  documentoFrente: string | null;
  documentoVerso: string | null;
  onDocumentoFrenteChange: (url: string | null) => void;
  onDocumentoVersoChange: (url: string | null) => void;
  /** Avisa o formulário enquanto há envio em andamento (o Registrar espera). */
  onEnviandoChange?: (enviando: boolean) => void;
  /** Cada mudança (número maior) cancela os envios em andamento (botão do rodapé do formulário). */
  sinalCancelar?: number;
}

export function UploadDocumentosVendedor({
  documentoFrente,
  documentoVerso,
  onDocumentoFrenteChange,
  onDocumentoVersoChange,
  onEnviandoChange,
  sinalCancelar = 0,
}: UploadDocumentosVendedorProps) {
  // Frente e verso podem ir ao mesmo tempo: cada lado tem o seu envio.
  const [enviando, setEnviando] = useState<Record<LadoDocumento, boolean>>({ frente: false, verso: false });
  const [avisoFalha, setAvisoFalha] = useState<string | null>(null);
  const envios = useRef<Record<LadoDocumento, AbortController | null>>({ frente: null, verso: null });
  const algumEnviando = enviando.frente || enviando.verso;

  useEffect(() => {
    onEnviandoChange?.(algumEnviando);
  }, [algumEnviando, onEnviandoChange]);

  // Desmontou no meio do envio: cancela e avisa que não há mais envio (senão o Registrar fica preso).
  const onEnviandoRef = useRef(onEnviandoChange);
  onEnviandoRef.current = onEnviandoChange;
  useEffect(() => () => {
    envios.current.frente?.abort();
    envios.current.verso?.abort();
    onEnviandoRef.current?.(false);
  }, []);

  const cancelarEnvios = useCallback(() => {
    for (const lado of ['frente', 'verso'] as const) {
      envios.current[lado]?.abort();
      envios.current[lado] = null;
    }
    setEnviando({ frente: false, verso: false });
  }, []);

  useEffect(() => {
    if (sinalCancelar > 0) cancelarEnvios();
  }, [sinalCancelar, cancelarEnvios]);
  const inputFrenteRef = useRef<HTMLInputElement>(null);
  const inputVersoRef = useRef<HTMLInputElement>(null);

  const handleUpload = async (file: File, tipo: 'frente' | 'verso') => {
    // Validar tipo de arquivo
    const tiposPermitidos = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    if (!tiposPermitidos.includes(file.type)) {
      toast.error("Tipo de arquivo não permitido. Use JPG, PNG, WEBP ou PDF.");
      return;
    }

    // Validar tamanho (máx 10MB)
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Arquivo muito grande. Máximo 10MB.");
      return;
    }

    const controle = new AbortController();
    envios.current[tipo]?.abort();
    envios.current[tipo] = controle;
    setAvisoFalha(null);
    setEnviando((e) => ({ ...e, [tipo]: true }));
    const nome = `Documento (${tipo})`;

    try {
      const { data: { user } } = await comLimiteDeTempo(supabase.auth.getUser(), LIMITE_SESSAO_MS, "Obter sessão");
      if (!user) throw new Error("Usuário não autenticado");

      const extensao = file.name.split('.').pop() || 'jpg';
      const nomeArquivo = `${user.id}/${Date.now()}_${tipo}.${extensao}`;

      const resultado = await enviarArquivoComLimite(
        async () => {
          const { error: uploadError } = await supabase.storage
            .from("compras-documentos")
            .upload(nomeArquivo, file);
          if (uploadError) throw uploadError;

          const { data: urlData, error: urlError } = await supabase.storage
            .from("compras-documentos")
            .createSignedUrl(nomeArquivo, 60 * 60 * 24 * 365); // 1 year
          if (urlError || !urlData?.signedUrl) {
            await supabase.storage.from("compras-documentos").remove([nomeArquivo]).catch(() => undefined);
            throw new Error("Erro ao gerar URL do documento");
          }
          return urlData.signedUrl;
        },
        {
          ms: LIMITE_DOCUMENTO_MS,
          etapa: "Enviar documento",
          signal: controle.signal,
          // Chegou depois de descartado: apaga do storage para não ficar órfão.
          aoTerminarTarde: () => {
            void supabase.storage.from("compras-documentos").remove([nomeArquivo]).catch(() => undefined);
          },
        },
      );

      if (envios.current[tipo] !== controle) return; // cancelado: a tela já foi liberada

      if (envioFalhou(resultado)) {
        const mensagem = mensagemFalhaEnvio(nome, resultado.motivo);
        setAvisoFalha(mensagem);
        toast.error(mensagem, { duration: 8000 });
        console.error("[compra] etapa=enviar documento", { motivo: resultado.motivo });
        return;
      }

      if (tipo === 'frente') {
        onDocumentoFrenteChange(resultado.valor);
      } else {
        onDocumentoVersoChange(resultado.valor);
      }

      toast.success(`Documento (${tipo === 'frente' ? 'frente' : 'verso'}) enviado com sucesso!`);
    } catch (error) {
      console.error("Erro no upload:", error);
      const mensagem = mensagemFalhaEnvio(nome, "erro");
      if (envios.current[tipo] === controle) setAvisoFalha(mensagem);
      toast.error(mensagem);
    } finally {
      if (envios.current[tipo] === controle) {
        envios.current[tipo] = null;
        setEnviando((e) => ({ ...e, [tipo]: false }));
      }
    }
  };

  const handleRemove = async (tipo: 'frente' | 'verso') => {
    const url = tipo === 'frente' ? documentoFrente : documentoVerso;
    if (!url) return;

    try {
      // Extrair o caminho do arquivo da URL
      const urlParts = url.split('/compras-documentos/');
      if (urlParts.length > 1) {
        const filePath = urlParts[1];
        await supabase.storage.from("compras-documentos").remove([filePath]);
      }

      if (tipo === 'frente') {
        onDocumentoFrenteChange(null);
      } else {
        onDocumentoVersoChange(null);
      }

      toast.success("Documento removido");
    } catch (error) {
      console.error("Erro ao remover:", error);
      toast.error("Erro ao remover documento");
    }
  };

  const isPDF = (url: string | null) => url?.toLowerCase().endsWith('.pdf');

  const renderPreview = (url: string | null, tipo: 'frente' | 'verso') => {
    if (!url) return null;

    return (
      <div className="relative group">
        {isPDF(url) ? (
          <div className="w-full h-32 bg-muted rounded-lg flex flex-col items-center justify-center border">
            <FileText className="h-10 w-10 text-muted-foreground mb-2" />
            <span className="text-xs text-muted-foreground">Documento PDF</span>
            <a 
              href={url} 
              target="_blank" 
              rel="noopener noreferrer"
              className="text-xs text-primary hover:underline mt-1"
            >
              Visualizar PDF
            </a>
          </div>
        ) : (
          <img 
            src={url} 
            alt={`Documento ${tipo}`}
            className="w-full h-32 object-cover rounded-lg border"
          />
        )}
        <Button
          type="button"
          variant="destructive"
          size="icon"
          className="absolute top-1 right-1 h-8 w-8 opacity-100 transition-opacity sm:h-6 sm:w-6 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
          onClick={() => handleRemove(tipo)}
          aria-label={`Remover documento (${tipo})`}
        >
          <X className="h-4 w-4 sm:h-3 sm:w-3" />
        </Button>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 mb-2">
        <FileText className="h-4 w-4 text-muted-foreground" />
        <Label className="text-sm font-medium">Documento do Vendedor (RG/CNH)</Label>
      </div>
      
      <div className="grid grid-cols-2 gap-4">
        {/* Frente do documento */}
        <div className="space-y-2">
          <Label className="text-xs text-muted-foreground">Frente</Label>
          {documentoFrente ? (
            renderPreview(documentoFrente, 'frente')
          ) : (
            <div
              className="border-2 border-dashed rounded-lg p-4 h-32 flex flex-col items-center justify-center cursor-pointer hover:bg-accent/50 transition-colors"
              onClick={() => inputFrenteRef.current?.click()}
            >
              {enviando.frente ? (
                <div className="animate-spin rounded-full h-6 w-6 border-2 border-primary border-t-transparent" />
              ) : (
                <>
                  <Image className="h-6 w-6 text-muted-foreground mb-2" />
                  <span className="text-xs text-muted-foreground text-center">
                    Clique para enviar
                  </span>
                </>
              )}
            </div>
          )}
          <input
            ref={inputFrenteRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleUpload(file, 'frente');
              e.target.value = '';
            }}
          />
        </div>

        {/* Verso do documento */}
        <div className="space-y-2">
          <Label className="text-xs text-muted-foreground">Verso</Label>
          {documentoVerso ? (
            renderPreview(documentoVerso, 'verso')
          ) : (
            <div
              className="border-2 border-dashed rounded-lg p-4 h-32 flex flex-col items-center justify-center cursor-pointer hover:bg-accent/50 transition-colors"
              onClick={() => inputVersoRef.current?.click()}
            >
              {enviando.verso ? (
                <div className="animate-spin rounded-full h-6 w-6 border-2 border-primary border-t-transparent" />
              ) : (
                <>
                  <Image className="h-6 w-6 text-muted-foreground mb-2" />
                  <span className="text-xs text-muted-foreground text-center">
                    Clique para enviar
                  </span>
                </>
              )}
            </div>
          )}
          <input
            ref={inputVersoRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleUpload(file, 'verso');
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {algumEnviando && (
        <Button type="button" variant="outline" className="h-11 w-full" onClick={cancelarEnvios}>
          Cancelar envio
        </Button>
      )}

      {avisoFalha && !algumEnviando && (
        <div role="alert" className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive" data-testid="aviso-falha-documento">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{avisoFalha}</span>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Formatos aceitos: JPG, PNG, WEBP ou PDF. Máximo 10MB por arquivo.
      </p>
    </div>
  );
}
