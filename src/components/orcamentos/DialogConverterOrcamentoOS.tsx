import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Loader2, ArrowRight, User, Smartphone, Wrench, Package, CheckCircle2 } from "lucide-react";
import { Orcamento } from "@/types/orcamento";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { formatCurrency } from "@/lib/formatters";
import { useEmpresa } from "@/contexts/EmpresaContext";
import { resolverIdentidadeOS } from "@/lib/ordemServico/resolverIdentidadeOS";
import { gerarNumeroOSComRetry } from "@/lib/ordemServico/gerarNumeroOSComRetry";
import { useAssinatura } from "@/hooks/useAssinatura";
import { DialogLimiteAtingido } from "@/components/planos/DialogLimiteAtingido";
import {
  ErroConversao,
  ROTA_LISTA_OS,
  defeitoRelatadoDoOrcamento,
  diagnosticoErro,
  escaparIlike,
  marcadorConversao,
  mensagemErroConversao,
  montarPayloadOSDoOrcamento,
  nomeClienteDoOrcamento,
  validarOrcamentoParaConversao,
} from "@/lib/orcamentos/converterOrcamentoOS";

interface DialogConverterOrcamentoOSProps {
  aberto: boolean;
  onFechar: () => void;
  orcamento: Orcamento | null;
  onConvertido: (orcamentoId: string) => void;
}

