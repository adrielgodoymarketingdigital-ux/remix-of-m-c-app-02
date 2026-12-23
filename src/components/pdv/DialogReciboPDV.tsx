import { useRef, useState } from "react";
import { resolvePaperSize, getThermalPrintCSS } from "@/lib/paper-size-utils";
import { scriptAlturaTermica } from "@/lib/impressao/alturaTermica";
import { FormatoPapel, salvarUltimoFormatoPapel } from "@/components/recibo/SeletorFormatoPapelDialog";
import { abrirDestinoImpressaoRecibo, caminhoImpressaoRecibo } from "@/lib/impressao/destinoImpressaoRecibo";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Printer, Copy, FileText } from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import { formatarDocumento } from "@/lib/formatarDocumento";
import { useConfiguracaoLoja } from "@/hooks/useConfiguracaoLoja";
import { useToast } from "@/hooks/use-toast";
import { useFormatadores } from "@/hooks/useFormatadores";
import { formatarDataHoraRecibo } from "@/lib/horaBrasilia/formatoBrasilia";
import { ItemVenda } from "@/components/pdv/DialogSelecionarItem";
import { Cliente } from "@/types/cliente";
import { Cupom } from "@/types/cupom";
import { DadosTrocaRecibo, montarBlocoTrocaRecibo } from "@/lib/vendas/reciboTroca";
import { BlocoTrocaRecibo } from "@/components/vendas/BlocoTrocaRecibo";
import { formatarTermoDispositivo, resolverTextoTermoDispositivo } from "@/lib/termo-garantia-utils";
import { varsTermoDocumentoLoja } from "@/lib/documentoLoja";
import {
  TermoGarantiaDispositivoConfig,
  ModeloGarantia,
  MODELOS_PADRAO_GARANTIA,
} from "@/components/dispositivos/DialogConfiguracaoTermoGarantiaDispositivo";
import { cssCabecalhoRecibo, linhasDadosLoja, montarCabecalhoReciboHtml } from "@/lib/recibo/cabecalhoRecibo";
import { compactarReciboVendaLegadoA4 } from "@/lib/recibo/medicaoImpressaoA4";
import { useReciboVendaNovoVisivel } from "@/hooks/useReciboVendaNovoVisivel";
import { useModeloReciboNovoPDV } from "@/components/vendas/recibo-novo/useModeloReciboNovo";
import type { ReciboVendaModelo } from "@/lib/vendas/reciboVendaModelo";

/** Recibo antigo fora da tela (continua sendo o do 80mm/58mm e do "Copiar texto"). */
const RECIBO_ANTIGO_FORA_DA_TELA = { position: "absolute", left: -10000, top: 0, width: 720, pointerEvents: "none" } as const;

// Normaliza tempo_garantia (sempre em meses) para exibição legível.
function formatarGarantia(meses: number): string {
  if (meses % 12 === 0 && meses >= 12) {
    const anos = meses / 12;
    return anos === 1 ? "1 ano" : `${anos} anos`;
  }
  return `${meses} ${meses === 1 ? "mês" : "meses"}`;
}

// Combina IMEI 1 e (se houver) IMEI 2 numa única string para o placeholder {{imei}} do termo — mostra os dois sem exigir um placeholder novo em termos já customizados pela loja.
function formatarImeisRecibo(imei1?: string, imei2?: string): string | undefined {
  if (!imei2?.trim()) return imei1 || undefined;
  return `${imei1 || "—"}\nIMEI 2: ${imei2.trim()}`;
}

