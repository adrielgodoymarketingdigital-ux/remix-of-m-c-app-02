import { Wrench, User, Plus, Trash2, AlertTriangle } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SelecionadorServico } from "../SelecionadorServico";
import { SelecionadorProduto } from "../SelecionadorProduto";
import { useProdutos } from "@/hooks/useProdutos";
import { DicaSepararPecaOS } from "@/components/fiscal/DicaSepararPecaOS";
import { AvisoPecaSeparadaOS } from "../AvisoPecaSeparadaOS";
import { EtapaCabecalho } from "./EtapaCabecalho";
import { ConteudoSecaoRecolhivel } from "../SecaoRecolhivel";
import { FormData, TecnicoOS } from "./tipos";
import { Funcionario } from "@/types/funcionario";
import { useQuantidadeServicoOSVisivel } from "@/hooks/useQuantidadeServicoOSVisivel";
import { chaveLinhaForm, nomeLinhaForm } from "@/lib/ordemServico/linhaServicoOS";
import { type SituacaoLinhaTecnico, situacaoLinhaTecnico } from "@/lib/ordemServico/tecnicosPorServicoOS";
import type { DispositivoAdicionalForm } from "@/lib/ordemServico/gravacaoDispositivosAdicionaisOS";
import {
  definirDispositivoRefLinha,
  opcoesAparelhoServico,
  VALOR_APARELHO_PRINCIPAL,
  valorAparelhoDaLinha,
} from "@/lib/ordemServico/formularioDispositivosAdicionaisOS";

/** Aviso de linha que NÃO será gravada (ver tecnicosParaGravar). */
const AVISO_LINHA_TECNICO: Partial<Record<SituacaoLinhaTecnico, string>> = {
  servico_removido: "O serviço deste técnico foi removido da OS. Escolha outro serviço ou exclua a linha — sem serviço, ela não será salva.",
  sem_servico: "Escolha o serviço — sem serviço, esta linha não será salva.",
  sem_tecnico: "Escolha o técnico — sem técnico, esta linha não será salva.",
};

interface EtapaServicosProdutosProps {
  formData: FormData;
  setFormData: (formData: FormData) => void;
  podeVerTecnicos: boolean;
  funcionarios: Funcionario[];
  tecnicosOS: TecnicoOS[];
  setTecnicosOS: (tecnicos: TecnicoOS[]) => void;
  /** Técnico responsável da OS tem "Comissão sobre Lucro" configurada */
  comissaoLucroAtiva?: boolean;
  /**
   * Aparelhos adicionais da OS — só para quem os vê (useDispositivosAdicionaisOSVisivel). Com algum, cada
   * linha de serviço ganha o seletor "Aparelho". Ausente/vazio: etapa de sempre.
   */
  dispositivosAdicionais?: DispositivoAdicionalForm[];
}