export function DialogConverterOrcamentoOS({
  aberto,
  onFechar,
  orcamento,
  onConvertido,
}: DialogConverterOrcamentoOSProps) {
  const [convertendo, setConvertendo] = useState(false);
  // Trava síncrona: dois toques rápidos em "Criar OS" não abrem duas OS.
  const emAndamento = useRef(false);
  const [dialogLimiteAberto, setDialogLimiteAberto] = useState(false);
  const { toast } = useToast();
  const navigate = useNavigate();
  const { isProprietario, empresaAtiva } = useEmpresa();
  const { obterContagemOSMes, planoVencido, planoAnterior, carregando: assinaturaCarregando } = useAssinatura();

  if (!orcamento) return null;

  const itensProduto = orcamento.itens.filter((i) => i.tipo === "produto");
  const defeitoRelatado = defeitoRelatadoDoOrcamento(orcamento.itens);
  const semCliente = validarOrcamentoParaConversao(orcamento) !== null;

  const falhar = (etapa: string, err: unknown) => {
    console.error("[converter-orcamento-os]", diagnosticoErro(etapa, err));
    const { titulo, descricao } = mensagemErroConversao(err);
    toast({ title: titulo, description: descricao, variant: "destructive" });
  };

  const handleConverter = async () => {
    if (!orcamento || emAndamento.current) return;

    const invalido = validarOrcamentoParaConversao(orcamento);
    if (invalido) {
      falhar("validar", invalido);
      return;
    }

    emAndamento.current = true;
    setConvertendo(true);
    let etapa = "identidade";

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");

      // Mesmo dono/loja do fluxo normal de OS (gerente de filial → filial dele;
      // funcionário → loja dele; dono → loja ativa ou matriz).
      const { effectiveUserId, empresaId } = await resolverIdentidadeOS(user.id, isProprietario, empresaAtiva);

      // Orçamento que já virou OS (ex.: a OS foi criada e a marcação do orçamento
      // falhou) não gera outra: só conclui a marcação.
      etapa = "checar_duplicada";
      const { data: osExistente, error: erroExistente } = await supabase
        .from("ordens_servico")
        .select("numero_os")
        .eq("user_id", effectiveUserId)
        .is("deleted_at", null)
        .eq("avarias->>observacoes_internas", marcadorConversao(orcamento.numero_orcamento))
        .limit(1);
      if (erroExistente) throw erroExistente;

      let numeroOS = osExistente?.[0]?.numero_os ?? null;
      const jaExistia = numeroOS !== null;

      if (!jaExistia) {
        // Como a página de OS (podeAbrirNovaOrdem): enquanto a assinatura carrega,
        // os limites são os do plano Free e barrariam quem tem plano pago.
        etapa = "limite";
        if (!assinaturaCarregando) {
          const contador = await obterContagemOSMes();
          if (!contador.ilimitado && contador.usadas >= contador.limite) {
            setDialogLimiteAberto(true);
            return;
          }
        }

        // Cliente: o vinculado ao orçamento; senão, um de mesmo nome; senão, novo.
        etapa = "cliente";
        let clienteId = orcamento.cliente_id || null;
        const nomeCliente = nomeClienteDoOrcamento(orcamento);

        if (!clienteId && nomeCliente) {
          const { data: clienteEncontrado } = await supabase
            .from("clientes")
            .select("id")
            .eq("user_id", effectiveUserId)
            .is("deleted_at", null)
            .ilike("nome", escaparIlike(nomeCliente))
            .maybeSingle();
          clienteId = clienteEncontrado?.id || null;
        }

        if (!clienteId && nomeCliente) {
          const { data: novoCliente, error: clienteError } = await supabase
            .from("clientes")
            .insert({
              user_id: effectiveUserId,
              nome: nomeCliente,
              telefone: orcamento.cliente_telefone || null,
              empresa_id: empresaId,
            })
            .select("id")
            .single();

          if (clienteError) throw clienteError;
          clienteId = novoCliente.id;
        }

        if (!clienteId) throw new ErroConversao("SEM_CLIENTE");

        etapa = "criar_os";
        numeroOS = await gerarNumeroOSComRetry(effectiveUserId, async (numero) =>
          await supabase.from("ordens_servico").insert([
            montarPayloadOSDoOrcamento({
              orcamento,
              numeroOS: numero,
              userId: effectiveUserId,
              clienteId: clienteId!,
              empresaId,
            }),
          ])
        );
      }

      etapa = "marcar_orcamento";
      const { error: erroMarcar } = await supabase
        .from("orcamentos")
        .update({ status: "convertido" })
        .eq("id", orcamento.id);

      if (erroMarcar) {
        // A OS existe; tentar de novo só conclui a marcação (não cria outra OS).
        console.error("[converter-orcamento-os]", diagnosticoErro(etapa, erroMarcar));
        toast({
          title: "OS criada, orçamento não atualizado",
          description: `A OS ${numeroOS} foi criada, mas o orçamento ${orcamento.numero_orcamento} não foi marcado como convertido. Converta de novo para concluir — nenhuma OS nova será criada.`,
          variant: "destructive",
        });
        return;
      }

      onConvertido(orcamento.id);

      toast({
        title: jaExistia ? "Orçamento já convertido" : "OS criada com sucesso! 🎉",
        description: jaExistia
          ? `O orçamento ${orcamento.numero_orcamento} já tinha virado a OS ${numeroOS}. Ele foi marcado como convertido.`
          : `OS ${numeroOS} criada a partir do orçamento ${orcamento.numero_orcamento}.`,
      });

      onFechar();
      navigate(ROTA_LISTA_OS);
    } catch (err) {
      falhar(etapa, err);
    } finally {
      emAndamento.current = false;
      setConvertendo(false);
    }
  };

  return (
    <>
    <DialogLimiteAtingido
      open={dialogLimiteAberto}
      onOpenChange={setDialogLimiteAberto}
      tipo="os"
      planoVencido={planoVencido}
      planoAnterior={planoAnterior}
    />
    <Dialog open={aberto} onOpenChange={onFechar}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ArrowRight className="h-5 w-5 text-primary" />
            Converter em Ordem de Serviço
          </DialogTitle>
          <DialogDescription>
            Os dados do orçamento <strong>{orcamento.numero_orcamento}</strong> serão usados para abrir uma nova OS.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Cliente */}
          <div className="flex items-start gap-3 p-3 rounded-lg bg-muted/50 border">
            <User className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
            <div>
              <p className="text-xs font-medium text-muted-foreground">Cliente</p>
              <p className="text-sm font-semibold">{orcamento.cliente_nome || "—"}</p>
              {orcamento.cliente_telefone && (
                <p className="text-xs text-muted-foreground">{orcamento.cliente_telefone}</p>
              )}
              {semCliente && (
                <p className="text-xs text-destructive mt-1">
                  Orçamento sem cliente. Edite o orçamento e informe o nome do cliente para converter.
                </p>
              )}
              {!orcamento.cliente_id && !semCliente && (
                <p className="text-xs text-amber-600 mt-1">⚠ Cliente avulso — será cadastrado automaticamente</p>
              )}
            </div>
          </div>

          {/* Dispositivo */}
          {(orcamento.marca_dispositivo || orcamento.modelo_dispositivo || orcamento.tipo_dispositivo) && (
            <div className="flex items-start gap-3 p-3 rounded-lg bg-muted/50 border">
              <Smartphone className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-medium text-muted-foreground">Dispositivo</p>
                <p className="text-sm font-semibold">
                  {[orcamento.marca_dispositivo, orcamento.modelo_dispositivo].filter(Boolean).join(" ") || orcamento.tipo_dispositivo}
                </p>
                {orcamento.cor_dispositivo && (
                  <p className="text-xs text-muted-foreground">{orcamento.cor_dispositivo}</p>
                )}
              </div>
            </div>
          )}

          {/* Itens que viram defeito relatado */}
          <div className="flex items-start gap-3 p-3 rounded-lg bg-muted/50 border">
            <Wrench className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">Defeito relatado (serviços)</p>
              <p className="text-sm font-medium line-clamp-2">{defeitoRelatado || "—"}</p>
            </div>
          </div>

          {/* Produtos */}
          {itensProduto.length > 0 && (
            <div className="flex items-start gap-3 p-3 rounded-lg bg-amber-50 border border-amber-200 dark:bg-amber-500/10 dark:border-amber-500/30">
              <Package className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-medium text-amber-700 dark:text-amber-300">Peças / Produtos</p>
                <p className="text-xs text-amber-600 dark:text-amber-400">
                  {itensProduto.length} peça(s) do orçamento não são adicionadas automaticamente ao estoque da OS. Você pode adicioná-las manualmente após a criação.
                </p>
              </div>
            </div>
          )}

          {/* Valor */}
          <div className="flex items-center justify-between p-3 rounded-lg bg-primary/5 border border-primary/20">
            <span className="text-sm text-muted-foreground">Valor total da OS</span>
            <span className="font-bold text-primary text-lg">{formatCurrency(orcamento.valor_total)}</span>
          </div>

          {/* O que será criado */}
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">O que será criado</p>
            {[
              "Nova OS com status 'Aguardando Aprovação'",
              "Defeito relatado com os serviços do orçamento",
              "Orçamento marcado como 'Convertido'",
              orcamento.cliente_id ? "Cliente vinculado automaticamente" : "Novo cliente criado no cadastro",
            ].map((item) => (
              <div key={item} className="flex items-center gap-2 text-xs text-muted-foreground">
                <CheckCircle2 className="h-3.5 w-3.5 text-green-500 shrink-0" />
                {item}
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-3 pt-2 border-t">
          <Button type="button" variant="outline" onClick={onFechar} disabled={convertendo}>
            Cancelar
          </Button>
          <Button onClick={handleConverter} disabled={convertendo || semCliente}>
            {convertendo ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Criando OS...
              </>
            ) : (
              <>
                <ArrowRight className="h-4 w-4 mr-2" />
                Criar OS
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
    </>
  );
}
