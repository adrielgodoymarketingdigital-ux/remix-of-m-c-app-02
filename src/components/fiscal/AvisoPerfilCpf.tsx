import { Link } from "react-router-dom";
import { ShieldAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

/** Tela Fiscal com o perfil da loja em CPF: nota fiscal exige CNPJ. */
export function AvisoPerfilCpf() {
  return (
    <Alert variant="destructive" data-testid="aviso-perfil-cpf">
      <ShieldAlert className="h-4 w-4" />
      <AlertTitle>Para emitir nota fiscal é preciso ter CNPJ</AlertTitle>
      <AlertDescription>
        O perfil da loja está cadastrado com CPF. Para usar o módulo fiscal, troque o tipo de documento para CNPJ
        em{" "}
        <Link to="/configuracoes" className="font-medium underline">Configurações › Perfil da loja</Link>.
      </AlertDescription>
    </Alert>
  );
}
