import { useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { useAdminFiscalLiberacao } from "@/hooks/useAdminFiscalLiberacao";
import { AJUDA_PRODUTOS_PRODUCAO, type DecisaoProducao, faltaProdutosProducao, ROTULO_DECISAO } from "@/lib/fiscal/painelAdminFiscal";

type Painel = Pick<ReturnType<typeof useAdminFiscalLiberacao>, "produtosProducao" | "definirProdutosProducao">;

/**
 * "Nota de produtos em produção" de uma loja (Fiscal 8), dentro da linha dela no painel
 * admin. Decisão separada da NFS-e; quem confere é o banco (só admin) e a emissão.
 */
export function ProdutosProducaoLoja({ painel, userId }: { painel: Painel; userId: string }) {
  const { produtosProducao, definirProdutosProducao } = painel;
  const [liberando, setLiberando] = useState(false);
  const l = produtosProducao.data?.find((x) => x.user_id === userId);
  if (produtosProducao.isLoading) return null;
  if (!l) {
    return <p className="text-sm text-destructive" data-testid="produtos-producao-erro">Não foi possível ler a nota de produtos em produção.</p>;
  }

  const decisao = (l.decisao in ROTULO_DECISAO ? l.decisao : "nao_decidida") as DecisaoProducao;
  const falta = faltaProdutosProducao(l);
  const ocupado = definirProdutosProducao.isPending;
  const nome = l.nome_loja ?? "(loja sem nome)";
  const decidir = (nova: DecisaoProducao) =>
    definirProdutosProducao.mutate({ userId, decisao: nova }, {
      onSuccess: () => toast.success(`${nome}: nota de produtos em produção ${ROTULO_DECISAO[nova].toLowerCase()}.`),
      onError: (err: unknown) => toast.error((err as { message?: string } | null)?.message || "Não foi possível gravar."),
      onSettled: () => setLiberando(false),
    });

  return (
    <div className="space-y-2 rounded-lg border bg-muted/30 p-3" data-testid="produtos-producao" data-decisao={decisao}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">Nota de produtos em produção</span>
        <Badge variant={decisao === "liberada" ? "default" : decisao === "bloqueada" ? "destructive" : "secondary"}>{ROTULO_DECISAO[decisao]}</Badge>
      </div>
      <p className="text-xs text-muted-foreground">{AJUDA_PRODUTOS_PRODUCAO}</p>
      {decisao === "liberada" && (
        <p className="text-xs text-muted-foreground" data-testid="produtos-producao-falta">
          {falta.length === 0 ? "Cadastro da loja completo." : `Falta na loja: ${falta.join(", ")}.`}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {decisao !== "liberada" && (
          <Button type="button" className="h-10" disabled={ocupado} onClick={() => setLiberando(true)}>Liberar nota de produtos</Button>
        )}
        {decisao !== "bloqueada" && (
          <Button type="button" variant="outline" className="h-10 text-destructive" disabled={ocupado} onClick={() => decidir("bloqueada")}>Bloquear produtos</Button>
        )}
        {decisao !== "nao_decidida" && (
          <Button type="button" variant="outline" className="h-10" disabled={ocupado} onClick={() => decidir("nao_decidida")}>Voltar produtos a não decidida</Button>
        )}
      </div>

      <AlertDialog open={liberando} onOpenChange={setLiberando}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Liberar NFC-e e NF-e REAIS para {nome}?</AlertDialogTitle>
            <AlertDialogDescription>
              {AJUDA_PRODUTOS_PRODUCAO} As outras travas (produção da loja, termos, certificado, CNPJ e limite do mês) continuam valendo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <Button type="button" disabled={ocupado} onClick={() => decidir("liberada")}>Já testei, liberar</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
