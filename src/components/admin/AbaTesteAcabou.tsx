import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertTriangle, Hourglass } from "lucide-react";
import { TabelaUsuariosAdmin } from "@/components/admin/TabelaUsuariosAdmin";
import type { UsuarioAdmin } from "@/hooks/useAdminUsuarios";
import { listarTesteAcabou, type PeriodoFimTeste } from "@/lib/testeGratis";
import { dataBrasiliaISO } from "@/lib/dataBrasilia";

/** A função admin-list-users lê no máximo isso de contas (listUsers perPage 1000). */
export const LIMITE_CONTAS_LISTA_ADMIN = 1000;

const PERIODOS: { valor: PeriodoFimTeste; rotulo: string }[] = [
  { valor: "todos", rotulo: "Todos" },
  { valor: "ultimos_7", rotulo: "Últimos 7 dias" },
  { valor: "ultimos_30", rotulo: "Últimos 30 dias" },
  { valor: "mais_30", rotulo: "Há mais de 30 dias" },
];

interface AbaTesteAcabouProps {
  /** Lista que a página já filtrou por busca e plano; a regra da aba é aplicada aqui. */
  usuarios: UsuarioAdmin[];
  /** Quantas contas a página recebeu no total (para o aviso do limite). */
  totalContasCarregadas: number;
  isLoading: boolean;
  onBloquear?: (usuario: UsuarioAdmin) => void;
  onDeletar?: (usuario: UsuarioAdmin) => void;
  onConcederAcesso?: (usuario: UsuarioAdmin) => void;
  getMensagemFormatada?: (status: string, nome: string) => string;
}

export function AbaTesteAcabou({
  usuarios,
  totalContasCarregadas,
  isLoading,
  onBloquear,
  onDeletar,
  onConcederAcesso,
  getMensagemFormatada,
}: AbaTesteAcabouProps) {
  const [periodo, setPeriodo] = useState<PeriodoFimTeste>("todos");
  const [soComCelular, setSoComCelular] = useState(true);
  const [soQuemUsou, setSoQuemUsou] = useState(false);

  // Lista pequena (≤ 1000 contas): recalcula a cada render, sem memo, para o "agora" não ficar velho.
  const agora = Date.now();
  const todos = listarTesteAcabou(usuarios, { periodo: "todos", soComCelular: false, soQuemUsou: false }, agora);
  const filtrados = listarTesteAcabou(usuarios, { periodo, soComCelular, soQuemUsou }, agora);
  const listaPodeEstarIncompleta = totalContasCarregadas >= LIMITE_CONTAS_LISTA_ADMIN;

  return (
    <Card className="border-amber-200 dark:border-amber-800">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
            <Hourglass className="h-5 w-5" /> Teste acabou
          </CardTitle>
          <Badge className="bg-amber-500 hover:bg-amber-500">{filtrados.length}</Badge>
        </div>
        <p className="text-sm text-muted-foreground mt-1">
          Terminaram o teste grátis de 14 dias e não assinaram. Quem terminou há menos tempo aparece primeiro.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6">
          <div className="flex items-center gap-2">
            <Label htmlFor="teste-acabou-periodo" className="text-sm whitespace-nowrap">Terminou</Label>
            <Select value={periodo} onValueChange={(v) => setPeriodo(v as PeriodoFimTeste)}>
              <SelectTrigger id="teste-acabou-periodo" className="w-full sm:w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PERIODOS.map((p) => (
                  <SelectItem key={p.valor} value={p.valor}>{p.rotulo}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-2">
            <Switch id="teste-acabou-celular" checked={soComCelular} onCheckedChange={setSoComCelular} />
            <Label htmlFor="teste-acabou-celular" className="text-sm cursor-pointer">Só com celular</Label>
          </div>
          <div className="flex items-center gap-2">
            <Switch id="teste-acabou-usou" checked={soQuemUsou} onCheckedChange={setSoQuemUsou} />
            <Label htmlFor="teste-acabou-usou" className="text-sm cursor-pointer">Só quem usou o sistema</Label>
          </div>
        </div>

        <p className="text-sm text-muted-foreground" data-testid="teste-acabou-total">
          Mostrando <strong className="text-foreground">{filtrados.length}</strong> de {todos.length}
          {listaPodeEstarIncompleta ? " (nas contas carregadas)" : ""}
        </p>

        {listaPodeEstarIncompleta && (
          <p className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4 flex-shrink-0 mt-px" />
            O painel carrega no máximo {LIMITE_CONTAS_LISTA_ADMIN.toLocaleString("pt-BR")} contas. A loja já passou disso, então esta lista pode estar incompleta.
          </p>
        )}

        <TabelaUsuariosAdmin
          key={`${periodo}-${soComCelular}-${soQuemUsou}`}
          usuarios={filtrados}
          isLoading={isLoading}
          mostrarFimTeste
          labelExportar="Exportar Teste acabou (CSV)"
          nomeArquivoExportar={`teste_acabou_${dataBrasiliaISO(new Date(agora))}`}
          onBloquear={onBloquear}
          onDeletar={onDeletar}
          onConcederAcesso={onConcederAcesso}
          getMensagemFormatada={getMensagemFormatada}
        />
      </CardContent>
    </Card>
  );
}
