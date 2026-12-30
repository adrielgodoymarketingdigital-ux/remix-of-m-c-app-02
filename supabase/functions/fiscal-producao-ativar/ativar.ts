// Fluxo de fiscal-producao-ativar (D3, Entrega B), com dependências injetadas.
//
// Recebe multipart/form-data: certificado (.pfx), senha e, na ativação, serie,
// proximo_numero e confirmar_nota_real = "true". Nada de CNPJ nem de id de empresa:
// os dois vêm do banco, pelo usuário do token.
//
// ATIVAR (config em homologação), nesta ordem:
//   1. só o dono liberado (ou, para RENOVAR, com a empresa real já ativa); nunca o admin (a titular é configurada à mão)
//   2. freio, liberação da produção e termos (as mesmas travas da emissão), cadastro
//      completo e secrets: antes do .pfx, para ninguém usar isto como testador de senhas
//   3. confere o .pfx aqui dentro (limite de tentativas; iterações limitadas): senha,
//      validade e CNPJ igual ao do cadastro
//   4. o CNPJ não pode ser o da titular nem já existir na conta da Spedy
//   5. reserva a vaga ou retoma a que já é da loja (trava no banco, código novo)
//   6. marca "vou criar" e cria a empresa em PRODUÇÃO
//   7. grava o id e a chave cifrada (v2:producao) ANTES de qualquer outra coisa
//   8. configura a NFS-e (série e próximo número) e relê
//   9. envia o certificado (tipo "own") e relê
//  10. só então marca ativa (o banco confere tudo de novo) e a loja vai a produção
// RENOVAR (loja já ativa): 1, 3 (CNPJ igual ao CONGELADO) e 9. Não gasta vaga, não
//   mexe em série/número e funciona com o freio puxado, a loja bloqueada ou o plano vencido: sem
//   certificado válido o dono não consegue nem cancelar.
//
// Falhas:
//   até o passo 5           nada foi gasto
//   6, recusa certa         vaga devolvida na hora
//   6 ou 7, sem certeza     vaga INCERTA: o dono nunca repete sozinho
//   8 a 10                  a empresa fica salva; repetir continua dali, sem criar outra
//   a função caiu           o prazo da tentativa vence (5 min) e o banco decide: antes
//                           da marca retoma; depois da marca, incerta
//
// VAGA INCERTA, resolvida à mão pelo admin (o MecApp não exclui empresa):
//   a chave de cada empresa fica visível no painel da Spedy (Minha empresa > CNPJ da
//   filha > credencial de API), mas ninguém a digita no MecApp. O admin confere no
//   painel da Spedy: a empresa não existe -> digita DEVOLVER no painel do MecApp;
//   existe, ficou sem chave aqui e NENHUMA nota foi emitida -> exclui a empresa à mão
//   no painel da Spedy e digita DEVOLVER; existe com nota emitida -> não exclui.
//
// Certificado, senha e chaves: só em memória, nunca em log, Error ou resposta.
import {
  comTratamento,
  hojeBrasilia,
  json,
  lerSegredo,
  type Linha,
  MARCADOR_TITULAR,
  MSG,
} from "../_shared/fiscal/acesso.ts";
import { cifrarProducao, ErroCifra } from "../_shared/fiscal/cifra.ts";
import { type NumeracaoNfse, validarNumeracao } from "../_shared/fiscal/configurarNfseProducao.ts";
import { type DadosPfx, ErroPfx, lerPfx } from "../_shared/fiscal/lerPfx.ts";
import { autenticarOuEmpresaAtiva, type DependenciasNfse, lerMatrizNfse } from "../_shared/fiscal/nfseAcesso.ts";
import { pendenciasNfse } from "../_shared/fiscal/nfseRegras.ts";
import { chaveDaLojaEmProducao, conferirLiberacaoDono, type EmpresaProducao, MSG_PRODUCAO } from "../_shared/fiscal/producaoLoja.ts";
import { ErroProvedor, statusDoCertificado } from "../_shared/fiscal/provedor.ts";
import { erroProvedor } from "../_shared/fiscal/spedy.ts";
import type { ProvedorEmpresaProducao } from "../_shared/fiscal/spedyEmpresaProducao.ts";
import { abrirTentativa } from "../_shared/fiscal/tentativasSenha.ts";
import { lerFormularioCertificado } from "../fiscal-certificado-enviar/enviarCertificado.ts";
import { montarDadosEmpresa } from "../fiscal-empresa-criar/montarDados.ts";
import type { BancoAtivacao, ResultadoInicio, Tentativa } from "./banco.ts";

