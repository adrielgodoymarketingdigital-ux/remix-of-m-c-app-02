import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FileText, type LucideIcon, Printer, ShoppingCart } from "lucide-react";
import { DialogNotaRealProdutos } from "@/components/fiscal/DialogNotaRealProdutos";
import { PendenciasNotaProdutos } from "@/components/fiscal/PendenciasNotaProdutos";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import type { NotaVendaDisponivel } from "@/hooks/useNotaVendaDisponivel";
import { useSituacaoNotaVenda } from "@/hooks/useNotaVenda";
import { useFormatadores } from "@/hooks/useFormatadores";
import { mascararDocumento } from "@/lib/fiscal/nfse";
import { modeloNotaProdutos } from "@/lib/fiscal/notaProdutosOS";
import type { LinhaVendaNota } from "@/lib/fiscal/notaProdutosVenda";
import { type AcaoFechar, acaoInicial } from "@/lib/fiscal/pdvNota";
import { cn } from "@/lib/utils";
import type { Cliente } from "@/types/cliente";

/** Retrato do carrinho no clique de "Finalizar Venda". */
export interface PedidoParaFechar {
  data: string;
  cliente: Cliente | null;
  itens: { id: string; nome: string; quantidade: number; preco: number }[];
  desconto: number;
  troca: number;
  total: number;
  linhas: LinhaVendaNota[];
}

const ICONES: Record<AcaoFechar, LucideIcon> = { nota: FileText, comprovante: Printer, so_fechar: ShoppingCart };
const ACOES: readonly AcaoFechar[] = ["nota", "comprovante", "so_fechar"];

interface DialogFecharPedidoProps {
  pedido: PedidoParaFechar;
  fiscal: NotaVendaDisponivel;
  onCancelar: () => void;
  /** entendeNotaReal: só true depois da confirmação forte. */
  onFechar: (acao: AcaoFechar, entendeNotaReal: boolean) => void;
}

