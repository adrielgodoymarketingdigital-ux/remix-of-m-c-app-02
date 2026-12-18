import { useRef } from "react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { ClipboardList, Wrench, CalendarIcon, Plus, Check } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { Funcionario } from "@/types/funcionario";
import { TipoServico } from "@/hooks/useTiposServico";
import { LocalizacaoOS } from "@/hooks/useLocalizacoesOS";
import { EtapaCabecalho } from "./EtapaCabecalho";
import { ConteudoSecaoRecolhivel } from "../SecaoRecolhivel";
import { CampoLabel } from "./CampoLabel";
import { AparelhosNasEtapas, AvisoAparelhosNasEtapas, BlocoDispositivoEtapa } from "./BlocoDispositivoEtapa";
import { FormData } from "./tipos";
import {
  exibicaoAparelhosNasEtapas,
  prefixoIdAparelho,
  tituloBlocoDispositivo,
} from "@/lib/ordemServico/formularioDispositivosAdicionaisOS";
import { numeroAdicional } from "@/lib/ordemServico/dispositivosAdicionaisOS";
import { tempoGarantiaDoSelect, tempoGarantiaParaSelect } from "@/lib/ordemServico/tempoGarantiaOS";
import { adicionaisAposTrocarPrincipal } from "@/lib/ordemServico/tecnicosAdicionaisOS";
import { BlocoTecnicosAdicionais, TecnicosAdicionaisEtapa } from "./BlocoTecnicosAdicionais";
import { SugestoesDefeito } from "../SugestoesDefeito";
import { CampoRetiradaPrevista } from "../retirada/CampoRetiradaPrevista";

interface EtapaInformacoesServicoProps {
  formData: FormData;
  setFormData: (formData: FormData) => void;
  campoComErro: string | null;
  localizacoes: LocalizacaoOS[];
  podeVerTecnicos: boolean;
  funcionarios: Funcionario[];
  tecnicoObrigatorioOS: boolean;
  tecnicoId: string | null;
  setTecnicoId: (id: string | null) => void;
  tiposServico: TipoServico[];
  tipoServicoId: string | null;
  setTipoServicoId: (id: string | null) => void;
  criandoTipoServico: boolean;
  setCriandoTipoServico: (v: boolean) => void;
  novoTipoServicoNome: string;
  setNovoTipoServicoNome: (v: string) => void;
  criarTipoServico: (nome: string) => Promise<TipoServico | null>;
  /** Só para quem vê os adicionais; undefined = etapa como sempre foi. */
  dispositivosAdicionais?: AparelhosNasEtapas;
  /** Só para quem vê os técnicos adicionais (useTecnicosAdicionaisOSVisivel); undefined = etapa como sempre foi. */
  tecnicosAdicionais?: TecnicosAdicionaisEtapa;
  /** Chave do localStorage da última escolha de avisos de retirada (chavePreferenciaAvisos). */
  chavePreferenciaRetirada: string;
}

