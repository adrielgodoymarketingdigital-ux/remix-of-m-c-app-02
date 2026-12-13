import { useState, useCallback, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Camera, X, Loader2, ImagePlus, AlertTriangle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { comLimiteDeTempo } from "@/lib/origem/fluxoCompra";
import { enviarLote, mensagemFalhaEnvio } from "@/lib/origem/formularioCompra";

// Por foto (até 5 MB): no 3G lento passa de 40 s; acima disso descarta e libera o botão.
const LIMITE_FOTO_MS = 60_000;
// Obter a sessão pode travar no Android/PWA (mesma trava do registrar compra).
const LIMITE_SESSAO_MS = 15_000;

interface UploadFotosCompraProps {
  fotos: string[];
  onFotosChange: (fotos: string[]) => void;
  maxFotos?: number;
  disabled?: boolean;
  /** Avisa o formulário enquanto há envio em andamento (o Registrar espera). */
  onEnviandoChange?: (enviando: boolean) => void;
  /** Cada mudança (número maior) cancela o envio em andamento (botão do rodapé do formulário). */
  sinalCancelar?: number;
}

export function UploadFotosCompra({
  fotos,
  onFotosChange,
  maxFotos = 5,
  disabled = false,
  onEnviandoChange,
  sinalCancelar = 0,
}: UploadFotosCompraProps) {
  const [uploading, setUploading] = useState(false);
  // Última falha (tempo esgotado ou erro): fica visível na aba até o próximo envio.
  const [avisoFalha, setAvisoFalha] = useState<string | null>(null);
  const envioAtual = useRef<AbortController | null>(null);

  useEffect(() => {
    onEnviandoChange?.(uploading);
  }, [uploading, onEnviandoChange]);

  // Desmontou no meio do envio: cancela e avisa que não há mais envio (senão o Registrar fica preso).
  const onEnviandoRef = useRef(onEnviandoChange);
  onEnviandoRef.current = onEnviandoChange;
  useEffect(() => () => {
    envioAtual.current?.abort();
    onEnviandoRef.current?.(false);
  }, []);

  const cancelarEnvio = useCallback(() => {
    if (!envioAtual.current) return;
    envioAtual.current.abort();
    envioAtual.current = null;
    setUploading(false);
  }, []);

  useEffect(() => {
    if (sinalCancelar > 0) cancelarEnvio();
  }, [sinalCancelar, cancelarEnvio]);

  const handleUpload = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    if (fotos.length + files.length > maxFotos) {
      toast.error(`Máximo de ${maxFotos} fotos permitidas`);
      return;
    }

    const controle = new AbortController();
    envioAtual.current = controle;
    setAvisoFalha(null);
    setUploading(true);

    try {
      const { data: { user } } = await comLimiteDeTempo(supabase.auth.getUser(), LIMITE_SESSAO_MS, "Obter sessão");
      if (!user) throw new Error("Usuário não autenticado");

      const validos = Array.from(files).filter((file) => {
        // Validar tipo de arquivo
        if (!file.type.startsWith('image/')) {
          toast.error(`Arquivo ${file.name} não é uma imagem`);
          return false;
        }
        // Validar tamanho (máx 5MB)
        if (file.size > 5 * 1024 * 1024) {
          toast.error(`Arquivo ${file.name} muito grande (máx 5MB)`);
          return false;
        }
        return true;
      });

      // Cada foto com limite de tempo: se travar, é descartada e o lote segue.
      const resultado = await enviarLote(
        validos,
        async (file) => {
          const fileExt = file.name.split('.').pop();
          const fileName = `${user.id}/${Date.now()}-${Math.random().toString(36).substr(2, 9)}.${fileExt}`;

          const { error: uploadError } = await supabase.storage
            .from('compras-fotos')
            .upload(fileName, file, {
              contentType: file.type,
              cacheControl: '3600',
            });
          if (uploadError) throw uploadError;

          const { data: signedUrlData, error: signedUrlError } = await supabase.storage
            .from('compras-fotos')
            .createSignedUrl(fileName, 60 * 60 * 24 * 365); // 1 year
          if (signedUrlError || !signedUrlData?.signedUrl) {
            await supabase.storage.from('compras-fotos').remove([fileName]).catch(() => undefined);
            throw signedUrlError ?? new Error("Sem URL assinada");
          }
          return { fileName, url: signedUrlData.signedUrl };
        },
        {
          msPorItem: LIMITE_FOTO_MS,
          signal: controle.signal,
          // Chegou depois de descartada: apaga do storage para não ficar órfã.
          aoTerminarTarde: ({ fileName }) => {
            void supabase.storage.from('compras-fotos').remove([fileName]).catch(() => undefined);
          },
        },
      );

      if (envioAtual.current !== controle) return; // cancelado: a tela já foi liberada

      const novasUrls = resultado.enviados.map((e) => e.url);
      if (novasUrls.length > 0) {
        onFotosChange([...fotos, ...novasUrls]);
        toast.success(`${novasUrls.length} foto(s) enviada(s) com sucesso`);
      }
      if (resultado.falhas.length > 0) {
        const primeira = resultado.falhas[0];
        const nome = resultado.falhas.length > 1 ? `${resultado.falhas.length} fotos` : "Foto";
        const mensagem = mensagemFalhaEnvio(nome, primeira.motivo);
        setAvisoFalha(mensagem);
        toast.error(mensagem, { duration: 8000 });
        console.error("[compra] etapa=enviar foto", { falhas: resultado.falhas.map((f) => f.motivo) });
      }
    } catch (error) {
      console.error('Erro ao fazer upload:', error);
      const mensagem = mensagemFalhaEnvio("Foto", "erro");
      if (envioAtual.current === controle) setAvisoFalha(mensagem);
      toast.error(mensagem);
    } finally {
      if (envioAtual.current === controle) {
        envioAtual.current = null;
        setUploading(false);
      }
      // Limpa o input para permitir selecionar o mesmo arquivo novamente
      event.target.value = '';
    }
  }, [fotos, onFotosChange, maxFotos]);

  const removerFoto = useCallback(async (urlParaRemover: string) => {
    try {
      // Extrai o path do arquivo da URL
      const urlObj = new URL(urlParaRemover);
      const pathMatch = urlObj.pathname.match(/\/compras-fotos\/(.+)$/);
      
      if (pathMatch) {
        await supabase.storage
          .from('compras-fotos')
          .remove([pathMatch[1]]);
      }

      onFotosChange(fotos.filter(url => url !== urlParaRemover));
      toast.success('Foto removida');
    } catch (error) {
      console.error('Erro ao remover foto:', error);
      // Mesmo com erro no storage, remove da lista local
      onFotosChange(fotos.filter(url => url !== urlParaRemover));
    }
  }, [fotos, onFotosChange]);

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2">
          <Camera className="h-4 w-4" />
          Fotos do Dispositivo
          <span className="text-xs font-normal text-muted-foreground ml-auto">
            {fotos.length}/{maxFotos}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Grid de fotos */}
        {fotos.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {fotos.map((url, index) => (
              <div key={index} className="relative group aspect-square">
                <img
                  src={url}
                  alt={`Foto ${index + 1}`}
                  className="w-full h-full object-cover rounded-lg border"
                />
                {!disabled && (
                  <Button
                    type="button"
                    variant="destructive"
                    size="icon"
                    className="absolute top-1 right-1 h-8 w-8 opacity-100 transition-opacity sm:h-6 sm:w-6 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
                    onClick={() => removerFoto(url)}
                    aria-label={`Remover foto ${index + 1}`}
                  >
                    <X className="h-4 w-4 sm:h-3 sm:w-3" />
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Área de upload */}
        {!disabled && fotos.length < maxFotos && (
          <div className="relative">
            <Input
              type="file"
              accept="image/*"
              multiple
              onChange={handleUpload}
              disabled={uploading}
              className="hidden"
              id="upload-fotos-compra"
            />
            <label
              htmlFor="upload-fotos-compra"
              className={`
                flex flex-col items-center justify-center gap-2 p-6
                border-2 border-dashed rounded-lg cursor-pointer
                transition-colors hover:border-primary/50 hover:bg-muted/30
                ${uploading ? 'opacity-50 pointer-events-none' : ''}
              `}
            >
              {uploading ? (
                <>
                  <Loader2 className="h-8 w-8 animate-spin text-primary" />
                  <span className="text-sm text-muted-foreground">Enviando...</span>
                </>
              ) : (
                <>
                  <ImagePlus className="h-8 w-8 text-muted-foreground" />
                  <span className="text-sm text-muted-foreground text-center">
                    Clique para adicionar fotos
                    <br />
                    <span className="text-xs">(máx. 5MB por foto)</span>
                  </span>
                </>
              )}
            </label>
          </div>
        )}

        {uploading && (
          <Button type="button" variant="outline" className="h-11 w-full" onClick={cancelarEnvio}>
            Cancelar envio
          </Button>
        )}

        {avisoFalha && !uploading && (
          <div role="alert" className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive" data-testid="aviso-falha-foto">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{avisoFalha}</span>
          </div>
        )}

        {fotos.length === 0 && disabled && (
          <p className="text-sm text-muted-foreground text-center py-4">
            Nenhuma foto adicionada
          </p>
        )}
      </CardContent>
    </Card>
  );
}
