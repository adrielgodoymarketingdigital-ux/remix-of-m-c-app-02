import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { MovimentoGravado } from "@/hooks/useAplicacoes";
import { dataBrasiliaISO } from "@/lib/dataBrasilia";
import { formatCurrency, parseValorMonetarioBR } from "@/lib/formatters";
import {
  dataSugerida,
  montarMovimento,
  periodoDoRendimento,
  resgateAcimaDoSaldo,
  tipoDoPeriodo,
  type DestinoRendimento,
  type MovimentoDono,
  type NaturezaMovimento,
  type TipoPeriodo,
} from "@/lib/financeiro/movimentosDono";
import { cn } from "@/lib/utils";

interface DialogMovimentoDonoProps {
  /** Tipo a lançar (ou do movimento em edição); null = diálogo fechado. */
  natureza: NaturezaMovimento | null;
  /** Movimento em edição; null = lançamento novo. */
  movimento: MovimentoGravado | null;
  saldoAplicado: number;
  temRendimentoNoPeriodo: (inicio: string, fim: string, ignorarId?: string) => Promise<boolean>;
  onOpenChange: (open: boolean) => void;
  /** Grava; true = deu certo (o diálogo fecha). */
  onSalvar: (movimento: MovimentoDono) => Promise<boolean>;
}

const PERIODOS: TipoPeriodo[] = ["dia", "mes", "periodo"];
const DESTINOS: DestinoRendimento[] = ["conta", "aplicacao"];
const ANOS_ATRAS = 5;

function Aviso({ children }: { children: string }) {
  return (
    <p role="status" className="flex items-start gap-2 rounded-lg bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-800 dark:text-amber-300">
      <TriangleAlert className="mt-px h-4 w-4 shrink-0" aria-hidden="true" />
      {children}
    </p>
  );
}