export function EtapaInformacoesServico({
  formData,
  setFormData,
  campoComErro,
  localizacoes,
  podeVerTecnicos,
  funcionarios,
  tecnicoObrigatorioOS,
  tecnicoId,
  setTecnicoId,
  tiposServico,
  tipoServicoId,
  setTipoServicoId,
  criandoTipoServico,
  setCriandoTipoServico,
  novoTipoServicoNome,
  setNovoTipoServicoNome,
  criarTipoServico,
  dispositivosAdicionais,
  tecnicosAdicionais,
  chavePreferenciaRetirada,
}: EtapaInformacoesServicoProps) {
  const exibicaoAdicionais = exibicaoAparelhosNasEtapas(dispositivosAdicionais?.estado);
  const defeitoRef = useRef<HTMLTextAreaElement>(null);

  const camposDispositivo1 = (
    <>
      <div>
        <CampoLabel htmlFor="defeitoRelatado" texto="Defeito Relatado" obrigatorio />
        <Textarea
          ref={defeitoRef}
          id="defeitoRelatado"
          value={formData.defeitoRelatado}
          onChange={(e) =>
            setFormData({ ...formData, defeitoRelatado: e.target.value })
          }
          rows={3}
          className={cn("rounded-xl", campoComErro === "defeitoRelatado" && "border-destructive")}
        />
        <SugestoesDefeito
          idCampo="defeitoRelatado"
          valor={formData.defeitoRelatado}
          onChange={(defeitoRelatado) => setFormData({ ...formData, defeitoRelatado })}
          campoRef={defeitoRef}
        />
      </div>

      <div>
        <div className="flex items-center justify-between mb-1.5">
          <CampoLabel htmlFor="observacoesInternas" texto="Observações Internas" />
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs text-muted-foreground">
              {formData.mostrarObsInternasImpressao ? "Aparece na impressão" : "Não aparece na impressão"}
            </span>
            <Switch
              checked={formData.mostrarObsInternasImpressao}
              onCheckedChange={(checked) =>
                setFormData({ ...formData, mostrarObsInternasImpressao: checked })
              }
            />
          </div>
        </div>
        <Textarea
          id="observacoesInternas"
          value={formData.observacoesInternas}
          onChange={(e) =>
            setFormData({ ...formData, observacoesInternas: e.target.value })
          }
          rows={2}
          placeholder="Anotações internas sobre o aparelho"
          className="rounded-xl"
        />
      </div>
    </>
  );

  return (
    <div>
      <EtapaCabecalho
        icone={ClipboardList}
        titulo="Informações do Serviço"
        descricao="Descreva o problema e defina os responsáveis pelo atendimento."
      />
      <ConteudoSecaoRecolhivel>

      <div className="space-y-5">
        {exibicaoAdicionais === "blocos" && dispositivosAdicionais ? (
          <>
            <BlocoDispositivoEtapa
              titulo={tituloBlocoDispositivo(1, {
                dispositivo_tipo: formData.dispositivoTipo,
                dispositivo_marca: formData.dispositivoMarca,
                dispositivo_modelo: formData.dispositivoModelo,
              })}
            >
              {camposDispositivo1}
            </BlocoDispositivoEtapa>
            {dispositivosAdicionais.estado.dispositivos.map((d, i) => {
              const prefixo = prefixoIdAparelho(d.id);
              return (
                <BlocoDispositivoEtapa
                  key={d.id}
                  titulo={tituloBlocoDispositivo(numeroAdicional(i), d)}
                  bloqueado={dispositivosAdicionais.bloqueada}
                >
                  <div>
                    <CampoLabel htmlFor={`${prefixo}defeito`} texto="Defeito Relatado" subtexto="Opcional." />
                    <Textarea
                      id={`${prefixo}defeito`}
                      value={d.defeito_relatado}
                      onChange={(e) => dispositivosAdicionais.onAlterar(d.id, { defeito_relatado: e.target.value })}
                      rows={3}
                      className="rounded-xl"
                    />
                  </div>
                  <div>
                    <CampoLabel htmlFor={`${prefixo}observacoes`} texto="Observações — aparece na impressão" />
                    <Textarea
                      id={`${prefixo}observacoes`}
                      value={d.observacoes}
                      onChange={(e) => dispositivosAdicionais.onAlterar(d.id, { observacoes: e.target.value })}
                      rows={2}
                      className="rounded-xl"
                    />
                  </div>
                </BlocoDispositivoEtapa>
              );
            })}
          </>
        ) : (
          camposDispositivo1
        )}

        {dispositivosAdicionais && (
          <AvisoAparelhosNasEtapas
            exibicao={exibicaoAdicionais}
            onTentarCarregarDeNovo={dispositivosAdicionais.onTentarCarregarDeNovo}
          />
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-5">
          {localizacoes.length > 0 && (
            <div>
              <CampoLabel htmlFor="localizacaoFisica" texto="Localização Física" subtexto="Onde o aparelho está fisicamente armazenado ou em reparo." />
              <Select
                value={formData.localizacaoFisica || "__nenhuma__"}
                onValueChange={(value) =>
                  setFormData({ ...formData, localizacaoFisica: value === "__nenhuma__" ? "" : value })
                }
              >
                <SelectTrigger id="localizacaoFisica" className="h-10 rounded-xl">
                  <SelectValue placeholder="Selecionar localização" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__nenhuma__">— Sem localização —</SelectItem>
                  {localizacoes.map((loc) => (
                    <SelectItem key={loc.id} value={loc.nome}>
                      {loc.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div>
            <CampoLabel htmlFor="tempoGarantia" texto="Tempo de Garantia" />
            <Select
              value={tempoGarantiaParaSelect(formData.tempoGarantia)}
              onValueChange={(value) =>
                setFormData({ ...formData, tempoGarantia: tempoGarantiaDoSelect(value) })
              }
            >
              <SelectTrigger id="tempoGarantia" className="h-10 rounded-xl">
                <SelectValue placeholder="Selecione o tempo de garantia" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0">Sem garantia</SelectItem>
                <SelectItem value="7">7 dias</SelectItem>
                <SelectItem value="15">15 dias</SelectItem>
                <SelectItem value="30">30 dias</SelectItem>
                <SelectItem value="60">60 dias</SelectItem>
                <SelectItem value="90">90 dias</SelectItem>
                <SelectItem value="180">180 dias (6 meses)</SelectItem>
                <SelectItem value="365">365 dias (1 ano)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Técnico Responsável (principal - compatibilidade) */}
          {podeVerTecnicos && funcionarios.length > 0 && (
            <div>
              <CampoLabel
                htmlFor="tecnicoId"
                texto="Técnico Principal"
                obrigatorio={tecnicoObrigatorioOS}
              />
              <Select
                value={tecnicoId || "nenhum"}
                onValueChange={(value) => {
                  const novo = value === "nenhum" ? null : value;
                  setTecnicoId(novo);
                  // Quem virou principal sai dos adicionais (o banco recusa os dois ao mesmo tempo).
                  if (tecnicosAdicionais) {
                    const lista = adicionaisAposTrocarPrincipal(tecnicosAdicionais.lista, novo);
                    if (lista.length !== tecnicosAdicionais.lista.length) tecnicosAdicionais.onAlterar(lista);
                  }
                }}
              >
                <SelectTrigger className={cn("h-10 rounded-xl", ((tecnicoObrigatorioOS && !tecnicoId) || campoComErro === "tecnicoId") && "border-destructive")}>
                  <SelectValue placeholder="Selecione o técnico" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="nenhum">Nenhum</SelectItem>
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
            </div>
          )}
        </div>

        {podeVerTecnicos && funcionarios.length > 0 && tecnicosAdicionais && (
          <BlocoTecnicosAdicionais
            {...tecnicosAdicionais}
            principal={tecnicoId}
            funcionarios={funcionarios}
            campoComErro={campoComErro}
          />
        )}

        {podeVerTecnicos && funcionarios.length > 0 && (
          <p className="text-xs text-muted-foreground -mt-2">
            A comissão do Técnico Principal é calculada serviço a serviço: cada serviço usa a comissão
            configurada para o Tipo de Serviço correspondente, sobre o preço daquele serviço (ou preço −
            custo, na comissão sobre lucro). Se técnicos diferentes realizaram serviços diferentes nesta
            OS, vincule cada um ao seu serviço na etapa "Serviços, Produtos e Peças".
          </p>
        )}

        {/* Tipo de Serviço */}
        <div>
          <Label className="flex items-center gap-1.5 text-sm font-semibold text-foreground mb-1.5">
            <Wrench className="h-3.5 w-3.5" />
            Tipo de Serviço
          </Label>
          {criandoTipoServico ? (
            <div className="flex gap-2">
              <Input
                placeholder="Nome do tipo de serviço"
                value={novoTipoServicoNome}
                onChange={(e) => setNovoTipoServicoNome(e.target.value)}
                onKeyDown={async (e) => {
                  if (e.key === "Enter" && novoTipoServicoNome.trim()) {
                    e.preventDefault();
                    const novo = await criarTipoServico(novoTipoServicoNome.trim());
                    if (novo) {
                      setTipoServicoId(novo.id);
                      setCriandoTipoServico(false);
                      setNovoTipoServicoNome("");
                    }
                  }
                }}
                autoFocus
                className="h-10 rounded-xl"
              />
              <Button
                type="button"
                size="icon"
                className="h-10 w-10 rounded-xl shrink-0"
                onClick={async () => {
                  if (novoTipoServicoNome.trim()) {
                    const novo = await criarTipoServico(novoTipoServicoNome.trim());
                    if (novo) {
                      setTipoServicoId(novo.id);
                      setCriandoTipoServico(false);
                      setNovoTipoServicoNome("");
                    }
                  }
                }}
                disabled={!novoTipoServicoNome.trim()}
              >
                <Check className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="rounded-xl shrink-0"
                onClick={() => { setCriandoTipoServico(false); setNovoTipoServicoNome(""); }}
              >
                Cancelar
              </Button>
            </div>
          ) : (
            <div className="flex gap-2 items-center">
              <Select
                value={tipoServicoId || "nenhum"}
                onValueChange={(value) => setTipoServicoId(value === "nenhum" ? null : value)}
              >
                <SelectTrigger className="flex-1 h-10 rounded-xl">
                  <SelectValue placeholder="Selecione o tipo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="nenhum">Nenhum</SelectItem>
                  {tiposServico.map((tipo) => (
                    <SelectItem key={tipo.id} value={tipo.id}>
                      {tipo.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                size="icon"
                variant="outline"
                className="h-10 w-10 rounded-xl shrink-0"
                onClick={() => setCriandoTipoServico(true)}
                title="Criar novo tipo de serviço"
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <CampoLabel texto="Data de Entrada" />
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  className={cn(
                    "w-full justify-start text-left font-normal h-10 rounded-xl",
                    !formData.dataEntrada && "text-muted-foreground"
                  )}
                >
                  <CalendarIcon className="mr-2 h-4 w-4" />
                  {formData.dataEntrada
                    ? format(formData.dataEntrada, "dd/MM/yyyy", { locale: ptBR })
                    : "Selecione a data"}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                  mode="single"
                  selected={formData.dataEntrada}
                  onSelect={(date) => date && setFormData({ ...formData, dataEntrada: date })}
                  initialFocus
                  className="p-3 pointer-events-auto"
                />
              </PopoverContent>
            </Popover>
          </div>
          <div>
            <CampoLabel texto="Data de Saída" />
            <Button
              variant="outline"
              disabled
              className={cn(
                "w-full justify-start text-left font-normal h-10 rounded-xl",
                !formData.dataSaida && "text-muted-foreground"
              )}
            >
              <CalendarIcon className="mr-2 h-4 w-4" />
              {formData.dataSaida
                ? format(formData.dataSaida, "dd/MM/yyyy", { locale: ptBR })
                : "Ao entregar"}
            </Button>
          </div>
        </div>

        <CampoRetiradaPrevista
          valor={formData.retirada}
          onChange={(retirada) => setFormData({ ...formData, retirada })}
          chavePreferencia={chavePreferenciaRetirada}
        />
      </div>
      </ConteudoSecaoRecolhivel>
    </div>
  );
}
