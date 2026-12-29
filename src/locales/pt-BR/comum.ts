// Namespace "comum" em pt-BR: vai embutido no pacote principal (src/lib/i18n/instancia.ts).
const comum = {
  idioma: {
    titulo: "Idioma",
    descricao: "Idioma do sistema nesta conta. Por enquanto só o menu lateral está traduzido.",
    salvo: "Idioma atualizado",
    erroSalvar: "Não foi possível salvar o idioma",
  },
  // AssinaturaDigital (Configurações › Logo e OS). Rótulo e termo continuam vindo de quem usa.
  assinaturaDigital: {
    ajuda: "Use o dedo ou mouse para assinar no campo acima",
    limpar: "Limpar",
    atualizar: "Atualizar",
    confirmar: "Confirmar",
  },
  // DialogDismissCard (cartões que o usuário pode esconder por um tempo).
  fecharCard: {
    titulo: "Fechar por quanto tempo?",
    descricao: "Escolha por quanto tempo deseja ocultar este card.",
    opcoes: {
      forever: "Sem prazo",
      month: "Por 1 mês",
      week: "Por 1 semana",
      hours: "Por 24 horas",
    },
  },
  // Formas de pagamento: tabela ÚNICA. Cada tela usa hoje um nome um pouco
  // diferente; as variantes ficam como chaves próprias para o pt-BR continuar
  // letra por letra igual. O que vai para o banco e para o recibo continua em
  // pt-BR fixo (lib/formaPagamento.ts lê este mesmo arquivo).
  formaPagamento: {
    // PDV, pagamento duplo, filtro de Vendas, formas padrão e Financeiro.
    curto: {
      dinheiro: "Dinheiro",
      pix: "PIX",
      debito: "Débito",
      credito: "Crédito",
      credito_parcelado: "Crédito Parcelado",
      a_receber: "A Receber",
      a_prazo: "A Receber",
    },
    // Lista de Vendas (TabelaVendas).
    longo: {
      dinheiro: "Dinheiro",
      pix: "PIX",
      debito: "Cartão de Débito",
      credito: "Cartão de Crédito",
      credito_parcelado: "Cartão Parcelado",
      a_receber: "A Receber",
      a_prazo: "A Prazo",
    },
    // Editar venda.
    aReceberAPrazo: "A Receber (A Prazo)",
    // Venda avulsa.
    pixAvulsa: "Pix",
    transferencia: "Transferência",
    naoInformada: "Não informada",
  },
  // Data e hora por extenso ("26/10/2026 às 18:55"); data e hora já formatadas.
  dataHora: "{{data}} às {{hora}}",
  // Rodapé de Configurações. {{versao}}: "AAAA-MM-DD HH:mm · <commit>", gerada no build.
  versaoApp: "Versão {{versao}}",
  // Aviso de versão nova do app (PWAUpdateBanner).
  novaVersao: {
    titulo: "Nova versão disponível",
    atualizar: "Atualizar agora",
    atualizando: "Atualizando…",
    depois: "Depois",
  },
  // Teste grátis do cadastro (FreeTrialTimer e DialogFreeTrialExpirado).
  testeGratis: {
    contador: {
      titulo: "⭐ Teste todas as funcionalidades Premium por mais:",
      // Só aparece com mais de 48h restantes, então {{dias}} é sempre 2 ou mais.
      dias: "{{dias}} dias",
      diasEHoras: "{{dias}} dias e {{horas}}h",
      verPlanos: "Ver Planos",
    },
    // Sem citar a duração: vale para o teste de 24h e para o de 14 dias.
    expirado: {
      titulo: "Seu período Premium expirou!",
      descricao: "Seu período de teste terminou. Agora você está no plano gratuito com funcionalidades limitadas. Assine para continuar aproveitando tudo!",
      assinar: "Assinar um plano",
      continuarFree: "Continuar com plano gratuito",
      atualizando: "Atualizando...",
      erroTitulo: "Erro",
      erroDescricao: "Não foi possível atualizar seu plano. Tente novamente.",
    },
  },
  // Compatibilidade de Películas e Vidros, layout de COMPUTADOR
  // (components/compatibilidade/CompatibilidadePeliculaDesktop). Os textos que
  // já existiam são letra por letra os da página (o celular ainda usa os dele,
  // fixos em pages/CompatibilidadePelicula.tsx e no seletor compartilhado).
  compatibilidade: {
    titulo: "Compatibilidade de Películas e Vidros",
    subtitulo: "Descubra quais outros modelos usam a mesma película ou o mesmo vidro de tela",
    abaPeliculas: "Películas",
    abaVidros: "Vidros",
    carregando: "Carregando compatibilidade...",
    buscarModelo: "Buscar modelo",
    selecioneMarca: "Selecione a marca",
    selecioneModelo: "Selecione o modelo",
    buscaMarca: "Buscar marca...",
    buscaModelo: "Buscar modelo...",
    semCadastro: "Ainda não temos dados de compatibilidade para esse modelo",
    nenhumaOpcao: "Nenhuma opção encontrada.",
    // Por tipo: os mesmos do TEXTOS da página (o celular segue lendo de lá).
    // usaOMesmo = "{marca} {modelo} " + TEXTOS.usaOMesmo + ":" do celular.
    porTipo: {
      pelicula: {
        descricaoBusca: "Selecione a marca e o modelo do celular para ver quais outros modelos usam a mesma película",
        tituloResultado: "Películas compatíveis",
        usaOMesmo: "{{marca}} {{modelo}} usa a mesma película que:",
        semDados: "Ainda não há dados de compatibilidade de películas.",
      },
      vidro: {
        descricaoBusca: "Selecione a marca e o modelo do celular para ver quais outros modelos usam o mesmo vidro na troca de vidro da tela",
        tituloResultado: "Vidros compatíveis (troca de vidro da tela)",
        usaOMesmo: "{{marca}} {{modelo}} usa o mesmo vidro de tela que:",
        semDados: "Ainda não há dados de compatibilidade de vidros. Em breve esta lista estará disponível aqui.",
      },
    },
    // Novos do layout de computador.
    rotuloMarca: "Marca",
    rotuloModelo: "Modelo",
    encontrados_zero: "Nenhum modelo encontrado",
    encontrados_one: "{{count}} modelo encontrado",
    encontrados_other: "{{count}} modelos encontrados",
    nenhumaEquivalencia: "Nenhuma equivalência cadastrada para este modelo.",
    // {{nomes}} = nomes dos grupos separados por " · "
    grupos_zero: "Sem grupo",
    grupos_one: "Grupo: {{nomes}}",
    grupos_other: "Grupos: {{nomes}}",
    // Compatibilidade da própria loja (botão no topo e etiqueta dos grupos da loja).
    adicionarCompatibilidade: "Adicionar compatibilidade",
    daMinhaLoja: "Da minha loja",
  },
  // Tela Orçamentos no computador (>= 1024px; pages/Orcamentos + components/orcamentos/desktop).
  // Abaixo disso a página continua com os textos fixos de sempre.
  orcamentos: {
    titulo: "Orçamentos",
    subtitulo: "Gerencie seus orçamentos e propostas comerciais",
    configurarLayout: "Configurar layout de impressão",
    novoOrcamento: "Novo Orçamento",
    indicadores: {
      total: "Total de Orçamentos",
      pendentes: "Pendentes",
      aprovados: "Aprovados",
      valorAprovado: "Valor Aprovado",
    },
    // Status de um orçamento (selo e lista de troca). Expirado = pendente com a validade vencida.
    status: {
      pendente: "Pendente",
      aprovado: "Aprovado",
      rejeitado: "Rejeitado",
      expirado: "Expirado",
      convertido: "Convertido",
    },
    filtros: {
      busca: "Buscar por número, cliente ou telefone...",
      buscaRotulo: "Buscar orçamentos",
      statusRotulo: "Filtrar por status",
      todosStatus: "Todos os status",
      statusPlural: {
        pendente: "Pendentes",
        expirado: "Expirados",
        aprovado: "Aprovados",
        convertido: "Convertidos",
        rejeitado: "Rejeitados",
      },
      dataInicial: "Data inicial (criação)",
      dataFinal: "Data final (criação)",
      ate: "até",
      limparFiltros: "Limpar filtros",
      encontrados_zero: "Nenhum orçamento encontrado",
      encontrados_one: "{{count}} orçamento encontrado",
      encontrados_other: "{{count}} orçamentos encontrados",
    },
    tabela: {
      colunas: {
        numero: "Número",
        cliente: "Cliente",
        itens: "Itens",
        valorTotal: "Valor Total",
        validade: "Validade",
        status: "Status",
        data: "Data",
        acoes: "Ações",
      },
      itens_zero: "{{count}} itens",
      itens_one: "{{count}} item",
      itens_other: "{{count}} itens",
      // Embaixo da Validade e da Data; contados em dias de calendário de Brasília.
      hoje: "Hoje",
      vencidoHa_zero: "Hoje",
      vencidoHa_one: "Vencido há {{count}} dia",
      vencidoHa_other: "Vencido há {{count}} dias",
      venceEm_zero: "Hoje",
      venceEm_one: "Em {{count}} dia",
      venceEm_other: "Em {{count}} dias",
      criadoHa_zero: "Hoje",
      criadoHa_one: "Há {{count}} dia",
      criadoHa_other: "Há {{count}} dias",
      alterarStatus: "Alterar status do orçamento {{numero}}",
      acoesRotulo: "Ações do orçamento {{numero}}",
      // Menu de ações: os mesmos itens e condições da tabela de sempre (TabelaOrcamentos).
      acoes: {
        visualizar: "Visualizar",
        imprimir: "Imprimir PDF",
        editar: "Editar",
        aprovar: "Aprovar",
        rejeitar: "Rejeitar",
        converterOS: "Converter em OS",
        converterVenda: "Converter em Venda",
        reabrir: "Reabrir",
        excluir: "Excluir",
      },
      // Confirmação de exclusão: LETRA POR LETRA a da página (Orcamentos.tsx).
      exclusao: {
        titulo: "Confirmar exclusão",
        texto: "Tem certeza que deseja excluir o orçamento <b>{{numero}}</b>? Esta ação não pode ser desfeita.",
        cancelar: "Cancelar",
        confirmar: "Excluir",
      },
      vazioTitulo: "Nenhum orçamento cadastrado",
      vazioTexto: "Clique em \"Novo Orçamento\" para começar",
      semResultadoTitulo: "Nenhum orçamento encontrado",
      semResultadoTexto: "Tente outra busca ou limpe os filtros.",
      exibindo_zero: "Nenhum orçamento para exibir",
      exibindo_one: "Exibindo {{inicio}} a {{fim}} de {{count}} orçamento",
      exibindo_other: "Exibindo {{inicio}} a {{fim}} de {{count}} orçamentos",
      paginacao: "Páginas da lista de orçamentos",
      anterior: "Página anterior",
      proxima: "Próxima página",
      pagina: "Página {{numero}}",
      porPagina: "{{quantidade}} por página",
      porPaginaRotulo: "Orçamentos por página",
    },
    // Enviar o orçamento pelo WhatsApp (linha da tabela, cartão do celular e Visualizar).
    // Usado em qualquer largura de tela, não só no computador.
    whatsapp: {
      botao: "Enviar por WhatsApp",
      botaoRotulo: "Enviar o orçamento {{numero}} por WhatsApp",
      titulo: "Enviar orçamento {{numero}}",
      descricao: "A mensagem abaixo vai junto com o PDF do orçamento.",
      telefone: "WhatsApp do cliente",
      telefonePlaceholder: "(00) 00000-0000",
      telefoneAjudaCadastro: "Número do orçamento. Se mudar aqui, vale só para este envio.",
      telefoneAjudaVazio: "O orçamento não tem telefone. Digite o número (vale só para este envio) ou deixe em branco para escolher o contato no WhatsApp.",
      telefoneInvalido: "Número incompleto. Use DDD + número.",
      previa: "Mensagem",
      compartilhar: "Compartilhar PDF e mensagem",
      soMensagem: "Abrir só a conversa (sem PDF)",
      abrirEBaixar: "Abrir WhatsApp e baixar o PDF",
      preparandoPdf: "Preparando o PDF...",
      pdfBaixado: "PDF baixado: anexe na conversa",
      erroPdf: "Não foi possível gerar o PDF. A conversa abre só com a mensagem.",
      erroCompartilhar: "Não foi possível compartilhar. Tente Abrir só a conversa.",
      popupBloqueado: "O navegador bloqueou a nova aba. Permita pop-ups e tente de novo.",
      cancelar: "Cancelar",
      // Texto da mensagem (Fase 1: fixo). Variáveis: nome, numero, quantidade, descricao, valor, data, count, loja.
      // *texto* = negrito no WhatsApp.
      mensagem: {
        saudacaoNome: "Olá, {{nome}}! Tudo bem?",
        saudacao: "Olá! Tudo bem?",
        abertura: "Segue o orçamento nº {{numero}}:",
        item: "• {{descricao}}: {{valor}}",
        itemQuantidade: "• {{quantidade}}x {{descricao}}: {{valor}}",
        maisItens_one: "+ {{count}} item",
        maisItens_other: "+ {{count}} itens",
        desconto: "Desconto: {{valor}}",
        total: "*Total: {{valor}}*",
        validadeData: "Válido até {{data}}.",
        validadeDias_one: "Válido por {{count}} dia.",
        validadeDias_other: "Válido por {{count}} dias.",
        convite: "Para aprovar, é só responder esta mensagem. Qualquer dúvida, estamos à disposição.",
        assinatura: "{{loja}}",
      },
    },
  },
  // Recibo Legal de compra (Origem de Dispositivos e Dispositivos): gerar de novo com as fotos atuais.
  reciboLegal: {
    gerando: "Gerando recibo...",
    gerandoBotao: "Gerando...",
    gerado: "Recibo gerado",
    falhasFotos_zero: "Todas as fotos carregaram",
    falhasFotos_one: "{{count}} de {{total}} fotos não carregou",
    falhasFotos_other: "{{count}} de {{total}} fotos não carregaram",
    falhasDocumentos_zero: "Os documentos carregaram",
    falhasDocumentos_one: "{{count}} de {{total}} imagens do documento não carregou",
    falhasDocumentos_other: "{{count}} de {{total}} imagens do documento não carregaram",
    fotosIgnoradas: "Só as {{max}} primeiras fotos entram no recibo",
    anteriorGuardado: "O recibo anterior continua guardado",
    gerar: "Gerar recibo",
    gerarNovo: "Gerar novo recibo",
    gerarNovoFotos: "Gerar novo recibo (fotos atuais)",
    baixarAtual: "Baixar recibo atual",
    avisoEdicao: "O PDF já gerado não muda sozinho. Depois de salvar, use Gerar novo recibo para incluir as fotos atuais.",
    erros: {
      termo_nao_atualizado: "O recibo foi salvo, mas não foi possível vinculá-lo à compra. O recibo anterior continua valendo.",
    },
  },
  // DialogHistoricoVendas (lista de Produtos e "Mais vendidos" do Dashboard).
  historicoVendas: {
    verVendas: "Ver vendas",
    voltar: "Voltar",
    titulo: "Histórico de vendas — {{nome}}",
    descricao: "Pela data da venda, no horário de Brasília. Vendas canceladas não entram.",
    unidades: "Unidades vendidas",
    valorTotal: "Valor total vendido",
    lucro: "Lucro",
    primeira: "Primeira venda",
    ultima: "Última venda",
    semCusto_zero: "{{count}} vendas sem custo registrado ficaram fora do lucro.",
    semCusto_one: "{{count}} venda sem custo registrado ficou fora do lucro.",
    semCusto_other: "{{count}} vendas sem custo registrado ficaram fora do lucro.",
    semPermissao: "Sem permissão para ver este valor",
    lista: "Vendas do item",
    vazio: "Nenhuma venda deste item ainda.",
    semCliente: "Sem cliente",
    clienteIndisponivel: "Cliente não disponível",
    un: "{{quantidade}} un.",
    os: "OS {{numero}}",
    carregarMais: "Carregar mais ({{restantes}} restantes)",
    usadoEmOS: "Usado em OS: {{quantidade}} un.",
    usadoEmOSAjuda: "Estes itens não entram nos totais acima, porque o valor já faz parte da ordem de serviço.",
    listaOS: "Usos em ordens de serviço",
    erro: "Não foi possível carregar o histórico de vendas.",
    tentarDeNovo: "Tentar de novo",
  },
  // Venda avulsa e serviço avulso com funcionário (campo, listas e Equipe).
  avulsos: {
    funcionario: "Funcionário (comissão)",
    nenhum: "Nenhum funcionário",
    inativo: "{{nome}} (inativo)",
    comissaoDe: "Comissão: {{nome}}",
    vendaAvulsa: "Venda avulsa",
    servicoAvulso: "Serviço avulso",
    editarTitulo: "Funcionário do serviço avulso",
    editarDescricao: "Quem recebe a comissão deste serviço. O valor segue a regra que já está no cadastro do funcionário.",
    cancelar: "Cancelar",
    salvar: "Salvar",
    salvando: "Salvando...",
    salvo: "Funcionário atualizado!",
    erroSalvar: "Não foi possível alterar o funcionário",
    tituloPerfil: "Vendas e serviços avulsos",
    valor: "Valor",
    comissao: "Comissão",
    incluidos_zero: "Inclui {{count}} avulsos: {{comissao}} de comissão",
    incluidos_one: "Inclui {{count}} avulso: {{comissao}} de comissão",
    incluidos_other: "Inclui {{count}} avulsos: {{comissao}} de comissão",
    semTipo: "O nome deste serviço não corresponde a nenhum Tipo de Serviço com comissão deste funcionário.",
    ambiguo: "O nome deste serviço corresponde a mais de um Tipo de Serviço, com comissões diferentes.",
  },
} as const;

export default comum;
