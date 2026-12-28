import { type FormEvent, type ReactNode, useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { validarArquivoCertificado } from "@/lib/fiscal/conexaoEmissor";
import { cn } from "@/lib/utils";

export interface FormCertificadoA1Props {
  desabilitado: boolean;
  enviando: boolean;
  /** Devolve true se deu certo (limpa o arquivo). A senha é limpa sempre. */
  onEnviar: (arquivo: File, senha: string) => Promise<boolean>;
  /** Problema encontrado antes de enviar (null = nenhum); quem usa decide onde mostrar. */
  onErroLocal: (mensagem: string | null) => void;
  /** Classes a mais no botão Enviar. */
  classeBotao?: string;
  /** Texto acima dos campos. */
  children?: ReactNode;
}

/**
 * Arquivo .pfx + senha do certificado A1. A senha fica só neste estado: sai no
 * envio (dê certo ou não) e some quando o formulário deixa a tela.
 */
export function FormCertificadoA1({ desabilitado, enviando, onEnviar, onErroLocal, classeBotao, children }: FormCertificadoA1Props) {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [senha, setSenha] = useState("");

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    const problema = validarArquivoCertificado(arquivo, senha);
    onErroLocal(problema);
    if (problema || !arquivo) return;
    setSenha("");
    const ok = await onEnviar(arquivo, senha);
    if (ok) setArquivo(null);
  };

  return (
    <form onSubmit={enviar} className="space-y-3">
      {children}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="fiscal-certificado-arquivo">Arquivo do certificado (.pfx)</Label>
          <Input
            id="fiscal-certificado-arquivo"
            type="file"
            accept=".pfx,.p12,application/x-pkcs12"
            disabled={desabilitado}
            onChange={(e) => {
              setArquivo(e.target.files?.[0] ?? null);
              onErroLocal(null);
            }}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="fiscal-certificado-senha">Senha do certificado</Label>
          <Input
            id="fiscal-certificado-senha"
            type="password"
            autoComplete="new-password"
            value={senha}
            disabled={desabilitado}
            onChange={(e) => setSenha(e.target.value)}
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        O arquivo e a senha vão direto para o emissor e não ficam guardados no MecApp.
      </p>
      <Button type="submit" disabled={desabilitado} className={cn("w-full sm:w-auto", classeBotao)}>
        {enviando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
        {enviando ? "Enviando..." : "Enviar"}
      </Button>
    </form>
  );
}
