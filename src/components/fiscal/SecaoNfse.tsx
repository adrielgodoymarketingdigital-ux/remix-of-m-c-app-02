import { AlertTriangle, CheckCircle2, Circle, Loader2, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { InfoNfse } from "@/hooks/useNfse";
import {
  ambienteConfigFiscal,
  ambienteEmissorCoerente,
  type CamposChecklistNfse,
  checklistNfse,
  erroCodigoNfse,
} from "@/lib/fiscal/nfse";
import { ATIVIDADES_SIMPLES_NFSE, regimeMeEpp } from "@/lib/fiscal/reformaTributaria";

export interface CamposNfseForm {
  nfse_codigo_tributacao_nacional: string;
  nfse_codigo_servico_municipal: string;
  nfse_codigo_nbs: string;
  nfse_item_lista_servico: string;
  nfse_aliquota_simples: string;
  nfse_revisado_contador: boolean;
  /** "" = não informada. Um de ATIVIDADES_SIMPLES_NFSE. */
  nfse_atividade_simples: string;
}

const SEM_ATIVIDADE = "__sem_atividade__";

export interface SecaoNfseProps {
  form: CamposNfseForm;
  onAlterar: <K extends keyof CamposNfseForm>(campo: K, valor: CamposNfseForm[K]) => void;
  /** Regime escolhido no formulário (a alíquota só é obrigatória no Simples Nacional). */
  regime: string;
  desabilitado: boolean;
  /** Dono em produção: só alíquota e atividade do Simples continuam editáveis. */
  soSimples?: boolean;
  /** Configuração JÁ SALVA (é ela que a emissão lê). */
  salva: CamposChecklistNfse | null;
  hoje: string;
  /** Leitura do emissor (fiscal-nfse-info), sob demanda. */
  info: { dados: InfoNfse | null; consultando: boolean; erro: string | null; onConsultar: () => void };
}

const CAMPOS_TEXTO: { campo: keyof Omit<CamposNfseForm, "nfse_revisado_contador" | "nfse_aliquota_simples" | "nfse_atividade_simples">; rotulo: string; ajuda: string }[] = [
  { campo: "nfse_codigo_tributacao_nacional", rotulo: "codigoTributacao", ajuda: "codigoTributacaoAjuda" },
  { campo: "nfse_codigo_servico_municipal", rotulo: "codigoMunicipal", ajuda: "codigoMunicipalAjuda" },
  { campo: "nfse_codigo_nbs", rotulo: "nbs", ajuda: "nbsAjuda" },
  { campo: "nfse_item_lista_servico", rotulo: "itemLista", ajuda: "itemListaAjuda" },
];

/**
 * Seção "NFS-e (serviço)" da tela Fiscal (fase 4, só admin). Os campos fazem
 * parte do formulário da página (mesmo Salvar). Checklist sobre o que está
 * salvo; dados do emissor (série, próximo número, ambiente, município) só
 * leitura, buscados sob demanda por fiscal-nfse-info. Nenhum valor sugerido.
 */
export function SecaoNfse(p: SecaoNfseProps) {
  const { t } = useTranslation("configuracoes");
  const { info } = p;
  const conectado = !!p.salva?.spedy_company_id;
  const itens = checklistNfse(p.salva, p.hoje);
  const empresa = info.dados?.empresa ?? null;
  // Coerente com a config: homologação x development, produção x production. Só avisa quando divergem.
  const producao = ambienteConfigFiscal(p.salva?.ambiente) === "producao";
  const ambienteOk = ambienteEmissorCoerente(p.salva?.ambiente, empresa?.ambiente);
  // Sem série ou próximo número a empresa não emite (Spedy, 2026-12-17). Só avisa; nada é gravado.
  const semSerieOuNumero = !!empresa && (!(empresa.serie ?? "").trim() || empresa.proximoNumero == null);

  const rotuloDe = (grupo: "ambientes" | "metodos", valor: string | null | undefined) =>
    valor ? t(`nfse.${grupo}.${valor}`, { defaultValue: valor }) : t("nfse.naoInformado");

  return (
    <Card className="rounded-2xl" data-testid="secao-nfse">
      <CardHeader id="fiscal-nfse">
        <CardTitle className="text-lg">{t("nfse.titulo")}</CardTitle>
        <CardDescription>{producao ? t("nfse.descricaoProducao") : t("nfse.descricao")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {p.soSimples && (
          <Alert data-testid="aviso-so-simples">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>{t("nfse.soSimples")}</AlertDescription>
          </Alert>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {CAMPOS_TEXTO.map(({ campo, rotulo, ajuda }) => {
            const erro = campo === "nfse_codigo_tributacao_nacional" || campo === "nfse_codigo_servico_municipal"
              ? erroCodigoNfse(campo, p.form[campo])
              : null;
            return (
              <div key={campo} className="space-y-1.5">
                <Label htmlFor={`fiscal-${campo}`}>{t(`nfse.${rotulo}`)}</Label>
                <Input
                  id={`fiscal-${campo}`}
                  maxLength={30}
                  autoComplete="off"
                  value={p.form[campo]}
                  disabled={p.desabilitado || p.soSimples}
                  aria-invalid={!!erro}
                  onChange={(e) => p.onAlterar(campo, e.target.value)}
                />
                {erro && <p className="text-xs text-destructive" data-testid={`erro-${campo}`}>{erro}</p>}
                <p className="text-xs text-muted-foreground">{t(`nfse.${ajuda}`)}</p>
              </div>
            );
          })}
          <div className="space-y-1.5">
            <Label htmlFor="fiscal-nfse_aliquota_simples">{t("nfse.aliquota")}</Label>
            <Input
              id="fiscal-nfse_aliquota_simples"
              inputMode="decimal"
              maxLength={6}
              autoComplete="off"
              value={p.form.nfse_aliquota_simples}
              disabled={p.desabilitado}
              onChange={(e) => p.onAlterar("nfse_aliquota_simples", e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {p.regime === "simples_nacional" && <span className="font-medium">{t("nfse.aliquotaObrigatoria")} </span>}
              {t("nfse.aliquotaAjuda")}
            </p>
          </div>
          {/* Reforma tributária: só ME/EPP (Simples Nacional). Sem valor sugerido: decisão do contador. */}
          {regimeMeEpp(p.regime) && (
            <div className="space-y-1.5 sm:col-span-2" data-testid="campo-atividade-simples">
              <Label htmlFor="fiscal-nfse_atividade_simples">{t("nfse.atividadeSimples")}</Label>
              <Select
                value={p.form.nfse_atividade_simples || SEM_ATIVIDADE}
                disabled={p.desabilitado}
                onValueChange={(v) => p.onAlterar("nfse_atividade_simples", v === SEM_ATIVIDADE ? "" : v)}
              >
                <SelectTrigger id="fiscal-nfse_atividade_simples"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={SEM_ATIVIDADE}>{t("nfse.atividadeSimplesNaoInformada")}</SelectItem>
                  {ATIVIDADES_SIMPLES_NFSE.map((a) => (
                    <SelectItem key={a} value={a}>{t(`nfse.atividadesSimples.${a}`)} ({a})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                <span className="font-medium">{t("nfse.atividadeSimplesObrigatoria")} </span>
                {t("nfse.atividadeSimplesAjuda")}
              </p>
            </div>
          )}
        </div>

        <div className="flex items-start gap-3 rounded-lg border p-3">
          <Checkbox
            id="fiscal-nfse-revisado"
            checked={p.form.nfse_revisado_contador}
            disabled={p.desabilitado || p.soSimples}
            onCheckedChange={(v) => p.onAlterar("nfse_revisado_contador", v === true)}
          />
          <Label htmlFor="fiscal-nfse-revisado" className="font-normal leading-snug">{t("nfse.revisado")}</Label>
        </div>

        <div className="space-y-2" data-testid="checklist-nfse">
          <p className="text-sm font-medium">{t("nfse.checklistTitulo")}</p>
          <ul className="space-y-1.5">
            {itens.map(({ item, ok }) => (
              <li key={item} className="flex items-center gap-2 text-sm" data-ok={ok}>
                {ok
                  ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                  : <Circle className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
                <span className={ok ? "" : "text-muted-foreground"}>{t(`nfse.checklist.${item}`)}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">{t("nfse.avisoSalvar")}</p>
        </div>

        <div className="space-y-3 rounded-lg border p-3" data-testid="emissor-nfse">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">{t("nfse.emissorTitulo")}</p>
            <Button type="button" variant="outline" size="sm" disabled={!conectado || info.consultando} onClick={info.onConsultar}>
              {info.consultando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              {info.consultando ? t("nfse.consultando") : t("nfse.consultar")}
            </Button>
          </div>
          {!conectado && <p className="text-sm text-muted-foreground">{t("nfse.semConexao")}</p>}
          {info.erro && <p className="text-sm text-destructive">{info.erro}</p>}
          {info.dados?.erros.empresa && <p className="text-sm text-destructive">{info.dados!.erros.empresa}</p>}
          {empresa && (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
              <div><dt className="text-muted-foreground">{t("nfse.ambiente")}</dt><dd className="font-medium">{rotuloDe("ambientes", empresa.ambiente)}</dd></div>
              <div><dt className="text-muted-foreground">{t("nfse.metodo")}</dt><dd className="font-medium">{rotuloDe("metodos", empresa.metodoEmissao)}</dd></div>
              <div><dt className="text-muted-foreground">{t("nfse.serie")}</dt><dd className="font-medium">{empresa.serie ?? t("nfse.naoInformado")}</dd></div>
              <div><dt className="text-muted-foreground">{t("nfse.proximoNumero")}</dt><dd className="font-medium">{empresa.proximoNumero ?? t("nfse.naoInformado")}</dd></div>
            </dl>
          )}
          {empresa && !ambienteOk && (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>{producao ? t("nfse.avisoAmbienteProducao") : t("nfse.avisoAmbiente")}</AlertDescription>
            </Alert>
          )}
          {semSerieOuNumero && (
            <Alert data-testid="aviso-serie-numero">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>{t("nfse.avisoSemSerieNumero")}</AlertDescription>
            </Alert>
          )}
          {empresa && <p className="text-xs text-amber-700">{t("nfse.avisoSequencia")}</p>}
          {info.dados?.municipio && (
            <div className="space-y-1 text-sm">
              <p className="text-muted-foreground">
                {t("nfse.municipioTitulo")}: {[info.dados!.municipio.nome, info.dados!.municipio.uf].filter(Boolean).join(" / ")}
              </p>
              <ul className="list-disc pl-5">
                {info.dados!.municipio.provedores.map((pr) => (
                  <li key={`${pr.codigo}-${pr.metodoEmissao}`}>
                    {pr.nome} ({rotuloDe("metodos", pr.metodoEmissao)}){pr.regimes.length > 0 ? ` - ${pr.regimes.join(", ")}` : ""}
                    {(pr.autenticacao === "userName" || pr.autenticacao === "token") && ` - ${t("nfse.loginPrefeitura")}`}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {info.dados?.erros.municipio && <p className="text-sm text-muted-foreground">{info.dados!.erros.municipio}</p>}
        </div>
      </CardContent>
    </Card>
  );
}
