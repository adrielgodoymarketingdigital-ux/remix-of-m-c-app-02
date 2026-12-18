import { useState, useMemo, useEffect } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { camposDocumentoLoja } from "@/lib/documentoLoja";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Search, Plus, X, Calendar, SlidersHorizontal, Smartphone, Package, Users, ChevronRight } from "lucide-react";
import { useComprasDispositivos } from "@/hooks/useComprasDispositivos";
import { useOrigemPessoas } from "@/hooks/useOrigemPessoas";
import { useDispositivos } from "@/hooks/useDispositivos";
import { useConfiguracaoLoja } from "@/hooks/useConfiguracaoLoja";
import { useIsMobile, useIsDesktop } from "@/hooks/use-mobile";
import { DialogCadastroCompra } from "@/components/origem/DialogCadastroCompra";
import { DialogEditarCompra } from "@/components/origem/DialogEditarCompra";
import { TabelaCompras } from "@/components/origem/TabelaCompras";
import { ListaComprasMobile } from "@/components/origem/ListaComprasMobile";
import { TopoComprasDesktop } from "@/components/origem/TopoComprasDesktop";
import { TabelaComprasDesktop } from "@/components/origem/TabelaComprasDesktop";
import { DialogVisualizacaoCompra } from "@/components/origem/DialogVisualizacaoCompra";
import { DialogVendedores } from "@/components/origem/DialogVendedores";
import { DialogCadastroDispositivo } from "@/components/dispositivos/DialogCadastroDispositivo";
import { CompraDispositivo, FormularioCompraDispositivo } from "@/types/origem";
import { gerarReciboLegalPDF, salvarReciboStorage } from "@/lib/gerarReciboLegalPDF";
import { relogioServidor } from "@/lib/horaBrasilia/relogioServidor";
import { datasAssinaturaAposCadastro } from "@/lib/origem/datasReciboLegal";
import { carregarImagensRecibo } from "@/lib/origem/carregarImagensRecibo";
import { atualizarTermo } from "@/lib/origem/dependenciasReciboLegal";
import { buscarAparelhoDaCompra, buscarLojaDaCompra, buscarVendedorDaCompra } from "@/lib/origem/dependenciasTermoCompra";
import {
  gravarTermoDaCompra,
  MENSAGEM_TERMO_NAO_SALVO_NA_COMPRA,
  mensagemTermoNaoGerado,
  reunirDadosTermoCompra,
} from "@/lib/origem/termoCompraCadastro";
import { avisosDasImagens, imagensComProblema, imagensParaGerador, resumoDasImagens } from "@/lib/origem/gerarEBaixarReciboLegal";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { formatDate } from "@/lib/formatters";
import { dataBrasiliaISO } from "@/lib/dataBrasilia";
import { compraNoPeriodo, contarHojeEMes } from "@/lib/origem/comprasDispositivos";
import { buscarNaCompra, type AparelhoEncontrado } from "@/lib/origem/buscaCompras";
import { vendedorAtivo } from "@/lib/origem/vendedores";
import type { ResultadoCompra } from "@/lib/origem/fluxoCompra";
import {
  comprasParaExportar,
  filtrarPorValor,
  lerValorFiltro,
  montarCsvCompras,
  nomeArquivoCsvCompras,
  ordenarCompras,
  proximaOrdenacao,
  resumoCompras,
  type CampoOrdenacao,
  type OrdenacaoCompras,
} from "@/lib/origem/listaComprasDesktop";
import { AppLayout } from "@/components/layout/AppLayout";

// Precisa bater com FormaPagamentoCompra (src/types/origem.ts) — o filtro
// antigo tinha "debito"/"credito"/"credito_parcelado", que não existem no
// banco (lá é "cartao_debito"/"cartao_credito", sem parcelado), então
// selecionar essas opções nunca filtrava nada. Também faltavam
// Transferência e Boleto, que o banco já suporta.
const OPCOES_PAGAMENTO: { value: string; label: string }[] = [
  { value: "todos", label: "Todos os pagamentos" },
  { value: "dinheiro", label: "Dinheiro" },
  { value: "pix", label: "PIX" },
  { value: "cartao_debito", label: "Débito" },
  { value: "cartao_credito", label: "Crédito" },
  { value: "transferencia", label: "Transferência" },
  { value: "boleto", label: "Boleto" },
];

