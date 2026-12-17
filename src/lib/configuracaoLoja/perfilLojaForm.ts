// Regras do formulário Configurações › Perfil da loja (FormularioPerfilLoja), puras
// para os testes em scripts/testes-perfil-cpf/.
//
// CNPJ (padrão): exatamente as regras de antes (razão social obrigatória, CNPJ com
// min(14) na máscara). CPF: CPF com dígitos verificadores válidos, razão social
// opcional (vira "Nome completo"). O CPF vai para a coluna cpf; a coluna cnpj
// nunca recebe CPF e não é tocada enquanto o perfil está em CPF.
import * as z from "zod";
import type { Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { cpfValido, soDigitosCpf } from "@/lib/cpf";
import type { ConfiguracaoLoja } from "@/types/configuracao-loja";
import type { TipoDocumentoLoja } from "@/lib/documentoLoja";

type Traduzir = (chave: string) => string;

const soDigitos = (valor: string): string => valor.replace(/\D/g, "");

export function criarFormSchemaPerfil(t: Traduzir, tipo: TipoDocumentoLoja) {
  const ehCpf = tipo === "cpf";
  return z.object({
    tipo_documento: z.enum(["cnpj", "cpf"]),
    nome_loja: z.string().min(1, t("perfil.validacao.nomeLoja")),
    razao_social: ehCpf ? z.string().optional() : z.string().min(1, t("perfil.validacao.razaoSocial")),
    cnpj: ehCpf ? z.string().optional() : z.string().min(14, t("perfil.validacao.cnpj")),
    cpf: ehCpf
      ? z.string().refine((v) => cpfValido(v), t("perfil.validacao.cpf"))
      : z.string().optional(),
    cep: z.string().min(8, t("perfil.validacao.cep")),
    logradouro: z.string().min(1, t("perfil.validacao.logradouro")),
    numero: z.string().min(1, t("perfil.validacao.numero")),
    complemento: z.string().optional(),
    bairro: z.string().min(1, t("perfil.validacao.bairro")),
    cidade: z.string().min(1, t("perfil.validacao.cidade")),
    estado: z.string().length(2, t("perfil.validacao.estado")).toUpperCase(),
    telefone: z.string().min(10, t("perfil.validacao.telefone")),
    whatsapp: z.string().optional(),
    email: z.string().email(t("perfil.validacao.email")),
    inscricao_estadual: z.string().optional(),
    inscricao_municipal: z.string().optional(),
    site: z.string().url(t("perfil.validacao.site")).optional().or(z.literal("")),
    horario_funcionamento: z.string().optional(),
    instagram: z.string().optional(),
    facebook: z.string().optional(),
  });
}

export type FormPerfilLoja = z.infer<ReturnType<typeof criarFormSchemaPerfil>>;

/** Resolver do formulário: escolhe o schema pelo tipo_documento do próprio valor (troca CNPJ/CPF sem remontar). */
export function criarResolverPerfil(t: Traduzir): Resolver<FormPerfilLoja> {
  return (valores, contexto, opcoes) =>
    zodResolver(criarFormSchemaPerfil(t, valores.tipo_documento === "cpf" ? "cpf" : "cnpj"))(valores, contexto, opcoes);
}

export function tipoDocumentoInicial(configuracao: Pick<ConfiguracaoLoja, "tipo_documento"> | null | undefined): TipoDocumentoLoja {
  return configuracao?.tipo_documento === "cpf" ? "cpf" : "cnpj";
}

/**
 * O que o "Salvar" grava. CNPJ: o mesmo objeto de antes (cnpj/cep/telefone/whatsapp
 * sem máscara); tipo_documento='cnpj' só vai se a coluna já existe na linha lida
 * (migration aplicada) — assim, publicado antes da migration, quem tem CNPJ salva
 * igual a hoje. CPF: cpf só dígitos + tipo_documento='cpf'; cnpj fica de fora.
 */
export function dadosPerfilParaSalvar(
  data: FormPerfilLoja,
  configuracao: Partial<ConfiguracaoLoja> | null | undefined,
): Partial<ConfiguracaoLoja> {
  const { tipo_documento, cpf, cnpj, ...resto } = data;
  const base: Partial<ConfiguracaoLoja> = {
    ...resto,
    razao_social: resto.razao_social ?? "",
    cep: soDigitos(data.cep),
    telefone: soDigitos(data.telefone),
    whatsapp: data.whatsapp ? soDigitos(data.whatsapp) : undefined,
  };
  if (tipo_documento === "cpf") {
    return { ...base, tipo_documento: "cpf", cpf: soDigitosCpf(cpf) };
  }
  const colunaExiste = !!configuracao && "tipo_documento" in configuracao;
  return {
    ...base,
    cnpj: soDigitos(cnpj ?? ""),
    ...(colunaExiste ? { tipo_documento: "cnpj" as const } : {}),
  };
}
