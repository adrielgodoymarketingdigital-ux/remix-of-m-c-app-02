import { Link } from "react-router-dom";
import { ListChecks } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { Pendencia } from "@/lib/fiscal/consultaCnpj";
import { ROTA_DADOS_LOJA } from "@/components/fiscal/EmpresaPeloCnpj";

/**
 * "Falta para conectar": mesmas regras de fiscal-empresa-criar, sobre o que
 * já está SALVO. Cada item diz onde corrigir.
 */
export function PendenciasConexao({ pendencias }: { pendencias: Pendencia[] }) {
  if (pendencias.length === 0) return null;
  return (
    <Alert data-testid="pendencias-conexao">
      <ListChecks className="h-4 w-4" />
      <AlertTitle>Falta para conectar ao emissor</AlertTitle>
      <AlertDescription>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          {pendencias.map((p) => (
            <li key={p.item}>
              {p.item}:{" "}
              {p.onde === "Dados da loja" ? (
                <Link to={ROTA_DADOS_LOJA} className="text-primary hover:underline">corrija em Configurações › Dados da loja</Link>
              ) : (
                <a href="#fiscal-dados-empresa" className="text-primary hover:underline">preencha em Dados da empresa, nesta tela, e salve</a>
              )}
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}