const TERMOS_GARANTIA_PADRAO = {
  termo_com_garantia: `TERMO DE GARANTIA

Loja: {{loja}}
CNPJ: {{loja_cnpj}}

COMPRADOR
Nome: {{cliente}}

PRODUTO
Aparelho: {{dispositivo}}
IMEI: {{imei}}
Data da venda: {{data_venda}}
Valor pago: {{valor}}

1. GARANTIA LEGAL (CDC - Lei 8.078/90)
   • Garantia legal de 90 (noventa) dias, conforme Art. 26, II do CDC.
   • Cobre defeitos de fabricação ou vícios que comprometam o funcionamento.

2. GARANTIA CONTRATUAL ({{garantia_meses}} meses)
   • Garantia de {{garantia_meses}} meses a partir da data desta venda, já incluindo o prazo mínimo de garantia legal previsto no CDC (Art. 26, II).
   • Cobre defeitos de fabricação, excluindo mau uso, quedas ou oxidação.

3. DIREITOS DO CONSUMIDOR
   • Vício do produto: substituição, devolução ou abatimento (Art. 18 CDC).
   • Prazo suspenso durante reparo (Art. 26, §2º CDC).
   • Conserve este documento como comprovante.

4. EXCLUSÕES
   • Quedas, impactos, contato com líquidos, uso inadequado.
   • Violação de lacres ou reparo por terceiros não autorizados.
   • Desgaste natural de uso.

Para acionamento da garantia, apresente este termo na loja.`,

  termo_sem_garantia: `DECLARAÇÃO DE VENDA SEM GARANTIA CONTRATUAL

Loja: {{loja}}
CNPJ: {{loja_cnpj}}

COMPRADOR
Nome: {{cliente}}

PRODUTO
Aparelho: {{dispositivo}}
IMEI: {{imei}}
Data da venda: {{data_venda}}
Valor pago: {{valor}}

AVISO: Este produto é vendido sem garantia contratual adicional.
A garantia legal de 90 dias prevista no CDC (Art. 26, II) se aplica conforme a legislação.
O cliente declara estar ciente das condições do equipamento.`,
};

export interface DadosReciboPDV {
  itens: ItemVenda[];
  cliente: Cliente | null;
  subtotal: number;
  descontoManual: number;
  descontoCupom: number;
  cupom?: Cupom;
  /** Aparelho recebido na troca (abate o total a pagar). Ausente = venda sem troca. */
  troca?: DadosTrocaRecibo;
  total: number;
  formaPagamento: string;
  nomeFormaPagamento?: string;
  numeroParcelas?: number;
  data: string;
  grupoVendaId: string;
  numeroVenda?: string | null;
  empresaId?: string | null;
  pagamentoDuplo?: {
    valorPrimeira: number;
    segundaForma: string;
    nomeSegundaForma?: string;
    valorSegunda: number;
  };
}

interface DialogReciboPDVProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dados: DadosReciboPDV | null;
}

const labelFormaPagamento: Record<string, string> = {
  dinheiro: "Dinheiro",
  pix: "PIX",
  debito: "Cartão de Débito",
  credito: "Cartão de Crédito",
  credito_parcelado: "Crédito Parcelado",
  a_receber: "A Receber",
};

