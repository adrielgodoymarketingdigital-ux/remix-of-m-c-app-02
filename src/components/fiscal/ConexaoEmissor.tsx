import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, CheckCircle2, Info, KeyRound, Loader2, PlugZap, RefreshCw, Upload } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AVISO_VINCULADA_TITULAR,
  type CamposConexao,
  DIAS_AVISO_VENCIMENTO,
  diasAte,
  estadoConexao,
  formatarData,
  motivoFaltaCertificado,
  validarArquivoCertificado,
} from "@/lib/fiscal/conexaoEmissor";
import { ambienteConfigFiscal } from "@/lib/fiscal/nfse";

export interface ErroConexao {
  mensagem: string;
  faltando?: string[];
}

export interface ConexaoEmissorProps {
  config: CamposConexao | null;
  /** false quando falta salvar os dados fiscais ou é filial. */
  habilitado: boolean;
  motivoDesabilitado?: string;
  conectando: boolean;
  enviando: boolean;
  atualizando: boolean;
  erro: ErroConexao | null;
  /** true logo depois de conectar em modo titular (vinculou a titular, sem criar empresa). */
  vinculadaTitular?: boolean;
  /** YYYY-MM-DD de Brasília. */
  hoje: string;
  /** fiscal_config.ambiente. Em produção: texto de produção e sem Conectar/Enviar (configurados à mão). */
  ambiente?: string | null;
  onConectar: () => void;
  /** Devolve true se deu certo (limpa o arquivo). A senha é limpa sempre. */
  onEnviarCertificado: (arquivo: File, senha: string) => Promise<boolean>;
  onAtualizarStatus: () => void;
}

/**
 * Seção "Conexão com o emissor" (etapa 3, só admin). Só exibe e dispara ações;
 * as chamadas ficam em useConexaoEmissor. Três estados: Não conectado ->
 * Conectado, falta certificado -> Pronto. Nada de emitir nota. Em produção
 * (ligada pelo suporte) conectar e enviar certificado não existem na tela: o
 * servidor recusa e a empresa/certificado são configurados à mão; Atualizar
 * status continua (só leitura, para contas liberadas).
 */
