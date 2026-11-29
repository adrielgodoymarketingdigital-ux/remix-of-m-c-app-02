import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { AlertTriangle, BellRing, CalendarIcon, Check, Clock, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { localeDateFnsCarregado } from "@/lib/i18n/localeDateFns";
import type { Idioma } from "@/lib/i18n/idiomas";
import {
  AVISOS_PADRAO_MIN,
  MAX_AVISOS,
  OPCOES_AVISO_MIN,
  alternarAviso,
  ESTADO_RETIRADA_VAZIO,
  avisoJaPassou,
  formatarMinutos,
  lerMinutosDigitados,
  mascararHora,
  montarRetiradaISO,
  normalizarAvisos,
  sugerirHora,
  type EstadoRetirada,
} from "@/lib/ordemServico/avisoRetirada";

function lerPreferencia(chave: string): number[] {
  try {
    const bruto = localStorage.getItem(chave);
    if (bruto === null) return [...AVISOS_PADRAO_MIN];
    return normalizarAvisos(JSON.parse(bruto));
  } catch {
    return [...AVISOS_PADRAO_MIN];
  }
}

function gravarPreferencia(chave: string, avisos: number[]) {
  try {
    localStorage.setItem(chave, JSON.stringify(avisos));
  } catch {
    /* modo privado / cota: só não lembra */
  }
}

const paraData = (iso: string): Date | undefined => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
};

interface CampoRetiradaPrevistaProps {
  valor: EstadoRetirada | undefined;
  onChange: (valor: EstadoRetirada) => void;
  /** chavePreferenciaAvisos(...) */
  chavePreferencia: string;
  className?: string;
}

/**
 * "Retirada prevista" (opcional) do cadastro da OS: data + hora 24 h no fuso do
 * aparelho e os avisos como chips. Sem data, a seção de avisos some e nada das
 * colunas novas vai para a gravação (camposRetiradaParaGravar).
 */
