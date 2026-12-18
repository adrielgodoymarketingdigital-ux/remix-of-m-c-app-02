import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useForm, type FieldErrors } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { FormularioCompraDispositivo, FormularioOrigemPessoa, OrigemPessoa } from "@/types/origem";
import type { FormularioFornecedor } from "@/types/fornecedor";
import type { Dispositivo } from "@/types/dispositivo";
import { ComboboxBusca, type ItemComboboxBusca } from "@/components/busca/ComboboxBusca";
import {
  dispositivosDisponiveisParaCompra,
  filtrarDispositivos,
  filtrarPessoas,
  garantirNaLista,
  jaTemCompra,
} from "@/lib/busca/normalizarBusca";
import { parseValorMonetarioBR, formatarNumeroParaInputBR, formatCurrency } from "@/lib/formatters";
import { dataBrasiliaISO } from "@/lib/dataBrasilia";
import { supabase } from "@/integrations/supabase/client";
import { useOrigemPessoas } from "@/hooks/useOrigemPessoas";
import { useFornecedores } from "@/hooks/useFornecedores";
import { useDispositivos } from "@/hooks/useDispositivos";
import { useAparelhosVendidosCompra, type AparelhoVendidoCompra } from "@/hooks/useAparelhosVendidosCompra";
import {
  avisoAparelhoVendido,
  confirmacaoAntesDeGravar,
  custoDaCopia,
  ehAparelhoVendido,
  etiquetaVendido,
  montarCopiaAparelhoVendido,
  opcoesComVendidos,
  trocarVendidosPorCopias,
} from "@/lib/origem/aparelhoVendido";
import { DialogCadastroPessoa } from "./DialogCadastroPessoa";
import { DialogCadastroDispositivo } from "@/components/dispositivos/DialogCadastroDispositivo";
import { DialogCadastroFornecedor } from "@/components/fornecedores/DialogCadastroFornecedor";
import { UploadFotosCompra } from "./UploadFotosCompra";
import { UploadDocumentosVendedor } from "./UploadDocumentosVendedor";
import { AssinaturaCompra } from "./AssinaturaCompra";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Plus, Save, Loader2, AlertCircle, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  CriadosNaSessao,
  ResultadoCompra,
  TravaEnvio,
  compraFalhou,
  criadosSemCompra,
  deveFecharDialogo,
  finalizarEnvio,
  idsParaTentativa,
  iniciarEnvio,
  montarMensagemErroCompra,
} from "@/lib/origem/fluxoCompra";
import {
  copiarParaNovaUnidade,
  duplicadoNaCompra,
  primeiroDuplicadoNaLista,
  totalDaCompra,
  type UnidadeCopiada,
  type UnidadeIdentificada,
} from "@/lib/origem/itensCompra";
import type { FormularioDispositivo } from "@/types/dispositivo";
import {
  CAMPOS_OBRIGATORIOS_COMPRA,
  PERGUNTA_SAIR_SEM_COMPRA,
  abasComPendencia,
  camposFaltando,
  deveConfirmarSaida,
  listarRotulos,
  type AbaCompra,
} from "@/lib/origem/formularioCompra";

const pessoaParaItem = (p: OrigemPessoa): ItemComboboxBusca => ({
  id: p.id,
  rotulo: p.nome,
  sublinha: [p.cpf_cnpj, p.telefone].filter(Boolean).join(" · ") || null,
});

/** Aparelho da lista: os vendidos (opção "Incluir aparelhos já vendidos") trazem a última venda. */
type OpcaoDispositivo = Dispositivo & Partial<Pick<AparelhoVendidoCompra, "ultima_venda_data" | "ultima_venda_imei">>;

const dispositivoParaItem = (d: OpcaoDispositivo): ItemComboboxBusca => ({
  id: d.id,
  rotulo: `${d.marca ?? ""} ${d.modelo ?? ""}`.trim() || "Dispositivo",
  sublinha: [d.imei && `IMEI ${d.imei}`, d.numero_serie && `Série ${d.numero_serie}`].filter(Boolean).join(" · ") || null,
  etiqueta: ehAparelhoVendido(d) ? etiquetaVendido(d.ultima_venda_data) : jaTemCompra(d) ? "já tem compra" : null,
});

