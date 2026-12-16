import { AlertTriangle, Check, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AVISO_REGIME_RECEITA,
  AVISO_REGIME_VAZIO,
  type DadosCnpjConsulta,
  type ItemPrevia,
} from "@/lib/fiscal/consultaCnpj";
import { cn } from "@/lib/utils";

export interface PreviaDadosCnpjProps {
  dados: Pick<DadosCnpjConsulta, "fonte" | "consultadoEm" | "regimeSugerido">;
  itens: ItemPrevia[];
  selecionados: string[];
  onAlternar: (chave: string) => void;
  onAplicar: () => void;
  onCancelar: () => void;
  aplicando?: boolean;
  /** Mostra o aviso do regime (tela Fiscal). */
  mostrarRegime?: boolean;
  /** Texto do botão (ex.: "Aplicar no formulário" ou "Aplicar e salvar"). */
  textoAplicar?: string;
  /** Linha extra no topo (ex.: "O CNPJ ... será gravado em Dados da loja"). */
  observacao?: string;
  /** Aplicar mesmo sem item marcado (tela Fiscal sem CNPJ: grava ao menos o CNPJ). */
  permitirSemItens?: boolean;
}

const NOME_FONTE: Record<string, string> = { brasilapi: "BrasilAPI", cnpjws: "CNPJ.ws" };

const dataHora = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
};

/**
 * Prévia do preenchimento por CNPJ: "Encontramos estes dados. Aplicar?".
 * Só exibe; nada é gravado até onAplicar. Campos que já tinham outro valor
 * aparecem destacados e desmarcados (só mudam se o usuário marcar).
 */
export function PreviaDadosCnpj(p: PreviaDadosCnpjProps) {
  const quantos = p.itens.filter((i) => p.selecionados.includes(i.chave)).length;
  return (
    <div className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-4" data-testid="previa-cnpj" role="region" aria-label="Dados encontrados pelo CNPJ">
      <div className="space-y-0.5">
        <p className="font-semibold">Encontramos estes dados. Aplicar?</p>
        <p className="text-xs text-muted-foreground">
          Fonte: {NOME_FONTE[p.dados.fonte] ?? p.dados.fonte} (dados públicos da Receita), consulta em {dataHora(p.dados.consultadoEm)}.
          Nada foi gravado ainda.
        </p>
        {p.observacao && <p className="text-sm">{p.observacao}</p>}
      </div>

      {p.mostrarRegime && (
        <p className="flex gap-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200" data-testid="aviso-regime">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {AVISO_REGIME_RECEITA}
            {!p.dados.regimeSugerido && <> {AVISO_REGIME_VAZIO}</>}
          </span>
        </p>
      )}

      {p.itens.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="previa-sem-mudanca">
          Os dados da Receita já são iguais aos do cadastro. Nada a mudar.
        </p>
      ) : (
        <ul className="space-y-2">
          {p.itens.map((i) => {
            const marcado = p.selecionados.includes(i.chave);
            const id = `previa-${i.chave.replace(".", "-")}`;
            return (
              <li
                key={i.chave}
                data-chave={i.chave}
                data-conflito={i.conflito ? "sim" : "nao"}
                className={cn(
                  "flex items-start gap-3 rounded-lg border bg-background p-2.5",
                  i.conflito && "border-amber-400 bg-amber-50/60 dark:bg-amber-950/30",
                )}
              >
                <Checkbox id={id} checked={marcado} onCheckedChange={() => p.onAlternar(i.chave)} disabled={p.aplicando} className="mt-0.5" />
                <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer text-sm">
                  <span className="flex flex-wrap items-center gap-2 font-medium">
                    {i.rotulo}
                    {i.conflito && (
                      <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-300">
                        já tinha outro valor
                      </Badge>
                    )}
                  </span>
                  {i.conflito ? (
                    <span className="block break-words text-muted-foreground">
                      <span className="line-through">{i.atualTexto}</span> → <span className="text-foreground">{i.novoTexto}</span>
                    </span>
                  ) : (
                    <span className="block break-words text-foreground">{i.novoTexto}</span>
                  )}
                </label>
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={p.onCancelar} disabled={p.aplicando}>
          Cancelar
        </Button>
        <Button type="button" onClick={p.onAplicar} disabled={p.aplicando || (quantos === 0 && !p.permitirSemItens)}>
          {p.aplicando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
          {p.textoAplicar ?? "Aplicar"}
          {quantos > 0 && ` (${quantos})`}
        </Button>
      </div>
    </div>
  );
}
