import {
  SenhaDesbloqueio as SenhaDesbloqueioType,
  Checklist,
  AvariaVisual,
  ProdutoUtilizado,
  CustoAdicional,
  TipoAssinatura,
} from "@/types/ordem-servico";
import { Servico } from "@/types/servico";
import type { EstadoRetirada } from "@/lib/ordemServico/avisoRetirada";
import type { EstadoPagamentoDuploOS } from "@/lib/ordemServico/pagamentoDuploTelaOS";

export type EtapaWizard = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface FormData {
  // Cliente
  clienteNome: string;
  clienteTelefone: string;
  clienteCPF: string;
  clienteEndereco: string;
  clienteBairro: string;
  clienteNumero: string;
  clienteCidade: string;
  clienteEstado: string;
  clienteCEP: string;
  clienteDataNascimento: string;
  origemCliente: string;
  tipoMidia: string;
  // Dispositivo
  dispositivoTipo: string;
  dispositivoMarca: string;
  dispositivoModelo: string;
  dispositivoCor: string;
  dispositivoNumeroSerie: string;
  dispositivoIMEI: string;
  dispositivoSistema: string;
  dispositivoFabricante: string;
  dispositivoSubtipo: string;
  fotosDispositivo: string[];
  // Serviço
  localizacaoFisica: string;
  defeitoRelatado: string;
  observacoesInternas: string;
  mostrarObsInternasImpressao: boolean;
  senhaDesbloqueio: SenhaDesbloqueioType;
  checklist: Checklist;
  avarias: AvariaVisual[];
  servicos: Servico[];
  produtos: ProdutoUtilizado[];
  custosAdicionais: CustoAdicional[];
  tempoGarantia: number | null;
  // Pagamento
  formaPagamento: string;
  numeroParcelas: number;
  desconto: number;
  valorEntrada: number;
  mostrarEntrada: boolean;
  formaPagamentoEntrada: string;
  total: number;
  entrada?: number;
  saldo?: number;
  status: string;
  assinaturaEntrada?: string;
  tipoAssinaturaEntrada?: TipoAssinatura;
  assinaturaSaida?: string;
  tipoAssinaturaSaida?: TipoAssinatura;
  dataVencimentoPrazo?: Date;
  semDataDefinida: boolean;
  /** Saldo dividido em duas formas (ausente/desligado = uma forma só, como sempre). */
  pagamentoDuplo?: EstadoPagamentoDuploOS;
  dataEntrada: Date;
  dataSaida?: Date;
  /** Retirada prevista (opcional) + avisos — ver lib/ordemServico/avisoRetirada. */
  retirada: EstadoRetirada;
}

export interface TecnicoOS {
  funcionario_id: string;
  descricao_servico: string;
  servico_id?: string;
  /** Linha do serviço (linha_id) — distingue o mesmo serviço repetido na OS. */
  servico_linha_id?: string;
}

export interface ResultadoValidacaoEtapa {
  valido: boolean;
  mensagem?: string;
  campoComErro?: string;
}
