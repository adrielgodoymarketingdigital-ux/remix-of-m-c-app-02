import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SeletorPerfilTributario } from "@/components/fiscal/SeletorPerfilTributario";
import { ErroDadosFiscaisItem, useBuscaPecasCadastro, useDadosFiscaisItemAvulso } from "@/hooks/useDadosFiscaisItemAvulso";
import type { ItemNotaProdutosOS } from "@/lib/fiscal/notaProdutosOS";
import {
  type ErroCampoLinha,
  type FormLinhaAvulso,
  notaEntradaDeBanco,
  type NotaEntradaTriestado,
  termoBuscaPeca,
  validarLinhaAvulso,
} from "@/lib/fiscal/itemAvulsoFiscal";

export interface DialogDadosFiscaisItemAvulsoProps {
  ordemId: string;
  /** null = fechado. */
  item: ItemNotaProdutosOS | null;
  onFechar: () => void;
}

const formDoItem = (item: ItemNotaProdutosOS | null): FormLinhaAvulso => ({
  ncm: item?.fiscalLinha?.ncm ?? "",
  unidade: item?.fiscalLinha?.unidade ?? "UN",
  perfil_tributario_id: item?.fiscalLinha?.perfil_tributario_id ?? "",
  nota_entrada: notaEntradaDeBanco(item?.fiscalLinha?.tem_nota_entrada),
});

/**
 * Fase 5B: "Informar dados fiscais" de um item avulso (peça separada) da OS.
 * (a) vincular a uma peça do cadastro (os dados fiscais vêm dela) ou (b)
 * preencher NCM, unidade, perfil e nota de entrada na própria linha. Grava pela
 * RPC os_item_avulso_dados_fiscais. Sem Popover (lista dentro do Dialog).
 */