export interface Dependencias extends DependenciasNfse {
  /** Adaptador da URL de PRODUÇÃO (criarSpedyEmpresaProducao). */
  provedor: ProvedorEmpresaProducao;
  banco: BancoAtivacao;
  /** Grava e relê série e próximo número na empresa real. */
  configurarNfse: (empresaId: string, n: NumeracaoNfse) => Promise<void>;
  /** Relógio em ms (só os testes trocam). */
  relogio?: () => number;
}

/** Passou disso, não começa etapa nova: responde "repita" antes de a plataforma derrubar a função. */
export const TEMPO_MAXIMO_MS = 90_000;

const REPITA = "A empresa da sua loja já está guardada: envie o certificado de novo para continuar de onde parou.";
export const MSG_ATIVAR = {
  soDono: "A ativação por aqui é só para lojas. A empresa titular é configurada à mão.",
  naoConfigurada: "A nota fiscal real não está configurada no servidor. Fale com o suporte.",
  faltando: "Antes de ativar a nota real, complete os dados da loja.",
  confirmar: "Confirme que quer ativar a emissão de notas reais.",
  numeracao: "Informe a série (até 5 números) e o próximo número da nota, a partir de 1.",
  cnpjTitular: "Este CNPJ não pode ser ativado por aqui. Fale com o suporte.",
  cnpjNaSpedy: "Já existe uma empresa com este CNPJ no emissor. Fale com o suporte. Nada foi criado.",
  conferencia: "Não foi possível conferir o CNPJ no emissor agora. Nada foi criado. Tente de novo em instantes.",
  recusada: "Nada foi criado e a vaga não foi gasta.",
  incerta: "Não deu para confirmar se a empresa foi criada no emissor. Não tente de novo: fale com o suporte para conferir.",
  repita: REPITA,
  demorou: `A ativação está demorando mais que o normal. ${REPITA}`,
  configuracao: `Não foi possível gravar a série e o número no emissor. ${REPITA}`,
  certificado: `O emissor não aceitou o certificado agora. ${REPITA}`,
  certificadoSemLeitura: "O certificado foi enviado, mas o emissor ainda não confirmou. Espere alguns minutos e envie de novo.",
  mudou: "A liberação ou o CNPJ da loja mudou durante a ativação. Fale com o suporte.",
  renovacao: "Não foi possível trocar o certificado agora. Tente de novo em instantes.",
} as const;

const RECUSAS: Partial<Record<ResultadoInicio, { status: number; motivo: string; error: string }>> = {
  em_andamento: { status: 409, motivo: "em_andamento", error: "Já existe uma ativação em andamento. Espere cinco minutos e atualize a página." },
  incerta: { status: 409, motivo: "vaga_incerta", error: MSG_ATIVAR.incerta },
  nao_liberada: { status: 409, motivo: "producao_nao_liberada", error: MSG_PRODUCAO.naoLiberada },
  cnpj_diferente: { status: 409, motivo: "cnpj_diferente", error: "O CNPJ não é o mesmo que foi liberado para nota real. Fale com o suporte." },
  cnpj_em_uso: { status: 409, motivo: "cnpj_em_uso", error: "Este CNPJ já está ativado em outra conta do MecApp. Fale com o suporte." },
  sem_vaga: { status: 409, motivo: "sem_vaga", error: "Não há vaga para ativar novas lojas agora. Fale com o suporte. Nada foi cobrado nem criado." },
};

