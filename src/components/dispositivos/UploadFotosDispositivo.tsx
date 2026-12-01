import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Upload, X, ImageIcon } from "lucide-react";
import { enviarFotoDispositivo, removerFotoDispositivo } from "@/lib/dispositivos/enviarFotoDispositivo";
import { mensagemAvisos, type AvisoFoto } from "@/lib/dispositivos/fotoDispositivoRegras";
import { FotoMiniaturaDispositivo } from "@/components/dispositivos/FotoMiniaturaDispositivo";
import { useToast } from "@/hooks/use-toast";

interface UploadFotosDispositivoProps {
  fotos?: string[];
  onFotosChange: (urls: string[]) => void;
  maxFotos?: number;
  /** Opcional: avisa quando um envio começa/termina (ex.: travar o "confirmar" do diálogo). */
  onUploadingChange?: (uploading: boolean) => void;
}

export function UploadFotosDispositivo({
  fotos: fotosProp = [],
  onFotosChange,
  maxFotos = 10,
  onUploadingChange,
}: UploadFotosDispositivoProps) {
  const fotos = Array.isArray(fotosProp) ? fotosProp : [];
  const [uploading, setUploadingState] = useState(false);
  const setUploading = (valor: boolean) => {
    setUploadingState(valor);
    onUploadingChange?.(valor);
  };
  const { toast } = useToast();
  // id próprio: duas instâncias na mesma tela não disputam o mesmo <input>
  const idInput = useId();
  const inputReenvio = useRef<HTMLInputElement>(null);
  const [indiceReenvio, setIndiceReenvio] = useState<number | null>(null);

  /** Um toast só (o app mostra um por vez): o aviso, se houver, senão a confirmação. */
  const confirmar = (avisos: (AvisoFoto | null)[], titulo: string, descricao: string) => {
    const msg = mensagemAvisos(avisos);
    toast(msg ? { title: msg.titulo, description: msg.descricao } : { title: titulo, description: descricao });
  };

  const handleUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    try {
      setUploading(true);

      if (!event.target.files || event.target.files.length === 0) {
        return;
      }

      const files = Array.from(event.target.files);

      // Validar limite de fotos
      if (fotos.length + files.length > maxFotos) {
        toast({
          title: "Limite excedido",
          description: `Você pode adicionar no máximo ${maxFotos} fotos.`,
          variant: "destructive",
        });
        return;
      }

      const novasUrls: string[] = [];
      const avisos: (AvisoFoto | null)[] = [];

      // Upload de múltiplos arquivos
      for (const file of files) {
        // Comprime no navegador e envia foto principal + miniatura (ver enviarFotoDispositivo)
        const resultado = await enviarFotoDispositivo(file);
        novasUrls.push(resultado.url);
        avisos.push(resultado.aviso);
      }

      onFotosChange([...fotos, ...novasUrls]);

      confirmar(avisos, "Fotos enviadas", `${files.length} foto(s) enviada(s) com sucesso.`);
    } catch (error) {
      console.error('Erro ao fazer upload:', error);
      toast({
        title: "Erro ao enviar fotos",
        description: "Ocorreu um erro ao enviar as fotos.",
        variant: "destructive",
      });
    } finally {
      setUploading(false);
      // Resetar input para permitir re-upload do mesmo arquivo
      if (event.target) {
        event.target.value = '';
      }
    }
  };

  /** Foto que não carrega: abre o seletor e troca só aquela posição. */
  const pedirReenvio = (index: number) => {
    if (uploading) return;
    setIndiceReenvio(index);
    inputReenvio.current?.click();
  };

  const handleReenvio = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    const index = indiceReenvio;
    event.target.value = '';
    setIndiceReenvio(null);
    if (!file || index === null) return;
    try {
      setUploading(true);
      const resultado = await enviarFotoDispositivo(file);
      // O arquivo antigo fica no storage: o cadastro ainda aponta para ele até ser salvo
      onFotosChange(fotos.map((url, i) => (i === index ? resultado.url : url)));
      confirmar([resultado.aviso], "Foto reenviada", "A foto foi trocada.");
    } catch (error) {
      console.error('Erro ao reenviar foto:', error);
      toast({
        title: "Erro ao reenviar foto",
        description: "Ocorreu um erro ao enviar a foto.",
        variant: "destructive",
      });
    } finally {
      setUploading(false);
    }
  };

  const handleRemove = async (urlParaRemover: string, index: number) => {
    try {
      // Apaga a foto e, se houver, a miniatura dela
      await removerFotoDispositivo(urlParaRemover);

      const novasFotos = fotos.filter((_, i) => i !== index);
      onFotosChange(novasFotos);

      toast({
        title: "Foto removida",
        description: "A foto foi removida com sucesso.",
      });
    } catch (error) {
      console.error('Erro ao remover foto:', error);
      toast({
        title: "Erro ao remover foto",
        description: "Ocorreu um erro ao remover a foto.",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Label>Fotos do Dispositivo</Label>
        <span className="text-xs text-muted-foreground">
          {fotos.length}/{maxFotos} fotos
        </span>
      </div>

      {/* Grid de fotos existentes */}
      {fotos.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {fotos.map((url, index) => (
            <div key={index} className="relative group">
              <FotoMiniaturaDispositivo
                src={url}
                alt={`Foto ${index + 1}`}
                className="w-full h-32 object-cover rounded-lg border bg-muted"
                onReenviar={() => pedirReenvio(index)}
              />
              <Button
                type="button"
                variant="destructive"
                size="icon"
                aria-label={`Remover foto ${index + 1}`}
                className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity"
                onClick={() => handleRemove(url, index)}
              >
                <X className="h-4 w-4" />
              </Button>
              {/* Badge indicando foto principal */}
              {index === 0 && (
                <div className="pointer-events-none absolute bottom-2 left-2 bg-primary text-primary-foreground text-xs px-2 py-1 rounded">
                  Principal
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <input
        ref={inputReenvio}
        type="file"
        accept="image/*"
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={handleReenvio}
        data-input-reenvio
      />

      {/* Área de upload */}
      {fotos.length < maxFotos && (
        <div className="border-2 border-dashed rounded-lg p-6 text-center">
          <ImageIcon className="mx-auto h-12 w-12 text-muted-foreground" />
          <div className="mt-4">
            {/* sr-only (e não hidden): o seletor recebe foco pelo teclado e o rótulo mostra o anel */}
            <input
              id={idInput}
              type="file"
              accept="image/*"
              multiple
              className="peer sr-only"
              onChange={handleUpload}
              disabled={uploading}
            />
            <Label
              htmlFor={idInput}
              className="inline-flex cursor-pointer rounded-md px-3 py-2 peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-disabled:cursor-not-allowed peer-disabled:opacity-60"
            >
              <span className="flex items-center justify-center gap-2">
                <Upload className="h-4 w-4" />
                <span>{uploading ? "Enviando..." : "Adicionar fotos"}</span>
              </span>
            </Label>
          </div>
          <p className="text-xs text-muted-foreground mt-2">
            PNG, JPG, WEBP até 5MB cada • Selecione múltiplas fotos
          </p>
        </div>
      )}
    </div>
  );
}