export function ConexaoEmissor(p: ConexaoEmissorProps) {
  const { t } = useTranslation("configuracoes");
  const estado = estadoConexao(p.config);
  const producao = ambienteConfigFiscal(p.ambiente) === "producao";
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [senha, setSenha] = useState("");
  const [erroLocal, setErroLocal] = useState<string | null>(null);
  const ocupado = p.conectando || p.enviando || p.atualizando;

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    const problema = validarArquivoCertificado(arquivo, senha);
    setErroLocal(problema);
    if (problema || !arquivo) return;
    // A senha sai do campo assim que o envio começa, dê certo ou não.
    setSenha("");
    const ok = await p.onEnviarCertificado(arquivo, senha);
    if (ok) setArquivo(null);
  };

  const validade = p.config?.certificado_validade ?? null;
  const dias = validade ? diasAte(validade, p.hoje) : null;

  return (
    <Card className="rounded-2xl" data-testid="conexao-emissor" data-estado={estado}>
      <CardHeader>
        <CardTitle className="text-lg">Conexão com o emissor</CardTitle>
        <CardDescription data-testid="conexao-emissor-ambiente" data-ambiente={producao ? "producao" : "homologacao"}>
          {producao ? t("conexaoEmissor.descricaoProducao") : t("conexaoEmissor.descricaoHomologacao")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {p.vinculadaTitular && estado !== "nao_conectado" && (
          <Alert data-testid="conexao-emissor-titular">
            <Info className="h-4 w-4" />
            <AlertDescription>{AVISO_VINCULADA_TITULAR}</AlertDescription>
          </Alert>
        )}

        {producao && estado !== "pronto" && (
          <Alert data-testid="conexao-emissor-producao-manual">
            <Info className="h-4 w-4" />
            <AlertDescription>{t("conexaoEmissor.producaoManual")}</AlertDescription>
          </Alert>
        )}

        {/* Produção sem certificado válido: depois que o suporte configurar, a loja só confere (leitura). */}
        {producao && estado === "falta_certificado" && (
          <Button type="button" variant="outline" onClick={p.onAtualizarStatus} disabled={!p.habilitado || ocupado} className="w-full sm:w-auto">
            {p.atualizando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
            {p.atualizando ? "Atualizando..." : "Atualizar status"}
          </Button>
        )}

        {!producao && estado === "nao_conectado" && (
          <div className="space-y-3">
            <div className="flex gap-3">
              <PlugZap className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-medium">Não conectado</p>
                <p className="text-sm text-muted-foreground">
                  Ao conectar, a loja é cadastrada no emissor com o CNPJ, a razão social e o endereço do cadastro.
                </p>
              </div>
            </div>
            {!p.habilitado && p.motivoDesabilitado && (
              <p className="text-sm text-muted-foreground">{p.motivoDesabilitado}</p>
            )}
            <Button type="button" onClick={p.onConectar} disabled={!p.habilitado || ocupado} className="w-full sm:w-auto">
              {p.conectando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <PlugZap className="mr-2 h-4 w-4" />}
              {p.conectando ? "Conectando..." : "Conectar"}
            </Button>
          </div>
        )}

        {!producao && estado === "falta_certificado" && p.config && (
          <form onSubmit={enviar} className="space-y-3">
            <div className="flex gap-3">
              <KeyRound className="h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-medium">Conectado, falta o certificado</p>
                <p className="text-sm text-muted-foreground">{motivoFaltaCertificado(p.config)}</p>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="fiscal-certificado-arquivo">Arquivo do certificado (.pfx)</Label>
                <Input
                  id="fiscal-certificado-arquivo"
                  type="file"
                  accept=".pfx,.p12,application/x-pkcs12"
                  disabled={!p.habilitado || ocupado}
                  onChange={(e) => {
                    setArquivo(e.target.files?.[0] ?? null);
                    setErroLocal(null);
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
                  disabled={!p.habilitado || ocupado}
                  onChange={(e) => setSenha(e.target.value)}
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              O arquivo e a senha vão direto para o emissor e não ficam guardados no MecApp.
            </p>
            <Button type="submit" disabled={!p.habilitado || ocupado} className="w-full sm:w-auto">
              {p.enviando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
              {p.enviando ? "Enviando..." : "Enviar"}
            </Button>
          </form>
        )}

        {estado === "pronto" && (
          <div className="space-y-3">
            <div className="flex gap-3">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-medium">Pronto</p>
                <p className="text-sm text-muted-foreground">
                  Certificado válido até <span className="font-medium text-foreground">{formatarData(validade)}</span>.
                </p>
                {dias !== null && dias <= DIAS_AVISO_VENCIMENTO && (
                  <p className="text-sm text-amber-700">
                    {dias <= 0 ? "Vence hoje." : `Vence em ${dias} ${dias === 1 ? "dia" : "dias"}.`} Providencie a renovação.
                  </p>
                )}
              </div>
            </div>
            <Button type="button" variant="outline" onClick={p.onAtualizarStatus} disabled={!p.habilitado || ocupado} className="w-full sm:w-auto">
              {p.atualizando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              {p.atualizando ? "Atualizando..." : "Atualizar status"}
            </Button>
          </div>
        )}

        {(erroLocal || p.erro) && (
          <Alert variant="destructive" data-testid="conexao-emissor-erro">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>Não deu certo</AlertTitle>
            <AlertDescription>
              <p>{erroLocal ?? p.erro?.mensagem}</p>
              {!erroLocal && p.erro?.faltando && p.erro.faltando.length > 0 && (
                <ul className="mt-2 list-disc pl-5">
                  {p.erro.faltando.map((f) => <li key={f}>{f}</li>)}
                </ul>
              )}
            </AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}
