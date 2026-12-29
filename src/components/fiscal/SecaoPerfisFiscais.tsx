import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ClipboardCopy, FilePlus2, Loader2, Pencil, Plus, Power, ReceiptText } from "lucide-react";
import { toast } from "sonner";
import { type AberturaPerfilFiscal, DialogPerfilFiscal } from "@/components/fiscal/DialogPerfilFiscal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { usePerfisFiscaisLoja } from "@/hooks/usePerfisFiscaisLoja";
import { codigosNaoAceitosPerfil, faltasPerfilLoja } from "@/lib/fiscal/notaProdutosOS";
import {
  type DadosPerfilFiscal,
  envolveSt,
  FORM_PERFIL_VAZIO,
  formDoModelo,
  formDoPerfil,
  pedeAliquota,
  type PerfilFiscal,
  resumoParaContador,
  textoAliquota,
} from "@/lib/fiscal/perfilFiscalLoja";

export interface SecaoPerfisFiscaisProps {
  /** false = filial ou identidade ainda carregando: não lê nem grava. */
  habilitado: boolean;
  motivoDesabilitado?: string | null;
}

const COR = {
  pronto: "bg-green-100 text-green-800 dark:bg-green-950/40 dark:text-green-300",
  pendente: "bg-amber-100 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200",
  desativado: "bg-muted text-muted-foreground",
} as const;

