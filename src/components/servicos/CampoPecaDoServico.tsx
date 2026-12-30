import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Package, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ListaPecasEstoque } from "@/components/ordens/PecaDoEstoqueNoServico";
import { useProdutos } from "@/hooks/useProdutos";

export interface PecaDoServico {
  id: string;
  tipo: "peca" | "produto";
  nome: string;
}

interface CampoPecaDoServicoProps {
  /** Peça ou produto do estoque: entra na OS como item. */
  peca: PecaDoServico | null;
  /** Vínculo antigo (servicos.peca_id): segue cobrando pelo custo até ser trocado ou tirado. */
  antiga: PecaDoServico | null;
  onEscolher: (peca: PecaDoServico) => void;
  onRemover: () => void;
}

function EscolherDoEstoque({ onEscolher }: { onEscolher: (peca: PecaDoServico) => void }) {
  const { items, loading, erroCarregamento, carregarTodos } = useProdutos();
  // useProdutos não carrega sozinho; carregarTodos muda quando a loja termina de ser identificada.
  useEffect(() => { void carregarTodos(); }, [carregarTodos]);
  return (
    <ListaPecasEstoque
      opcional
      itens={items}
      carregando={loading}
      erro={!!erroCarregamento}
      onTentarDeNovo={() => void carregarTodos()}
      onEscolher={({ id, tipo, nome }) => onEscolher({ id, tipo, nome })}
    />
  );
}

/** Peça vinculada ao serviço no cadastro. O estoque só é carregado ao abrir a escolha. */
export function CampoPecaDoServico({ peca, antiga, onEscolher, onRemover }: CampoPecaDoServicoProps) {
  const { t } = useTranslation("servicos");
  const [escolhendo, setEscolhendo] = useState(false);
  const atual = peca ?? antiga;

  if (escolhendo) {
    return (
      <div className="space-y-2">
        <EscolherDoEstoque onEscolher={(escolhida) => { onEscolher(escolhida); setEscolhendo(false); }} />
        <Button type="button" variant="ghost" size="sm" className="h-10" onClick={() => setEscolhendo(false)}>
          {t("pecaVinculada.cadastroCancelar")}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <Label>{t("pecaVinculada.cadastroTitulo")}</Label>
      {atual ? (
        <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/50 p-3" data-testid="peca-do-cadastro">
          <p className="flex min-w-0 items-center gap-2 text-sm font-medium">
            <Package className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{atual.nome}</span>
          </p>
          <Button type="button" variant="ghost" size="icon" className="h-10 w-10 shrink-0" onClick={onRemover} aria-label={t("pecaVinculada.cadastroRemover")} title={t("pecaVinculada.cadastroRemover")}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      ) : (
        <Button type="button" variant="outline" className="h-10 w-full justify-start font-normal" onClick={() => setEscolhendo(true)}>
          <Package className="mr-2 h-4 w-4" aria-hidden="true" />
          {t("pecaVinculada.cadastroEscolher")}
        </Button>
      )}
      {!peca && antiga ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">{t("pecaVinculada.antigaDica")}</p>
          <Button type="button" variant="outline" size="sm" className="h-10" onClick={() => onEscolher(antiga)}>
            {t("pecaVinculada.antigaTrocar")}
          </Button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          {t("pecaVinculada.cadastroDica")}
          {peca && ` ${t("pecaVinculada.cadastroPreco")}`}
        </p>
      )}
    </div>
  );
}