export function DialogDadosFiscaisItemAvulso({ ordemId, item, onFechar }: DialogDadosFiscaisItemAvulsoProps) {
  const { t } = useTranslation("configuracoes");
  const k = (chave: string) => `nfse.os.produtos.dadosFiscais.${chave}`;
  const gravar = useDadosFiscaisItemAvulso(ordemId);

  const [modo, setModo] = useState<"vincular" | "linha">("vincular");
  const [busca, setBusca] = useState("");
  const [pecaId, setPecaId] = useState<string | null>(null);
  const [form, setForm] = useState<FormLinhaAvulso>(formDoItem(item));
  const [errosCampo, setErrosCampo] = useState<ErroCampoLinha[]>([]);
  const [erroServidor, setErroServidor] = useState<string | null>(null);

  // Cada abertura começa limpa (com o que a linha já tiver).
  useEffect(() => {
    if (!item) return;
    setModo(item.fiscalLinha ? "linha" : "vincular");
    setBusca("");
    setPecaId(null);
    setForm(formDoItem(item));
    setErrosCampo([]);
    setErroServidor(null);
  }, [item]);

  const termo = termoBuscaPeca(busca);
  const pecas = useBuscaPecasCadastro(termo, !!item && modo === "vincular");

  const alterar = (parcial: Partial<FormLinhaAvulso>) => setForm((f) => ({ ...f, ...parcial }));

  const salvar = async () => {
    if (!item) return;
    setErroServidor(null);
    let dados;
    if (modo === "vincular") {
      if (!pecaId) return;
      dados = { modo: "vincular" as const, peca_id: pecaId };
    } else {
      const v = validarLinhaAvulso(form);
      if ("erros" in v) {
        setErrosCampo(v.erros);
        return;
      }
      setErrosCampo([]);
      dados = v.dados;
    }
    try {
      await gravar.mutateAsync({ itemId: item.id, dados });
      toast.success(t(k("salvo")));
      onFechar();
    } catch (err) {
      const codigo = err instanceof ErroDadosFiscaisItem ? err.codigo : "desconhecido";
      setErroServidor(t(k(`erros.${codigo}`)));
    }
  };

  const podeSalvar = !gravar.isPending && (modo === "linha" || !!pecaId);

  return (
    <Dialog open={!!item} onOpenChange={(aberto) => !aberto && !gravar.isPending && onFechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md" data-testid="dialog-dados-fiscais-avulso">
        <DialogHeader>
          <DialogTitle>{t(k("titulo"))}</DialogTitle>
          <DialogDescription>{t(k("descricao"), { item: item?.nome ?? "" })}</DialogDescription>
        </DialogHeader>

        <Tabs value={modo} onValueChange={(v) => setModo(v === "linha" ? "linha" : "vincular")}>
          <TabsList className="grid h-auto w-full grid-cols-2">
            <TabsTrigger value="vincular" className="whitespace-normal text-xs sm:text-sm" data-testid="modo-vincular">
              {t(k("modoVincular"))}
            </TabsTrigger>
            <TabsTrigger value="linha" className="whitespace-normal text-xs sm:text-sm" data-testid="modo-linha">
              {t(k("modoLinha"))}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="vincular" className="space-y-2">
            <Label htmlFor="avulso-busca-peca">{t(k("buscar"))}</Label>
            <Input
              id="avulso-busca-peca"
              value={busca}
              placeholder={t(k("buscarPlaceholder"))}
              autoComplete="off"
              onChange={(e) => {
                setBusca(e.target.value);
                setPecaId(null);
              }}
            />
            {!termo && <p className="text-xs text-muted-foreground">{t(k("digiteParaBuscar"))}</p>}
            {termo && pecas.isLoading && <p className="text-xs text-muted-foreground">{t(k("buscando"))}</p>}
            {termo && pecas.isError && <p className="text-xs text-destructive">{t(k("erroBusca"))}</p>}
            {termo && pecas.data && pecas.data.length === 0 && (
              <p className="text-xs text-muted-foreground">{t(k("nenhumaPeca"))}</p>
            )}
            {pecas.data && pecas.data.length > 0 && termo && (
              <ul className="max-h-56 divide-y overflow-y-auto rounded-lg border text-sm" role="listbox" data-testid="avulso-lista-pecas">
                {pecas.data.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={pecaId === p.id}
                      className="flex h-auto w-full items-start justify-between gap-2 px-3 py-2 text-left hover:bg-muted/60 aria-selected:bg-muted"
                      onClick={() => setPecaId(p.id)}
                    >
                      <span className="min-w-0 break-words">
                        {p.nome}
                        <span className="block text-xs text-muted-foreground">{p.ncm ? `NCM ${p.ncm}` : t(k("semDadosFiscais"))}</span>
                      </span>
                      {pecaId === p.id && <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </TabsContent>

          <TabsContent value="linha" className="space-y-3">
            <div className="grid gap-3 grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="avulso-ncm">{t(k("ncm"))}</Label>
                <Input id="avulso-ncm" inputMode="numeric" placeholder="8517.13.00" value={form.ncm}
                  onChange={(e) => alterar({ ncm: e.target.value })} />
                {errosCampo.includes("ncm") && <p className="text-xs text-destructive">{t(k("erroCampo.ncm"))}</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="avulso-unidade">{t(k("unidade"))}</Label>
                <Input id="avulso-unidade" placeholder="UN" maxLength={6} value={form.unidade}
                  onChange={(e) => alterar({ unidade: e.target.value.toUpperCase() })} />
                {errosCampo.includes("unidade") && <p className="text-xs text-destructive">{t(k("erroCampo.unidade"))}</p>}
              </div>
            </div>
            <SeletorPerfilTributario id="avulso-perfil" tipos={["produto"]} valor={form.perfil_tributario_id}
              onChange={(perfil_tributario_id) => alterar({ perfil_tributario_id })} />
            <div className="space-y-1.5">
              <Label htmlFor="avulso-nota-entrada">{t(k("notaEntrada"))}</Label>
              <Select value={form.nota_entrada} onValueChange={(v) => alterar({ nota_entrada: v as NotaEntradaTriestado })}>
                <SelectTrigger id="avulso-nota-entrada"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="nao_informado">{t(k("notaNaoInformado"))}</SelectItem>
                  <SelectItem value="sim">{t(k("notaSim"))}</SelectItem>
                  <SelectItem value="nao">{t(k("notaNao"))}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </TabsContent>
        </Tabs>

        {erroServidor && <p className="text-sm text-destructive" data-testid="avulso-erro">{erroServidor}</p>}

        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" disabled={gravar.isPending} onClick={onFechar}>{t(k("cancelar"))}</Button>
          <Button type="button" disabled={!podeSalvar} onClick={() => void salvar()} data-testid="avulso-salvar">
            {gravar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {gravar.isPending ? t(k("salvando")) : t(k("salvar"))}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
