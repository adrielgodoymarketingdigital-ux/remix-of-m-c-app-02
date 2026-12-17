// Monta os dados da empresa para o emissor a partir de fiscal_config (regime, CNAE,
// IBGE) e de configuracoes_loja da matriz (CNPJ, razão social, endereço). Pura:
// devolve os dados ou a lista do que falta, para a tela mostrar antes de qualquer
// chamada ao emissor.
import type { DadosEmpresa, RegimeTributario } from "../_shared/fiscal/provedor.ts";

const REGIMES: RegimeTributario[] = ["mei", "simples_nacional", "lucro_presumido", "lucro_real"];

type Linha = Record<string, unknown>;

const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const soDigitos = (v: unknown) => texto(v).replace(/\D/g, "");

export type ResultadoMontagem = { ok: true; dados: DadosEmpresa } | { ok: false; faltando: string[] };

export function montarDadosEmpresa(config: Linha, loja: Linha | null): ResultadoMontagem {
  const faltando: string[] = [];
  const l = loja ?? {};

  const razaoSocial = texto(l.razao_social);
  if (!razaoSocial) faltando.push("Razão social (Configurações › Dados da loja)");

  // Perfil da loja em CPF: nota fiscal exige CNPJ. Nunca lê a coluna cpf, e o cnpj
  // antigo que tenha ficado na linha não vale enquanto o perfil estiver em CPF.
  const perfilCpf = texto(l.tipo_documento) === "cpf";
  const cnpj = perfilCpf ? "" : soDigitos(l.cnpj);
  if (perfilCpf) faltando.push("CNPJ: para emitir nota fiscal é preciso ter CNPJ (o perfil da loja está como CPF)");
  else if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) faltando.push("CNPJ com 14 dígitos (Configurações › Dados da loja)");

  const regime = texto(config.regime_tributario) as RegimeTributario;
  if (!REGIMES.includes(regime)) faltando.push("Regime tributário (Configurações › Fiscal)");

  const ibge = texto(config.codigo_ibge_municipio);
  if (!/^\d{7}$/.test(ibge)) faltando.push("Código IBGE do município (Configurações › Fiscal)");

  if (faltando.length > 0) return { ok: false, faltando };

  const uf = texto(l.estado);
  const cnae = soDigitos(config.cnae);
  const cep = soDigitos(l.cep);
  return {
    ok: true,
    dados: {
      nomeFantasia: texto(l.nome_loja) || razaoSocial,
      razaoSocial,
      cnpj,
      regime,
      inscricaoEstadual: texto(l.inscricao_estadual) || null,
      inscricaoMunicipal: texto(l.inscricao_municipal) || null,
      email: texto(l.email) || null,
      cnae: cnae.length === 7 ? cnae : null,
      endereco: {
        codigoIbge: ibge,
        uf: /^[A-Za-z]{2}$/.test(uf) ? uf.toUpperCase() : null,
        logradouro: texto(l.logradouro) || texto(l.endereco) || null,
        numero: texto(l.numero) || null,
        complemento: texto(l.complemento) || null,
        bairro: texto(l.bairro) || null,
        cep: cep || null,
      },
    },
  };
}