/** "+" (mais uma unidade igual) e remover, ao lado de cada dispositivo da compra. */
function BotoesUnidade({ onAdicionar, onRemover }: { onAdicionar?: () => void; onRemover?: () => void }) {
  return (
    <div className="flex gap-1 shrink-0">
      <Button
        type="button"
        variant="outline"
        size="icon"
        onClick={onAdicionar}
        disabled={!onAdicionar}
        title="Adicionar mais uma unidade igual a esta"
        aria-label="Adicionar mais uma unidade igual a esta"
      >
        <Plus className="h-4 w-4" />
      </Button>
      {onRemover && (
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={onRemover}
          title="Remover da compra"
          aria-label="Remover da compra"
        >
          <X className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}

// Abas do formulário (o rótulo curto cabe em 5 colunas no celular).
const ABAS_COMPRA: { valor: AbaCompra; rotulo: string }[] = [
  { valor: "compra", rotulo: "Dados" },
  { valor: "documentos", rotulo: "Doc." },
  { valor: "fotos", rotulo: "Fotos" },
  { valor: "assinaturas", rotulo: "Assin." },
  { valor: "observacoes", rotulo: "Obs." },
];

const createFormSchema = (modoInline: boolean) => z.object({
  tipo_origem: z.enum(['terceiro', 'fornecedor']),
  pessoa_id: z.string().optional(),
  fornecedor_id: z.string().optional(),
  dispositivo_id: modoInline ? z.string().optional() : z.string().min(1, "Selecione um dispositivo"),
  data_compra: z.string().min(1, "Data é obrigatória"),
  // Texto livre (permite colar valores formatados como "1.500,00" ou "R$ 1.500,00"
  // sem que o navegador zere o campo, como acontecia com type="number" — ver
  // parseValorMonetarioBR). O parse para number acontece em handleSubmit.
  // Obrigatório (o rótulo sempre teve *): vazio gravava a compra com R$ 0,00 sem
  // avisar; "0" digitado continua aceito.
  valor_pago: z.string().trim().min(1, "Informe o valor pago"),
  forma_pagamento: z.enum(['pix', 'dinheiro', 'cartao_debito', 'cartao_credito', 'transferencia', 'boleto']),
  funcionario_responsavel: z.string().optional(),
  unidade: z.string().optional(),
  condicao_aparelho: z.string().min(1, "Condição é obrigatória"),
  situacao_conta: z.string().optional(),
  observacoes: z.string().optional(),
}).refine(data => {
  if (data.tipo_origem === 'terceiro') {
    return !!data.pessoa_id;
  }
  if (data.tipo_origem === 'fornecedor') {
    return !!data.fornecedor_id;
  }
  return true;
}, {
  message: "Selecione uma pessoa ou fornecedor",
  path: ["pessoa_id"]
});

interface DialogCadastroCompraProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Só fecha o diálogo quando devolve { ok: true }; se falhar, os dados ficam no formulário. */
  onSubmit: (dados: FormularioCompraDispositivo, gerarPDF: boolean) => Promise<ResultadoCompra<unknown>>;
  dispositivoId?: string;
  modoInline?: boolean;
}

export function DialogCadastroCompra({
  open,
  onOpenChange,
  onSubmit,
  dispositivoId,
  modoInline = false,
}: DialogCadastroCompraProps) {
  const [dialogPessoaAberto, setDialogPessoaAberto] = useState(false);
  const [dialogDispositivoAberto, setDialogDispositivoAberto] = useState(false);
  const [dialogFornecedorAberto, setDialogFornecedorAberto] = useState(false);
  const [gerarPDF, setGerarPDF] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [erroEnvio, setErroEnvio] = useState<{ mensagem: string; detalhe: string | null } | null>(null);
  // Aparelhos escolhidos que já têm compra ou já foram vendidos: o envio espera a confirmação.
  const [confirmarComCompra, setConfirmarComCompra] = useState<{ comCompra: string[]; vendidos: string[] } | null>(null);
  // "Incluir aparelhos já vendidos" no campo Dispositivo (desligado = lista de sempre).
  const [incluirVendidos, setIncluirVendidos] = useState(false);
  // Aparelho vendido escolhido → cópia criada nesta sessão (id original → id da cópia), reaproveitada na nova tentativa.
  const copiasNaSessao = useRef<Record<string, string>>({});
  const confirmouComCompra = useRef(false);
  const [abaAtiva, setAbaAtiva] = useState<string>("compra");
  // Depois da 1ª tentativa com campo vazio: aviso perto do botão, aba e campos marcados.
  const [mostrarPendencias, setMostrarPendencias] = useState(false);
  // "Sair mesmo assim?" quando há vendedor/aparelho criado e a compra não foi gravada.
  const [confirmarSaida, setConfirmarSaida] = useState(false);
  // Cada clique em "Cancelar envio" no rodapé incrementa: o envio de foto/documento é descartado.
  const [sinalCancelarEnvio, setSinalCancelarEnvio] = useState(0);
  const [enviandoFotos, setEnviandoFotos] = useState(false);
  const [enviandoDocumentos, setEnviandoDocumentos] = useState(false);
  const [processandoAssinaturaVendedor, setProcessandoAssinaturaVendedor] = useState(false);
  const [processandoAssinaturaCliente, setProcessandoAssinaturaCliente] = useState(false);
  const enviandoArquivos = enviandoFotos || enviandoDocumentos || processandoAssinaturaVendedor || processandoAssinaturaCliente;
  // Ignora cliques repetidos enquanto uma tentativa roda (o estado do React só atualiza no próximo render).
  const travaEnvio = useRef<TravaEnvio>({ emAndamento: false });
  // Pessoa/dispositivo criados pelos "+ Novo" nesta sessão do diálogo: reaproveitados na nova tentativa.
  const criadosNaSessao = useRef<CriadosNaSessao>({});
  // Recém-criados pelos "+ Novo": entram na lista do seletor na hora (antes do refetch).
  const [pessoaRecemCriada, setPessoaRecemCriada] = useState<OrigemPessoa | null>(null);
  const [dispositivoRecemCriado, setDispositivoRecemCriado] = useState<Dispositivo | null>(null);
  // Demais aparelhos da mesma compra (o 1º é o campo dispositivo_id). O ref acompanha o
  // estado para as unidades criadas em sequência (quantidade > 1) se enxergarem.
  const [adicionais, setAdicionais] = useState<string[]>([]);
  const adicionaisRef = useRef<string[]>([]);
  // Aparelhos criados nesta sessão (pelo "+ Novo" ou pelo "+"), antes de a lista recarregar.
  const [criadosPorId, setCriadosPorId] = useState<Record<string, Dispositivo>>({});
  const criadosPorIdRef = useRef<Record<string, Dispositivo>>({});
  // "+" abre o cadastro com a unidade do lado copiada; "Novo Dispositivo" abre em branco.
  const [unidadeCopiada, setUnidadeCopiada] = useState<UnidadeCopiada | null>(null);
  // "Novo Dispositivo" troca o 1º aparelho (como sempre foi); o "+" acrescenta. Depois da
  // 1ª unidade gravada, as seguintes do mesmo envio (quantidade > 1) sempre acrescentam.
  const modoNovoDispositivo = useRef<"substituir" | "adicionar">("substituir");
  
  // Estados para fotos, documentos e assinaturas
  const [fotos, setFotos] = useState<string[]>([]);
  const [documentoFrente, setDocumentoFrente] = useState<string | null>(null);
  const [documentoVerso, setDocumentoVerso] = useState<string | null>(null);
  const [assinaturaVendedor, setAssinaturaVendedor] = useState<string>('');
  const [assinaturaVendedorIP, setAssinaturaVendedorIP] = useState<string>('');
  const [assinaturaCliente, setAssinaturaCliente] = useState<string>('');
  const [assinaturaClienteIP, setAssinaturaClienteIP] = useState<string>('');
  
  const { pessoas, carregarPessoas, criarPessoa } = useOrigemPessoas();
  const { fornecedores, criarFornecedor } = useFornecedores();
  const { dispositivos, criarDispositivo, carregarDispositivos } = useDispositivos();
  const consultaVendidos = useAparelhosVendidosCompra(open && incluirVendidos && !modoInline && !dispositivoId);
  const vendidos = useMemo<AparelhoVendidoCompra[]>(
    () => (incluirVendidos ? consultaVendidos.data ?? [] : []),
    [incluirVendidos, consultaVendidos.data],
  );
  // Vendidos já carregados nesta sessão do diálogo: o escolhido continua conhecido
  // (aviso, confirmação, cópia) mesmo se a opção for desligada depois.
  const [vendidosConhecidos, setVendidosConhecidos] = useState<Record<string, AparelhoVendidoCompra>>({});
  useEffect(() => {
    if (!consultaVendidos.data?.length) return;
    setVendidosConhecidos((atual) => {
      const novo = { ...atual };
      for (const d of consultaVendidos.data ?? []) novo[d.id] = d;
      return novo;
    });
  }, [consultaVendidos.data]);

  const formSchema = createFormSchema(modoInline);
  type FormValues = z.infer<typeof formSchema>;

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      tipo_origem: 'terceiro',
      pessoa_id: "",
      fornecedor_id: "",
      dispositivo_id: dispositivoId || "",
      data_compra: dataBrasiliaISO(),
      valor_pago: "",
      forma_pagamento: 'pix',
      funcionario_responsavel: "",
      unidade: "",
      condicao_aparelho: "usado",
      situacao_conta: "",
      observacoes: "",
    },
  });

  const tipoOrigemWatch = form.watch("tipo_origem");
  const dispositivoSelecionado = form.watch("dispositivo_id");
  // Campos obrigatórios vazios agora (a lista diminui conforme o usuário preenche).
  const valoresObrigatorios = form.watch(["tipo_origem", "pessoa_id", "fornecedor_id", "dispositivo_id", "data_compra", "valor_pago", "forma_pagamento", "condicao_aparelho"]);
  const [tipo_origem, pessoa_id, fornecedor_id, dispositivo_id, data_compra, valor_pago, forma_pagamento, condicao_aparelho] = valoresObrigatorios;
  const faltando = camposFaltando(
    { tipo_origem, pessoa_id, fornecedor_id, dispositivo_id, data_compra, valor_pago, forma_pagamento, condicao_aparelho },
    { modoInline },
  );
  const pendenciasVisiveis = mostrarPendencias ? faltando : [];
  const abasPendentes = abasComPendencia(pendenciasVisiveis);
  const campoPendente = (campo: string) => pendenciasVisiveis.some((c) => c.campo === campo);
  // Destaque do campo vazio (Select e busca não pintam a borda sozinhos).
  const destaque = (campo: string) =>
    campoPendente(campo) ? "rounded-md ring-2 ring-destructive/70 ring-offset-2 ring-offset-background" : undefined;

  const opcoesPessoas = useMemo(() => garantirNaLista(pessoas, pessoaRecemCriada), [pessoas, pessoaRecemCriada]);
  // Só aparelhos sem compra, não vendidos e não excluídos; o pré-selecionado
  // (?dispositivo=, recém-criado ou já escolhido) entra sempre.
  // Os que já estão na lista como adicionais não aparecem para o 1º.
  const padraoDispositivos = useMemo(
    () => dispositivosDisponiveisParaCompra(
      garantirNaLista(dispositivos, dispositivoRecemCriado),
      dispositivoId || dispositivoSelecionado || dispositivoRecemCriado?.id,
    ).filter((d) => !adicionais.includes(d.id)),
    [dispositivos, dispositivoRecemCriado, dispositivoId, dispositivoSelecionado, adicionais],
  );
  // Aparelho vendido escolhido continua na lista mesmo se a opção for desligada depois.
  const vendidoEscolhido = useMemo(
    () => (dispositivoSelecionado ? vendidosConhecidos[dispositivoSelecionado] ?? null : null),
    [vendidosConhecidos, dispositivoSelecionado],
  );
  // Opção desligada (e nenhum vendido escolhido) = exatamente a lista de sempre.
  const opcoesDispositivos = useMemo<OpcaoDispositivo[]>(
    () => garantirNaLista<OpcaoDispositivo>(opcoesComVendidos<OpcaoDispositivo>(padraoDispositivos, vendidos, incluirVendidos, adicionais), vendidoEscolhido),
    [padraoDispositivos, vendidos, incluirVendidos, adicionais, vendidoEscolhido],
  );

  const buscarDispositivo = useCallback(
    (id: string | null | undefined): OpcaoDispositivo | undefined =>
      id
        ? (criadosPorIdRef.current[id] ?? criadosPorId[id] ?? dispositivos.find((d) => d.id === id) ?? vendidosConhecidos[id])
        : undefined,
    [criadosPorId, dispositivos, vendidosConhecidos],
  );

  const paraIdentificada = useCallback((id: string): UnidadeIdentificada => {
    const d = buscarDispositivo(id);
    return { id, rotulo: d ? dispositivoParaItem(d).rotulo : null, imei: d?.imei, imei2: d?.imei2, numero_serie: d?.numero_serie };
  }, [buscarDispositivo]);

  // Aparelhos da compra na ordem da tela (o 1º só se escolhido).
  const idsDaCompra = useMemo(
    () => [dispositivoSelecionado, ...adicionais].filter((id): id is string => !!id),
    [dispositivoSelecionado, adicionais],
  );
  const resumoCompra = useMemo(
    () => totalDaCompra(idsDaCompra.map((id) => ({ custo: buscarDispositivo(id)?.custo }))),
    [idsDaCompra, buscarDispositivo],
  );

  const definirAdicionais = (lista: string[]) => {
    adicionaisRef.current = lista;
    setAdicionais(lista);
  };

  /** Valor pago = soma dos custos sempre que o "+" ou o remover mudam a lista (o usuário ainda pode editar). */
  const recalcularValorPago = (ids: string[]) => {
    const { somaCustos } = totalDaCompra(ids.map((id) => ({ custo: buscarDispositivo(id)?.custo })));
    if (somaCustos > 0) form.setValue("valor_pago", formatarNumeroParaInputBR(somaCustos), { shouldValidate: true });
  };

  const abrirNovaUnidade = (idOrigem: string) => {
    const origem = buscarDispositivo(idOrigem);
    if (!origem) return;
    modoNovoDispositivo.current = "adicionar";
    setUnidadeCopiada(copiarParaNovaUnidade(origem));
    setDialogDispositivoAberto(true);
  };

  const abrirNovoDispositivo = () => {
    modoNovoDispositivo.current = "substituir";
    setUnidadeCopiada(null);
    setDialogDispositivoAberto(true);
  };

  const removerDaCompra = (id: string) => {
    const primeiro = form.getValues("dispositivo_id");
    let restantes: string[];
    if (id === primeiro) {
      // Sai o 1º: o próximo da lista assume o lugar dele.
      const [proximo, ...resto] = adicionaisRef.current;
      form.setValue("dispositivo_id", proximo ?? "", { shouldValidate: true });
      definirAdicionais(resto);
      restantes = proximo ? [proximo, ...resto] : [];
    } else {
      definirAdicionais(adicionaisRef.current.filter((a) => a !== id));
      restantes = [primeiro, ...adicionaisRef.current].filter(Boolean);
    }
    recalcularValorPago(restantes);
  };

  /** Bloqueia IMEI/série repetido dentro da compra antes de gravar qualquer unidade nova. */
  const validarNovasUnidades = (unidades: FormularioDispositivo[]): string | null => {
    const primeiro = form.getValues("dispositivo_id");
    const atuais = [
      ...(modoNovoDispositivo.current === "substituir" || !primeiro ? [] : [primeiro]),
      ...adicionaisRef.current,
    ].map(paraIdentificada);
    const novas: UnidadeIdentificada[] = unidades.map((u, i) => ({
      rotulo: unidades.length > 1 ? `unidade ${i + 1} deste cadastro` : null,
      imei: u.imei,
      imei2: u.imei2,
      numero_serie: u.numero_serie,
    }));
    for (let i = 0; i < novas.length; i++) {
      const erro = duplicadoNaCompra(novas[i], [...atuais, ...novas.slice(0, i)]);
      if (erro) return erro;
    }
    return null;
  };

  useEffect(() => {
    if (dispositivoId) {
      form.setValue("dispositivo_id", dispositivoId);
    }
  }, [dispositivoId, form]);

  // Vendedor editado, inativado ou reativado na lista de vendedores aparece certo no
  // campo "Pessoa" (este hook só carregava ao montar a página).
  useEffect(() => {
    if (open) void carregarPessoas();
  }, [open, carregarPessoas]);

  // Reset quando dialog fecha
  useEffect(() => {
    if (!open) {
      setFotos([]);
      setDocumentoFrente(null);
      setDocumentoVerso(null);
      setAssinaturaVendedor('');
      setAssinaturaVendedorIP('');
      setAssinaturaCliente('');
      setAssinaturaClienteIP('');
      setErroEnvio(null);
      setConfirmarComCompra(null);
      confirmouComCompra.current = false;
      setIncluirVendidos(false);
      setVendidosConhecidos({});
      copiasNaSessao.current = {};
      setAbaAtiva("compra");
      setMostrarPendencias(false);
      setConfirmarSaida(false);
      // Envio que ficou para trás ao fechar não pode travar o Registrar na próxima abertura.
      setEnviandoFotos(false);
      setEnviandoDocumentos(false);
      setProcessandoAssinaturaVendedor(false);
      setProcessandoAssinaturaCliente(false);
      criadosNaSessao.current = {};
      setPessoaRecemCriada(null);
      setDispositivoRecemCriado(null);
      adicionaisRef.current = [];
      setAdicionais([]);
      criadosPorIdRef.current = {};
      setCriadosPorId({});
      setUnidadeCopiada(null);
      // Toda compra nova abre com o termo marcado (desmarcar valia para as próximas, em silêncio).
      setGerarPDF(true);
    }
  }, [open]);

  const handleSubmit = async (dados: FormValues) => {
    // Validação de origem
    const tipoOrigem = dados.tipo_origem;
    
    if (tipoOrigem === 'terceiro' && !dados.pessoa_id) {
      toast.error('Selecione uma pessoa ou cadastre uma nova');
      return;
    }
    
    if (tipoOrigem === 'fornecedor' && !dados.fornecedor_id) {
      toast.error('Selecione um fornecedor');
      return;
    }

    if (enviandoArquivos) {
      toast.info('Aguarde terminar o envio das fotos, documentos ou assinaturas.');
      return;
    }

    const idsEscolhidos = [dados.dispositivo_id, ...adicionaisRef.current].filter((id): id is string => !!id);
    const duplicado = primeiroDuplicadoNaLista(idsEscolhidos.map(paraIdentificada));
    if (duplicado) {
      toast.error(duplicado);
      setErroEnvio({ mensagem: "Há dispositivos repetidos nesta compra.", detalhe: duplicado });
      return;
    }

    // Aparelho já vendido (volta ao estoque como cadastro novo) ou que já tem compra
    // (troca no PDV ou compra anterior): uma só confirmação antes de gravar.
    const pendente = confirmacaoAntesDeGravar(idsEscolhidos, buscarDispositivo, (id) => paraIdentificada(id).rotulo ?? "Dispositivo");
    if (pendente && !confirmouComCompra.current) {
      setConfirmarComCompra(pendente);
      return;
    }
    confirmouComCompra.current = false;

    if (!iniciarEnvio(travaEnvio.current)) return;
    setErroEnvio(null);
    setIsSubmitting(true);

    try {
      const { pessoaId, dispositivoId } = idsParaTentativa(dados, criadosNaSessao.current);
      const valorPago = parseValorMonetarioBR(dados.valor_pago);
      // Aparelho vendido: a compra vai para um cadastro NOVO (cópia), criado fora do
      // estoque; o registro vendido e a venda antiga não mudam. Ver aparelhoVendido.ts.
      const idsTentativa = [dispositivoId, ...adicionaisRef.current].filter((id): id is string => !!id);
      const unicoNaCompra = idsTentativa.length === 1;
      const trocados = await trocarVendidosPorCopias(idsTentativa, {
        ehVendido: (id) => ehAparelhoVendido(buscarDispositivo(id)),
        copias: copiasNaSessao.current,
        criarCopia: async (idOriginal) => {
          const original = buscarDispositivo(idOriginal);
          if (!original) return null;
          const copia = montarCopiaAparelhoVendido(original, { valorPago, unicoNaCompra, imeiDaVenda: original.ultima_venda_imei, agoraISO: new Date().toISOString() });
          const criado = await criarDispositivo(copia, { redirecionarOnboarding: false, silencioso: true });
          if (!criado) console.error("[compra] etapa=copiar aparelho vendido: não criado (ver erro acima)");
          return criado?.id ?? null;
        },
        // Nova tentativa: a cópia (ainda fora do estoque) acompanha o valor pago corrigido.
        // Se ela sumiu (apagada da lixeira no meio), cria outra.
        aoReaproveitar: async (idOriginal, idCopia) => {
          const custo = custoDaCopia(buscarDispositivo(idOriginal)?.custo, { valorPago, unicoNaCompra });
          const { data, error } = await supabase
            .from("dispositivos")
            .update({ custo })
            .eq("id", idCopia)
            .eq("vendido", true)
            .is("compra_id", null)
            .select("id");
          if (error) throw error;
          return (data ?? []).length > 0;
        },
      });
      const [principal, ...demais] = trocados.ids;
      const dadosCompra: FormularioCompraDispositivo = {
        pessoa_id: pessoaId ?? undefined,
        fornecedor_id: dados.tipo_origem === 'fornecedor' ? dados.fornecedor_id : undefined,
        dispositivo_id: principal ?? '',
        dispositivos_adicionais: demais.length > 0 ? demais : undefined,
        copias_de_vendidos: trocados.copias.length > 0 ? trocados.copias : undefined,
        data_compra: dados.data_compra,
        valor_pago: valorPago,
        forma_pagamento: dados.forma_pagamento,
        funcionario_responsavel: dados.funcionario_responsavel,
        unidade: dados.unidade,
        condicao_aparelho: dados.condicao_aparelho,
        situacao_conta: dados.situacao_conta,
        observacoes: dados.observacoes,
        fotos: fotos.length > 0 ? fotos : undefined,
        documento_vendedor_frente: documentoFrente || undefined,
        documento_vendedor_verso: documentoVerso || undefined,
        assinatura_vendedor: assinaturaVendedor || undefined,
        assinatura_vendedor_ip: assinaturaVendedorIP || undefined,
        assinatura_cliente: assinaturaCliente || undefined,
        assinatura_cliente_ip: assinaturaClienteIP || undefined,
      };

      const resultado = await onSubmit(dadosCompra, gerarPDF);
      if (!deveFecharDialogo(resultado)) {
        // Falhou: nada é limpo; o alerta fica perto do botão e a próxima tentativa
        // reaproveita a pessoa/dispositivo já criados.
        if (compraFalhou(resultado)) setErroEnvio({ mensagem: resultado.mensagem, detalhe: resultado.detalhe });
        const pendentes = criadosSemCompra(criadosNaSessao.current, false);
        if (pendentes.length) console.error("[compra] criados nesta sessão aguardando a compra (serão reaproveitados)", pendentes);
        return;
      }
      form.reset();
      setFotos([]);
      setDocumentoFrente(null);
      setDocumentoVerso(null);
      setAssinaturaVendedor('');
      setAssinaturaVendedorIP('');
      setAssinaturaCliente('');
      setAssinaturaClienteIP('');
      criadosNaSessao.current = {};
      copiasNaSessao.current = {};
      definirAdicionais([]);
      onOpenChange(false);
    } catch (error) {
      console.error('[compra] etapa=enviar formulário', error);
      setErroEnvio(montarMensagemErroCompra(error));
    } finally {
      setIsSubmitting(false);
      finalizarEnvio(travaEnvio.current);
    }
  };

  // Validação barrou o envio: avisa quais campos faltam e rola até o primeiro (o
  // ref do Select do Radix não está ligado ao campo, então o foco automático não rola).
  const handleInvalido = useCallback((erros: FieldErrors<FormValues>) => {
    const tipo = form.getValues("tipo_origem");
    const comErro = new Set(Object.keys(erros));
    // O refine de origem marca pessoa_id mesmo quando a origem é fornecedor.
    if (tipo === "fornecedor" && comErro.delete("pessoa_id")) comErro.add("fornecedor_id");
    const comErroNaOrdem = CAMPOS_OBRIGATORIOS_COMPRA.filter((c) => comErro.has(c.campo));
    if (comErroNaOrdem.length === 0) return;
    setMostrarPendencias(true);
    toast.error(`Preencha os campos obrigatórios: ${comErroNaOrdem.map((c) => c.rotulo).join(", ")}`, { id: "compra-campos-obrigatorios" });
    const primeiro = comErroNaOrdem[0];
    if (primeiro.aba) setAbaAtiva(primeiro.aba);
    requestAnimationFrame(() => {
      document.querySelector(`[data-campo-compra="${primeiro.campo}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }, [form]);

  /**
   * Fechar pelo X, Esc, Cancelar ou toque fora: se nesta sessão foi criado vendedor
   * ou aparelho e a compra ainda não foi gravada, pergunta antes. Durante o envio
   * fecha como antes (a compra pode já estar gravada e o termo sendo gerado).
   */
  const pedirFechar = () => {
    const precisaConfirmar = !isSubmitting && deveConfirmarSaida({
      pessoaCriadaId: criadosNaSessao.current.pessoaId,
      dispositivosCriados: Object.keys(criadosPorIdRef.current).length,
      compraGravada: false,
    });
    if (precisaConfirmar) setConfirmarSaida(true);
    else onOpenChange(false);
  };

  const handleNovaPessoa = async (dadosPessoa: FormularioOrigemPessoa) => {
    const pessoa = await criarPessoa(dadosPessoa);
    if (!pessoa) console.error("[compra] etapa=criar pessoa: não criada (ver erro acima)");
    if (pessoa) {
      criadosNaSessao.current.pessoaId = pessoa.id;
      setPessoaRecemCriada(pessoa);
      form.setValue("pessoa_id", pessoa.id, { shouldValidate: true });
      await carregarPessoas();
      setDialogPessoaAberto(false);
    }
  };

  const handleNovoFornecedor = async (dadosFornecedor: FormularioFornecedor): Promise<boolean> => {
    const ok = await criarFornecedor(dadosFornecedor);
    if (ok) {
      // Buscar o id do fornecedor recém-criado diretamente do DB
      const { data: { session } } = await supabase.auth.getSession();
      if (session) {
        const { data } = await supabase
          .from("fornecedores")
          .select("id")
          .eq("user_id", session.user.id)
          .eq("nome", dadosFornecedor.nome)
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (data?.id) form.setValue("fornecedor_id", data.id);
      }
      setDialogFornecedorAberto(false);
      return true;
    }
    return false;
  };

  const handleNovoDispositivo = async (dadosDispositivo: FormularioDispositivo) => {
    // Sem o redirecionamento do onboarding para /os: desmontaria este formulário.
    const dispositivo = await criarDispositivo(dadosDispositivo, { redirecionarOnboarding: false });
    if (!dispositivo) console.error("[compra] etapa=criar dispositivo: não criado (ver erro acima)");
    if (dispositivo) {
      criadosPorIdRef.current = { ...criadosPorIdRef.current, [dispositivo.id]: dispositivo };
      setCriadosPorId(criadosPorIdRef.current);
      const primeiro = form.getValues("dispositivo_id");
      if (modoNovoDispositivo.current === "substituir" || !primeiro) {
        // Comportamento de sempre: o novo aparelho vira o 1º da compra.
        criadosNaSessao.current.dispositivoId = dispositivo.id;
        setDispositivoRecemCriado(dispositivo);
        form.setValue("dispositivo_id", dispositivo.id, { shouldValidate: true });
        if (adicionaisRef.current.length > 0) recalcularValorPago([dispositivo.id, ...adicionaisRef.current]);
      } else {
        definirAdicionais([...adicionaisRef.current, dispositivo.id]);
        recalcularValorPago([primeiro, ...adicionaisRef.current]);
      }
      // Demais unidades do mesmo envio (quantidade > 1) entram na lista.
      modoNovoDispositivo.current = "adicionar";
      await carregarDispositivos();
      setDialogDispositivoAberto(false);
    }
  };

  const handleSalvarAssinaturaVendedor = (assinatura: string, ip: string) => {
    setAssinaturaVendedor(assinatura);
    setAssinaturaVendedorIP(ip);
  };

  const handleSalvarAssinaturaCliente = (assinatura: string, ip: string) => {
    setAssinaturaCliente(assinatura);
    setAssinaturaClienteIP(ip);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(aberto) => (aberto ? onOpenChange(true) : pedirFechar())}>
        {/* Cabeçalho fixo, corpo rolável e rodapé fixo com o Registrar (no celular ocupa a tela toda). */}
        <DialogContent className="p-0 sm:p-0 gap-0 flex flex-col overflow-hidden sm:max-w-4xl sm:max-h-[90vh]">
          <DialogHeader className="shrink-0 border-b py-4 pl-4 pr-12 text-left sm:pl-6 sm:pr-14">
            <DialogTitle>Registrar Nova Compra</DialogTitle>
          </DialogHeader>

          <Form {...form}>
            <form onSubmit={form.handleSubmit(handleSubmit, handleInvalido)} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain p-4 sm:p-6" data-testid="corpo-compra">
              {/* Tipo de Origem */}
              <FormField
                control={form.control}
                name="tipo_origem"
                render={({ field }) => (
                  <FormItem className="space-y-3" data-campo-compra="tipo_origem">
                    <FormLabel>Origem do Dispositivo *</FormLabel>
                    <FormControl>
                      <RadioGroup
                        onValueChange={field.onChange}
                        defaultValue={field.value}
                        className="flex gap-4"
                      >
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value="terceiro" id="terceiro" />
                          <Label htmlFor="terceiro" className="font-normal cursor-pointer">
                            Terceiro (Pessoa Física/Jurídica)
                          </Label>
                        </div>
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value="fornecedor" id="fornecedor" />
                          <Label htmlFor="fornecedor" className="font-normal cursor-pointer">
                            Fornecedor Cadastrado
                          </Label>
                        </div>
                      </RadioGroup>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Selecionador de Pessoa/Fornecedor */}
              {tipoOrigemWatch === 'terceiro' ? (
                <div className="space-y-2">
                  <div className="flex justify-between items-center">
                    <Label>Pessoa *</Label>
                    <Button 
                      type="button" 
                      variant="outline" 
                      size="sm"
                      onClick={() => setDialogPessoaAberto(true)}
                    >
                      <Plus className="h-4 w-4 mr-2" />
                      Nova Pessoa
                    </Button>
                  </div>
                  <FormField
                    control={form.control}
                    name="pessoa_id"
                    render={({ field }) => (
                      <FormItem data-campo-compra="pessoa_id" className={destaque("pessoa_id")}>
                        <ComboboxBusca
                          id="compra-pessoa"
                          opcoes={opcoesPessoas}
                          filtrar={filtrarPessoas}
                          paraItem={pessoaParaItem}
                          valor={field.value ?? ""}
                          onChange={field.onChange}
                          placeholder="Selecione uma pessoa"
                          placeholderBusca="Buscar por nome, CPF ou telefone..."
                          permitirLimpar
                        />
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex justify-between items-center">
                    <Label>Fornecedor *</Label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setDialogFornecedorAberto(true)}
                    >
                      <Plus className="h-4 w-4 mr-2" />
                      Novo Fornecedor
                    </Button>
                  </div>
                  <FormField
                    control={form.control}
                    name="fornecedor_id"
                    render={({ field }) => (
                      <FormItem data-campo-compra="fornecedor_id" className={destaque("fornecedor_id")}>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Selecione um fornecedor" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {fornecedores.map(fornecedor => (
                              <SelectItem key={fornecedor.id} value={fornecedor.id}>
                                {fornecedor.nome}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              )}

              {/* Dispositivo */}
              {!modoInline && (
                <div className="space-y-2">
                  <div className="flex justify-between items-center">
                    <Label>Dispositivo *</Label>
                    <Button 
                      type="button" 
                      variant="outline" 
                      size="sm"
                      onClick={abrirNovoDispositivo}
                      disabled={!!dispositivoId}
                    >
                      <Plus className="h-4 w-4 mr-2" />
                      Novo Dispositivo
                    </Button>
                  </div>
                  {!dispositivoId && (
                    <div className="space-y-1">
                      <label
                        htmlFor="compra-incluir-vendidos"
                        className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-md border border-input px-3 py-2 text-sm"
                      >
                        <span className="min-w-0 break-words">Incluir aparelhos já vendidos</span>
                        <Switch
                          id="compra-incluir-vendidos"
                          checked={incluirVendidos}
                          onCheckedChange={setIncluirVendidos}
                          data-testid="compra-incluir-vendidos"
                        />
                      </label>
                      {incluirVendidos && (
                        <p className="text-xs text-muted-foreground break-words" data-testid="compra-vendidos-estado" aria-live="polite">
                          {consultaVendidos.isLoading
                            ? "Carregando aparelhos vendidos..."
                            : consultaVendidos.isError
                              ? "Não foi possível carregar os aparelhos vendidos. Desligue e ligue a opção para tentar de novo."
                              : vendidos.length === 0
                                ? "Nenhum aparelho vendido encontrado."
                                : "Os aparelhos vendidos aparecem na lista com a etiqueta \"vendido\"."}
                        </p>
                      )}
                    </div>
                  )}
                  <FormField
                    control={form.control}
                    name="dispositivo_id"
                    render={({ field }) => (
                      <FormItem data-campo-compra="dispositivo_id" className={destaque("dispositivo_id")}>
                        <div className="flex items-start gap-2">
                          <div className="flex-1 min-w-0">
                            <ComboboxBusca
                              id="compra-dispositivo"
                              opcoes={opcoesDispositivos}
                              filtrar={filtrarDispositivos}
                              paraItem={dispositivoParaItem}
                              valor={field.value ?? ""}
                              onChange={field.onChange}
                              placeholder="Selecione um dispositivo"
                              placeholderBusca={incluirVendidos ? "Buscar por marca, modelo, IMEI ou série..." : "Buscar por modelo, IMEI ou série..."}
                              disabled={!!dispositivoId}
                              permitirLimpar
                            />
                          </div>
                          <BotoesUnidade
                            onAdicionar={field.value ? () => abrirNovaUnidade(field.value!) : undefined}
                            onRemover={adicionais.length > 0 && !dispositivoId ? () => removerDaCompra(field.value!) : undefined}
                          />
                        </div>
                        {ehAparelhoVendido(buscarDispositivo(field.value)) ? (
                          <p className="text-xs text-amber-700 dark:text-amber-400 break-words" data-testid="aviso-aparelho-vendido">
                            {avisoAparelhoVendido(buscarDispositivo(field.value)?.ultima_venda_data)} Ao salvar, vamos pedir confirmação.
                          </p>
                        ) : jaTemCompra(buscarDispositivo(field.value)) && (
                          <p className="text-xs text-amber-700 dark:text-amber-400" data-testid="aviso-ja-tem-compra">
                            Este aparelho já tem uma compra registrada (troca no PDV ou compra anterior). Ao salvar, vamos pedir confirmação para não duplicar.
                          </p>
                        )}
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  {adicionais.map((id, idx) => {
                    const d = buscarDispositivo(id);
                    const item = d ? dispositivoParaItem(d) : { rotulo: "Dispositivo", sublinha: null };
                    return (
                      <div key={id} className="flex items-start gap-2" data-testid="compra-dispositivo-adicional">
                        <div className="flex-1 min-w-0 rounded-md border border-input bg-muted/40 px-3 py-2 text-sm">
                          <p className="font-medium truncate">
                            <span className="text-muted-foreground mr-1">{idx + 2}.</span>
                            {item.rotulo}
                          </p>
                          <p className="text-xs text-muted-foreground truncate">{item.sublinha || "Sem IMEI/série"}</p>
                        </div>
                        <BotoesUnidade onAdicionar={() => abrirNovaUnidade(id)} onRemover={() => removerDaCompra(id)} />
                      </div>
                    );
                  })}
                  {idsDaCompra.length > 1 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-primary/5 border border-primary/20 px-3 py-2 text-sm" data-testid="compra-total-itens">
                      <span>
                        <strong>{resumoCompra.quantidade}</strong> dispositivos nesta compra
                      </span>
                      <span>
                        Soma dos custos: <strong>{formatCurrency(resumoCompra.somaCustos)}</strong>
                      </span>
                    </div>
                  )}
                  {idsDaCompra.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      Use o <strong>+</strong> para adicionar mais uma unidade igual (o IMEI/série fica em branco).
                    </p>
                  )}
                </div>
              )}
              {modoInline && (
                <div className="p-4 bg-muted rounded-lg border border-border">
                  <p className="text-sm text-muted-foreground">
                    📝 O dispositivo será vinculado automaticamente após o cadastro
                  </p>
                </div>
              )}

              <Tabs value={abaAtiva} onValueChange={setAbaAtiva} className="w-full">
                <TabsList className="grid w-full grid-cols-5">
                  {ABAS_COMPRA.map(({ valor, rotulo }) => {
                    const pendente = abasPendentes.has(valor);
                    return (
                      <TabsTrigger
                        key={valor}
                        value={valor}
                        className={cn("relative px-1", pendente && "text-destructive data-[state=active]:text-destructive")}
                        aria-label={pendente ? `${rotulo} (tem campo obrigatório vazio)` : undefined}
                        data-pendente={pendente ? "true" : undefined}
                      >
                        {rotulo}
                        {pendente && (
                          <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-destructive" aria-hidden="true" />
                        )}
                      </TabsTrigger>
                    );
                  })}
                </TabsList>

                <TabsContent value="compra" className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="data_compra"
                      render={({ field }) => (
                        <FormItem data-campo-compra="data_compra" className={destaque("data_compra")}>
                          <FormLabel>Data da Compra *</FormLabel>
                          <FormControl>
                            <Input type="date" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="valor_pago"
                      render={({ field }) => (
                        <FormItem data-campo-compra="valor_pago" className={destaque("valor_pago")}>
                          <FormLabel>Valor Pago (R$) *</FormLabel>
                          <FormControl>
                            <Input
                              type="text"
                              inputMode="decimal"
                              placeholder="0,00"
                              {...field}
                              onChange={(e) => {
                                // Permite dígitos, vírgula e ponto livremente (digitando ou
                                // colando) — o parse de verdade acontece no schema (submit)
                                // e no blur abaixo. Não usamos type="number" porque ele zera
                                // silenciosamente ao colar "1.500,00" ou "R$ 1.500,00".
                                field.onChange(e.target.value.replace(/[^0-9,.]/g, ""));
                              }}
                              onBlur={(e) => {
                                field.onBlur();
                                if (e.target.value.trim() === "") return;
                                const numero = parseValorMonetarioBR(e.target.value);
                                field.onChange(formatarNumeroParaInputBR(numero));
                              }}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="forma_pagamento"
                      render={({ field }) => (
                        <FormItem data-campo-compra="forma_pagamento" className={destaque("forma_pagamento")}>
                          <FormLabel>Forma de Pagamento *</FormLabel>
                          <Select onValueChange={field.onChange} defaultValue={field.value}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="pix">PIX</SelectItem>
                              <SelectItem value="dinheiro">Dinheiro</SelectItem>
                              <SelectItem value="cartao_debito">Cartão de Débito</SelectItem>
                              <SelectItem value="cartao_credito">Cartão de Crédito</SelectItem>
                              <SelectItem value="transferencia">Transferência</SelectItem>
                              <SelectItem value="boleto">Boleto</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="condicao_aparelho"
                      render={({ field }) => (
                        <FormItem data-campo-compra="condicao_aparelho" className={destaque("condicao_aparelho")}>
                          <FormLabel>Condição do Aparelho *</FormLabel>
                          <FormControl>
                            <Input {...field} placeholder="Ex: Perfeito estado, Pequenos riscos..." />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="funcionario_responsavel"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Funcionário Responsável</FormLabel>
                          <FormControl>
                            <Input {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="unidade"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Unidade</FormLabel>
                          <FormControl>
                            <Input {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <FormField
                    control={form.control}
                    name="situacao_conta"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Situação de Conta iCloud/Google</FormLabel>
                        <FormControl>
                          <Input {...field} placeholder="Ex: iCloud liberado, Conta Google vinculada..." />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </TabsContent>

                {/* Sempre montadas (só escondidas): trocar de aba no meio do envio desmontava o
                    componente e o Registrar ficava preso em "Aguarde o envio da foto...". */}
                <TabsContent value="documentos" forceMount className="space-y-4 data-[state=inactive]:hidden">
                  <UploadDocumentosVendedor
                    documentoFrente={documentoFrente}
                    documentoVerso={documentoVerso}
                    onDocumentoFrenteChange={setDocumentoFrente}
                    onDocumentoVersoChange={setDocumentoVerso}
                    onEnviandoChange={setEnviandoDocumentos}
                    sinalCancelar={sinalCancelarEnvio}
                  />
                </TabsContent>

                <TabsContent value="fotos" forceMount className="space-y-4 data-[state=inactive]:hidden">
                  <UploadFotosCompra
                    fotos={fotos}
                    onFotosChange={setFotos}
                    maxFotos={5}
                    onEnviandoChange={setEnviandoFotos}
                    sinalCancelar={sinalCancelarEnvio}
                  />
                </TabsContent>

                <TabsContent value="assinaturas" className="space-y-4">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <AssinaturaCompra
                      label="Assinatura do Funcionário"
                      textoAceite="Declaro que realizei a conferência do dispositivo e que todas as informações registradas estão corretas."
                      onSave={handleSalvarAssinaturaVendedor}
                      onClear={() => { setAssinaturaVendedor(''); setAssinaturaVendedorIP(''); }}
                      assinaturaExistente={assinaturaVendedor}
                      ipExistente={assinaturaVendedorIP}
                      onProcessandoChange={setProcessandoAssinaturaVendedor}
                    />
                    
                    <AssinaturaCompra
                      label="Assinatura do Vendedor/Cliente"
                      textoAceite="Declaro que sou o legítimo proprietário do dispositivo e que não há impedimentos legais para sua venda."
                      onSave={handleSalvarAssinaturaCliente}
                      onClear={() => { setAssinaturaCliente(''); setAssinaturaClienteIP(''); }}
                      assinaturaExistente={assinaturaCliente}
                      ipExistente={assinaturaClienteIP}
                      onProcessandoChange={setProcessandoAssinaturaCliente}
                    />
                  </div>
                </TabsContent>

                <TabsContent value="observacoes" className="space-y-4">
                  <FormField
                    control={form.control}
                    name="observacoes"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Observações</FormLabel>
                        <FormControl>
                          <Textarea {...field} rows={5} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </TabsContent>
              </Tabs>

              {tipoOrigemWatch === 'terceiro' && (
                <div className="flex items-center gap-2 p-4 bg-muted rounded-lg">
                  <input
                    type="checkbox"
                    id="gerar-pdf"
                    checked={gerarPDF}
                    onChange={(e) => setGerarPDF(e.target.checked)}
                    className="w-4 h-4"
                  />
                  <Label htmlFor="gerar-pdf" className="cursor-pointer">
                    Gerar Termo de Compra em PDF
                  </Label>
                </div>
              )}

              </div>

              {/* Rodapé fixo: sempre visível no celular, sem cobrir campos (o corpo rola acima dele). */}
              <div className="shrink-0 space-y-2 border-t bg-background px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-6 sm:pb-4" data-testid="rodape-compra">
                {pendenciasVisiveis.length > 0 && (
                  <div role="alert" className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive" data-testid="pendencias-compra">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <p>
                      <strong>Falta preencher:</strong> {listarRotulos(pendenciasVisiveis)}.
                    </p>
                  </div>
                )}

                {erroEnvio && (
                  <Alert variant="destructive" data-testid="erro-envio-compra" className="max-h-32 overflow-y-auto py-2">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>{erroEnvio.mensagem}</AlertTitle>
                    {erroEnvio.detalhe && <AlertDescription>Motivo: {erroEnvio.detalhe}</AlertDescription>}
                  </Alert>
                )}

                {enviandoArquivos && !isSubmitting && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground" data-testid="aviso-enviando-arquivo">
                    <span>Enviando foto ou documento. Se demorar, cancele o envio e registre sem ele.</span>
                    {(enviandoFotos || enviandoDocumentos) && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-9"
                        onClick={() => setSinalCancelarEnvio((n) => n + 1)}
                      >
                        Cancelar envio
                      </Button>
                    )}
                  </div>
                )}

                <div className="flex gap-2 sm:justify-end sm:gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={pedirFechar}
                    disabled={isSubmitting}
                    className="h-11 shrink-0 sm:w-auto"
                  >
                    Cancelar
                  </Button>
                  <Button type="submit" disabled={isSubmitting || enviandoArquivos} className="h-11 min-w-0 flex-1 sm:flex-none">
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 shrink-0 animate-spin" />
                        Processando...
                      </>
                    ) : enviandoArquivos ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 shrink-0 animate-spin" />
                        Aguarde o envio da foto...
                      </>
                    ) : (
                      <>
                        <Save className="w-4 h-4 mr-2 shrink-0" />
                        <span className="truncate">
                          {gerarPDF && tipoOrigemWatch === 'terceiro' ? 'Registrar e Gerar Termo PDF' : 'Registrar Compra'}
                        </span>
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <DialogCadastroPessoa
        open={dialogPessoaAberto}
        onOpenChange={setDialogPessoaAberto}
        onSubmit={handleNovaPessoa}
      />

      <DialogCadastroFornecedor
        open={dialogFornecedorAberto}
        onOpenChange={setDialogFornecedorAberto}
        onSubmit={handleNovoFornecedor}
      />

      <DialogCadastroDispositivo
        open={dialogDispositivoAberto}
        onOpenChange={setDialogDispositivoAberto}
        onSubmit={handleNovoDispositivo}
        dispositivoParaEditar={undefined}
        valoresIniciais={unidadeCopiada}
        validarUnidades={validarNovasUnidades}
      />

      <AlertDialog open={!!confirmarComCompra} onOpenChange={(aberto) => { if (!aberto) setConfirmarComCompra(null); }}>
        <AlertDialogContent data-testid="confirmar-ja-tem-compra">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmarComCompra && confirmarComCompra.comCompra.length === 0
                ? "Aparelho já vendido"
                : confirmarComCompra && confirmarComCompra.comCompra.length > 1 ? "Estes aparelhos já têm compra" : "Este aparelho já tem compra"}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 break-words">
                {confirmarComCompra && confirmarComCompra.vendidos.length > 0 && (
                  <p data-testid="confirmar-vendido">
                    <strong>{confirmarComCompra.vendidos.join(", ")}</strong> já foi vendido. Ao registrar a compra ele voltará ao estoque como um novo cadastro com os mesmos dados; a venda antiga, o lucro dela e o caixa não mudam.
                  </p>
                )}
                {confirmarComCompra && confirmarComCompra.comCompra.length > 0 && (
                  <>
                    <p>
                      Já existe uma compra registrada para{" "}
                      <strong>{confirmarComCompra.comCompra.join(", ")}</strong> (troca no PDV ou compra anterior).
                    </p>
                    <p>
                      Registrar de novo cria uma segunda compra para o mesmo aparelho, que passa a ficar ligado à nova. Confira em Origem de Dispositivos antes de continuar.
                    </p>
                  </>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11">Voltar</AlertDialogCancel>
            <AlertDialogAction
              className="h-11"
              onClick={() => {
                confirmouComCompra.current = true;
                setConfirmarComCompra(null);
                void form.handleSubmit(handleSubmit, handleInvalido)();
              }}
            >
              {confirmarComCompra && confirmarComCompra.comCompra.length === 0 ? "Registrar compra" : "Registrar mesmo assim"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmarSaida} onOpenChange={setConfirmarSaida}>
        <AlertDialogContent data-testid="confirmar-sair-sem-compra">
          <AlertDialogHeader>
            <AlertDialogTitle>Compra não registrada</AlertDialogTitle>
            <AlertDialogDescription>{PERGUNTA_SAIR_SEM_COMPRA}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Continuar preenchendo</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmarSaida(false);
                onOpenChange(false);
              }}
            >
              Sair
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
