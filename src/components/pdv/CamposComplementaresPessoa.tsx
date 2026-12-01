import { CheckCircle2, ChevronDown, Loader2, MapPin, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { aplicarMascaraCEP } from "@/lib/mascaras";
import { cn } from "@/lib/utils";
import type { ComplementaresVendedor } from "@/lib/vendas/entradaTrocaForm";

interface CamposComplementaresPessoaProps {
  valores: ComplementaresVendedor;
  onChange: (parcial: Partial<ComplementaresVendedor>) => void;
  aberto: boolean;
  onAbertoChange: (aberto: boolean) => void;
  /** Algum campo preenchido: selo "Preenchido" no botão (útil com a seção fechada). */
  preenchido: boolean;
  /** Mercado Brasil em português: máscara de CEP, lupa (ViaCEP) e UF com 2 letras. */
  lupaCep: boolean;
  buscandoCep: boolean;
  onBuscarCep: () => void;
  /** Data máxima do nascimento (hoje, YYYY-MM-DD). */
  hoje: string;
}

/**
 * Seção recolhível "Endereço e dados pessoais" de quem entrega o aparelho na
 * troca (DialogDispositivoEntrada). Tudo opcional. Fica no mesmo scroll do
 * diálogo (sem diálogo por cima). Ids com prefixo "vendedor-" como os demais
 * campos do vendedor.
 */
export function CamposComplementaresPessoa({
  valores,
  onChange,
  aberto,
  onAbertoChange,
  preenchido,
  lupaCep,
  buscandoCep,
  onBuscarCep,
  hoje,
}: CamposComplementaresPessoaProps) {
  const { t } = useTranslation("pdv");
  const tc = (chave: string) => t(`entradaTroca.complementares.${chave}`);

  return (
    <Collapsible open={aberto} onOpenChange={onAbertoChange}>
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="w-full justify-between h-11"
          data-secao="complementares-vendedor"
        >
          {/* w-0 flex-1 no título: o conteúdo do diálogo é uma grade e texto sem quebra
              alargaria a coluna inteira (min-content) no celular; aqui ele corta com "…". */}
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="w-0 flex-1 truncate text-left font-medium">{tc("titulo")}</span>
            {preenchido ? (
              <>
                {/* Celular: só o ✓ (o selo com texto não deixava o título caber). */}
                <CheckCircle2 className="h-4 w-4 shrink-0 text-primary sm:hidden" aria-hidden />
                <span className="sr-only sm:hidden">{tc("preenchido")}</span>
                <Badge variant="secondary" className="hidden text-xs sm:inline-flex">{tc("preenchido")}</Badge>
              </>
            ) : (
              <span className="hidden text-xs font-normal text-muted-foreground sm:inline">{tc("opcional")}</span>
            )}
          </span>
          <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", aberto && "rotate-180")} />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-3">
        {/* 6 colunas no desktop (o diálogo tem ~430 px de conteúdo): CEP+lupa e data precisam de meia linha. */}
        <div className="grid grid-cols-1 gap-3 rounded-xl border bg-card p-3 sm:grid-cols-6 sm:p-4">
          <div className="space-y-1 sm:col-span-3">
            <Label htmlFor="vendedor-cep">{tc("cep")}</Label>
            <div className="flex gap-2">
              <Input
                id="vendedor-cep"
                inputMode={lupaCep ? "numeric" : "text"}
                autoComplete="off"
                placeholder={tc("cepPlaceholder")}
                maxLength={lupaCep ? 9 : 20}
                value={valores.cep}
                onChange={(e) => onChange({ cep: lupaCep ? aplicarMascaraCEP(e.target.value) : e.target.value })}
                onBlur={lupaCep ? onBuscarCep : undefined}
              />
              {lupaCep && (
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-10 w-10 shrink-0"
                  onClick={onBuscarCep}
                  disabled={buscandoCep}
                  aria-label={tc("buscarCep")}
                  title={tc("buscarCep")}
                >
                  {buscandoCep ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                </Button>
              )}
            </div>
          </div>
          <div className="space-y-1 sm:col-span-3">
            <Label htmlFor="vendedor-rua">{tc("rua")}</Label>
            <Input id="vendedor-rua" autoComplete="off" value={valores.rua} onChange={(e) => onChange({ rua: e.target.value })} />
          </div>

          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="vendedor-numero">{tc("numero")}</Label>
            <Input id="vendedor-numero" autoComplete="off" value={valores.numero} onChange={(e) => onChange({ numero: e.target.value })} />
          </div>
          <div className="space-y-1 sm:col-span-4">
            <Label htmlFor="vendedor-bairro">{tc("bairro")}</Label>
            <Input id="vendedor-bairro" autoComplete="off" value={valores.bairro} onChange={(e) => onChange({ bairro: e.target.value })} />
          </div>
          <div className="space-y-1 sm:col-span-3">
            <Label htmlFor="vendedor-complemento">{tc("complemento")}</Label>
            <Input
              id="vendedor-complemento"
              autoComplete="off"
              placeholder={tc("complementoPlaceholder")}
              value={valores.complemento}
              onChange={(e) => onChange({ complemento: e.target.value })}
            />
          </div>

          <div className="space-y-1 sm:col-span-3">
            <Label htmlFor="vendedor-cidade">{tc("cidade")}</Label>
            <Input id="vendedor-cidade" autoComplete="off" value={valores.cidade} onChange={(e) => onChange({ cidade: e.target.value })} />
          </div>
          <div className="space-y-1 sm:col-span-3">
            <Label htmlFor="vendedor-estado">{tc("estado")}</Label>
            <Input
              id="vendedor-estado"
              autoComplete="off"
              placeholder={tc("estadoPlaceholder")}
              maxLength={lupaCep ? 2 : 50}
              value={valores.estado}
              onChange={(e) => onChange({ estado: lupaCep ? e.target.value.toUpperCase() : e.target.value })}
            />
          </div>

          <div className="space-y-1 sm:col-span-3">
            <Label htmlFor="vendedor-nascimento">{tc("nascimento")}</Label>
            <Input
              id="vendedor-nascimento"
              type="date"
              max={hoje}
              value={valores.dataNascimento}
              onChange={(e) => onChange({ dataNascimento: e.target.value })}
            />
          </div>
          <div className="space-y-1 sm:col-span-3">
            <Label htmlFor="vendedor-rg">{tc("rg")}</Label>
            <Input id="vendedor-rg" autoComplete="off" value={valores.rg} onChange={(e) => onChange({ rg: e.target.value })} />
          </div>
          <div className="space-y-1 sm:col-span-3">
            <Label htmlFor="vendedor-email">{tc("email")}</Label>
            {/* type="text": type="email" faria o navegador barrar o "Usar na venda" com a própria mensagem. */}
            <Input
              id="vendedor-email"
              type="text"
              inputMode="email"
              autoComplete="off"
              placeholder={tc("emailPlaceholder")}
              value={valores.email}
              onChange={(e) => onChange({ email: e.target.value })}
            />
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
