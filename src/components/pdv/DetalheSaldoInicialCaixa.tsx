import { useTranslation } from "react-i18next";
import { useFormatadores } from "@/hooks/useFormatadores";
import { lerDetalheSaldoInicial } from "@/lib/caixa/aberturaCaixa";

interface DetalheSaldoInicialCaixaProps {
  detalhe: unknown;
  /** "linhas": uma linha por parte (status e fechamento); "corrido": um parágrafo (histórico). */
  formato: "linhas" | "corrido";
}

/** Separação do saldo inicial, só informação. Caixa sem separação: não mostra nada. */
export function DetalheSaldoInicialCaixa({ detalhe, formato }: DetalheSaldoInicialCaixaProps) {
  const { t } = useTranslation("pdv");
  const fmt = useFormatadores();
  const partes = lerDetalheSaldoInicial(detalhe);
  if (!partes) return null;

  const itens = [
    { chave: "pix", nome: t("caixa.detalheInicial.pix"), valor: fmt.moeda(partes.pix) },
    { chave: "notas", nome: t("caixa.detalheInicial.notas"), valor: fmt.moeda(partes.notas) },
    { chave: "moedas", nome: t("caixa.detalheInicial.moedas"), valor: fmt.moeda(partes.moedas) },
  ];

  if (formato === "corrido") {
    return (
      <p className="text-xs text-muted-foreground" data-detalhe-inicial>
        {t("caixa.detalheInicial.titulo")}{" "}
        {itens.map((i, n) => (
          <span key={i.chave}>
            {n > 0 && " · "}
            {i.nome} <span className="font-medium text-foreground">{i.valor}</span>
          </span>
        ))}
      </p>
    );
  }

  return (
    <div className="space-y-1 border-l-2 pl-3 text-xs text-muted-foreground" data-detalhe-inicial>
      {itens.map((i) => (
        <div key={i.chave} className="flex justify-between">
          <span>{i.nome}</span>
          <span>{i.valor}</span>
        </div>
      ))}
    </div>
  );
}
