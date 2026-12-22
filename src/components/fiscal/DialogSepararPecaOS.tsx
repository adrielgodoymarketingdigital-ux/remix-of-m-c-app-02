import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputDecimal } from "@/components/ui/input-decimal";
import { Label } from "@/components/ui/label";
import { formatCurrency } from "@/lib/formatters";
import {
  type LinhaPecaEmbutida,
  maoDeObraAposSeparar,
  NOME_PECA_MAX,
  type SeparacaoPeca,
  validarNomePeca,
  validarVendaPeca,
} from "@/lib/ordemServico/separarPecaOS";

interface DialogSepararPecaOSProps {
  open: boolean;
  onOpenChange: (aberto: boolean) => void;
  linhas: LinhaPecaEmbutida[];
  salvando: boolean;
  onConfirmar: (separacoes: SeparacaoPeca[]) => void;
}

/**
 * Diálogo "Separar a peça": um campo "Valor de venda da peça" por linha com
 * peça embutida (vazio, sem sugestão) e "Nome da peça" opcional (vazio = nome
 * padrão, até 80 caracteres). Mostra ao vivo a mão de obra que sobra.
 * Dois passos: preencher -> confirmar (a OS só é alterada no segundo clique).
 */
export function DialogSepararPecaOS({ open, onOpenChange, linhas, salvando, onConfirmar }: DialogSepararPecaOSProps) {
  const { t } = useTranslation("configuracoes");
  const [vendas, setVendas] = useState<Record<string, string>>({});
  const [nomes, setNomes] = useState<Record<string, string>>({});
  const [revisando, setRevisando] = useState(false);

  // Cada abertura começa vazia (sem sugestão automática).
  useEffect(() => {
    if (open) {
      setVendas({});
      setNomes({});
      setRevisando(false);
    }
  }, [open]);

  const separaveis = linhas.filter((l) => !l.comQuantidade);
  const validacoes = separaveis.map((l) => ({
    linha: l,
    r: validarVendaPeca(l.preco, vendas[l.chave] ?? ""),
    n: validarNomePeca(nomes[l.chave] ?? ""),
  }));
  const tudoValido = separaveis.length > 0 && validacoes.every((v) => v.r.ok && v.n.ok);

  // "nome" só vai quando digitado: sem ele a função usa o nome padrão de antes.
  const separacoes = (): SeparacaoPeca[] =>
    validacoes.flatMap(({ linha, r, n }) =>
      r.ok && n.ok
        ? [{
            indice: linha.indice, chave: linha.chave, preco: linha.preco, custo: linha.custo, venda: r.venda,
            ...(n.nome ? { nome: n.nome } : {}),
          }]
        : [],
    );

  return (
    <Dialog open={open} onOpenChange={(aberto) => !salvando && onOpenChange(aberto)}>
      <DialogContent className="max-w-md" data-testid="dialog-separar-peca">
        <DialogHeader>
          <DialogTitle>{revisando ? t("nfse.os.separar.confirmarTitulo") : t("nfse.os.separar.titulo")}</DialogTitle>
          <DialogDescription>{revisando ? t("nfse.os.separar.confirmarTexto") : t("nfse.os.separar.descricao")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 max-h-[60vh] overflow-y-auto">
          {linhas.map((linha) => {
            const nome = linha.nome || t("nfse.os.separar.servicoSemNome");
            if (linha.comQuantidade) {
              return (
                <div key={linha.chave} className="rounded-lg border p-3 text-sm">
                  <p className="font-medium">{nome}</p>
                  <p className="text-muted-foreground">{t("nfse.os.separar.comQuantidade")}</p>
                </div>
              );
            }
            const r = validarVendaPeca(linha.preco, vendas[linha.chave] ?? "");
            const texto = vendas[linha.chave] ?? "";
            const textoNome = nomes[linha.chave] ?? "";
            const n = validarNomePeca(textoNome);
            return (
              <div key={linha.chave} className="rounded-lg border p-3 space-y-2" data-testid="separar-linha">
                <p className="text-sm font-medium">{nome}</p>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                  <dt className="text-muted-foreground">{t("nfse.os.separar.precoAtual")}</dt>
                  <dd className="text-right">{formatCurrency(linha.preco)}</dd>
                  <dt className="text-muted-foreground">{t("nfse.os.separar.custoPeca")}</dt>
                  <dd className="text-right">{formatCurrency(linha.custo)}</dd>
                  {revisando && r.ok && (
                    <>
                      <dt className="text-muted-foreground">{t("nfse.os.separar.nomePecaRevisao")}</dt>
                      <dd className="text-right break-words" data-testid="separar-nome-revisao">
                        {(n.ok && n.nome) || linha.nomePadraoPeca}
                      </dd>
                      <dt className="text-muted-foreground">{t("nfse.os.separar.vendaPeca")}</dt>
                      <dd className="text-right">{formatCurrency(r.venda)}</dd>
                    </>
                  )}
                </dl>
                {!revisando && (
                  <div className="grid gap-2 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor={`venda-${linha.chave}`} className="text-xs">{t("nfse.os.separar.vendaPeca")}</Label>
                    <InputDecimal
                      id={`venda-${linha.chave}`}
                      value={texto}
                      onChange={(v) => setVendas((atual) => ({ ...atual, [linha.chave]: v }))}
                      inputMode="decimal"
                      autoComplete="off"
                      aria-invalid={texto !== "" && !r.ok}
                    />
                    {texto !== "" && "erro" in r && (
                      <p className="text-xs text-destructive">{t(`nfse.os.separar.erros.${r.erro}`)}</p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`nome-${linha.chave}`} className="text-xs">{t("nfse.os.separar.nomePeca")}</Label>
                    <Input
                      id={`nome-${linha.chave}`}
                      data-testid="separar-nome-peca"
                      value={textoNome}
                      onChange={(e) => setNomes((atual) => ({ ...atual, [linha.chave]: e.target.value.replace(/[\r\n]+/g, " ") }))}
                      placeholder={t("nfse.os.separar.nomePecaPlaceholder")}
                      maxLength={NOME_PECA_MAX}
                      autoComplete="off"
                      aria-invalid={!n.ok}
                    />
                    {!n.ok && <p className="text-xs text-destructive">{t("nfse.os.separar.erros.nome_longo")}</p>}
                  </div>
                  </div>
                )}
                <p className="flex justify-between text-sm font-semibold">
                  <span>{t("nfse.os.separar.maoDeObra")}</span>
                  <span data-testid="separar-mao-de-obra">{r.ok ? formatCurrency(maoDeObraAposSeparar(linha.preco, r.venda)) : "—"}</span>
                </p>
              </div>
            );
          })}
          <p className="text-sm text-muted-foreground">{t("nfse.os.separar.totalNaoMuda")}</p>
        </div>

        <DialogFooter className="gap-2">
          {revisando ? (
            <>
              <Button type="button" variant="outline" disabled={salvando} onClick={() => setRevisando(false)}>
                {t("nfse.os.separar.voltar")}
              </Button>
              <Button type="button" disabled={salvando || !tudoValido} onClick={() => onConfirmar(separacoes())}>
                {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {salvando ? t("nfse.os.separar.separando") : t("nfse.os.separar.confirmar")}
              </Button>
            </>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                {t("nfse.os.separar.cancelar")}
              </Button>
              <Button type="button" disabled={!tudoValido} onClick={() => setRevisando(true)}>
                {t("nfse.os.separar.revisar")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