export function EtapaServicosProdutos({
  formData,
  setFormData,
  podeVerTecnicos,
  funcionarios,
  tecnicosOS,
  setTecnicosOS,
  comissaoLucroAtiva = false,
  dispositivosAdicionais,
}: EtapaServicosProdutosProps) {
  const permitirQuantidade = useQuantidadeServicoOSVisivel();
  // Uma lista só para o seletor de peças e o serviço com peça do estoque.
  const estoque = useProdutos();
  const opcoesAparelho = dispositivosAdicionais && dispositivosAdicionais.length > 0
    ? opcoesAparelhoServico(dispositivosAdicionais)
    : null;
  const seletorAparelho = opcoesAparelho
    ? (servico: FormData["servicos"][number]) => {
        const chave = chaveLinhaForm(servico);
        return (
          <div className="flex items-center gap-2" data-seletor-aparelho>
            <Label className="text-xs text-muted-foreground shrink-0">Aparelho:</Label>
            <Select
              value={valorAparelhoDaLinha(servico, dispositivosAdicionais!)}
              onValueChange={(valor) =>
                setFormData({
                  ...formData,
                  servicos: formData.servicos.map((s) =>
                    chaveLinhaForm(s) === chave ? definirDispositivoRefLinha(s, valor === VALOR_APARELHO_PRINCIPAL ? null : valor) : s,
                  ),
                })
              }
            >
              <SelectTrigger className="h-8 rounded-lg text-xs bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {opcoesAparelho.map((o) => (
                  <SelectItem key={o.valor} value={o.valor}>{o.rotulo}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        );
      }
    : undefined;
  return (
    <div>
      <EtapaCabecalho
        icone={Wrench}
        titulo="Serviços, Produtos e Peças"
        descricao="Selecione o que será utilizado neste atendimento."
      />
      <ConteudoSecaoRecolhivel>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:items-start">
        <div>
          <h4 className="text-sm font-semibold text-foreground mb-3">Serviços</h4>
          <SelecionadorServico
            value={formData.servicos}
            onChange={(servicos) => setFormData({ ...formData, servicos })}
            comissaoLucroAtiva={comissaoLucroAtiva}
            permitirQuantidade={permitirQuantidade}
            extraLinha={seletorAparelho}
            pecas={{ estoque, produtos: formData.produtos, onChange: (servicos, produtos) => setFormData({ ...formData, servicos, produtos }) }}
          />
          <DicaSepararPecaOS servicos={formData.servicos} produtos={formData.produtos} />
        </div>

        <div>
          <h4 className="text-sm font-semibold text-foreground mb-3">Produtos e Peças</h4>
          <SelecionadorProduto
            value={formData.produtos}
            onChange={(produtos) => setFormData({ ...formData, produtos })}
            servicos={formData.servicos}
            estoque={estoque}
          />
          <AvisoPecaSeparadaOS avarias={{ produtos_utilizados: formData.produtos }} className="mt-3" />
        </div>
      </div>

      {podeVerTecnicos && funcionarios.length > 0 && (
        <div className="mt-6">
          <div className="flex items-center justify-between mb-1.5">
            <Label className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <User className="h-3.5 w-3.5" />
              Técnicos por Serviço
            </Label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-full"
              onClick={() => setTecnicosOS([...tecnicosOS, { funcionario_id: "", descricao_servico: "", servico_id: "" }])}
              disabled={formData.servicos.length === 0}
            >
              <Plus className="h-3.5 w-3.5 mr-1" />
              Adicionar
            </Button>
          </div>
          {formData.servicos.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Adicione ao menos um serviço acima para vincular um técnico e calcular a comissão sobre o valor dele.
            </p>
          ) : (
            <>
              {tecnicosOS.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  Vincule cada serviço realizado ao técnico responsável para calcular a comissão de cada um corretamente.
                </p>
              )}
              <div className="space-y-2">
                {tecnicosOS.map((tec, index) => {
                  const situacao = situacaoLinhaTecnico(tec, formData.servicos);
                  const aviso = AVISO_LINHA_TECNICO[situacao];
                  const servicoRemovido = situacao === "servico_removido";
                  return (
                  <div
                    key={index}
                    className={`flex gap-2 items-start p-3 border rounded-xl ${servicoRemovido ? "border-destructive bg-destructive/5" : aviso ? "border-amber-400 bg-amber-50/50 dark:bg-amber-950/20" : "bg-muted/30"}`}
                    data-situacao-tecnico={situacao}
                  >
                    <div className="flex-1 space-y-2">
                      <Select
                        // Serviço removido da OS: mostra "Selecione o serviço..." em vez de em branco.
                        value={servicoRemovido ? "selecionar" : (tec.servico_linha_id || tec.servico_id || "selecionar")}
                        onValueChange={(value) => {
                          const novos = [...tecnicosOS];
                          // Opção = chave da linha (linha_id, senão o id do serviço — como sempre foi).
                          const servico = formData.servicos.find(s => chaveLinhaForm(s) === value);
                          novos[index] = {
                            ...novos[index],
                            servico_id: value === "selecionar" ? "" : (servico?.id ?? value),
                            servico_linha_id: servico?.linha_os?.linha_id,
                            // "Selecione..." desliga do serviço de vez (sem descrição, a linha não é salva).
                            descricao_servico: value === "selecionar" ? "" : (servico?.nome || novos[index].descricao_servico),
                          };
                          setTecnicosOS(novos);
                        }}
                      >
                        <SelectTrigger className="h-9 rounded-lg">
                          <SelectValue placeholder="Qual serviço?" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="selecionar">Selecione o serviço...</SelectItem>
                          {formData.servicos.map((s) => (
                            <SelectItem key={chaveLinhaForm(s)} value={chaveLinhaForm(s)}>
                              {nomeLinhaForm(s)} — {s.preco.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Select
                        value={tec.funcionario_id || "selecionar"}
                        onValueChange={(value) => {
                          const novos = [...tecnicosOS];
                          novos[index] = { ...novos[index], funcionario_id: value === "selecionar" ? "" : value };
                          setTecnicosOS(novos);
                        }}
                      >
                        <SelectTrigger className="h-9 rounded-lg">
                          <SelectValue placeholder="Selecione o técnico" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="selecionar">Selecione...</SelectItem>
                          {funcionarios
                            .filter(f => f.ativo)
                            .map((func) => (
                              <SelectItem key={func.id} value={func.id}>
                                {func.nome}
                                {func.cargo ? ` (${func.cargo})` : ""}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                      {aviso && (
                        <p className={`flex items-start gap-1.5 text-xs ${servicoRemovido ? "text-destructive" : "text-amber-700 dark:text-amber-400"}`}>
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />
                          {aviso}
                        </p>
                      )}
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-9 w-9 p-0 text-destructive hover:text-destructive shrink-0"
                      onClick={() => {
                        const novos = tecnicosOS.filter((_, i) => i !== index);
                        setTecnicosOS(novos);
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
      </ConteudoSecaoRecolhivel>
    </div>
  );
}
