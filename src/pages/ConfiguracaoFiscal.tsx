import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { AlertTriangle, BadgeCheck, ChevronRight, Loader2, ShieldAlert } from "lucide-react";
import { AppLayout } from "@/components/layout/AppLayout";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTranslation } from "react-i18next";
import { AVISO_RESPONSABILIDADE_FISCAL } from "@/components/fiscal/SecaoDadosFiscais";
import { AmbienteStatusFiscal } from "@/components/fiscal/AmbienteStatusFiscal";
import { AvisoCidadeAtendida } from "@/components/fiscal/AvisoCidadeAtendida";
import { SecaoCscNfce } from "@/components/fiscal/SecaoCscNfce";
import { SecaoNumeracaoProdutos } from "@/components/fiscal/SecaoNumeracaoProdutos";
import { SecaoPerfisFiscais } from "@/components/fiscal/SecaoPerfisFiscais";
import { ConexaoEmissor, type ErroConexao } from "@/components/fiscal/ConexaoEmissor";
import { EmpresaPeloCnpj } from "@/components/fiscal/EmpresaPeloCnpj";
import { AvisoPerfilCpf } from "@/components/fiscal/AvisoPerfilCpf";
import { PendenciasConexao } from "@/components/fiscal/PendenciasConexao";
import { PreviaDadosCnpj } from "@/components/fiscal/PreviaDadosCnpj";
import { type CamposNfseForm, SecaoNfse } from "@/components/fiscal/SecaoNfse";
import { useConfiguracaoLoja } from "@/hooks/useConfiguracaoLoja";
import { useDadosEmpresaFiscal } from "@/hooks/useDadosEmpresaFiscal";
import { pendenciasConexao } from "@/lib/fiscal/consultaCnpj";
import { ErroFiscal, useConexaoEmissor } from "@/hooks/useConexaoEmissor";
import { dataBrasiliaISO } from "@/lib/dataBrasilia";
import { ambienteConfigFiscal, erroCodigosNfse } from "@/lib/fiscal/nfse";
import { useFiscalVisivelStatus } from "@/hooks/useFiscalVisivel";
import { AvisoTermosFiscais } from "@/components/fiscal/AvisoTermosFiscais";
import { AvisoUsoNotas } from "@/components/fiscal/AvisoUsoNotas";
import { AvisoValidadeCertificado } from "@/components/fiscal/AvisoValidadeCertificado";
import { CartaoAtivacaoFiscal, ROTA_ATIVACAO_FISCAL } from "@/components/fiscal/ativacao/CartaoAtivacaoFiscal";
import { useConfigFiscal, type ConfigFiscal, type DadosConfigFiscal } from "@/hooks/useConfigFiscal";
import { useInfoNfse } from "@/hooks/useNfse";
import { useModoFiscal } from "@/hooks/useMeuPainelFiscal";
import { mostraCartaoAtive } from "@/lib/fiscal/painelDono";
import { useProducaoLoja } from "@/hooks/useProducaoLoja";
import { comCertificadoReal, envioEmProducao } from "@/lib/fiscal/producaoLoja";
import { useIdentidade } from "@/hooks/useResolvedUserId";
import { toast } from "sonner";

const REGIMES: { value: string; label: string }[] = [
  { value: "mei", label: "MEI" },
  { value: "simples_nacional", label: "Simples Nacional" },
  { value: "lucro_presumido", label: "Lucro Presumido" },
  { value: "lucro_real", label: "Lucro Real" },
];
const SEM_REGIME = "__sem_regime__";

type CamposTexto = Exclude<keyof DadosConfigFiscal, "nfse_revisado_contador">;
type CamposForm = Record<CamposTexto, string> & { nfse_revisado_contador: boolean };

const FORM_VAZIO: CamposForm = {
  regime_tributario: "",
  cnae: "",
  codigo_ibge_municipio: "",
  serie_nfse: "",
  serie_nfe: "",
  serie_nfce: "",
  nfse_codigo_tributacao_nacional: "",
  nfse_codigo_servico_municipal: "",
  nfse_codigo_nbs: "",
  nfse_item_lista_servico: "",
  nfse_aliquota_simples: "",
  nfse_revisado_contador: false,
  nfse_atividade_simples: "",
};

