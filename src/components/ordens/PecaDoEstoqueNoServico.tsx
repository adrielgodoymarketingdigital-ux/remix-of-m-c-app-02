import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Plus, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ValorMonetario } from "@/components/ui/valor-monetario";
import type { ItemEstoque } from "@/types/produto";
import type { ProdutoUtilizado } from "@/types/ordem-servico";
import type { ModoPecaRepetida } from "@/lib/ordemServico/pecaVinculadaServico";
import { normalizarCodigo } from "@/lib/nfe/sugestaoVinculo";
import { nomeComparavel } from "@/lib/produtos/identidadePeca";

const LIMITE_LISTA = 30;

/** Busca simples (todas as palavras, sem acento, ou o código); lista curta para não pesar. */
export function ListaPecasEstoque({ itens, carregando, erro, onTentarDeNovo, onEscolher, onCadastrar, opcional = false }: {
  itens: readonly ItemEstoque[];
  carregando: boolean;
  erro: boolean;
  onTentarDeNovo: () => void;
  onEscolher: (item: ItemEstoque) => void;
  /** Ausente: sem permissão de cadastrar peça. */
  onCadastrar?: () => void;
  opcional?: boolean;
}) {
  const { t } = useTranslation("servicos");
  const [termo, setTermo] = useState("");
  const comparaveis = useMemo(
    () => itens.map((item) => ({
      item,
      texto: nomeComparavel(`${item.nome} ${item.qualidade ?? ""}`),
      codigos: [item.tipo === "produto" ? item.sku : null, item.codigo_barras].map(normalizarCodigo).filter(Boolean),
    })),
    [itens],
  );
  const achados = useMemo(() => {
    const palavras = nomeComparavel(termo).split(" ").filter(Boolean);
    const codigo = normalizarCodigo(termo);
    return comparaveis.filter((c) => palavras.every((p) => c.texto.includes(p)) || (codigo !== "" && c.codigos.some((x) => x.includes(codigo))));
  }, [comparaveis, termo]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor="busca-peca-servico">{t("pecaVinculada.peca")}{!opcional && " *"}</Label>
        {onCadastrar && (
          <Button type="button" variant="ghost" size="sm" className="h-9" onClick={onCadastrar} data-testid="cadastrar-peca-nova">
            <Plus className="mr-1 h-4 w-4" />
            {t("pecaVinculada.cadastrarNova")}
          </Button>
        )}
      </div>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          id="busca-peca-servico"
          className="pl-9"
          autoComplete="off"
          placeholder={t("pecaVinculada.busca")}
          value={termo}
          onChange={(e) => setTermo(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
        />
      </div>
      <div className="max-h-52 overflow-y-auto rounded-md border" data-testid="lista-pecas-estoque">
        {erro && !carregando ? (
          <div className="flex flex-col items-center gap-2 p-4 text-center text-sm">
            <p>{t("pecaVinculada.erroLista")}</p>
            <Button type="button" size="sm" variant="outline" onClick={onTentarDeNovo}>{t("pecaVinculada.tentarDeNovo")}</Button>
          </div>
        ) : carregando && itens.length === 0 ? (
          <p className="p-4 text-center text-sm text-muted-foreground">{t("pecaVinculada.carregando")}</p>
        ) : achados.length === 0 ? (
          <p className="p-4 text-center text-sm text-muted-foreground">{t("pecaVinculada.nenhuma")}</p>
        ) : (
          <ul>
            {achados.slice(0, LIMITE_LISTA).map(({ item }) => (
              <li key={item.id} className="border-b last:border-b-0">
                <button type="button" className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-accent" onClick={() => onEscolher(item)}>
                  <span className="min-w-0 break-words">{item.nome}{item.qualidade ? ` · ${item.qualidade}` : ""}</span>
                  <span className="shrink-0 text-right text-xs text-muted-foreground">
                    <ValorMonetario valor={item.preco} tipo="preco" />
                    <span className="block">{t("pecaDuplicada.estoque", { quantidade: item.quantidade })}</span>
                  </span>
                </button>
              </li>
            ))}
            {achados.length > LIMITE_LISTA && <li className="px-3 py-2 text-xs text-muted-foreground">{t("pecaVinculada.refine", { total: achados.length })}</li>}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Peça escolhida, com o estoque de agora. */
export function PecaEscolhida({ item, onTrocar }: { item: Pick<ItemEstoque, "nome" | "tipo" | "quantidade" | "qualidade">; onTrocar: () => void }) {
  const { t } = useTranslation("servicos");
  return (
    <div className="space-y-2">
      <Label>{t("pecaVinculada.peca")}</Label>
      <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/50 p-3" data-testid="peca-escolhida">
        <div className="min-w-0">
          <p className="break-words text-sm font-medium">{item.nome}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="outline" className="text-xs">{t(item.tipo === "peca" ? "pecaDuplicada.peca" : "pecaDuplicada.produto")}</Badge>
            {item.qualidade && <span>{item.qualidade}</span>}
            <span>{t("pecaDuplicada.estoque", { quantidade: item.quantidade })}</span>
          </div>
        </div>
        <Button type="button" variant="ghost" size="icon" className="h-10 w-10 shrink-0" onClick={onTrocar} aria-label={t("pecaVinculada.trocar")} title={t("pecaVinculada.trocar")}>
          <X className="h-4 w-4" />
        </Button>
      </div>
      {item.quantidade <= 0 && (
        <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400" role="status">
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {t("pecaVinculada.semEstoque")}
        </p>
      )}
    </div>
  );
}

/** A peça já está na lista da OS: é a mesma unidade ou o serviço usa mais uma? */
export function EscolhaPecaRepetida({ naOS, modo, onModo }: { naOS: ProdutoUtilizado; modo: ModoPecaRepetida; onModo: (modo: ModoPecaRepetida) => void }) {
  const { t } = useTranslation("servicos");
  return (
    <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200" data-testid="peca-repetida">
      <p className="flex items-start gap-2 text-sm font-medium">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {t("pecaVinculada.repetida", { quantidade: naOS.quantidade })}
      </p>
      <RadioGroup value={modo} onValueChange={(v) => onModo(v as ModoPecaRepetida)} className="gap-1">
        {(["usar_existente", "mais_unidades"] as const).map((opcao) => (
          <Label key={opcao} htmlFor={`repetida-${opcao}`} className="flex min-h-10 cursor-pointer items-center gap-2 font-normal">
            <RadioGroupItem value={opcao} id={`repetida-${opcao}`} />
            {t(`pecaVinculada.${opcao}`)}
          </Label>
        ))}
      </RadioGroup>
    </div>
  );
}