/** Lançar ou editar retirada, aplicação, resgate ou rendimento. Só dono e admin. */
export function DialogMovimentoDono({ natureza, movimento, saldoAplicado, temRendimentoNoPeriodo, onOpenChange, onSalvar }: DialogMovimentoDonoProps) {
  const { t, i18n } = useTranslation("financeiro");
  const [valor, setValor] = useState("");
  const [data, setData] = useState("");
  // Enquanto a pessoa não mexe na data, ela acompanha o fim do período.
  const [dataEscolhida, setDataEscolhida] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [jaNoSaldo, setJaNoSaldo] = useState(false);
  const [destino, setDestino] = useState<DestinoRendimento | null>(null);
  const [tipoPeriodo, setTipoPeriodo] = useState<TipoPeriodo>("mes");
  const [dia, setDia] = useState("");
  const [mes, setMes] = useState("");
  const [inicio, setInicio] = useState("");
  const [fim, setFim] = useState("");
  const [repetido, setRepetido] = useState(false);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!natureza) return;
    const hoje = dataBrasiliaISO();
    const p = movimento?.periodo ?? null;
    setValor(movimento ? movimento.valor.toFixed(2).replace(".", ",") : "");
    setData(movimento?.data ?? hoje);
    setDataEscolhida(!!movimento);
    setMotivo(movimento?.motivo ?? "");
    setJaNoSaldo(movimento ? !movimento.contaNoSaldo : false);
    setDestino(movimento ? (movimento.contaNoSaldo ? "conta" : "aplicacao") : null);
    setTipoPeriodo(tipoDoPeriodo(p?.inicio ?? null, p?.fim ?? null));
    setDia(p?.inicio ?? hoje);
    setMes((p?.inicio ?? hoje).slice(0, 7));
    setInicio(p?.inicio ?? `${hoje.slice(0, 7)}-01`);
    setFim(p?.fim ?? hoje);
    setRepetido(false);
  }, [natureza, movimento]);

  const rendimento = natureza === "rendimento";
  const periodo = useMemo(
    () => (rendimento ? periodoDoRendimento({ tipo: tipoPeriodo, dia, mes, inicio, fim }) : null),
    [rendimento, tipoPeriodo, dia, mes, inicio, fim],
  );
  const inicioPeriodo = periodo?.inicio;
  const fimPeriodo = periodo?.fim;

  useEffect(() => {
    if (fimPeriodo && !dataEscolhida) setData(dataSugerida(fimPeriodo, dataBrasiliaISO()));
  }, [fimPeriodo, dataEscolhida]);

  const idEdicao = movimento?.id;
  useEffect(() => {
    setRepetido(false);
    if (!inicioPeriodo || !fimPeriodo) return;
    let vale = true;
    void temRendimentoNoPeriodo(inicioPeriodo, fimPeriodo, idEdicao).then((tem) => { if (vale) setRepetido(tem); });
    return () => { vale = false; };
  }, [inicioPeriodo, fimPeriodo, idEdicao, temRendimentoNoPeriodo]);

  const valorNumero = parseValorMonetarioBR(valor);
  const pronto = natureza
    ? montarMovimento({ natureza, valor: valorNumero, data, motivo, jaNoSaldo, destino, periodo })
    : null;
  const resgateAlto = natureza === "resgate" && valorNumero > 0
    && resgateAcimaDoSaldo(valorNumero, saldoAplicado, movimento?.valor);

  const confirmar = async () => {
    if (!pronto || salvando) return;
    setSalvando(true);
    const ok = await onSalvar(pronto);
    setSalvando(false);
    if (ok) onOpenChange(false);
  };

  const anoAtual = Number(dataBrasiliaISO().slice(0, 4));
  const anoEscolhido = Number(mes.slice(0, 4)) || anoAtual;
  const anos = [...new Set([...Array.from({ length: ANOS_ATRAS + 1 }, (_, i) => anoAtual - i), anoEscolhido])].sort((a, b) => b - a);
  const nomeMes = new Intl.DateTimeFormat(i18n.language, { month: "long", timeZone: "UTC" });
  const resgate = natureza === "resgate";

  return (
    <Dialog open={!!natureza} onOpenChange={(open) => { if (!salvando) onOpenChange(open); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        {natureza && (
          <>
            <DialogHeader>
              <DialogTitle>
                {movimento ? t("dialogo.editar", { tipo: t(`tipos.${natureza}`) }) : t(`dialogo.titulos.${natureza}`)}
              </DialogTitle>
              <DialogDescription>{t(`dialogo.explicacoes.${natureza}`)}</DialogDescription>
            </DialogHeader>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="movimento-valor">{t("dialogo.valor")}</Label>
                <Input id="movimento-valor" inputMode="decimal" placeholder="0,00" value={valor} onChange={(e) => setValor(e.target.value)} autoFocus />
              </div>
              {resgateAlto && <Aviso>{t("dialogo.avisoResgate", { saldo: formatCurrency(saldoAplicado) })}</Aviso>}

              {rendimento && (
                <>
                  <fieldset className="space-y-2">
                    <legend className="text-sm font-medium">{t("dialogo.referente")}</legend>
                    <div className="grid grid-cols-3 gap-2">
                      {PERIODOS.map((p) => (
                        <Button
                          key={p}
                          type="button"
                          variant={tipoPeriodo === p ? "default" : "outline"}
                          aria-pressed={tipoPeriodo === p}
                          onClick={() => setTipoPeriodo(p)}
                          className="h-10 px-2 text-sm"
                        >
                          {t(`dialogo.periodos.${p}`)}
                        </Button>
                      ))}
                    </div>
                    {tipoPeriodo === "dia" && (
                      <Input type="date" aria-label={t("dialogo.dia")} value={dia} onChange={(e) => setDia(e.target.value)} />
                    )}
                    {tipoPeriodo === "mes" && (
                      <div className="grid grid-cols-2 gap-2">
                        <Select value={mes.slice(5, 7)} onValueChange={(m) => setMes(`${anoEscolhido}-${m}`)}>
                          <SelectTrigger aria-label={t("dialogo.mes")}><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0")).map((m, i) => (
                              <SelectItem key={m} value={m}>{nomeMes.format(new Date(Date.UTC(2026, i, 1)))}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Select value={String(anoEscolhido)} onValueChange={(a) => setMes(`${a}-${mes.slice(5, 7)}`)}>
                          <SelectTrigger aria-label={t("dialogo.ano")}><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {anos.map((a) => <SelectItem key={a} value={String(a)}>{a}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                    {tipoPeriodo === "periodo" && (
                      <div className="grid grid-cols-2 gap-2">
                        <div className="min-w-0 space-y-1">
                          <Label htmlFor="movimento-inicio" className="text-xs">{t("dialogo.inicio")}</Label>
                          <Input id="movimento-inicio" type="date" value={inicio} max={fim || undefined} onChange={(e) => setInicio(e.target.value)} />
                        </div>
                        <div className="min-w-0 space-y-1">
                          <Label htmlFor="movimento-fim" className="text-xs">{t("dialogo.fim")}</Label>
                          <Input id="movimento-fim" type="date" value={fim} min={inicio || undefined} onChange={(e) => setFim(e.target.value)} />
                        </div>
                      </div>
                    )}
                  </fieldset>
                  {repetido && <Aviso>{t("dialogo.avisoRepetido")}</Aviso>}

                  <fieldset>
                    <legend className="mb-2 text-sm font-medium">{t("dialogo.destino")}</legend>
                    <RadioGroup value={destino ?? ""} onValueChange={(d) => setDestino(d as DestinoRendimento)} className="gap-2">
                      {DESTINOS.map((d) => (
                        <Label
                          key={d}
                          htmlFor={`movimento-destino-${d}`}
                          className={cn("flex cursor-pointer items-start gap-3 rounded-lg border p-3 font-normal", destino === d && "border-primary bg-primary/5")}
                        >
                          <RadioGroupItem id={`movimento-destino-${d}`} value={d} className="mt-0.5 shrink-0" />
                          <span className="min-w-0 space-y-0.5">
                            <span className="block text-sm font-medium">{t(`dialogo.destinos.${d}`)}</span>
                            <span className="block text-xs text-muted-foreground">{t(`dialogo.destinosAjuda.${d}`)}</span>
                          </span>
                        </Label>
                      ))}
                    </RadioGroup>
                  </fieldset>
                </>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="movimento-data">{rendimento ? t("dialogo.dataCredito") : t("dialogo.data")}</Label>
                <Input id="movimento-data" type="date" value={data} onChange={(e) => { setData(e.target.value); setDataEscolhida(true); }} />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="movimento-motivo">{t("dialogo.observacao")}</Label>
                <Input id="movimento-motivo" maxLength={200} placeholder={t("dialogo.observacaoExemplo")} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
              </div>

              {!rendimento && (
                <div className="flex items-start justify-between gap-3 rounded-lg border p-3">
                  <div className="space-y-0.5">
                    <Label htmlFor="movimento-ja-no-saldo">{t(resgate ? "dialogo.jaEntrou" : "dialogo.jaSaiu")}</Label>
                    <p id="movimento-ja-no-saldo-ajuda" className="text-xs text-muted-foreground">
                      {t(resgate ? "dialogo.jaEntrouAjuda" : "dialogo.jaSaiuAjuda")}
                    </p>
                  </div>
                  <Switch id="movimento-ja-no-saldo" aria-describedby="movimento-ja-no-saldo-ajuda" checked={jaNoSaldo} onCheckedChange={setJaNoSaldo} />
                </div>
              )}
            </div>

            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={salvando}>{t("dialogo.cancelar")}</Button>
              <Button onClick={confirmar} disabled={!pronto || salvando}>
                {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                {t("dialogo.salvar")}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