export function CampoRetiradaPrevista({ valor: valorRecebido, onChange, chavePreferencia, className }: CampoRetiradaPrevistaProps) {
  // formData montado por fora (sem o campo) = sem horário, em vez de quebrar a etapa.
  const valor = valorRecebido ?? ESTADO_RETIRADA_VAZIO;
  const { t, i18n } = useTranslation("servicos");
  const id = useId();
  const [agora, setAgora] = useState(() => Date.now());
  const [calendarioAberto, setCalendarioAberto] = useState(false);
  const [outro, setOutro] = useState("");
  const [outroErro, setOutroErro] = useState(false);

  // "já passou" e o aviso amarelo acompanham o relógio enquanto o campo está na tela.
  useEffect(() => {
    if (!valor.data) return;
    const timer = window.setInterval(() => setAgora(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [valor.data]);

  const localeCalendario = localeDateFnsCarregado(i18n.language as Idioma) ?? ptBR;
  const iso = valor.data ? montarRetiradaISO(valor.data, valor.hora) : null;
  const retiradaMs = iso ? Date.parse(iso) : null;
  const horaIncompleta = !!valor.data && !iso;
  const noPassado = retiradaMs !== null && retiradaMs <= agora;
  const avisos = valor.avisos ?? [];
  // Opções fixas + personalizados marcados (sem o corte de 5 da normalização).
  const chips = [...new Set([...OPCOES_AVISO_MIN, ...avisos])].sort((x, y) => y - x);

  const rotulo = (m: number) => (m === 0 ? t("retiradaOS.naHora") : formatarMinutos(m));

  const escolherData = (data: Date | undefined) => {
    if (!data) return;
    const agoraMs = Date.now();
    setAgora(agoraMs);
    const yyyyMMdd = format(data, "yyyy-MM-dd");
    onChange({
      data: yyyyMMdd,
      hora: valor.hora || sugerirHora(agoraMs),
      avisos: valor.avisos ?? lerPreferencia(chavePreferencia),
    });
    setCalendarioAberto(false);
  };

  const mudarAvisos = (novos: number[]) => {
    gravarPreferencia(chavePreferencia, novos);
    onChange({ ...valor, avisos: novos });
  };

  const adicionarOutro = () => {
    const n = lerMinutosDigitados(outro);
    if (n === null) {
      setOutroErro(true);
      return;
    }
    setOutroErro(false);
    setOutro("");
    if (!avisos.includes(n)) mudarAvisos(alternarAviso(avisos, n));
  };

  const limpar = () => {
    setOutro("");
    setOutroErro(false);
    onChange({ data: "", hora: "", avisos: valor.avisos });
  };

  return (
    <div className={cn("space-y-2 min-w-0", className)} data-campo-retirada>
      <div>
        <p className="text-sm font-medium leading-none" id={`${id}-titulo`}>{t("retiradaOS.titulo")}</p>
        <p className="mt-1 text-xs text-muted-foreground">{t("retiradaOS.subtitulo")}</p>
      </div>

      <div className="flex flex-wrap items-start gap-2" role="group" aria-labelledby={`${id}-titulo`}>
        <Popover open={calendarioAberto} onOpenChange={setCalendarioAberto}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              id={`${id}-data`}
              className={cn("h-10 min-w-[9rem] flex-1 justify-start rounded-xl text-left font-normal", !valor.data && "text-muted-foreground")}
              data-retirada-data
            >
              <CalendarIcon className="mr-2 h-4 w-4 shrink-0" />
              <span className="truncate">{valor.data ? format(paraData(valor.data) as Date, "dd/MM/yyyy") : t("retiradaOS.escolherData")}</span>
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <Calendar
              mode="single"
              selected={paraData(valor.data)}
              onSelect={escolherData}
              locale={localeCalendario}
              initialFocus
              className="p-3 pointer-events-auto"
            />
          </PopoverContent>
        </Popover>

        <div className="relative w-[6.5rem] shrink-0">
          <Clock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id={`${id}-hora`}
            aria-label={t("retiradaOS.hora")}
            inputMode="numeric"
            autoComplete="off"
            placeholder={t("retiradaOS.horaPlaceholder")}
            maxLength={5}
            value={valor.hora}
            disabled={!valor.data}
            aria-invalid={horaIncompleta || undefined}
            onChange={(e) => onChange({ ...valor, hora: mascararHora(e.target.value) })}
            className={cn("h-10 rounded-xl pl-9 tabular-nums", horaIncompleta && "border-destructive")}
            data-retirada-hora
          />
        </div>

        {valor.data && (
          <Button type="button" variant="ghost" onClick={limpar} className="h-10 rounded-xl px-3 text-muted-foreground" data-retirada-limpar>
            <X className="mr-1 h-4 w-4" />
            {t("retiradaOS.limpar")}
          </Button>
        )}
      </div>

      {horaIncompleta && (
        <p className="text-xs text-destructive" role="alert">{t("retiradaOS.horaInvalida")}</p>
      )}

      {noPassado && (
        <div
          className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
          role="status"
          data-retirada-passou
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t("retiradaOS.horarioPassou")}</span>
        </div>
      )}

      {valor.data && (
        <div className="space-y-2 rounded-xl border bg-muted/30 p-3" data-retirada-avisos>
          <p className="flex items-center gap-1.5 text-xs font-medium" id={`${id}-avisos`}>
            <BellRing className="h-3.5 w-3.5" />
            {t("retiradaOS.avisarAntes")}
          </p>
          <div className="flex flex-wrap gap-2" role="group" aria-labelledby={`${id}-avisos`}>
            {chips.map((m) => {
              const marcado = avisos.includes(m);
              const passou = retiradaMs !== null && avisoJaPassou(agora, retiradaMs, m);
              const cheio = !marcado && avisos.length >= MAX_AVISOS;
              return (
                <button
                  key={m}
                  type="button"
                  aria-pressed={marcado}
                  disabled={passou || cheio}
                  title={passou ? t("retiradaOS.jaPassou") : undefined}
                  onClick={() => mudarAvisos(alternarAviso(avisos, m))}
                  className={cn(
                    "inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-xs font-medium transition-colors",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                    marcado ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted",
                    (passou || cheio) && "cursor-not-allowed opacity-50 hover:bg-background",
                  )}
                  data-chip-aviso={m}
                >
                  {marcado && !passou && <Check className="h-3.5 w-3.5" />}
                  {rotulo(m)}
                  {passou && <span className="font-normal">· {t("retiradaOS.jaPassou")}</span>}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label={t("retiradaOS.outroMin")}
              placeholder={t("retiradaOS.outroMin")}
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              value={outro}
              disabled={avisos.length >= MAX_AVISOS}
              aria-invalid={outroErro || undefined}
              onChange={(e) => {
                setOutro(e.target.value.replace(/\D/g, ""));
                setOutroErro(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  adicionarOutro();
                }
              }}
              className={cn("h-9 w-[7.5rem] rounded-xl text-xs", outroErro && "border-destructive")}
              data-retirada-outro
            />
            <Button type="button" variant="outline" size="sm" onClick={adicionarOutro} disabled={!outro || avisos.length >= MAX_AVISOS} className="h-9 rounded-xl" data-retirada-outro-adicionar>
              <Plus className="mr-1 h-3.5 w-3.5" />
              {t("retiradaOS.adicionar")}
            </Button>
            <span className="text-xs text-muted-foreground">{t("retiradaOS.limiteAvisos", { max: MAX_AVISOS })}</span>
          </div>
          {outroErro && <p className="text-xs text-destructive">{t("retiradaOS.outroInvalido")}</p>}
          {avisos.length === 0 && <p className="text-xs text-muted-foreground">{t("retiradaOS.semAviso")}</p>}
        </div>
      )}
    </div>
  );
}