const formDaConfig = (c: ConfigFiscal | null): CamposForm => ({
  regime_tributario: c?.regime_tributario ?? "",
  cnae: c?.cnae ?? "",
  codigo_ibge_municipio: c?.codigo_ibge_municipio ?? "",
  serie_nfse: c?.serie_nfse ?? "",
  serie_nfe: c?.serie_nfe ?? "",
  serie_nfce: c?.serie_nfce ?? "",
  nfse_codigo_tributacao_nacional: c?.nfse_codigo_tributacao_nacional ?? "",
  nfse_codigo_servico_municipal: c?.nfse_codigo_servico_municipal ?? "",
  nfse_codigo_nbs: c?.nfse_codigo_nbs ?? "",
  nfse_item_lista_servico: c?.nfse_item_lista_servico ?? "",
  nfse_aliquota_simples: c?.nfse_aliquota_simples == null ? "" : String(c.nfse_aliquota_simples).replace(".", ","),
  nfse_revisado_contador: c?.nfse_revisado_contador === true,
  nfse_atividade_simples: c?.nfse_atividade_simples ?? "",
});

/** Texto vazio vira null; a Edge Function valida e normaliza o resto. */
const paraEnvio = (f: CamposForm): DadosConfigFiscal => {
  const n = (v: string) => (v.trim() === "" ? null : v.trim());
  return {
    regime_tributario: n(f.regime_tributario),
    cnae: n(f.cnae),
    codigo_ibge_municipio: n(f.codigo_ibge_municipio),
    serie_nfse: n(f.serie_nfse),
    serie_nfe: n(f.serie_nfe),
    serie_nfce: n(f.serie_nfce),
    nfse_codigo_tributacao_nacional: n(f.nfse_codigo_tributacao_nacional),
    nfse_codigo_servico_municipal: n(f.nfse_codigo_servico_municipal),
    nfse_codigo_nbs: n(f.nfse_codigo_nbs),
    nfse_item_lista_servico: n(f.nfse_item_lista_servico),
    nfse_aliquota_simples: n(f.nfse_aliquota_simples),
    nfse_revisado_contador: f.nfse_revisado_contador,
    nfse_atividade_simples: n(f.nfse_atividade_simples),
  };
};

const erroDaConexao = (err: unknown): ErroConexao => ({
  mensagem: err instanceof Error ? err.message : "Não foi possível concluir agora.",
  faltando: err instanceof ErroFiscal ? err.faltando : undefined,
});

/** Partes da tela quando ela aparece dentro da aba Fiscal de Configurações. */
export type SecaoTelaFiscal = "empresa" | "csc" | "perfis";

/**
 * Configurações › Fiscal: só admin (useFiscalVisivel), só a matriz
 * (fiscal_config com empresa_id nulo). Lê direto do Supabase (RLS) e grava
 * pela Edge Function fiscal-config-salvar. Ambiente e "ativo" só aparecem (a
 * tela nunca os troca; produção é ligada pelo suporte, só p/ contas autorizadas). Etapa 3: seção "Conexão com o emissor" (conectar,
 * enviar certificado, atualizar status) pelas Edge Functions fiscal-*.
 * Preenchimento por CNPJ: o CNPJ vem de Dados da loja (configuracoes_loja da
 * matriz); a busca (consultar-cnpj) só monta uma prévia; ao confirmar, cadastro
 * vai por useConfiguracaoLoja e regime/CNAE/IBGE por fiscal-config-salvar.
 *
 * Sem `secao`: a tela inteira, com a própria moldura. Com `secao`: só aquela
 * parte, dentro de Configurações. As outras partes continuam montadas
 * (escondidas): o formulário não perde o que foi digitado ao trocar de seção.
 */