export function DialogReciboPDV({
  open,
  onOpenChange,
  dados,
}: DialogReciboPDVProps) {
  const reciboRef = useRef<HTMLDivElement>(null);
  const formatadoresConta = useFormatadores();
  const { config: configLoja } = useConfiguracaoLoja(dados?.empresaId);
  const { toast } = useToast();

  // Recibo novo (A4): admin, ou loja que salvou uma personalização (lida na
  // mesma configLoja acima, sem consulta a mais); carregando/falhou → recibo antigo.
  const reciboNovoVisivel = useReciboVendaNovoVisivel(configLoja);
  const reciboNovoRef = useRef<HTMLDivElement>(null);
  const reciboNovo = useModeloReciboNovoPDV({ ativo: reciboNovoVisivel && open, dados, loja: configLoja });
  const [modeloQueFalhou, setModeloQueFalhou] = useState<ReciboVendaModelo | null>(null);
  const usarReciboNovo = !!reciboNovo.kit && !!reciboNovo.modelo && reciboNovo.modelo !== modeloQueFalhou;

  const copiarTextoRecibo = async () => {
    if (!reciboRef.current) return;
    
    const textoRecibo = reciboRef.current.innerText;
    
    try {
      await navigator.clipboard.writeText(textoRecibo);
      toast({
        title: "Texto copiado!",
        description: "O texto do recibo foi copiado para a área de transferência.",
      });
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erro ao copiar",
        description: "Não foi possível copiar o texto.",
      });
    }
  };

  const pdvConfig = configLoja?.layout_pdv_config as any;
  // config80mm contém as preferências de seções visíveis (vale para qualquer formato)
  const config80mm = pdvConfig?.config_80mm || {};
  // Flags de visibilidade são sempre lidas de config80mm (únicas flags de seção salvas)
  const showLogo = config80mm?.mostrar_logo !== false;
  const showDadosLoja = config80mm?.mostrar_dados_loja !== false;
  const showDadosCliente = config80mm?.mostrar_dados_cliente !== false;
  const showItens = config80mm?.mostrar_itens !== false;
  const showSubtotal = config80mm?.mostrar_subtotal !== false;
  const showDescontos = config80mm?.mostrar_descontos !== false;
  const showTotal = config80mm?.mostrar_total !== false;
  const showFormaPagamento = config80mm?.mostrar_forma_pagamento !== false;
  const showAssinaturas = config80mm?.mostrar_assinaturas !== false;

  const imprimirRecibo = (formato: FormatoPapel) => {
    // Janela de sempre; só o iOS com app instalado abre a camada do app.
    const caminho = caminhoImpressaoRecibo("pdv") === "camada-ios" ? "camada-ios" : "janela";
    const destino = { titulo: "Recibo de Venda - PDV", formato };
    if (formato === "a4" && usarReciboNovo && reciboNovo.kit && reciboNovoRef.current) {
      salvarUltimoFormatoPapel(formato);
      const janela = abrirDestinoImpressaoRecibo(caminho, destino);
      if (!janela) return;
      janela.document.write(reciboNovo.kit.documentoImpressaoReciboNovo(reciboNovoRef.current.innerHTML, "Recibo de Venda - PDV"));
      janela.document.close();
      return;
    }
    if (!reciboRef.current) return;

    salvarUltimoFormatoPapel(formato);

    const conteudo = reciboRef.current.innerHTML;
    const janelaImpressao = abrirDestinoImpressaoRecibo(caminho, destino);

    if (janelaImpressao) {
      const isThermal = formato !== 'a4';
      const paper = resolvePaperSize(formato, pdvConfig?.largura_mm, pdvConfig?.altura_mm);
      // getThermalPrintCSS gera @page + body com largura correta para térmica;
      // para A4 retorna string vazia e o @page abaixo fica como A4.
      const cssTermico = getThermalPrintCSS(paper);

      const cssImpressao = `
    /* --- Reset e base --- */
    * { box-sizing: border-box; margin: 0; padding: 0; }
    /* @page padrão A4 — sobrescrito pelo cssTermico quando for térmica */
    @page { size: A4 portrait; margin: 10mm; }
    body {
      font-family: Arial, Helvetica, sans-serif;
      font-size: ${isThermal ? '13px' : '13px'};
      font-weight: ${isThermal ? '600' : '400'};
      color: #000;
      background: white;
      padding: ${isThermal ? '2mm' : '15px'};
      max-width: ${isThermal ? 'none' : '800px'};
      margin: 0 auto;
      line-height: 1.4;
    }
    /* --- Cabeçalho --- */
    .recibo-header {
      text-align: center;
      border-bottom: ${isThermal ? '1px dashed #000' : '2px solid #000'};
      padding-bottom: ${isThermal ? '6px' : '16px'};
      margin-bottom: ${isThermal ? '8px' : '16px'};
    }
    .logo-loja {
      display: block;
      max-width: ${isThermal ? '28mm' : '120px'};
      max-height: ${isThermal ? '14mm' : '70px'};
      height: auto;
      margin: 0 auto ${isThermal ? '4px' : '10px'};
    }
    .recibo-header h1 {
      font-size: ${isThermal ? '14px' : '20px'};
      font-weight: 900;
      color: #000;
      letter-spacing: 0;
      margin: ${isThermal ? '2px 0' : '6px 0'};
    }
    .dados-loja {
      font-size: ${isThermal ? '12px' : '11px'};
      font-weight: 900;
      font-style: normal;
      color: #000;
      letter-spacing: 0;
      margin-top: 3px;
      line-height: 1.8;
    }
    /* Logo + dados da loja (src/lib/recibo/cabecalhoRecibo.ts) */
    ${cssCabecalhoRecibo(formato)}
    .recibo-titulo-bloco {
      margin-top: ${isThermal ? '6px' : '12px'};
      padding-top: ${isThermal ? '6px' : '12px'};
      border-top: ${isThermal ? '1px dashed #000' : '1.5px solid #000'};
    }
    .recibo-header h2 {
      font-size: ${isThermal ? '12px' : '15px'};
      font-weight: 900;
      color: #000;
      letter-spacing: 0;
      margin: 2px 0;
    }
    .recibo-header p { font-size: ${isThermal ? '12px' : '11px'}; font-weight: 900; color: #000; letter-spacing: 0; }
    /* --- Seções --- */
    .recibo-section {
      margin-bottom: ${isThermal ? '8px' : '16px'};
      page-break-inside: avoid;
    }
    .recibo-section h3 {
      font-size: ${isThermal ? '11px' : '13px'};
      font-weight: 900;
      border-bottom: ${isThermal ? '1px dashed #000' : '1px solid #9ca3af'};
      border-bottom-color: ${isThermal ? '#000' : '#9ca3af'} !important; /* vence o estilo inline do JSX */
      padding-bottom: 4px;
      margin-bottom: 6px;
    }
    .recibo-info {
      display: flex;
      justify-content: space-between;
      font-size: ${isThermal ? '9px' : '12px'};
      margin: 4px 0;
    }
    /* --- Itens --- */
    .item-venda {
      padding: ${isThermal ? '4px 0' : '7px 0'};
      border-bottom: 1px dashed ${isThermal ? '#000' : '#9ca3af'};
      border-bottom-color: ${isThermal ? '#000' : '#9ca3af'} !important; /* vence o estilo inline do JSX */
    }
    .item-venda:last-child { border-bottom: none; }
    .item-nome { font-weight: 600; font-size: ${isThermal ? '10px' : '13px'}; }
    .item-detalhes {
      display: flex;
      justify-content: space-between;
      color: #000;
      font-size: ${isThermal ? '9px' : '11px'};
      margin-top: 2px;
    }
    /* --- Resumo --- */
    .resumo-section {
      margin-top: ${isThermal ? '8px' : '16px'};
      padding-top: ${isThermal ? '6px' : '12px'};
      border-top: ${isThermal ? '1px dashed #000' : '2px solid #000'};
    }
    .resumo-linha {
      display: flex;
      justify-content: space-between;
      font-size: ${isThermal ? '10px' : '13px'};
      margin: 5px 0;
    }
    .resumo-linha.desconto { color: #c00; }
    .resumo-linha.total {
      font-size: ${isThermal ? '14px' : '20px'};
      font-weight: 900;
      margin-top: ${isThermal ? '8px' : '14px'};
      padding-top: ${isThermal ? '6px' : '10px'};
      border-top: ${isThermal ? '1px dashed #000' : '1.5px solid #000'};
    }
    /* --- Assinaturas --- */
    .assinatura-section {
      margin-top: ${isThermal ? '16px' : '36px'};
      text-align: center;
      font-size: ${isThermal ? '9px' : '12px'};
    }
    /* --- Impressão --- */
    @media print {
      * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      body { margin: 0 !important; padding: ${isThermal ? '0' : '0'} !important; }
    }
    /* --- Termo de Garantia (estilo fixo, independente do formato do papel) --- */
    .termo-garantia-pdv-section { margin-bottom: 6px; }
    .termo-garantia-pdv-section h3 {
      font-size: 8px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #555;
      border-bottom: 1px solid ${isThermal ? '#000' : '#9ca3af'};
      padding-bottom: 2px;
      margin-bottom: 4px;
    }
    .termo-garantia-pdv-texto {
      font-size: 8px;
      line-height: 1.55;
      white-space: pre-line;
      color: #222;
    }
    /* Sobrescreve @page e body para térmica (deve vir por último) */
    ${cssTermico}
`;
      // A4: compacta para caber numa folha ou junta o fim (termo/total) com as assinaturas
      // (lib/recibo/compactacaoReciboVendaLegadoA4). Medição síncrona; cabe = CSS e HTML de sempre.
      const impressao = formato === 'a4'
        ? compactarReciboVendaLegadoA4("pdv", { css: cssImpressao, body: conteudo })
        : { css: cssImpressao, body: conteudo };

      janelaImpressao.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <link rel="icon" type="image/png" href="/pwa-192x192.png">
  <title>Recibo de Venda - PDV</title>
  <style>${impressao.css}  </style>${scriptAlturaTermica(paper)}
</head>
<body>
  ${impressao.body}
  <script>
    (function() {
      var printed = false;
      function doPrint() {
        if (printed) return;
        printed = true;
        window.print();
        window.onafterprint = function() { window.close(); };
      }
      var images = document.querySelectorAll('img');
      if (images.length === 0) {
        setTimeout(doPrint, 300);
      } else {
        var promises = Array.from(images).map(function(img) {
          if (img.complete) return Promise.resolve();
          return new Promise(function(resolve) {
            img.onload = resolve;
            img.onerror = function() { img.style.display = 'none'; resolve(); };
          });
        });
        Promise.all(promises).then(function() { setTimeout(doPrint, 300); });
      }
      setTimeout(doPrint, 3000);
    })();
  </script>
</body>
</html>`);
      janelaImpressao.document.close();
    }
  };

  if (!dados) return null;

  const dataFormatada = formatarDataHoraRecibo(dados.data, formatadoresConta.ctx);
  const temDesconto = dados.descontoManual > 0 || dados.descontoCupom > 0;
  // Bloco da troca (null sem troca → recibo igual ao de antes).
  const nomePrimeiraForma = dados.nomeFormaPagamento || labelFormaPagamento[dados.formaPagamento] || dados.formaPagamento;
  const blocoTroca = montarBlocoTrocaRecibo({
    troca: dados.troca,
    totalVenda: dados.subtotal - dados.descontoManual - dados.descontoCupom,
    formaPagamentoLabel: dados.pagamentoDuplo
      ? `${nomePrimeiraForma} + ${dados.pagamentoDuplo.nomeSegundaForma || labelFormaPagamento[dados.pagamentoDuplo.segundaForma] || dados.pagamentoDuplo.segundaForma}`
      : nomePrimeiraForma,
  });

  const termoConfig = configLoja?.termo_garantia_dispositivo_config as TermoGarantiaDispositivoConfig | undefined;
  const modelosSalvos: ModeloGarantia[] = termoConfig?.modelos?.length ? termoConfig.modelos : MODELOS_PADRAO_GARANTIA;
  const itensDispositivo = dados.itens.filter((item) => item.tipo === "dispositivo");

  const gerarTextoTermo = (item: ItemVenda): string => {
    const temGarantia = !!item.tempo_garantia && item.tempo_garantia > 0;
    const modeloEscolhido = item.modelo_termo_garantia_id
      ? modelosSalvos.find((m) => m.id === item.modelo_termo_garantia_id)
      : null;

    let textoBase: string;
    if (modeloEscolhido) {
      const secoes = temGarantia ? modeloEscolhido.secoes_com_garantia : modeloEscolhido.secoes_sem_garantia;
      textoBase = secoes.filter((s) => s.visivel).map((s) => s.conteudo.trim()).join("\n\n");
    } else {
      textoBase = resolverTextoTermoDispositivo(
        termoConfig,
        temGarantia,
        TERMOS_GARANTIA_PADRAO.termo_com_garantia,
        TERMOS_GARANTIA_PADRAO.termo_sem_garantia
      );
    }

    return formatarTermoDispositivo(textoBase, {
      cliente: dados.cliente?.nome,
      cpf: dados.cliente?.cpf,
      telefone: dados.cliente?.telefone,
      dispositivo: item.nome,
      condicao: (item as any).condicao || undefined,
      cor: (item as any).cor || undefined,
      capacidade: (item as any).capacidade_gb ? `${(item as any).capacidade_gb} GB` : undefined,
      numero_serie: (item as any).numero_serie || undefined,
      imei: formatarImeisRecibo(item.imei_dispositivo || item.imei, item.imei2),
      garantia_meses: temGarantia ? formatarGarantia(item.tempo_garantia!) : undefined,
      valor: formatCurrency(item.preco * item.quantidade),
      data_venda: dataFormatada,
      loja: configLoja?.nome_loja,
      loja_telefone: configLoja?.telefone,
      ...varsTermoDocumentoLoja(configLoja),
      loja_endereco: configLoja?.endereco,
    });
  };

  const previaAntiga = (
    <>
      <style>{cssCabecalhoRecibo("80mm", { escopo: ".recibo-previa-cab" })}</style>
      <div className="border rounded-lg p-6 bg-background recibo-previa-cab">
        <div ref={reciboRef}>
          <div className="recibo-header">
            {/* Logo à esquerda e dados da loja ao lado (módulo único dos recibos de venda). */}
            <div
              dangerouslySetInnerHTML={{
                __html: montarCabecalhoReciboHtml({
                  logoSrc: showLogo ? configLoja?.logo_url : null,
                  nomeLoja: configLoja?.nome_loja,
                  linhas: showDadosLoja ? linhasDadosLoja(configLoja) : [],
                }),
              }}
            />

            <div className="recibo-titulo-bloco">
              <h2>RECIBO DE VENDA</h2>
              {dados.numeroVenda && <p>Nº {dados.numeroVenda}</p>}
              <p>Data: {dataFormatada}</p>
            </div>
          </div>

          {showDadosCliente && dados.cliente && (
            <div className="recibo-section">
              <h3 style={{ borderBottom: '1px solid #9ca3af', paddingBottom: '5px', marginBottom: '10px' }}>Dados do Cliente</h3>
              <div className="recibo-info" style={{ display: 'flex', justifyContent: 'space-between', margin: '5px 0' }}>
                <span>Nome:</span>
                <span>{dados.cliente.nome}</span>
              </div>
              {/* CPF ou, sem CPF, o CNPJ (cliente cadastrado como empresa). */}
              {(dados.cliente.cpf || dados.cliente.cnpj) && (
                <div className="recibo-info" style={{ display: 'flex', justifyContent: 'space-between', margin: '5px 0' }}>
                  <span>{dados.cliente.cpf ? "CPF:" : "CNPJ:"}</span>
                  <span>{formatarDocumento(dados.cliente.cpf || dados.cliente.cnpj)}</span>
                </div>
              )}
              {dados.cliente.telefone && (
                <div className="recibo-info" style={{ display: 'flex', justifyContent: 'space-between', margin: '5px 0' }}>
                  <span>Telefone:</span>
                  <span>{dados.cliente.telefone}</span>
                </div>
              )}
              {dados.cliente.endereco && (
                <div className="recibo-info" style={{ display: 'flex', justifyContent: 'space-between', margin: '5px 0' }}>
                  <span>Endereço:</span>
                  <span>{dados.cliente.endereco}</span>
                </div>
              )}
            </div>
          )}

          {showItens && (
            <div className="recibo-section">
              <h3 style={{ borderBottom: '1px solid #9ca3af', paddingBottom: '5px', marginBottom: '10px' }}>
                Itens da Venda ({dados.itens.length} {dados.itens.length === 1 ? 'item' : 'itens'})
              </h3>
              
              {dados.itens.map((item, index) => (
                <div 
                  key={item.id} 
                  className="item-venda"
                  style={{ padding: '8px 0', borderBottom: index < dados.itens.length - 1 ? '1px dashed #9ca3af' : 'none' }}
                >
                  <div className="item-nome" style={{ fontWeight: 500 }}>
                    {index + 1}. {item.nome}
                  </div>
                  <div
                    className="item-detalhes"
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      color: '#000',
                      fontSize: '12px',
                      marginTop: '4px'
                    }}
                  >
                    <span>
                      {item.quantidade}x {formatCurrency(item.preco)}
                    </span>
                    <span style={{ fontWeight: 500, color: '#000' }}>
                      {formatCurrency(item.preco * item.quantidade)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="resumo-section" style={{ marginTop: '20px', paddingTop: '15px', borderTop: '2px solid #000' }}>
            {showSubtotal && (
              <div className="resumo-linha" style={{ display: 'flex', justifyContent: 'space-between', margin: '8px 0' }}>
                <span>Subtotal:</span>
                <span>{formatCurrency(dados.subtotal)}</span>
              </div>
            )}

            {showDescontos && dados.descontoManual > 0 && (
              <div 
                className="resumo-linha desconto" 
                style={{ display: 'flex', justifyContent: 'space-between', margin: '8px 0', color: '#e11d48' }}
              >
                <span>Desconto:</span>
                <span>- {formatCurrency(dados.descontoManual)}</span>
              </div>
            )}

            {showDescontos && dados.descontoCupom > 0 && dados.cupom && (
              <div 
                className="resumo-linha desconto" 
                style={{ display: 'flex', justifyContent: 'space-between', margin: '8px 0', color: '#e11d48' }}
              >
                <span>Cupom ({dados.cupom.codigo}):</span>
                <span>- {formatCurrency(dados.descontoCupom)}</span>
              </div>
            )}

            {blocoTroca && <BlocoTrocaRecibo bloco={blocoTroca} />}

            {showTotal && (
              <div 
                className="resumo-linha total" 
                style={{ 
                  display: 'flex', 
                  justifyContent: 'space-between', 
                  margin: '15px 0 8px', 
                  paddingTop: '10px',
                  borderTop: '1px solid #000',
                  fontSize: '20px', 
                  fontWeight: 'bold' 
                }}
              >
                <span>TOTAL:</span>
                <span>{formatCurrency(dados.total)}</span>
              </div>
            )}

            {showFormaPagamento && dados.pagamentoDuplo ? (
              <>
                <div className="resumo-linha" style={{ display: 'flex', justifyContent: 'space-between', margin: '8px 0' }}>
                  <span>1ª forma:</span>
                  <span>
                    {formatCurrency(dados.pagamentoDuplo.valorPrimeira)}{" "}
                    em {dados.nomeFormaPagamento || labelFormaPagamento[dados.formaPagamento] || dados.formaPagamento}
                  </span>
                </div>
                <div className="resumo-linha" style={{ display: 'flex', justifyContent: 'space-between', margin: '8px 0' }}>
                  <span>2ª forma:</span>
                  <span>
                    {formatCurrency(dados.pagamentoDuplo.valorSegunda)}{" "}
                    em {dados.pagamentoDuplo.nomeSegundaForma || labelFormaPagamento[dados.pagamentoDuplo.segundaForma] || dados.pagamentoDuplo.segundaForma}
                  </span>
                </div>
              </>
            ) : showFormaPagamento && (
              <div className="resumo-linha" style={{ display: 'flex', justifyContent: 'space-between', margin: '8px 0' }}>
                <span>Forma de Pagamento:</span>
                <span>
                  {dados.nomeFormaPagamento || labelFormaPagamento[dados.formaPagamento] || dados.formaPagamento}
                  {dados.formaPagamento === "credito_parcelado" && dados.numeroParcelas && (
                    <span> ({dados.numeroParcelas}x)</span>
                  )}
                </span>
              </div>
            )}

            {showFormaPagamento && !dados.pagamentoDuplo && dados.formaPagamento === "credito_parcelado" && dados.numeroParcelas && (
              <div className="resumo-linha" style={{ display: 'flex', justifyContent: 'space-between', margin: '8px 0' }}>
                <span>Valor por Parcela:</span>
                <span>{formatCurrency(dados.total / dados.numeroParcelas)}</span>
              </div>
            )}
          </div>

          {itensDispositivo.map((item) => (
            <div key={item.id} className="termo-garantia-pdv-section" style={{ marginTop: '20px', pageBreakInside: 'avoid' }}>
              <h3>
                Termo de Garantia — {item.nome}
              </h3>
              <div className="termo-garantia-pdv-texto">
                {gerarTextoTermo(item)}
              </div>
            </div>
          ))}

          {showAssinaturas && (
            <div className="recibo-assinaturas">
              <div className="assinatura-section" style={{ marginTop: '40px', textAlign: 'center' }}>
                <p>_________________________________________</p>
                <p>Assinatura do Vendedor</p>
              </div>

              <div style={{ marginTop: '40px', textAlign: 'center' }}>
                <p>_________________________________________</p>
                <p>Assinatura do Comprador</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl sm:max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5" />
            Recibo da Venda
          </DialogTitle>
        </DialogHeader>

        {/* Preview do Recibo */}
        {usarReciboNovo && reciboNovo.kit && reciboNovo.modelo && (
          <>
            <style>{reciboNovo.kit.cssReciboVendaNovo()}</style>
            <div ref={reciboNovoRef}>
              <reciboNovo.kit.ReciboVendaNovoSeguro modelo={reciboNovo.modelo} onFalha={() => setModeloQueFalhou(reciboNovo.modelo)} />
            </div>
          </>
        )}
        {usarReciboNovo ? (
          <div style={RECIBO_ANTIGO_FORA_DA_TELA} aria-hidden="true">
            {previaAntiga}
          </div>
        ) : (
          previaAntiga
        )}

        {/* Botões */}
        <div className="flex flex-col-reverse sm:flex-row justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="w-full sm:w-auto"
          >
            Fechar
          </Button>
          <Button 
            variant="outline" 
            onClick={copiarTextoRecibo}
            className="w-full sm:w-auto"
          >
            <Copy className="h-4 w-4 mr-2" />
            Copiar Texto
          </Button>
          <Button variant="outline" onClick={() => imprimirRecibo('a4')} disabled={reciboNovoVisivel && reciboNovo.carregando} className="w-full sm:w-auto gap-1.5">
            <Printer className="h-4 w-4" />
            A4
          </Button>
          <Button variant="outline" onClick={() => imprimirRecibo('80mm')} className="w-full sm:w-auto gap-1.5">
            <Printer className="h-4 w-4" />
            80mm
          </Button>
          <Button onClick={() => imprimirRecibo('58mm')} className="w-full sm:w-auto gap-1.5">
            <Printer className="h-4 w-4" />
            58mm
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
