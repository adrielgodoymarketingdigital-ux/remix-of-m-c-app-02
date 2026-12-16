import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Loader2, Pencil, Search } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { aplicarMascaraCNPJ } from "@/lib/mascaras";
import { cnpjCom14Digitos, cnpjValido, formatarCnpj } from "@/lib/fiscal/cnpj";

export const ROTA_DADOS_LOJA = "/configuracoes";

export interface EmpresaPeloCnpjProps {
  /** CNPJ do cadastro da loja (configuracoes_loja da matriz). */
  cnpjLoja: string | null;
  razaoSocialLoja: string | null;
  /** CNPJ digitado aqui quando a loja ainda não tem um. */
  cnpjDigitado: string;
  onCnpjDigitado: (valor: string) => void;
  buscando: boolean;
  desabilitado: boolean;
  erroBusca: string | null;
  onBuscar: () => void;
  /** A prévia (PreviaDadosCnpj), quando houver. */
  previa?: ReactNode;
}

/**
 * Topo de "Dados da empresa" na tela Fiscal. O CNPJ vem do cadastro da loja:
 * se já existe, só resumo (somente leitura) com o link para Dados da loja e a
 * busca dos dados fiscais; se não existe, campo para digitar e buscar.
 */
export function EmpresaPeloCnpj(p: EmpresaPeloCnpjProps) {
  const temCnpj = cnpjCom14Digitos(p.cnpjLoja);
  const digitadoValido = cnpjValido(p.cnpjDigitado);

  return (
    <div className="space-y-3" data-testid="empresa-pelo-cnpj" data-modo={temCnpj ? "resumo" : "digitar"}>
      {temCnpj ? (
        <div className="space-y-3 rounded-lg border p-3">
          <dl className="grid gap-2 text-sm sm:grid-cols-[auto,1fr] sm:gap-x-4">
            <dt className="text-muted-foreground">CNPJ</dt>
            <dd className="font-medium" data-testid="resumo-cnpj">{formatarCnpj(p.cnpjLoja)}</dd>
            <dt className="text-muted-foreground">Razão social</dt>
            <dd className="font-medium break-words">{p.razaoSocialLoja?.trim() || "Não informada"}</dd>
          </dl>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <Link to={ROTA_DADOS_LOJA} className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> editar em Dados da loja
            </Link>
            <Button type="button" variant="outline" onClick={p.onBuscar} disabled={p.desabilitado || p.buscando}>
              {p.buscando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Search className="mr-2 h-4 w-4" />}
              Buscar dados fiscais pelo CNPJ
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-1.5">
          <Label htmlFor="fiscal-cnpj">CNPJ da loja</Label>
          <div className="flex gap-2">
            <Input
              id="fiscal-cnpj"
              inputMode="numeric"
              placeholder="00.000.000/0000-00"
              maxLength={18}
              value={p.cnpjDigitado}
              disabled={p.desabilitado}
              onChange={(e) => p.onCnpjDigitado(aplicarMascaraCNPJ(e.target.value))}
            />
            <Button type="button" variant="outline" onClick={p.onBuscar} disabled={p.desabilitado || p.buscando || !digitadoValido}>
              {p.buscando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Search className="mr-2 h-4 w-4" />}
              Buscar
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            A loja ainda não tem CNPJ no cadastro. Busque na Receita ou preencha em{" "}
            <Link to={ROTA_DADOS_LOJA} className="text-primary hover:underline">Dados da loja</Link>.
          </p>
          {p.cnpjDigitado && soMascaraCompleta(p.cnpjDigitado) && !digitadoValido && (
            <p className="text-xs text-destructive">CNPJ inválido. Confira os 14 números.</p>
          )}
        </div>
      )}

      {p.erroBusca && (
        <Alert variant="destructive" data-testid="erro-busca-cnpj">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            {p.erroBusca} Os campos abaixo continuam editáveis à mão.
          </AlertDescription>
        </Alert>
      )}

      {p.previa}
    </div>
  );
}

const soMascaraCompleta = (v: string) => v.replace(/\D/g, "").length === 14;
