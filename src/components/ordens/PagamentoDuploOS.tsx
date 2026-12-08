import type { ReactNode } from "react";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { InputDecimal } from "@/components/ui/input-decimal";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatCurrency } from "@/lib/formatters";
import { colunasSegundaFormaConhecidasAusentes } from "@/lib/ordemServico/colunasPagamentoDuploOS";
import {
  restanteNaPrimeiraFormaOS,
  segundaFormaDoEstadoOS,
  validarEstadoPagamentoDuploOS,
  type EstadoPagamentoDuploOS,
} from "@/lib/ordemServico/pagamentoDuploTelaOS";
import { parcelasPadraoDaForma } from "@/lib/ordemServico/taxaCartaoSaida";

export interface OpcaoFormaPagamentoOS {
  value: string;
  label: string;
}

interface PagamentoDuploOSProps {
  /** Prefixo dos ids (mais de um na mesma tela). */
  idBase: string;
  /** Valor a receber dividido: total − entrada. */
  saldo: number;
  /** 1ª forma (o seletor "Forma de Pagamento" de sempre, logo acima). */
  formaPrimeira: string;
  /** Formas da tela (a 2ª não repete a 1ª). */
  formas: readonly OpcaoFormaPagamentoOS[];
  estado: EstadoPagamentoDuploOS;
  onChange: (estado: EstadoPagamentoDuploOS) => void;
  /** Bandeira/parcelas da 2ª forma quando ela é cartão (cada tela usa o seu seletor). */
  cartaoSegunda?: ReactNode;
  /** Vencimento da parte a prazo, quando alguma das formas é a prazo. */
  extraAPrazo?: ReactNode;
}

/**
 * "Dividir em duas formas" do SALDO da OS (total − entrada): usado na criação e
 * edição (assistente), na OS simplificada e na entrega. Desligado, a tela é a de
 * sempre. A 1ª forma é a do seletor de sempre e fica com o restante.
 */
export function PagamentoDuploOS({
  idBase,
  saldo,
  formaPrimeira,
  formas,
  estado,
  onChange,
  cartaoSegunda,
  extraAPrazo,
}: PagamentoDuploOSProps) {
  // Banco sem as colunas (front publicado antes da migration): não oferece a divisão.
  if (!estado.ativo && (colunasSegundaFormaConhecidasAusentes() || !(saldo > 0))) return null;

  const rotulo = (forma: string) => formas.find((f) => f.value === forma)?.label ?? forma;
  const segunda = segundaFormaDoEstadoOS(estado);
  const restante = restanteNaPrimeiraFormaOS(saldo, estado);
  const erros = validarEstadoPagamentoDuploOS(estado, formaPrimeira, saldo);
  const opcoesSegunda = formas.filter((f) => f.value !== formaPrimeira);

  return (
    <div className="space-y-3 border-t pt-3" data-testid={`${idBase}-pagamento-duplo`}>
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={`${idBase}-dividir`} className="text-sm font-medium cursor-pointer">
          Dividir em duas formas
        </Label>
        <Switch
          id={`${idBase}-dividir`}
          checked={estado.ativo}
          onCheckedChange={(ativo) =>
            onChange(ativo ? { ...estado, ativo: true } : { ...estado, ativo: false, bandeiraSegunda: "" })
          }
        />
      </div>

      {estado.ativo && (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            1ª forma:{" "}
            <span className="font-medium text-foreground">{formaPrimeira ? rotulo(formaPrimeira) : "escolha acima"}</span>
            {" "}(a forma de pagamento acima)
          </p>

          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
            <Label htmlFor={`${idBase}-valor-segunda`} className="text-xs text-muted-foreground whitespace-nowrap">
              Valor na 2ª forma
            </Label>
            <InputDecimal
              id={`${idBase}-valor-segunda`}
              value={estado.valorSegunda ?? ""}
              onChange={(v) => {
                const n = v === "" ? null : Number(v);
                onChange({ ...estado, valorSegunda: n !== null && Number.isFinite(n) ? n : null });
              }}
              placeholder="0,00"
              min="0"
              className="h-8 text-sm sm:w-36 sm:text-right"
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor={`${idBase}-segunda-forma`} className="text-xs text-muted-foreground">
              2ª forma de pagamento
            </Label>
            <Select
              value={estado.formaSegunda}
              onValueChange={(forma) =>
                onChange({ ...estado, formaSegunda: forma, parcelasSegunda: parcelasPadraoDaForma(forma, undefined), bandeiraSegunda: "" })
              }
            >
              <SelectTrigger id={`${idBase}-segunda-forma`} className="h-8">
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                {opcoesSegunda.map((f) => (
                  <SelectItem key={f.value} value={f.value}>
                    {f.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {cartaoSegunda}

          <div className="flex justify-between gap-2 text-sm">
            <span className="text-muted-foreground">Restante na 1ª forma:</span>
            <span className="font-medium" data-testid={`${idBase}-restante`}>{formatCurrency(restante)}</span>
          </div>

          {segunda && formaPrimeira && erros.length === 0 && (
            <p className="rounded bg-muted px-2 py-1.5 text-center text-xs">
              <span className="font-medium">{formatCurrency(restante)}</span> em {rotulo(formaPrimeira)} +{" "}
              <span className="font-medium">{formatCurrency(segunda.valor)}</span> em {rotulo(segunda.forma)} ={" "}
              <span className="font-semibold">{formatCurrency(saldo)}</span>
            </p>
          )}

          {extraAPrazo}

          {erros.length > 0 && (
            <ul className="space-y-0.5" data-testid={`${idBase}-erros`}>
              {erros.map((e) => (
                <li key={e} className="text-xs text-destructive">{e}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