export default function ConfiguracaoFiscal({ secao }: { secao?: SecaoTelaFiscal } = {}) {
  const { t } = useTranslation("configuracoes");
  const { visivel, carregando: carregandoVisibilidade } = useFiscalVisivelStatus();
  const { isFilial, carregando: carregandoIdentidade } = useIdentidade();
  const { config: configSalva, carregando, erro, salvar } = useConfigFiscal(visivel);
  // Dono em produção: o certificado que vale é o da empresa real, e só alíquota e
  // atividade do Simples são editáveis. Para o admin (titular) nada disto se aplica.
  const producaoLoja = useProducaoLoja(visivel);
  // Configurações já mostra o cartão "Ative suas notas fiscais": não repete a entrada do assistente.
  const { modo, painel } = useModoFiscal();
  const cartaoAtive = !!secao && mostraCartaoAtive(modo, painel);
  const config = comCertificadoReal(configSalva, producaoLoja.dados);
  const donoEmProducao = producaoLoja.dono && ambienteConfigFiscal(configSalva?.ambiente) === "producao";
  const [form, setForm] = useState<CamposForm>(FORM_VAZIO);
  const conexao = useConexaoEmissor();
  const infoNfse = useInfoNfse();
  const [erroConexao, setErroConexao] = useState<ErroConexao | null>(null);
  // Matriz (sem empresaId): o mesmo cadastro que fiscal-empresa-criar lê.
  const { config: loja, loading: carregandoLoja, atualizarConfiguracao } = useConfiguracaoLoja();

  useEffect(() => {
    setForm(formDaConfig(configSalva));
  }, [configSalva]);

  // Filial: não lê nem grava aqui (evita a matriz gravar e a filial ler outra linha).
  const bloqueadoFilial = !carregandoIdentidade && isFilial;
  const desabilitado = bloqueadoFilial || carregandoIdentidade || carregando || salvar.isPending;
  const camposTravados = desabilitado || donoEmProducao;
  const { perfilCpf, propsEmpresa, propsPrevia } = useDadosEmpresaFiscal({
    loja,
    carregandoLoja,
    atualizarLoja: atualizarConfiguracao,
    bloqueado: bloqueadoFilial || donoEmProducao,
    desabilitado: camposTravados,
    valoresFiscais: form,
    salvarFiscal: async (escolhidos) => {
      const salva = await salvar.mutateAsync(paraEnvio({ ...form, ...escolhidos }));
      setForm(formDaConfig(salva));
    },
  });

  if (carregandoVisibilidade) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }
  if (!visivel) return <Navigate to="/dashboard" replace />;

  const alterar = (campo: CamposTexto, valor: string) => setForm((f) => ({ ...f, [campo]: valor }));
  const alterarNfse = <K extends keyof CamposNfseForm>(campo: K, valor: CamposNfseForm[K]) =>
    setForm((f) => ({ ...f, [campo]: valor }));

  const conectado = !!config?.spedy_company_id;
  // Produção configurada à mão: o certificado novo não é enviado por esta tela.
  const trocaPeloSuporte = ambienteConfigFiscal(config?.ambiente) === "producao" && producaoLoja.etapa !== "ativa";
  // Sobre o que já está SALVO: é isso que fiscal-empresa-criar vai ler.
  const pendencias = carregandoLoja ? [] : pendenciasConexao(loja, config);

  const motivoConexaoDesabilitada = bloqueadoFilial
    ? "A conexão é feita pela matriz."
    : !config
      ? "Salve os dados da empresa acima antes de conectar."
      : !conectado && pendencias.length > 0
        ? "Complete o que falta (lista acima) antes de conectar."
        : undefined;

  // CSC (5B): só a matriz, com a configuração salva. Não depende da conexão com o emissor.
  const motivoCscDesabilitado = bloqueadoFilial
    ? "O CSC é cadastrado pela matriz."
    : !config
      ? "Salve os dados da empresa acima antes de cadastrar o CSC."
      : null;

  const acaoConexao = async (acao: () => Promise<unknown>, sucesso: string): Promise<boolean> => {
    setErroConexao(null);
    try {
      await acao();
      toast.success(sucesso);
      return true;
    } catch (err) {
      const e = erroDaConexao(err);
      setErroConexao(e);
      toast.error(e.mensagem);
      return false;
    }
  };

  const handleSalvar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bloqueadoFilial) return;
    // O servidor confere de novo (e grava só os dígitos); aqui só evita a ida à toa.
    const erroCodigo = donoEmProducao ? null : erroCodigosNfse(form);
    if (erroCodigo) {
      toast.error(erroCodigo);
      return;
    }
    try {
      const completo = paraEnvio(form);
      const salva = await salvar.mutateAsync(donoEmProducao ? envioEmProducao(completo) : completo);
      setForm(formDaConfig(salva));
      toast.success("Configuração fiscal salva.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível salvar a configuração fiscal.");
    }
  };

  const naParte = (parte: SecaoTelaFiscal) => !secao || secao === parte;
  const classeParte = (parte: SecaoTelaFiscal) => (naParte(parte) ? "space-y-5 sm:space-y-6" : "hidden");
  const subtitulo = (
    <p className="mt-1 text-sm text-muted-foreground">
      {ambienteConfigFiscal(config?.ambiente) === "producao"
        ? t("fiscalAmbiente.subtituloProducao")
        : t("fiscalAmbiente.subtituloHomologacao")}
    </p>
  );

  const conteudo = (
        <div className={secao ? "max-w-3xl space-y-5 sm:space-y-6" : "max-w-3xl mx-auto space-y-5 sm:space-y-6"}>
          {secao ? subtitulo : <div className="lg:pt-6">
            <nav aria-label="Caminho" className="flex items-center gap-1 text-sm text-muted-foreground">
              <Link to="/configuracoes" className="hover:text-foreground">Configurações</Link>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
              <span className="text-foreground">Fiscal</span>
            </nav>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-[28px]">Fiscal</h1>
            {subtitulo}
          </div>}

          {naParte("empresa") && <Alert>
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>Responsabilidade</AlertTitle>
            <AlertDescription>{AVISO_RESPONSABILIDADE_FISCAL}</AlertDescription>
          </Alert>}

          {producaoLoja.dono && !bloqueadoFilial && !carregando && !erro && <AvisoTermosFiscais emProducao={donoEmProducao} />}

          {naParte("empresa") && <AvisoUsoNotas />}

          {naParte("empresa") && !bloqueadoFilial && !carregandoIdentidade && !carregando && !(donoEmProducao && producaoLoja.carregando) && (
            <AvisoValidadeCertificado
              validade={conectado ? config?.certificado_validade : null}
              hoje={dataBrasiliaISO()}
              peloSuporte={trocaPeloSuporte}
            >
              {producaoLoja.etapa === "ativa" ? (
                <Button asChild variant="outline" className="h-11 bg-background text-foreground">
                  <Link to={ROTA_ATIVACAO_FISCAL}>{t("conexaoEmissor.trocarCertificado")}</Link>
                </Button>
              ) : !trocaPeloSuporte && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 bg-background text-foreground"
                  onClick={() => document.getElementById("conexao-emissor")?.scrollIntoView({ behavior: "smooth" })}
                >
                  {t("validadeCertificado.enviarNovo")}
                </Button>
              )}
            </AvisoValidadeCertificado>
          )}

          {naParte("empresa") && !bloqueadoFilial && !carregando && !erro && !cartaoAtive && <CartaoAtivacaoFiscal config={config} />}

          {bloqueadoFilial && (
            <Alert variant="destructive" data-testid="aviso-filial-fiscal">
              <ShieldAlert className="h-4 w-4" />
              <AlertTitle>Você está operando uma filial</AlertTitle>
              <AlertDescription>
                Por enquanto a configuração fiscal é só da matriz. Volte para a matriz para editar; nada é gravado a
                partir da filial.
              </AlertDescription>
            </Alert>
          )}

          {erro && (
            <Alert variant="destructive">
              <AlertDescription>Não foi possível carregar a configuração fiscal.</AlertDescription>
            </Alert>
          )}

          <div className={classeParte("empresa")}>
          <form onSubmit={handleSalvar} className="space-y-5 sm:space-y-6">
            <Card className="rounded-2xl">
              <CardHeader id="fiscal-dados-empresa">
                <CardTitle className="text-lg">Dados da empresa</CardTitle>
                <CardDescription>Matriz. Confira com o seu contador.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {perfilCpf ? (
                  <AvisoPerfilCpf />
                ) : (
                <EmpresaPeloCnpj {...propsEmpresa} previa={propsPrevia && <PreviaDadosCnpj {...propsPrevia} />} />
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="fiscal-regime">Regime tributário</Label>
                  <Select
                    value={form.regime_tributario || SEM_REGIME}
                    onValueChange={(v) => alterar("regime_tributario", v === SEM_REGIME ? "" : v)}
                    disabled={camposTravados}
                  >
                    <SelectTrigger id="fiscal-regime"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={SEM_REGIME}>Não informado</SelectItem>
                      {REGIMES.map((r) => (
                        <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="fiscal-cnae">CNAE</Label>
                    <Input id="fiscal-cnae" inputMode="numeric" placeholder="9511-8/00" maxLength={12}
                      value={form.cnae} disabled={camposTravados} onChange={(e) => alterar("cnae", e.target.value)} />
                    <p className="text-xs text-muted-foreground">7 dígitos, com ou sem pontuação.</p>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="fiscal-ibge">Código IBGE do município</Label>
                    <Input id="fiscal-ibge" inputMode="numeric" placeholder="3550308" maxLength={7}
                      value={form.codigo_ibge_municipio} disabled={camposTravados}
                      onChange={(e) => alterar("codigo_ibge_municipio", e.target.value)} />
                    <p className="text-xs text-muted-foreground">7 dígitos (ex.: São Paulo = 3550308).</p>
                  </div>
                </div>
                <div className="grid gap-4 grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="fiscal-serie-nfse">Série NFS-e</Label>
                    <Input id="fiscal-serie-nfse" maxLength={5} value={form.serie_nfse} disabled={camposTravados}
                      onChange={(e) => alterar("serie_nfse", e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="fiscal-serie-nfe">Série NF-e</Label>
                    <Input id="fiscal-serie-nfe" inputMode="numeric" maxLength={3} value={form.serie_nfe}
                      disabled={camposTravados} onChange={(e) => alterar("serie_nfe", e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="fiscal-serie-nfce">Série NFC-e</Label>
                    <Input id="fiscal-serie-nfce" inputMode="numeric" maxLength={3} value={form.serie_nfce}
                      disabled={camposTravados} onChange={(e) => alterar("serie_nfce", e.target.value)} />
                  </div>
                </div>
              </CardContent>
            </Card>

            <SecaoNfse
              form={form}
              onAlterar={alterarNfse}
              regime={form.regime_tributario}
              desabilitado={desabilitado}
              soSimples={donoEmProducao}
              salva={config}
              hoje={dataBrasiliaISO()}
              info={{
                dados: infoNfse.data ?? null,
                consultando: infoNfse.isPending,
                erro: infoNfse.error?.message ?? null,
                onConsultar: () => infoNfse.mutate(),
              }}
            />

            <AmbienteStatusFiscal ambiente={config?.ambiente} ativo={config?.ativo} />

            <div className="flex items-center justify-end gap-3">
              {config && (
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <BadgeCheck className="h-4 w-4" aria-hidden="true" /> Configuração salva
                </span>
              )}
              <Button type="submit" disabled={desabilitado} className="w-full sm:w-auto">
                {salvar.isPending ? "Salvando..." : "Salvar"}
              </Button>
            </div>
          </form>

          {!bloqueadoFilial && !conectado && <PendenciasConexao pendencias={pendencias} />}

          {/* Só informa se a cidade SALVA é atendida pela NFS-e; não bloqueia nada. */}
          <AvisoCidadeAtendida
            codigoIbge={config?.codigo_ibge_municipio}
            regime={config?.regime_tributario}
            habilitado={!bloqueadoFilial && !carregandoIdentidade && !carregando}
          />

          <ConexaoEmissor
            config={config}
            habilitado={!motivoConexaoDesabilitada && !carregandoIdentidade && !carregando && !carregandoLoja}
            motivoDesabilitado={motivoConexaoDesabilitada}
            conectando={conexao.conectar.isPending}
            enviando={conexao.enviarCertificado.isPending}
            atualizando={conexao.atualizarStatus.isPending}
            erro={erroConexao}
            vinculadaTitular={conexao.conectar.data?.modoTitular === true}
            ambiente={config?.ambiente}
            rotaTrocarCertificado={producaoLoja.etapa === "ativa" ? ROTA_ATIVACAO_FISCAL : undefined}
            hoje={dataBrasiliaISO()}
            onConectar={() => void acaoConexao(() => conexao.conectar.mutateAsync(), "Loja conectada ao emissor.")}
            onEnviarCertificado={(arquivo, senha) =>
              acaoConexao(() => conexao.enviarCertificado.mutateAsync({ arquivo, senha }), "Certificado enviado.")}
            onAtualizarStatus={() => void acaoConexao(() => conexao.atualizarStatus.mutateAsync(), "Status atualizado.")}
          />
          </div>

          <div className={classeParte("csc")}>
          <SecaoCscNfce
            habilitado={!motivoCscDesabilitado && !carregandoIdentidade && !carregando}
            motivoDesabilitado={motivoCscDesabilitado}
            producao={ambienteConfigFiscal(config?.ambiente) === "producao"}
          />

          <SecaoNumeracaoProdutos
            habilitado={!motivoCscDesabilitado && !carregandoIdentidade && !carregando && ambienteConfigFiscal(config?.ambiente) === "producao"}
          />
          </div>

          <div className={classeParte("perfis")}>
          <SecaoPerfisFiscais
            habilitado={!bloqueadoFilial && !carregandoIdentidade}
            motivoDesabilitado={bloqueadoFilial ? t("perfisFiscais.soMatriz") : null}
          />
          </div>
        </div>
  );

  if (secao) return conteudo;
  return (
    <AppLayout>
      <main className="flex-1 p-4 sm:p-6 overflow-auto">{conteudo}</main>
    </AppLayout>
  );
}