/** "Resumo do pedido" e "O que fazer após fechar o pedido?" (só loja com a nota de produtos disponível). Nada é gravado aqui. */
export function DialogFecharPedido({ pedido, fiscal, onCancelar, onFechar }: DialogFecharPedidoProps) {
  const { t } = useTranslation("pdv");
  const fmt = useFormatadores();
  const { situacao, carregando, erro } = useSituacaoNotaVenda(fiscal, pedido.linhas, pedido.cliente, true);
  const [escolha, setEscolha] = useState<AcaoFechar | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [entende, setEntende] = useState(false);

  const real = fiscal.ambiente === "producao";
  const modelo = (situacao?.modelo ?? modeloNotaProdutos(pedido.cliente)) === "nfe" ? "NF-e" : "NFC-e";
  const podeNota = !!situacao && situacao.pendencias.length === 0;
  const acao = escolha ?? acaoInicial(fiscal.aoFechar, podeNota);
  const quantidade = pedido.itens.reduce((n, i) => n + i.quantidade, 0);

  const fechar = () => {
    if (!acao) return;
    if (acao === "nota" && real) {
      setEntende(false);
      setConfirmando(true);
      return;
    }
    onFechar(acao, false);
  };

  const linhaTotal = (rotulo: string, valor: string, forte = false) => (
    <div className={cn("flex justify-between gap-3", forte ? "text-base font-bold" : "text-muted-foreground")}>
      <span>{rotulo}</span>
      <span>{valor}</span>
    </div>
  );

  return (
    <>
      <Dialog open onOpenChange={(aberto) => !aberto && onCancelar()}>
        <DialogContent className="flex flex-col gap-4 sm:max-w-2xl" data-testid="pdv-fechar-pedido">
          <DialogHeader className="pr-8 text-left">
            <DialogTitle>{t("fechar.titulo")}</DialogTitle>
            <DialogDescription>{t("fechar.subtitulo")}</DialogDescription>
          </DialogHeader>

          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted-foreground">{t("fechar.data")}</dt>
            <dd className="font-medium">{fmt.data(pedido.data)}</dd>
            <dt className="text-muted-foreground">{t("fechar.cliente")}</dt>
            <dd className="min-w-0 break-words font-medium" data-testid="pdv-fechar-cliente">{pedido.cliente?.nome || t("fechar.consumidorFinal")}</dd>
          </dl>

          <div className="rounded-lg border">
            <table className="w-full table-fixed text-sm" data-testid="pdv-fechar-itens">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th scope="col" className="px-2 py-2 text-left font-medium sm:px-3">{t("fechar.colunas.item")}</th>
                  <th scope="col" className="w-11 px-1 py-2 text-right font-medium sm:w-16">{t("fechar.colunas.qtd")}</th>
                  <th scope="col" className="w-[84px] px-1 py-2 text-right font-medium sm:w-28">{t("fechar.colunas.preco")}</th>
                  <th scope="col" className="w-[92px] px-2 py-2 text-right font-medium sm:w-32 sm:px-3">{t("fechar.colunas.subtotal")}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {pedido.itens.map((i) => (
                  <tr key={i.id} className="align-top">
                    <td className="break-words px-2 py-2 sm:px-3">{i.nome}</td>
                    <td className="px-1 py-2 text-right">{i.quantidade}</td>
                    <td className="break-words px-1 py-2 text-right">{fmt.moeda(i.preco)}</td>
                    <td className="break-words px-2 py-2 text-right font-medium sm:px-3">{fmt.moeda(i.preco * i.quantidade)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-1 text-sm" data-testid="pdv-fechar-totais">
            {linhaTotal(t("fechar.quantidadeTotal"), String(quantidade))}
            {pedido.desconto > 0 && linhaTotal(t("fechar.desconto"), `- ${fmt.moeda(pedido.desconto)}`)}
            {pedido.troca > 0 && linhaTotal(t("fechar.troca"), `- ${fmt.moeda(pedido.troca)}`)}
            {linhaTotal(t("fechar.total"), fmt.moeda(pedido.total), true)}
          </div>

          <div className="space-y-2">
            <p id="pdv-fechar-pergunta" className="text-sm font-semibold">{t("fechar.pergunta")}</p>
            <RadioGroup
              value={acao ?? ""}
              onValueChange={(v) => setEscolha(v as AcaoFechar)}
              aria-labelledby="pdv-fechar-pergunta"
              className="grid gap-2 sm:grid-cols-3"
            >
              {ACOES.map((a) => {
                const Icone = ICONES[a];
                const desabilitado = a === "nota" && !podeNota;
                return (
                  <label
                    key={a}
                    htmlFor={`pdv-acao-${a}`}
                    data-testid={`pdv-acao-${a}`}
                    data-marcado={acao === a}
                    className={cn(
                      "flex items-start gap-3 rounded-xl border p-3 transition-colors",
                      acao === a ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-accent",
                      desabilitado ? "cursor-not-allowed opacity-60" : "cursor-pointer",
                    )}
                  >
                    <RadioGroupItem value={a} id={`pdv-acao-${a}`} disabled={desabilitado} className="mt-0.5 shrink-0" />
                    <span className="min-w-0">
                      <span className="flex items-start gap-1.5 text-sm font-semibold">
                        <Icone className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        {t(`fechar.cartoes.${a}.titulo`, { modelo })}
                      </span>
                      <span className="mt-1 block text-xs text-muted-foreground">{t(`fechar.cartoes.${a}.texto`)}</span>
                    </span>
                  </label>
                );
              })}
            </RadioGroup>
            {acao === "nota" && (
              <p
                className={cn("text-sm font-medium", real ? "text-red-700 dark:text-red-400" : "text-amber-800 dark:text-amber-300")}
                data-testid="pdv-fechar-ambiente"
              >
                {t(real ? "fechar.avisoReal" : "fechar.avisoTeste")}
              </p>
            )}
          </div>

          {carregando && <p className="text-sm text-muted-foreground">{t("fechar.conferindo")}</p>}
          {erro && <p className="text-sm text-destructive" data-testid="pdv-fechar-erro">{t("fechar.erroConferir")}</p>}
          {situacao && situacao.pendencias.length > 0 && (
            <div className="space-y-2" data-testid="pdv-fechar-pendencias">
              <p className="text-sm font-semibold">{t("fechar.pendencias")}</p>
              <PendenciasNotaProdutos situacao={situacao} origem="venda" />
              <p className="text-sm text-muted-foreground">{t("fechar.pendenciasAjuda")}</p>
            </div>
          )}

          <DialogFooter className="gap-2 sm:space-x-0">
            <Button type="button" variant="outline" onClick={onCancelar} data-testid="pdv-fechar-cancelar">{t("fechar.cancelar")}</Button>
            <Button type="button" onClick={fechar} disabled={!acao} data-testid="pdv-fechar-confirmar">{t("fechar.confirmar")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {real && (
        <DialogNotaRealProdutos
          aberto={confirmando}
          onAberto={setConfirmando}
          origem="venda"
          modelo={modelo}
          valor={situacao?.valor ?? null}
          resumo={{
            numeroOs: null,
            cliente: pedido.cliente?.nome ?? null,
            documentoMascarado: mascararDocumento(pedido.cliente?.cnpj) ?? mascararDocumento(pedido.cliente?.cpf),
          }}
          entende={entende}
          onEntende={setEntende}
          bloqueado={!podeNota}
          onConfirmar={() => entende && podeNota && onFechar("nota", true)}
        />
      )}
    </>
  );
}