export function criarHandler(deps: Dependencias) {
  const log = deps.log ?? (() => {});
  const hoje = deps.hoje ?? hojeBrasilia;
  const relogio = deps.relogio ?? Date.now;

  /** A linha da loja que ainda ocupa vaga, ou null. */
  const lerLinha = async (userId: string, configId: string): Promise<Linha | null> => {
    const r = await deps.db.from("fiscal_empresas_producao")
      .select("id,config_id,user_id,cnpj,estado,spedy_company_id,api_key_cifrada,criacao_iniciada_em")
      .eq("user_id", userId).eq("config_id", configId).in("estado", ["reservada", "incerta", "ativa"]).maybeSingle();
    if (r.error) throw new Error("fiscal_empresas_producao indisponível");
    return (r.data as Linha | null) ?? null;
  };

  return comTratamento("fiscal-producao-ativar", deps, async (req) => {
    const inicio = relogio();
    // 1
    const acesso = await autenticarOuEmpresaAtiva(req, deps);
    const { userId } = acesso;
    if (acesso.papel !== "dono") return json({ error: MSG_ATIVAR.soDono, motivo: "so_dono" }, 403);
    const { config, ambiente } = await lerMatrizNfse(deps, userId);
    const configId = String(config.id);
    if ((await lerSegredo(deps, configId))?.api_key_cifrada === MARCADOR_TITULAR) {
      return json({ error: MSG_ATIVAR.soDono, motivo: "so_dono" }, 403);
    }
    const linha = await lerLinha(userId, configId);
    const renovando = ambiente === "producao";
    // Em produção sem empresa própria ativa: configurada à mão, não é assunto daqui.
    if (renovando !== (linha?.estado === "ativa")) return json({ error: MSG_PRODUCAO.semEmpresa, motivo: "producao_sem_empresa" }, 409);

    // 2
    if (!deps.chaveTitular().trim() || !deps.titularId().trim()) {
      log("produção sem secrets configurados", { configId });
      return json({ error: MSG_ATIVAR.naoConfigurada, motivo: "producao_nao_configurada" }, 500);
    }
    let mestra: CryptoKey;
    try {
      mestra = await deps.chaveMestra();
    } catch (err) {
      if (err instanceof ErroCifra) return json({ error: MSG.cifraServidor }, 500);
      throw err;
    }
    const liberada = async () => await conferirLiberacaoDono(deps, deps.producao?.loja, userId);
    let montagem: ReturnType<typeof montarDadosEmpresa> | null = null;
    if (!renovando) {
      const l = await liberada();
      if (!l.ok) {
        log("ativação recusada", { configId, motivo: l.motivo });
        return json({ error: l.error, motivo: l.motivo }, l.status);
      }
      const loja = await deps.db.from("configuracoes_loja").select("*").eq("user_id", userId).is("empresa_id", null)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (loja.error) throw new Error("configuracoes_loja indisponível");
      montagem = montarDadosEmpresa(config, (loja.data as Linha | null) ?? null);
      // Em produção o dono não muda mais os códigos: o que a emissão exige tem de estar pronto agora.
      const pendencias = pendenciasNfse({ ...config, spedy_company_id: "x", certificado_status: "valido", certificado_validade: null }, hoje());
      const faltando = [...new Set([...(montagem.ok ? [] : montagem.faltando), ...pendencias])];
      if (faltando.length > 0) return json({ error: MSG_ATIVAR.faltando, motivo: "dados_pendentes", faltando }, 400);
    }

    // 3
    const lido = await lerFormularioCertificado(req);
    if (lido instanceof Response) return lido;
    const { arquivo, senha, form } = lido;
    const numeracao = validarNumeracao(form.get("serie"), form.get("proximo_numero"));
    if (!renovando) {
      if (!numeracao) return json({ error: MSG_ATIVAR.numeracao, motivo: "numeracao" }, 400);
      if (form.get("confirmar_nota_real") !== "true") return json({ error: MSG_ATIVAR.confirmar, motivo: "confirmacao" }, 400);
    }
    const tentativa = await abrirTentativa(deps, { ...acesso, ambiente: "producao" });
    if (!tentativa.ok) return json({ error: tentativa.error, motivo: tentativa.motivo }, tentativa.status);
    const bytes = new Uint8Array(await arquivo.arrayBuffer());
    let pfx: DadosPfx;
    try {
      pfx = lerPfx(bytes, senha);
      await tentativa.concluir(null);
    } catch (err) {
      if (!(err instanceof ErroPfx)) throw err;
      await tentativa.concluir(erroProvedor(err.motivo === "senha" ? "senha_certificado" : "certificado_invalido", false));
      log("certificado recusado na conferência", { configId, motivo: err.motivo });
      return json({ error: err.message, motivo: `certificado_${err.motivo}` }, 400);
    }
    const recusaCert = (motivo: "certificado_vencido" | "certificado_outro_cnpj") => {
      log("certificado recusado na conferência", { configId, motivo });
      return json({ error: erroProvedor(motivo, false).message, motivo }, 400);
    };
    if (pfx.validade < hoje()) return recusaCert("certificado_vencido");
    const cnpjEsperado = renovando ? String(linha?.cnpj ?? "") : montagem?.ok ? montagem.dados.cnpj : "";
    if (!cnpjEsperado || pfx.cnpj !== cnpjEsperado) return recusaCert("certificado_outro_cnpj");

    // 4 (só quando a empresa ainda pode ser criada nesta chamada)
    const vaiCriar = !renovando && (!linha || (linha.estado === "reservada" && !linha.spedy_company_id && !linha.criacao_iniciada_em));
    if (vaiCriar) {
      try {
        if ((await deps.provedor.lerEmpresaTitular(deps.titularId())).cnpj === pfx.cnpj) {
          return json({ error: MSG_ATIVAR.cnpjTitular, motivo: "cnpj_titular" }, 409);
        }
        if (await deps.provedor.existeCnpj(pfx.cnpj)) {
          log("CNPJ já existe na conta do emissor; nada foi criado", { configId });
          return json({ error: MSG_ATIVAR.cnpjNaSpedy, motivo: "cnpj_na_spedy" }, 409);
        }
      } catch (err) {
        if (!(err instanceof ErroProvedor)) throw err;
        log("conferência do CNPJ no emissor falhou; nada foi criado", { configId, motivo: err.motivo, status: err.status });
        return json({ error: MSG_ATIVAR.conferencia, motivo: "conferencia" }, 502);
      }
      // O emissor pode ter demorado: freio, liberação e termos de novo, colados na reserva.
      const l = await liberada();
      if (!l.ok) return json({ error: l.error, motivo: l.motivo }, l.status);
    }

    // 5
    const t = await deps.banco.iniciar(userId, configId, pfx.cnpj);
    const recusada = RECUSAS[t.resultado];
    if (recusada) {
      log("ativação recusada", { configId, motivo: recusada.motivo });
      return json({ error: recusada.error, motivo: recusada.motivo }, recusada.status);
    }
    const vagaId = String(t.vagaId);
    const codigo = String(t.codigo);
    try {
      // O estado mudou entre a leitura e a reserva (outra aba): recomeça com tudo conferido.
      if ((t.resultado === "criar") !== vaiCriar || (t.resultado === "renovar") !== renovando) {
        return json({ error: RECUSAS.em_andamento!.error, motivo: "em_andamento" }, 409);
      }
      return await continuar(t);
    } finally {
      // Falhou: o prazo da tentativa vence sozinho em 5 minutos.
      await deps.banco.encerrar(vagaId, codigo).catch(() => log("tentativa não encerrada", { configId }));
    }

    async function continuar(t: Tentativa): Promise<Response> {
      let empresa: { id: string; chave: string };
      if (t.resultado === "criar") {
        const criada = await criar();
        if (criada instanceof Response) return criada;
        empresa = criada;
      } else {
        const l = t.resultado === "renovar" ? linha : await lerLinha(userId, configId);
        const e: EmpresaProducao = {
          id: vagaId, configId, userId, companyId: String(t.empresaId), cnpj: pfx.cnpj, chaveCifrada: String(l?.api_key_cifrada ?? ""),
          certificadoValidade: null, certificadoStatus: null,
        };
        empresa = { id: e.companyId, chave: await chaveDaLojaEmProducao(deps, e) };
      }
      const semTempo = () => {
        if (relogio() - inicio <= TEMPO_MAXIMO_MS) return null;
        log("ativação interrompida por tempo", { configId });
        return json({ error: MSG_ATIVAR.demorou, motivo: "repita" }, 503);
      };

      // 8
      if (!renovando) {
        const parar = semTempo();
        if (parar) return parar;
        try {
          await deps.configurarNfse(empresa.id, numeracao!);
        } catch (err) {
          if (!(err instanceof ErroProvedor)) throw err;
          log("NFS-e de produção não configurada", { configId, motivo: err.motivo, status: err.status });
          return json({ error: MSG_ATIVAR.configuracao, motivo: "repita" }, 502);
        }
      }

      // 9
      const parar = semTempo();
      if (parar) return parar;
      try {
        await deps.provedor.enviarCertificado(empresa.id, empresa.chave, { nome: "certificado.pfx", bytes }, senha);
      } catch (err) {
        if (!(err instanceof ErroProvedor)) throw err;
        // "Já cadastrado" não é falha: segue para reler.
        if (err.motivo !== "certificado_ja_cadastrado") {
          log("emissor recusou o certificado", { configId, motivo: err.motivo, status: err.status });
          const doArquivo = err.motivo.startsWith("senha") || err.motivo.startsWith("certificado");
          if (doArquivo) return json({ error: err.message, motivo: err.motivo }, 400);
          return json({ error: renovando ? MSG_ATIVAR.renovacao : MSG_ATIVAR.certificado, motivo: "repita" }, 502);
        }
      }
      let estado;
      try {
        estado = await deps.provedor.lerEmpresa(empresa.id, empresa.chave);
      } catch (err) {
        if (!(err instanceof ErroProvedor)) throw err;
        log("certificado enviado, leitura falhou", { configId, motivo: err.motivo, status: err.status });
        return json({ error: MSG_ATIVAR.certificadoSemLeitura, motivo: "repita" }, 502);
      }
      const cert = estado.certificado;
      const status = statusDoCertificado(cert, hoje());
      const titular = cert?.documentoTitular ?? null;
      // O que vale é o que o emissor mostra: válido, com data e do CNPJ da loja.
      if (status !== "valido" || !cert?.validade || cert.validade < pfx.validade || (titular && titular !== pfx.cnpj.replace(/\D/g, ""))) {
        log("certificado não confirmado pelo emissor", { configId, status });
        return json({ error: MSG_ATIVAR.certificadoSemLeitura, motivo: "repita" }, 502);
      }
      const certificado = { certificado_validade: cert.validade, certificado_status: status };
      const up = await deps.db.from("fiscal_empresas_producao").update(certificado).eq("id", vagaId).eq("reserva_token", codigo);
      if (up.error) throw new Error("certificado de produção não gravado");
      if (renovando) {
        log("certificado de produção trocado", { configId });
        return json({ ativa: true, renovado: true, ...certificado });
      }

      // 10
      if (!(await deps.banco.ativar(vagaId, codigo))) {
        log("ativação recusada no fim", { configId });
        return json({ error: MSG_ATIVAR.mudou, motivo: "mudou" }, 409);
      }
      log("loja ativada em produção", { configId });
      return json({ ativa: true, renovado: false, ...certificado });
    }

    // 6 e 7
    async function criar(): Promise<{ id: string; chave: string } | Response> {
      if (!montagem?.ok) throw new Error("dados da empresa ausentes");
      if (!(await deps.banco.criacaoIniciada(vagaId, codigo))) {
        return json({ error: RECUSAS.em_andamento!.error, motivo: "em_andamento" }, 409);
      }
      const incerta = async (detalhes: Record<string, unknown>) => {
        // Se nem isto gravar, a marca do passo 6 já impede criar de novo.
        await deps.banco.marcarIncerta(vagaId, codigo).catch(() => false);
        log("INTERVENCAO: criação sem certeza; vaga incerta", { configId, vagaId, ...detalhes });
        return json({ error: MSG_ATIVAR.incerta, motivo: "vaga_incerta" }, 502);
      };
      let criada: { id: string; apiKey: string };
      try {
        criada = await deps.provedor.criarEmpresa(montagem.dados);
      } catch (err) {
        if (!(err instanceof ErroProvedor)) return await incerta({ motivo: "inesperado" });
        if (err.resultadoIncerto) return await incerta({ motivo: err.motivo, status: err.status });
        const voltou = await deps.banco.devolver(vagaId, codigo, err.motivo).catch(() => false);
        log("emissor recusou a criação", { configId, motivo: err.motivo, status: err.status, vagaDevolvida: voltou });
        return json({ error: `${err.message} ${MSG_ATIVAR.recusada}`, motivo: "criacao_recusada" }, err.motivo === "validacao" ? 400 : 502);
      }
      let gravou = false;
      try {
        const cifrada = await cifrarProducao(criada.apiKey, mestra, { configId, lojaId: userId, empresaId: criada.id });
        gravou = await deps.banco.gravarEmpresa(vagaId, codigo, criada.id, cifrada);
      } catch {
        gravou = false;
      }
      // O id não é segredo: ajuda o admin a achar a empresa no painel da Spedy.
      if (!gravou) return await incerta({ motivo: "chave_nao_salva", spedyCompanyId: criada.id });
      log("empresa de produção criada", { configId, vagaId });
      return { id: criada.id, chave: criada.apiKey };
    }
  });
}
