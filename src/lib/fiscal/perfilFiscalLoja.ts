/**
 * Perfil fiscal DA LOJA (fase 6): regras puras do formulário e do resumo para o
 * contador. Copiar um modelo traz CFOP, CSOSN e PIS/COFINS como sugestão; origem
 * e alíquota de crédito ficam vazias e nada vale sem a confirmação do dono. O
 * banco confere tudo de novo.
 *
 * Sem imports "@/": testado com node --test (perfilFiscalLoja.test.ts).
 */
import {
  camposFaltandoPerfil,
  CSOSN_COM_CREDITO,
  CSOSN_COM_ST,
  type FaltaPerfil,
  type PerfilTributarioLinha,
} from "./notaProdutosOS.ts";

/** Linha da tabela que a tela usa (da loja ou modelo global). */
export interface PerfilFiscal extends PerfilTributarioLinha {
  nome: string;
  descricao: string | null;
}

export interface FormPerfilFiscal {
  nome: string;
  cfop: string;
  csosn_cst: string;
  origem: string;
  pis_cofins: string;
  /** Com ponto decimal, como o InputDecimal entrega. */
  aliquota_credito_sn: string;
}

export const FORM_PERFIL_VAZIO: FormPerfilFiscal = {
  nome: "", cfop: "", csosn_cst: "", origem: "", pis_cofins: "", aliquota_credito_sn: "",
};

const txt = (v: unknown): string => (v === null || v === undefined ? "" : String(v)).trim();

export const formDoPerfil = (p: PerfilFiscal): FormPerfilFiscal => ({
  nome: txt(p.nome),
  cfop: txt(p.cfop),
  csosn_cst: txt(p.csosn_cst),
  origem: txt(p.origem),
  pis_cofins: txt(p.pis_cofins),
  aliquota_credito_sn: txt(p.aliquota_credito_sn),
});

/** "Usar este modelo": nome, CFOP, CSOSN e PIS/COFINS. Origem e alíquota a loja informa. */
export const formDoModelo = (m: PerfilFiscal): FormPerfilFiscal => ({
  ...FORM_PERFIL_VAZIO, nome: txt(m.nome), cfop: txt(m.cfop), csosn_cst: txt(m.csosn_cst), pis_cofins: txt(m.pis_cofins),
});

export const pedeAliquota = (csosn: string | null | undefined): boolean => CSOSN_COM_CREDITO.includes(txt(csosn));

/** Perfil com ICMS-ST a recolher: pede os valores no item e o aviso na tela. */
export const envolveSt = (csosn: string | null | undefined): boolean => CSOSN_COM_ST.includes(txt(csosn));

/** O que vai para o banco. */
export interface DadosPerfilFiscal {
  nome: string;
  cfop: string | null;
  csosn_cst: string | null;
  origem: string | null;
  pis_cofins: string | null;
  aliquota_credito_sn: number | null;
}

export type ErroCampoPerfil = "nome" | Exclude<FaltaPerfil, "confirmacao" | "csosn_nao_aceito" | "pis_cofins_nao_aceito">;

/**
 * Confirmado: tudo obrigatório. Sem confirmar, dá para guardar pela metade, mas
 * o que estiver preenchido precisa estar no formato.
 */
export function validarPerfilFiscal(f: FormPerfilFiscal, confirmado: boolean):
  | { ok: true; dados: DadosPerfilFiscal }
  | { ok: false; erros: ErroCampoPerfil[] } {
  const credito = pedeAliquota(f.csosn_cst);
  const bruta = f.aliquota_credito_sn.trim().replace(",", ".");
  const dados: DadosPerfilFiscal = {
    nome: f.nome.trim(),
    cfop: txt(f.cfop) || null,
    csosn_cst: txt(f.csosn_cst) || null,
    origem: txt(f.origem) || null,
    pis_cofins: txt(f.pis_cofins) || null,
    // CSOSN sem crédito nunca guarda alíquota.
    aliquota_credito_sn: credito && bruta !== "" ? Number(bruta) : null,
  };
  const vazio: Record<string, boolean> = {
    cfop: !dados.cfop, csosn: !dados.csosn_cst, origem: !dados.origem, pis_cofins: !dados.pis_cofins,
    aliquota_credito: dados.aliquota_credito_sn === null,
  };
  const erros: ErroCampoPerfil[] = [];
  if (!dados.nome) erros.push("nome");
  const faltas = camposFaltandoPerfil({ ...dados, regime_tributario: null, uf: null, tipo_item: "produto" });
  for (const c of faltas) if (confirmado || !vazio[c]) erros.push(c as ErroCampoPerfil);
  return erros.length > 0 ? { ok: false, erros } : { ok: true, dados };
}

/** 1.25 -> "1,25" (sem zeros à direita). */
export const textoAliquota = (v: number | string | null | undefined): string =>
  txt(v) === "" ? "" : String(Number(v)).replace(".", ",");

export interface RotulosResumo {
  titulo: string;
  cfop: string;
  csosn: string;
  origem: string;
  pisCofins: string;
  aliquota: string;
  aPreencher: string;
  rodape: string;
}

/** Texto curto para o contador: SÓ os campos do perfil. Nenhum dado de cliente, OS ou loja entra aqui. */
export function resumoParaContador(p: PerfilFiscal, r: RotulosResumo): string {
  const linha = (rotulo: string, v: string) => `${rotulo}: ${v || r.aPreencher}`;
  const aliquota = textoAliquota(p.aliquota_credito_sn);
  return [
    `${r.titulo}: ${txt(p.nome)}`,
    linha(r.cfop, txt(p.cfop)),
    linha(r.csosn, txt(p.csosn_cst)),
    linha(r.origem, txt(p.origem)),
    linha(r.pisCofins, txt(p.pis_cofins)),
    ...(pedeAliquota(p.csosn_cst) ? [linha(r.aliquota, aliquota && `${aliquota}%`)] : []),
    r.rodape,
  ].join("\n");
}