/** Fiscal › Perfis fiscais (fase 6): o lojista copia um modelo ou cria do zero e confirma com o contador dele. */
export function SecaoPerfisFiscais({ habilitado, motivoDesabilitado }: SecaoPerfisFiscaisProps) {
  const { t } = useTranslation("configuracoes");
  const { consulta, salvar, definirAtivo } = usePerfisFiscaisLoja(habilitado);
  const [abertura, setAbertura] = useState<AberturaPerfilFiscal | null>(null);

  const abrir = (a: AberturaPerfilFiscal) => {
    salvar.reset();
    setAbertura(a);
  };

  const gravar = async (dados: DadosPerfilFiscal, confirmado: boolean) => {
    if (!abertura) return;
    try {
      await salvar.mutateAsync({ id: abertura.id, dados, confirmado });
      toast.success(t(confirmado ? "perfisFiscais.salvo" : "perfisFiscais.salvoPendente"));
      setAbertura(null);
    } catch {
      // O diálogo fica aberto, com o que foi digitado e o aviso (salvar.isError).
    }
  };

  const alternar = async (p: PerfilFiscal) => {
    try {
      await definirAtivo.mutateAsync({ id: p.id, ativo: !p.ativo });
      toast.success(t(p.ativo ? "perfisFiscais.desativado" : "perfisFiscais.reativado"));
    } catch {
      toast.error(t("perfisFiscais.erroSalvar"));
    }
  };

  const copiar = async (p: PerfilFiscal) => {
    const resumo = resumoParaContador(p, {
      titulo: t("perfisFiscais.resumo.titulo"),
      cfop: "CFOP",
      csosn: "CSOSN",
      origem: t("perfisFiscais.campos.origem.rotulo"),
      pisCofins: t("perfisFiscais.campos.pis_cofins.rotulo"),
      aliquota: t("perfisFiscais.campos.aliquota_credito.rotulo"),
      aPreencher: t("perfisFiscais.resumo.aPreencher"),
      rodape: t("perfisFiscais.resumo.rodape"),
    });
    try {
      await navigator.clipboard.writeText(resumo);
      toast.success(t("perfisFiscais.resumo.copiado"));
    } catch {
      toast.error(t("perfisFiscais.resumo.erro"));
    }
  };

  const codigos = (p: PerfilFiscal) =>
    [
      p.cfop && `CFOP ${p.cfop}`,
      p.csosn_cst && `CSOSN ${p.csosn_cst}`,
      p.origem && t("perfisFiscais.linhaOrigem", { v: p.origem }),
      p.pis_cofins && `PIS/COFINS ${p.pis_cofins}`,
      pedeAliquota(p.csosn_cst) && p.aliquota_credito_sn != null && t("perfisFiscais.linhaCredito", { v: textoAliquota(p.aliquota_credito_sn) }),
    ].filter(Boolean).join(" · ");

  const { modelos = [], meus = [] } = consulta.data ?? {};

  return (
    <Card className="rounded-2xl" id="perfis-fiscais" data-testid="secao-perfis-fiscais">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <ReceiptText className="h-5 w-5" aria-hidden="true" /> {t("perfisFiscais.titulo")}
        </CardTitle>
        <CardDescription>{t("perfisFiscais.abertura")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {!habilitado && motivoDesabilitado && <p className="text-sm text-muted-foreground">{motivoDesabilitado}</p>}
        {habilitado && consulta.isLoading && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="perfis-carregando">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> {t("perfisFiscais.carregando")}
          </p>
        )}
        {habilitado && consulta.isError && !consulta.data && (
          <div className="space-y-2" data-testid="perfis-erro">
            <p className="text-sm text-destructive">{t("perfisFiscais.erroCarregar")}</p>
            <Button type="button" variant="outline" size="sm" className="h-9" disabled={consulta.isFetching} onClick={() => void consulta.refetch()}>
              {t("perfisFiscais.tentarDeNovo")}
            </Button>
          </div>
        )}

        {habilitado && consulta.data && (
          <>
            <section className="space-y-3" aria-labelledby="perfis-meus">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 id="perfis-meus" className="text-sm font-semibold">{t("perfisFiscais.meus")}</h3>
                <Button type="button" size="sm" variant="outline" className="h-9" data-testid="perfil-novo"
                  onClick={() => abrir({ id: null, form: FORM_PERFIL_VAZIO, confirmado: false })}>
                  <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" /> {t("perfisFiscais.novo")}
                </Button>
              </div>
              {meus.length === 0 ? (
                <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground" data-testid="perfis-vazio">{t("perfisFiscais.vazio")}</p>
              ) : (
                <ul className="space-y-2" data-testid="perfis-meus-lista">
                  {meus.map((p) => {
                    const faltas = faltasPerfilLoja(p);
                    const situacao = !p.ativo ? "desativado" : faltas.length > 0 ? "pendente" : "pronto";
                    return (
                      <li key={p.id} className="space-y-2 rounded-lg border p-3" data-situacao={situacao}>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <span className="min-w-0 break-words text-sm font-medium">{p.nome}</span>
                          <Badge variant="secondary" className={COR[situacao]}>{t(`perfisFiscais.situacao.${situacao}`)}</Badge>
                        </div>
                        {codigos(p) && <p className="text-xs text-muted-foreground">{codigos(p)}</p>}
                        {situacao === "pendente" && (
                          <p className="text-sm text-amber-900 dark:text-amber-200">
                            {t("perfisFiscais.falta", { lista: faltas.map((f) => t(`perfisFiscais.faltas.${f}`)).join(", ") })}
                          </p>
                        )}
                        {p.ativo && envolveSt(p.csosn_cst) && (
                          <p className="text-sm text-amber-900 dark:text-amber-200">{t("perfisFiscais.avisoSt")}</p>
                        )}
                        {p.ativo && codigosNaoAceitosPerfil(p).map((n) => (
                          <p key={n} className="text-sm text-amber-900 dark:text-amber-200">{t(`perfisFiscais.avisoCodigo.${n}`)}</p>
                        ))}
                        <div className="flex flex-wrap gap-2">
                          <Button type="button" size="sm" variant="outline" className="h-9"
                            onClick={() => abrir({ id: p.id, form: formDoPerfil(p), confirmado: faltas.length === 0 })}>
                            <Pencil className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> {t("perfisFiscais.editar")}
                          </Button>
                          <Button type="button" size="sm" variant="outline" className="h-auto min-h-9 whitespace-normal text-left" onClick={() => void copiar(p)}>
                            <ClipboardCopy className="mr-1.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {t("perfisFiscais.copiarResumo")}
                          </Button>
                          <Button type="button" size="sm" variant="ghost" className="h-9" disabled={definirAtivo.isPending} onClick={() => void alternar(p)}>
                            <Power className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> {t(p.ativo ? "perfisFiscais.desativar" : "perfisFiscais.reativar")}
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="space-y-3" aria-labelledby="perfis-modelos">
              <div>
                <h3 id="perfis-modelos" className="text-sm font-semibold">{t("perfisFiscais.modelos")}</h3>
                <p className="text-xs text-muted-foreground">{t("perfisFiscais.modelosAjuda")}</p>
              </div>
              {modelos.length === 0
                ? <p className="text-sm text-muted-foreground">{t("perfisFiscais.semModelos")}</p>
                : (
                  <ul className="divide-y rounded-lg border" data-testid="perfis-modelos-lista">
                    {modelos.map((m) => (
                      <li key={m.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <p className="break-words text-sm font-medium">{m.nome}</p>
                          {m.descricao && <p className="text-xs text-muted-foreground">{m.descricao}</p>}
                          <p className="text-xs text-muted-foreground">{codigos(m)}</p>
                          {envolveSt(m.csosn_cst) && (
                            <p className="text-sm text-amber-900 dark:text-amber-200" data-testid="modelo-aviso-st">{t("perfisFiscais.avisoSt")}</p>
                          )}
                        </div>
                        <Button type="button" size="sm" variant="outline" className="h-9 shrink-0 self-start sm:self-center"
                          onClick={() => abrir({ id: null, form: formDoModelo(m), confirmado: false })}>
                          <FilePlus2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> {t("perfisFiscais.usarModelo")}
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
            </section>
          </>
        )}
      </CardContent>

      <DialogPerfilFiscal
        abertura={abertura}
        salvando={salvar.isPending}
        erroSalvar={salvar.isError}
        onFechar={() => setAbertura(null)}
        onSalvar={(dados, confirmado) => void gravar(dados, confirmado)}
      />
    </Card>
  );
}
