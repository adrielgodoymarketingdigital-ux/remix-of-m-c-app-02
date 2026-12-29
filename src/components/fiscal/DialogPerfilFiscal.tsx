import { type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { InputDecimal } from "@/components/ui/input-decimal";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { codigosNaoAceitosPerfil, CSOSN_SIMPLES } from "@/lib/fiscal/notaProdutosOS";
import {
  type DadosPerfilFiscal,
  type ErroCampoPerfil,
  envolveSt,
  FORM_PERFIL_VAZIO,
  type FormPerfilFiscal,
  pedeAliquota,
  validarPerfilFiscal,
} from "@/lib/fiscal/perfilFiscalLoja";

const ORIGENS = ["0", "1", "2", "3", "4", "5", "6", "7", "8"] as const;

export interface AberturaPerfilFiscal {
  /** null = perfil novo. */
  id: string | null;
  form: FormPerfilFiscal;
  confirmado: boolean;
}

export interface DialogPerfilFiscalProps {
  /** null = fechado. */
  abertura: AberturaPerfilFiscal | null;
  salvando: boolean;
  erroSalvar: boolean;
  onFechar: () => void;
  onSalvar: (dados: DadosPerfilFiscal, confirmado: boolean) => void;
}

/**
 * Criar/editar um perfil fiscal da loja. Nada vem preenchido além do que o modelo
 * traz (nome, CFOP, CSOSN e PIS/COFINS). Mexeu em qualquer campo, a confirmação é desmarcada:
 * só vale o que o dono confirmou depois da última mudança.
 */
export function DialogPerfilFiscal({ abertura, salvando, erroSalvar, onFechar, onSalvar }: DialogPerfilFiscalProps) {
  const { t } = useTranslation("configuracoes");
  const [form, setForm] = useState<FormPerfilFiscal>(abertura?.form ?? FORM_PERFIL_VAZIO);
  const [confirmado, setConfirmado] = useState(abertura?.confirmado ?? false);
  const [erros, setErros] = useState<ErroCampoPerfil[]>([]);

  useEffect(() => {
    if (!abertura) return;
    setForm(abertura.form);
    setConfirmado(abertura.confirmado);
    setErros([]);
  }, [abertura]);

  const alterar = (parcial: Partial<FormPerfilFiscal>) => {
    setForm((f) => ({ ...f, ...parcial }));
    setConfirmado(false);
    setErros([]);
  };

  const salvar = () => {
    const v = validarPerfilFiscal(form, confirmado);
    if ("erros" in v) {
      setErros(v.erros);
      return;
    }
    onSalvar(v.dados, confirmado);
  };

  const naoAceitos = codigosNaoAceitosPerfil({ ...form, regime_tributario: null, uf: null, tipo_item: "produto" });
  const campo = (nome: ErroCampoPerfil, id: string, controle: ReactNode) => (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{t(`perfisFiscais.campos.${nome}.rotulo`)}</Label>
      {controle}
      <p id={`${id}-ajuda`} className="text-xs text-muted-foreground">{t(`perfisFiscais.campos.${nome}.ajuda`)}</p>
      {erros.includes(nome) && (
        <p className="text-xs font-medium text-destructive" role="alert" data-erro={nome}>{t(`perfisFiscais.campos.${nome}.erro`)}</p>
      )}
    </div>
  );

  return (
    <Dialog open={!!abertura} onOpenChange={(aberto) => !aberto && !salvando && onFechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg" data-testid="dialog-perfil-fiscal">
        <DialogHeader>
          <DialogTitle>{t(abertura?.id ? "perfisFiscais.editarTitulo" : "perfisFiscais.novoTitulo")}</DialogTitle>
          <DialogDescription>{t("perfisFiscais.formDescricao")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {campo("nome", "perfil-nome",
            <Input id="perfil-nome" maxLength={80} autoComplete="off" value={form.nome} aria-describedby="perfil-nome-ajuda"
              onChange={(e) => alterar({ nome: e.target.value })} />)}
          {campo("cfop", "perfil-cfop",
            <Input id="perfil-cfop" inputMode="numeric" maxLength={4} autoComplete="off" value={form.cfop} aria-describedby="perfil-cfop-ajuda"
              onChange={(e) => alterar({ cfop: e.target.value.replace(/\D/g, "") })} />)}
          {campo("csosn", "perfil-csosn",
            <Select value={form.csosn_cst} onValueChange={(csosn_cst) => alterar({ csosn_cst })}>
              <SelectTrigger id="perfil-csosn" aria-describedby="perfil-csosn-ajuda"><SelectValue placeholder={t("perfisFiscais.escolha")} /></SelectTrigger>
              <SelectContent>
                {CSOSN_SIMPLES.map((c) => <SelectItem key={c} value={c}>{t(`perfisFiscais.csosn.${c}`)}</SelectItem>)}
              </SelectContent>
            </Select>)}
          {pedeAliquota(form.csosn_cst) && campo("aliquota_credito", "perfil-aliquota",
            <InputDecimal id="perfil-aliquota" casasDecimais={4} value={form.aliquota_credito_sn} aria-describedby="perfil-aliquota-ajuda"
              onChange={(aliquota_credito_sn) => alterar({ aliquota_credito_sn })} />)}
          {campo("origem", "perfil-origem",
            <Select value={form.origem} onValueChange={(origem) => alterar({ origem })}>
              <SelectTrigger id="perfil-origem" aria-describedby="perfil-origem-ajuda"><SelectValue placeholder={t("perfisFiscais.escolha")} /></SelectTrigger>
              <SelectContent>
                {ORIGENS.map((o) => <SelectItem key={o} value={o}>{t(`perfisFiscais.origem.${o}`)}</SelectItem>)}
              </SelectContent>
            </Select>)}
          {campo("pis_cofins", "perfil-pis-cofins",
            <Input id="perfil-pis-cofins" inputMode="numeric" maxLength={2} autoComplete="off" value={form.pis_cofins} aria-describedby="perfil-pis-cofins-ajuda"
              onChange={(e) => alterar({ pis_cofins: e.target.value.replace(/\D/g, "") })} />)}

          {envolveSt(form.csosn_cst) && (
            <p className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200" data-testid="perfil-aviso-st">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0">{t("perfisFiscais.avisoSt")}</span>
            </p>
          )}
          {naoAceitos.map((n) => (
            <p key={n} className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200" data-nao-aceito={n}>
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0">{t(`perfisFiscais.avisoCodigo.${n}`)}</span>
            </p>
          ))}

          <div className="space-y-1 rounded-lg border p-3">
            <div className="flex items-start gap-3">
              <Checkbox id="perfil-confirmado" className="mt-0.5" checked={confirmado} onCheckedChange={(v) => { setConfirmado(v === true); setErros([]); }} />
              <Label htmlFor="perfil-confirmado" className="leading-snug">{t("perfisFiscais.confirmei")}</Label>
            </div>
            <p className="text-xs text-muted-foreground">{t("perfisFiscais.confirmeiAjuda")}</p>
          </div>
          {erroSalvar && <p className="text-sm text-destructive" role="alert" data-testid="perfil-erro-salvar">{t("perfisFiscais.erroSalvar")}</p>}
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" disabled={salvando} onClick={onFechar}>{t("perfisFiscais.cancelar")}</Button>
          <Button type="button" disabled={salvando} onClick={salvar} data-testid="perfil-salvar">
            {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {salvando ? t("perfisFiscais.salvando") : t(confirmado ? "perfisFiscais.salvar" : "perfisFiscais.salvarPendente")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
