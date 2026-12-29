import { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AlertTriangle, CheckCircle2, Info, KeyRound, Loader2, PlugZap, RefreshCw } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormCertificadoA1 } from "@/components/fiscal/FormCertificadoA1";
import {
  AVISO_VINCULADA_TITULAR,
  type CamposConexao,
  estadoConexao,
  formatarData,
  motivoFaltaCertificado,
} from "@/lib/fiscal/conexaoEmissor";
import { ambienteConfigFiscal } from "@/lib/fiscal/nfse";
import { diasValidadeCertificado, situacaoValidadeCertificado } from "@/lib/fiscal/validadeCertificado";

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
  /** Dono com a produção ativa: onde trocar o certificado da empresa real. */
  rotaTrocarCertificado?: string;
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
  const [erroLocal, setErroLocal] = useState<string | null>(null);
  const ocupado = p.conectando || p.enviando || p.atualizando;

  const validade = p.config?.certificado_validade ?? null;
  const dias = diasValidadeCertificado(validade, p.hoje);
  const situacao = situacaoValidadeCertificado(validade, p.hoje);
  const avisarValidade = dias !== null && situacao !== null && situacao !== "ok";

  return (
    <Card id="conexao-emissor" className="scroll-mt-20 rounded-2xl" data-testid="conexao-emissor" data-estado={estado}>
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
            <AlertDescription>{p.rotaTrocarCertificado ? t("conexaoEmissor.producaoTrocar") : t("conexaoEmissor.producaoManual")}</AlertDescription>
          </Alert>
        )}

        {producao && p.rotaTrocarCertificado && (
          <Button asChild variant="outline" className="h-12 w-full text-base sm:w-auto" data-testid="trocar-certificado">
            <Link to={p.rotaTrocarCertificado}><KeyRound className="mr-2 h-4 w-4" /> {t("conexaoEmissor.trocarCertificado")}</Link>
          </Button>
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
          <FormCertificadoA1
            desabilitado={!p.habilitado || ocupado}
            enviando={p.enviando}
            onEnviar={p.onEnviarCertificado}
            onErroLocal={setErroLocal}
          >
            <div className="flex gap-3">
              <KeyRound className="h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-medium">Conectado, falta o certificado</p>
                <p className="text-sm text-muted-foreground">{motivoFaltaCertificado(p.config)}</p>
              </div>
            </div>
          </FormCertificadoA1>
        )}

        {estado === "pronto" && (
          <div className="space-y-3">
            <div className="flex gap-3">
              {situacao === "vencido"
                ? <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
                : <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />}
              <div className="space-y-1">
                <p className="font-medium">{situacao === "vencido" ? t("validadeCertificado.tituloVencido") : "Pronto"}</p>
                <p className="text-sm text-muted-foreground">
                  Certificado válido até <span className="font-medium text-foreground">{formatarData(validade)}</span>.
                </p>
                {avisarValidade && (
                  <p className="text-sm text-amber-700 dark:text-amber-400">
                    {dias < 0
                      ? t("validadeCertificado.curtoVenceu", { data: formatarData(validade) })
                      : t("validadeCertificado.curtoEm", { count: dias })} {t("validadeCertificado.providencie")}
                  </p>
                )}
              </div>
            </div>
            {/* Perto de vencer (ou vencido): dá para enviar o novo sem esperar. Em produção a troca é em outro lugar. */}
            {!producao && avisarValidade && (
              <FormCertificadoA1
                desabilitado={!p.habilitado || ocupado}
                enviando={p.enviando}
                onEnviar={p.onEnviarCertificado}
                onErroLocal={setErroLocal}
                rotuloBotao={t("validadeCertificado.enviarNovo")}
              />
            )}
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