export default function OrigemDispositivos() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  // Layout novo só a partir de 1024px; 768–1023 continua no ramo antigo (não-mobile).
  const isDesktop = useIsDesktop();
  const [busca, setBusca] = useState("");
  const [dialogAberto, setDialogAberto] = useState(false);
  const [dialogEditarAberto, setDialogEditarAberto] = useState(false);
  const [dialogDetalhesAberto, setDialogDetalhesAberto] = useState(false);
  const [compraSelecionada, setCompraSelecionada] = useState<CompraDispositivo | null>(null);
  const [dialogDispositivoAberto, setDialogDispositivoAberto] = useState(false);
  const [dispositivoEditandoId, setDispositivoEditandoId] = useState<string | null>(null);
  const [filtroFormaPagamento, setFiltroFormaPagamento] = useState<string>("todos");
  const [filtroDataInicial, setFiltroDataInicial] = useState("");
  const [filtroDataFinal, setFiltroDataFinal] = useState("");
  const [dispositivoIdParam, setDispositivoIdParam] = useState<string | undefined>(undefined);
  // Filtro de valor: só existe no computador (texto digitado; lerValorFiltro converte).
  const [filtroValorMinimo, setFiltroValorMinimo] = useState("");
  const [filtroValorMaximo, setFiltroValorMaximo] = useState("");
  // Tabela do computador: ordenação, página e seleção (a seleção só serve para exportar).
  const [ordemDesktop, setOrdemDesktop] = useState<OrdenacaoCompras>(null);
  const [paginaDesktop, setPaginaDesktop] = useState(1);
  const [selecionadasDesktop, setSelecionadasDesktop] = useState<Set<string>>(() => new Set());
  const [dialogVendedoresAberto, setDialogVendedoresAberto] = useState(false);

  const { t } = useTranslation("comum");
  const { compras, loading, criarCompra, atualizarCompra, excluirCompra, carregarCompras } = useComprasDispositivos();
  // Vendedores (origem_pessoas) ativos e inativos: a lista de vendedores mostra os dois;
  // o card e o resto da tela contam só os ativos (como antes).
  const {
    pessoas: todasPessoas,
    loading: carregandoPessoas,
    atualizarPessoa,
    definirAtivo,
  } = useOrigemPessoas({ incluirInativos: true });
  const pessoas = useMemo(() => todasPessoas.filter(vendedorAtivo), [todasPessoas]);
  const { dispositivos, excluirDispositivo, atualizarDispositivo } = useDispositivos();
  const { config } = useConfiguracaoLoja();

  useEffect(() => {
    const novaCompra = searchParams.get('novo');
    const dispositivoId = searchParams.get('dispositivo');

    if (novaCompra === 'true' && dispositivoId) {
      setDispositivoIdParam(dispositivoId);
      setDialogAberto(true);
      navigate('/origem-dispositivos', { replace: true });
    }
  }, [searchParams, navigate]);

  // Busca em memória (o hook carrega todas as compras, sem página) nos dados da compra
  // e em todos os aparelhos dela; guarda qual aparelho secundário bateu para mostrar na linha.
  const { comprasFiltradas, aparelhosEncontrados } = useMemo(() => {
    let resultado = compras;
    const encontrados: Record<string, AparelhoEncontrado> = {};

    if (busca.trim()) {
      resultado = resultado.filter(compra => {
        const r = buscarNaCompra(compra, busca, formatDate(compra.data_compra));
        if (r.encontrou && r.aparelhoSecundario) encontrados[compra.id] = r.aparelhoSecundario;
        return r.encontrou;
      });
    }

    if (filtroFormaPagamento !== "todos") {
      resultado = resultado.filter(compra => compra.forma_pagamento === filtroFormaPagamento);
    }

    // Datas de calendário comparadas como texto: new Date("AAAA-MM-DD") é meia-noite UTC
    // e no Brasil cai no dia anterior.
    if (filtroDataInicial || filtroDataFinal) {
      resultado = resultado.filter(compra => compraNoPeriodo(compra.data_compra, filtroDataInicial, filtroDataFinal));
    }

    return { comprasFiltradas: resultado, aparelhosEncontrados: encontrados };
  }, [compras, busca, filtroFormaPagamento, filtroDataInicial, filtroDataFinal]);

  const temFiltrosAtivos = busca.trim() || filtroFormaPagamento !== "todos" || filtroDataInicial || filtroDataFinal;

  const limparFiltros = () => {
    setBusca("");
    setFiltroFormaPagamento("todos");
    setFiltroDataInicial("");
    setFiltroDataFinal("");
    setFiltroValorMinimo("");
    setFiltroValorMaximo("");
  };

  // ---- Só no computador (>= 1024px): filtro de valor por cima dos filtros de sempre,
  // indicadores sobre a lista filtrada e exportação CSV no navegador.
  const valorMinimo = lerValorFiltro(filtroValorMinimo);
  const valorMaximo = lerValorFiltro(filtroValorMaximo);
  const comprasVisiveisDesktop = useMemo(
    () => filtrarPorValor(comprasFiltradas, valorMinimo, valorMaximo),
    [comprasFiltradas, valorMinimo, valorMaximo]
  );
  const resumoDesktop = useMemo(
    () => resumoCompras(comprasVisiveisDesktop, pessoas.length),
    [comprasVisiveisDesktop, pessoas]
  );
  const limitesValorAtivos = (valorMinimo != null ? 1 : 0) + (valorMaximo != null ? 1 : 0);
  const temFiltrosAtivosDesktop = !!temFiltrosAtivos || limitesValorAtivos > 0;
  const comprasOrdenadasDesktop = useMemo(
    () => ordenarCompras(comprasVisiveisDesktop, ordemDesktop),
    [comprasVisiveisDesktop, ordemDesktop]
  );
  // Selecionadas que continuam visíveis no filtro atual (as outras não contam nem exportam).
  const quantidadeSelecionadaDesktop = useMemo(
    () => comprasVisiveisDesktop.reduce((n, c) => n + (selecionadasDesktop.has(c.id) ? 1 : 0), 0),
    [comprasVisiveisDesktop, selecionadasDesktop]
  );

  // Filtro ou ordem novos voltam para a 1ª página (se já está nela, o React não renderiza de novo).
  useEffect(() => {
    setPaginaDesktop(1);
  }, [busca, filtroFormaPagamento, filtroDataInicial, filtroDataFinal, filtroValorMinimo, filtroValorMaximo, ordemDesktop]);

  const selecionarDesktop = (ids: string[], marcar: boolean) => {
    setSelecionadasDesktop((atual) => {
      const nova = new Set(atual);
      for (const id of ids) {
        if (marcar) nova.add(id);
        else nova.delete(id);
      }
      return nova;
    });
  };

  // Gerado e baixado no navegador; nada é enviado. Com linhas marcadas, só elas
  // (na ordem da tela); sem nenhuma, todas as compras visíveis no filtro.
  const exportarCsv = () => {
    const lista = comprasParaExportar(comprasOrdenadasDesktop, selecionadasDesktop);
    if (lista.length === 0) return;
    const blob = new Blob([montarCsvCompras(lista)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = nomeArquivoCsvCompras(dataBrasiliaISO());
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success(`${lista.length} ${lista.length === 1 ? "compra exportada" : "compras exportadas"}`);
  };

  // Só usado no layout mobile (ver render abaixo) — os 3 cards de métrica não
  // existiam antes no desktop, então não afetam o layout desktop de forma
  // nenhuma. "Vendedores cadastrados" = pessoas ativas de Origem (origem_pessoas,
  // quem vendeu aparelho usado; não são fornecedores), não contagem de compras.
  const metricas = useMemo(() => {
    const { hoje, esteMes } = contarHojeEMes(compras.map((c) => c.data_compra), dataBrasiliaISO());
    return { hoje, esteMes, totalVendedores: pessoas.length };
  }, [compras, pessoas]);

  // Só fecha o diálogo quando a compra foi gravada; se falhar, devolve o erro e o
  // diálogo fica aberto com os dados (antes fechava e limpava como num sucesso).
  const handleSubmitCompra = async (dados: FormularioCompraDispositivo, gerarPDF: boolean): Promise<ResultadoCompra<CompraDispositivo>> => {
    const resultado = await criarCompra(dados);
    if (!resultado.ok) return resultado;
    const compra = resultado.compra;

    // Daqui em diante a compra já existe: falha no termo PDF não desfaz nem reabre.
    try {
      if (gerarPDF && dados.pessoa_id) {
        // Vendedor criado no diálogo e aparelho criado no diálogo (ex.: cópia de aparelho
        // já vendido) ainda não estão nas listas desta página, e a configuração da loja
        // pode não ter carregado: o que faltar é lido do banco. Nunca pula em silêncio.
        const reunidos = await reunirDadosTermoCompra(
          { pessoaId: dados.pessoa_id, dispositivoId: dados.dispositivo_id },
          {
            pessoasDaTela: todasPessoas,
            dispositivosDaTela: dispositivos,
            lojaDaTela: config,
            buscarPessoa: buscarVendedorDaCompra,
            buscarDispositivo: buscarAparelhoDaCompra,
            buscarLoja: buscarLojaDaCompra,
          },
        );
        for (const { etapa, erro } of reunidos.erros) console.error(`[compra] etapa=${etapa} (termo PDF)`, { compraId: compra.id, erro });
        if (reunidos.ok === false) {
          console.error("[compra] etapa=reunir dados do termo PDF: termo não gerado", { compraId: compra.id, faltando: reunidos.faltando });
          toast.error(mensagemTermoNaoGerado(reunidos.motivo), { duration: 10000 });
        } else {
          const { pessoa, dispositivo, loja: config } = reunidos;
          toast.loading("Gerando recibo de compra...");

          const dadosRecibo = {
            loja: {
              nome_loja: config.nome_loja,
              ...camposDocumentoLoja(config),
              endereco: config.endereco,
              telefone: config.telefone,
              logradouro: config.logradouro,
              numero: config.numero,
              complemento: config.complemento,
              bairro: config.bairro,
              cidade: config.cidade,
              estado: config.estado,
              cep: config.cep,
            },
            vendedor: pessoa,
            dispositivo: {
              tipo: dispositivo.tipo,
              marca: dispositivo.marca,
              modelo: dispositivo.modelo,
              cor: dispositivo.cor,
              imei: dispositivo.imei,
              imei2: dispositivo.imei2,
              numero_serie: dispositivo.numero_serie,
              capacidade_gb: dispositivo.capacidade_gb,
              condicao: dispositivo.condicao,
            },
            compra: {
              ...compra,
              fotos: dados.fotos,
              documento_vendedor_frente: dados.documento_vendedor_frente,
              documento_vendedor_verso: dados.documento_vendedor_verso,
              assinatura_vendedor: dados.assinatura_vendedor,
              assinatura_vendedor_ip: dados.assinatura_vendedor_ip,
              assinatura_cliente: dados.assinatura_cliente,
              assinatura_cliente_ip: dados.assinatura_cliente_ip,
              // Datas gravadas na compra (as do banco); sem elas, a hora do servidor.
              ...datasAssinaturaAposCadastro(dados, compra, relogioServidor.agoraISO()),
            },
          };

          // Imagens baixadas e reduzidas antes (fetch assíncrono, uma por vez): o PDF não
          // baixa nada por URL e a foto que falhar vira o quadro cinza, sem travar.
          const imagens = await carregarImagensRecibo({
            fotos: dados.fotos ?? [],
            documentoFrente: dados.documento_vendedor_frente ?? null,
            documentoVerso: dados.documento_vendedor_verso ?? null,
          });
          const pdf = await gerarReciboLegalPDF({ ...dadosRecibo, imagens: imagensParaGerador(imagens) });
          const gravado = await gravarTermoDaCompra(pdf, compra.id, {
            salvar: salvarReciboStorage,
            atualizarTermo,
            baixar: (p) => p.save(`recibo-compra-${compra.id}.pdf`),
          });
          if (gravado.situacao === "falha_storage") {
            console.error("[compra] etapa=salvar termo PDF no storage", { compraId: compra.id, erro: gravado.erro });
            throw gravado.erro;
          }

          // Mesma mensagem de sempre; com foto que não carregou (ou mais de 5), vira alerta com o resumo.
          const resumo = resumoDasImagens(imagens);
          const avisos = avisosDasImagens(resumo).map((a) => t(a.chave, a.valores)).join(" · ");
          toast.dismiss();
          if (gravado.situacao === "nao_salvo_na_compra") {
            console.error("[compra] etapa=gravar termo_pdf_url na compra", { compraId: compra.id, erro: gravado.erro });
            toast.warning(MENSAGEM_TERMO_NAO_SALVO_NA_COMPRA, { description: avisos || undefined, duration: 10000 });
          } else if (imagensComProblema(resumo)) {
            toast.warning("Compra registrada e recibo gerado com sucesso!", { description: avisos, duration: 10000 });
          } else {
            toast.success("Compra registrada e recibo gerado com sucesso!");
          }
        }
      }
    } catch (error) {
      console.error("[compra] etapa=gerar termo PDF", { compraId: compra.id, erro: error });
      toast.dismiss();
      toast.error(mensagemTermoNaoGerado("erro ao gerar ou salvar o PDF"), { duration: 10000 });
    }
    await carregarCompras();
    setDialogAberto(false);
    return resultado;
  };

  const handleEditarDispositivo = async (dispositivoId: string) => {
    setDispositivoEditandoId(dispositivoId);
    setDialogDispositivoAberto(true);
  };

  const handleExcluirDispositivo = async (dispositivoId: string) => {
    const compraComDispositivo = compras.find(c => c.dispositivo_id === dispositivoId);

    if (compraComDispositivo) {
      toast.error(
        "Não é possível excluir este dispositivo pois ele está vinculado a uma compra. Exclua a compra primeiro.",
        { duration: 5000 }
      );
      return;
    }

    await excluirDispositivo(dispositivoId);
    await carregarCompras();
  };

  return (
    <AppLayout>
      <main className="flex-1 p-4 sm:p-6 lg:p-8">
        <div className="max-w-7xl lg:max-w-none mx-auto">
          {isMobile ? (
            <div className="space-y-4">
              <div>
                <h1 className="text-2xl font-bold">Origem de Dispositivos</h1>
                <p className="text-muted-foreground mt-1 text-sm">Gerencie compras de dispositivos</p>
              </div>

              <Button onClick={() => setDialogAberto(true)} className="w-full h-12 gap-2">
                <Plus className="w-4 h-4" />
                Nova Compra
              </Button>

              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground w-4 h-4" />
                  <Input
                    placeholder="Buscar por pessoa, CPF/CNPJ, modelo, IMEI..."
                    value={busca}
                    onChange={(e) => setBusca(e.target.value)}
                    className="pl-10 h-11"
                  />
                </div>

                <Sheet>
                  <SheetTrigger asChild>
                    <Button variant="outline" size="icon" className="h-11 w-11 shrink-0 relative">
                      <SlidersHorizontal className="h-4 w-4" />
                      {(filtroFormaPagamento !== "todos" || filtroDataInicial || filtroDataFinal) && (
                        <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-primary" />
                      )}
                    </Button>
                  </SheetTrigger>
                  <SheetContent side="bottom" className="rounded-t-2xl">
                    <SheetHeader>
                      <SheetTitle>Filtros</SheetTitle>
                    </SheetHeader>
                    <div className="space-y-4 mt-4 pb-4">
                      <div>
                        <label className="text-sm font-medium mb-1.5 block">Forma de pagamento</label>
                        <Select value={filtroFormaPagamento} onValueChange={setFiltroFormaPagamento}>
                          <SelectTrigger className="h-11">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {OPCOES_PAGAMENTO.map((opcao) => (
                              <SelectItem key={opcao.value} value={opcao.value}>
                                {opcao.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-sm font-medium mb-1.5 block">De</label>
                          <Input
                            type="date"
                            value={filtroDataInicial}
                            onChange={(e) => setFiltroDataInicial(e.target.value)}
                            className="h-11"
                          />
                        </div>
                        <div>
                          <label className="text-sm font-medium mb-1.5 block">Até</label>
                          <Input
                            type="date"
                            value={filtroDataFinal}
                            onChange={(e) => setFiltroDataFinal(e.target.value)}
                            className="h-11"
                          />
                        </div>
                      </div>

                      {temFiltrosAtivos && (
                        <Button variant="ghost" onClick={limparFiltros} className="w-full gap-2">
                          <X className="h-4 w-4" />
                          Limpar filtros
                        </Button>
                      )}
                    </div>
                  </SheetContent>
                </Sheet>
              </div>

              {temFiltrosAtivos && (
                <div className="flex flex-wrap gap-2">
                  {busca.trim() && (
                    <Badge variant="secondary" className="gap-1">
                      Busca: {busca}
                      <X className="h-3 w-3 cursor-pointer" onClick={() => setBusca("")} />
                    </Badge>
                  )}
                  {filtroFormaPagamento !== "todos" && (
                    <Badge variant="secondary" className="gap-1">
                      Pagamento: {OPCOES_PAGAMENTO.find((o) => o.value === filtroFormaPagamento)?.label}
                      <X className="h-3 w-3 cursor-pointer" onClick={() => setFiltroFormaPagamento("todos")} />
                    </Badge>
                  )}
                  {filtroDataInicial && (
                    <Badge variant="secondary" className="gap-1">
                      De: {formatDate(filtroDataInicial)}
                      <X className="h-3 w-3 cursor-pointer" onClick={() => setFiltroDataInicial("")} />
                    </Badge>
                  )}
                  {filtroDataFinal && (
                    <Badge variant="secondary" className="gap-1">
                      Até: {formatDate(filtroDataFinal)}
                      <X className="h-3 w-3 cursor-pointer" onClick={() => setFiltroDataFinal("")} />
                    </Badge>
                  )}
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                <div className="bg-card border rounded-2xl p-3">
                  <div className="w-8 h-8 rounded-lg bg-primary/10 grid place-items-center mb-2">
                    <Smartphone className="h-4 w-4 text-primary" />
                  </div>
                  <div className="text-xl font-bold leading-none mb-1">{metricas.hoje}</div>
                  <div className="text-[11px] text-muted-foreground leading-tight">Compra hoje</div>
                </div>
                <div className="bg-card border rounded-2xl p-3">
                  <div className="w-8 h-8 rounded-lg bg-primary/10 grid place-items-center mb-2">
                    <Package className="h-4 w-4 text-primary" />
                  </div>
                  <div className="text-xl font-bold leading-none mb-1">{metricas.esteMes}</div>
                  <div className="text-[11px] text-muted-foreground leading-tight">Este mês</div>
                </div>
                <button
                  type="button"
                  onClick={() => setDialogVendedoresAberto(true)}
                  className="bg-card border rounded-2xl p-3 text-left cursor-pointer transition-colors hover:bg-muted/50 active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={`Vendedores cadastrados: ${metricas.totalVendedores}. Ver lista de vendedores`}
                  data-testid="card-vendedores"
                >
                  <div className="flex items-start justify-between mb-2">
                    <div className="w-8 h-8 rounded-lg bg-primary/10 grid place-items-center">
                      <Users className="h-4 w-4 text-primary" />
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  </div>
                  <div className="text-xl font-bold leading-none mb-1">{metricas.totalVendedores}</div>
                  <div className="text-[11px] text-muted-foreground leading-tight">Vendedores cadastrados</div>
                </button>
              </div>

              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">Compras encontradas</h2>
                <span className="text-xs text-muted-foreground">
                  {comprasFiltradas.length} {comprasFiltradas.length === 1 ? "compra" : "compras"}
                  {temFiltrosAtivos && ` de ${compras.length}`}
                </span>
              </div>

              <ListaComprasMobile
                compras={comprasFiltradas}
                aparelhosEncontrados={aparelhosEncontrados}
                loading={loading}
                onVerDetalhes={(c) => { setCompraSelecionada(c); setDialogDetalhesAberto(true); }}
                onEditar={(c) => { setCompraSelecionada(c); setDialogEditarAberto(true); }}
                onExcluir={excluirCompra}
                onEditarDispositivo={handleEditarDispositivo}
                onExcluirDispositivo={handleExcluirDispositivo}
                onReciboGerado={carregarCompras}
              />
            </div>
          ) : isDesktop ? (
            // Computador (>= 1024px): mesmo estado e mesmos handlers, só o visual muda.
            // De 768 a 1023px segue o ramo de baixo, intocado.
            <div className="space-y-5">
              <TopoComprasDesktop
                resumo={resumoDesktop}
                loading={loading}
                onNovaCompra={() => setDialogAberto(true)}
                onAbrirVendedores={() => setDialogVendedoresAberto(true)}
                opcoesPagamento={OPCOES_PAGAMENTO}
                busca={busca}
                onBusca={setBusca}
                formaPagamento={filtroFormaPagamento}
                onFormaPagamento={setFiltroFormaPagamento}
                dataInicial={filtroDataInicial}
                onDataInicial={setFiltroDataInicial}
                dataFinal={filtroDataFinal}
                onDataFinal={setFiltroDataFinal}
                valorMinimo={filtroValorMinimo}
                onValorMinimo={setFiltroValorMinimo}
                valorMaximo={filtroValorMaximo}
                onValorMaximo={setFiltroValorMaximo}
                limitesValorAtivos={limitesValorAtivos}
                temFiltrosAtivos={temFiltrosAtivosDesktop}
                onLimparFiltros={limparFiltros}
                quantidadeEncontrada={comprasVisiveisDesktop.length}
                quantidadeTotal={compras.length}
                onExportar={exportarCsv}
                quantidadeSelecionada={quantidadeSelecionadaDesktop}
                onLimparSelecao={() => setSelecionadasDesktop(new Set())}
              />

              <TabelaComprasDesktop
                compras={comprasOrdenadasDesktop}
                loading={loading}
                filtroAtivo={temFiltrosAtivosDesktop}
                aparelhosEncontrados={aparelhosEncontrados}
                ordem={ordemDesktop}
                onOrdenar={(campo: CampoOrdenacao) => setOrdemDesktop((atual) => proximaOrdenacao(atual, campo))}
                pagina={paginaDesktop}
                onPagina={setPaginaDesktop}
                selecionadas={selecionadasDesktop}
                onSelecionar={selecionarDesktop}
                onVerDetalhes={(c) => { setCompraSelecionada(c); setDialogDetalhesAberto(true); }}
                onEditar={(c) => { setCompraSelecionada(c); setDialogEditarAberto(true); }}
                onExcluir={excluirCompra}
                onEditarDispositivo={handleEditarDispositivo}
                onExcluirDispositivo={handleExcluirDispositivo}
                onReciboGerado={carregarCompras}
              />
            </div>
          ) : (
            <div className="space-y-4 sm:space-y-6">
              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-bold">Origem de Dispositivos</h1>
                  <p className="text-muted-foreground mt-1 text-sm sm:text-base">Gerencie compras de dispositivos</p>
                </div>
                <Button onClick={() => setDialogAberto(true)} className="w-full sm:w-auto">
                  <Plus className="w-4 h-4 mr-2" />Nova Compra
                </Button>
              </div>

              <div className="flex flex-col gap-3 sm:gap-4">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
                  <Input
                    placeholder="Buscar por pessoa, CPF/CNPJ, modelo, IMEI..."
                    value={busca}
                    onChange={(e) => setBusca(e.target.value)}
                    className="pl-10 h-11"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <Select value={filtroFormaPagamento} onValueChange={setFiltroFormaPagamento}>
                    <SelectTrigger className="h-11">
                      <SelectValue placeholder="Forma de pagamento" />
                    </SelectTrigger>
                    <SelectContent>
                      {OPCOES_PAGAMENTO.map((opcao) => (
                        <SelectItem key={opcao.value} value={opcao.value}>
                          {opcao.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <div className="flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-muted-foreground hidden sm:block" />
                    <Input
                      type="date"
                      placeholder="Data inicial"
                      value={filtroDataInicial}
                      onChange={(e) => setFiltroDataInicial(e.target.value)}
                      className="h-11 flex-1 lg:flex-none lg:w-48"
                    />
                  </div>

                  <Input
                    type="date"
                    placeholder="Data final"
                    value={filtroDataFinal}
                    onChange={(e) => setFiltroDataFinal(e.target.value)}
                    className="h-11 lg:w-48"
                  />

                  {temFiltrosAtivos && (
                    <Button variant="ghost" onClick={limparFiltros} className="h-11 gap-2">
                      <X className="h-4 w-4" />
                      Limpar
                    </Button>
                  )}
                </div>

                {temFiltrosAtivos && (
                  <div className="flex flex-wrap gap-2">
                    {busca.trim() && (
                      <Badge variant="secondary" className="gap-1">
                        Busca: {busca}
                        <X className="h-3 w-3 cursor-pointer" onClick={() => setBusca("")} />
                      </Badge>
                    )}
                    {filtroFormaPagamento !== "todos" && (
                      <Badge variant="secondary" className="gap-1">
                        Pagamento: {OPCOES_PAGAMENTO.find((o) => o.value === filtroFormaPagamento)?.label}
                        <X className="h-3 w-3 cursor-pointer" onClick={() => setFiltroFormaPagamento("todos")} />
                      </Badge>
                    )}
                    {filtroDataInicial && (
                      <Badge variant="secondary" className="gap-1">
                        De: {formatDate(filtroDataInicial)}
                        <X className="h-3 w-3 cursor-pointer" onClick={() => setFiltroDataInicial("")} />
                      </Badge>
                    )}
                    {filtroDataFinal && (
                      <Badge variant="secondary" className="gap-1">
                        Até: {formatDate(filtroDataFinal)}
                        <X className="h-3 w-3 cursor-pointer" onClick={() => setFiltroDataFinal("")} />
                      </Badge>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-muted-foreground">
                    {comprasFiltradas.length} {comprasFiltradas.length === 1 ? 'compra encontrada' : 'compras encontradas'}
                    {temFiltrosAtivos && ` (de ${compras.length} total)`}
                  </p>
                  <Button variant="outline" onClick={() => setDialogVendedoresAberto(true)} className="h-11 gap-2">
                    <Users className="h-4 w-4" />
                    Vendedores cadastrados ({pessoas.length})
                  </Button>
                </div>
              </div>

              <TabelaCompras
                compras={comprasFiltradas}
                aparelhosEncontrados={aparelhosEncontrados}
                loading={loading}
                onVerDetalhes={(c) => { setCompraSelecionada(c); setDialogDetalhesAberto(true); }}
                onEditar={(c) => { setCompraSelecionada(c); setDialogEditarAberto(true); }}
                onExcluir={excluirCompra}
                onEditarDispositivo={handleEditarDispositivo}
                onExcluirDispositivo={handleExcluirDispositivo}
                onReciboGerado={carregarCompras}
              />
            </div>
          )}

          <DialogCadastroCompra
            open={dialogAberto}
            onOpenChange={(open) => {
              setDialogAberto(open);
              if (!open) setDispositivoIdParam(undefined);
            }}
            onSubmit={handleSubmitCompra}
            dispositivoId={dispositivoIdParam}
          />
          <DialogEditarCompra
            open={dialogEditarAberto}
            onOpenChange={setDialogEditarAberto}
            compra={compraSelecionada}
            onSubmit={async (id, dados) => {
              await atualizarCompra(id, dados);
              await carregarCompras();
            }}
          />
          <DialogVisualizacaoCompra
            open={dialogDetalhesAberto}
            onOpenChange={(open) => {
              setDialogDetalhesAberto(open);
              if (!open) setCompraSelecionada(null);
            }}
            compra={compraSelecionada}
            onReciboGerado={carregarCompras}
          />

          <DialogVendedores
            open={dialogVendedoresAberto}
            onOpenChange={setDialogVendedoresAberto}
            pessoas={todasPessoas}
            compras={compras}
            loading={carregandoPessoas || loading}
            onAtualizarPessoa={atualizarPessoa}
            onDefinirAtivo={definirAtivo}
          />

          <DialogCadastroDispositivo
            open={dialogDispositivoAberto}
            onOpenChange={(open) => {
              setDialogDispositivoAberto(open);
              if (!open) setDispositivoEditandoId(null);
            }}
            onSubmit={async (dados) => {
              if (dispositivoEditandoId) {
                await atualizarDispositivo(dispositivoEditandoId, dados);
                setDialogDispositivoAberto(false);
                setDispositivoEditandoId(null);
                await carregarCompras();
              }
            }}
            dispositivoParaEditar={dispositivos.find(d => d.id === dispositivoEditandoId) || null}
          />
        </div>
      </main>
    </AppLayout>
  );
}
