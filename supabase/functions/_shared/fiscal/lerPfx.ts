// Lê CNPJ e validade de um certificado A1 (.pfx/.p12) DENTRO do servidor, sem falar
// com o emissor: a ativação de produção (Entrega B) confere a senha e o CNPJ antes
// de gastar uma vaga. ENTREGA A: nenhuma Edge Function importa este arquivo ainda.
//
//   - Arquivo, senha e chave privada só em memória. Nada é gravado nem logado, e
//     ErroPfx nunca carrega a mensagem da biblioteca, a senha ou o conteúdo.
//   - Um .pfx escolhe quantas iterações gasta para abrir. Um arquivo malicioso
//     (ou só pesado) travaria a função: as iterações são SOMADAS e recusadas ANTES
//     de qualquer derivação (LIMITE_ITERACOES).
//   - Só o necessário é aberto: confere a senha (MAC) e lê os certificados. A chave
//     privada nunca é decifrada (por isso não usamos pkcs12FromAsn1, que abre tudo).
//   - NÃO prova autenticidade: um certificado autoassinado com o CNPJ certo passa
//     aqui. Quem valida a cadeia ICP-Brasil é o emissor, no envio.
import forge from "https://esm.sh/node-forge@1.5.0";
import { dataBrasilia } from "./spedy.ts";

/** Total de iterações aceito no arquivo inteiro (~1 s). Certificadoras usam de 1 mil a 10 mil. */
export const LIMITE_ITERACOES = 100_000;
const LIMITE_BYTES = 100 * 1024;
const LIMITE_PARTES = 10;

export type MotivoPfx = "senha" | "arquivo" | "pesado" | "sem_cnpj";

const MENSAGEM: Record<MotivoPfx, string> = {
  senha: "A senha do certificado está errada. Confira e tente de novo.",
  arquivo: "Este arquivo não é um certificado digital A1 válido (e-CNPJ).",
  pesado: "Este arquivo usa uma proteção que não conseguimos abrir. Exporte o certificado de novo e tente outra vez.",
  sem_cnpj: "Este certificado não é de empresa (e-CNPJ). Envie o e-CNPJ da loja.",
};

export class ErroPfx extends Error {
  constructor(public readonly motivo: MotivoPfx) {
    super(MENSAGEM[motivo]);
    this.name = "ErroPfx";
  }
}

export interface DadosPfx {
  /** 14 caracteres. */
  cnpj: string;
  /** Vencimento, YYYY-MM-DD no calendário de Brasília. */
  validade: string;
}

type No = forge.asn1.Asn1;

const OID = {
  dados: "1.2.840.113549.1.7.1",
  cifrado: "1.2.840.113549.1.7.6",
  pbes2: "1.2.840.113549.1.5.13",
  pbkdf2: "1.2.840.113549.1.5.12",
  sacoCertificado: "1.2.840.113549.1.12.10.1.3",
  x509: "1.2.840.113549.1.9.22.1",
  san: "2.5.29.17",
  basicConstraints: "2.5.29.19",
  cnpj: "2.16.76.1.3.3",
};

const HASH: Record<string, () => forge.md.MessageDigest> = {
  "1.3.14.3.2.26": () => forge.md.sha1.create(),
  "2.16.840.1.101.3.4.2.1": () => forge.md.sha256.create(),
  "2.16.840.1.101.3.4.2.2": () => forge.md.sha384.create(),
  "2.16.840.1.101.3.4.2.3": () => forge.md.sha512.create(),
};

const falha = (): never => {
  throw new ErroPfx("arquivo");
};
const filhos = (n: No | undefined): No[] => (n && Array.isArray(n.value) ? n.value : falha());
const texto = (n: No | undefined): string => (n && typeof n.value === "string" ? n.value : falha());
const oid = (n: No | undefined): string => forge.asn1.derToOid(texto(n));
/** OCTET STRING, simples ou em pedaços (BER). */
const octetos = (n: No | undefined, prof = 0): string =>
  !n || prof > 4 ? falha() : typeof n.value === "string" ? n.value : n.value.map((x: No) => octetos(x, prof + 1)).join("");
const abrir = (der: string): No => forge.asn1.fromDer(forge.util.createBuffer(der));

function inteiro(n: No | undefined): number {
  const v = texto(n);
  // Mais de 4 bytes já passa de qualquer limite aceitável.
  if (v.length === 0 || v.length > 4) throw new ErroPfx("pesado");
  let r = 0;
  for (let i = 0; i < v.length; i++) r = r * 256 + v.charCodeAt(i);
  if (r < 1) throw new ErroPfx("arquivo");
  return r;
}

/** Iterações do algoritmo de cifra por senha (PBES2 ou PBE do PKCS#12). */
function iteracoesDaCifra(alg: No): number {
  const [id, params] = filhos(alg);
  if (oid(id) !== OID.pbes2) return inteiro(filhos(params)[1]);
  const kdf = filhos(filhos(params)[0]);
  if (oid(kdf[0]) !== OID.pbkdf2) return falha();
  return inteiro(filhos(kdf[1])[1]);
}

interface ParteCifrada {
  alg: No;
  dados: string;
}

/** Extensões de um certificado X.509, lidas direto do ASN.1 (serve para RSA e ECDSA). */
function lerCertificado(der: string): { cnpj: string | null; ac: boolean; vence: Date } {
  const tbs = filhos(filhos(abrir(der))[0]);
  const base = tbs[0]?.tagClass === forge.asn1.Class.CONTEXT_SPECIFIC ? 1 : 0;
  const fim = filhos(tbs[base + 3])[1];
  const vence = fim.type === forge.asn1.Type.UTCTIME ? forge.asn1.utcTimeToDate(texto(fim)) : forge.asn1.generalizedTimeToDate(texto(fim));
  let cnpj: string | null = null;
  let ac = false;
  const ext = tbs.slice(base + 6).find((n) => n.tagClass === forge.asn1.Class.CONTEXT_SPECIFIC && Number(n.type) === 3);
  for (const e of ext ? filhos(filhos(ext)[0]) : []) {
    const partes = filhos(e);
    const id = oid(partes[0]);
    if (id !== OID.san && id !== OID.basicConstraints) continue;
    const valor = filhos(abrir(octetos(partes[partes.length - 1])));
    if (id === OID.basicConstraints) {
      ac = valor[0]?.type === forge.asn1.Type.BOOLEAN && texto(valor[0]) !== "\0";
      continue;
    }
    for (const nome of valor) {
      if (Number(nome.type) !== 0 || !Array.isArray(nome.value) || oid(nome.value[0]) !== OID.cnpj) continue;
      const v = octetos(nome.value[1]).trim().toUpperCase();
      if (/^[0-9A-Z]{12}\d{2}$/.test(v)) cnpj = v;
    }
  }
  return { cnpj, ac, vence };
}

function ler(bytes: Uint8Array, senha: string): DadosPfx {
  if (bytes.length === 0 || bytes.length > LIMITE_BYTES) return falha();
  let bruto = "";
  for (const b of bytes) bruto += String.fromCharCode(b);

  // 1) Só estrutura: nada é derivado nem decifrado até somar as iterações.
  const pfx = filhos(abrir(bruto));
  const seguro = filhos(pfx[1]);
  if (oid(seguro[0]) !== OID.dados || !pfx[2]) return falha();
  const conteudo = octetos(filhos(seguro[1])[0]);
  const mac = filhos(pfx[2]);
  const resumo = filhos(mac[0]);
  const criarHash = HASH[oid(filhos(resumo[0])[0])] ?? falha();
  const iterMac = mac[2] ? inteiro(mac[2]) : 1;

  const partes = filhos(abrir(conteudo));
  if (partes.length > LIMITE_PARTES) return falha();
  const abertas: string[] = [];
  const cifradas: ParteCifrada[] = [];
  let total = iterMac;
  for (const p of partes) {
    const [tipo, corpo] = filhos(p);
    if (oid(tipo) === OID.dados) abertas.push(octetos(filhos(corpo)[0]));
    else if (oid(tipo) === OID.cifrado) {
      const info = filhos(filhos(filhos(corpo)[0])[1]);
      total += iteracoesDaCifra(info[1]);
      cifradas.push({ alg: info[1], dados: octetos(info[2]) });
    }
  }
  if (total > LIMITE_ITERACOES) throw new ErroPfx("pesado");

  // 2) Senha: o MAC confere sem abrir nada.
  const hash = criarHash();
  const sal = forge.util.createBuffer(octetos(mac[1]));
  const chaveMac = forge.pkcs12.generateKey(senha, sal, 3, iterMac, hash.digestLength, criarHash());
  const hmac = forge.hmac.create();
  hmac.start(hash, chaveMac);
  hmac.update(conteudo);
  if (hmac.getMac().getBytes() !== octetos(resumo[1])) throw new ErroPfx("senha");

  // 3) Certificados. Sacos de chave privada são ignorados, nunca decifrados.
  for (const c of cifradas) {
    const [id, params] = filhos(c.alg);
    // PBES2 usa a senha em UTF-8 (senha com acento); o PBE antigo converte sozinho.
    const cifra = forge.pbe.getCipher(oid(id), params, oid(id) === OID.pbes2 ? forge.util.encodeUtf8(senha) : senha);
    cifra.update(forge.util.createBuffer(c.dados));
    if (!cifra.finish()) return falha();
    abertas.push(cifra.output.getBytes());
  }
  const certificados = abertas.flatMap((a) => filhos(abrir(a))).flatMap((saco) => {
    const [tipo, valor] = filhos(saco);
    if (oid(tipo) !== OID.sacoCertificado) return [];
    const cert = filhos(filhos(valor)[0]);
    return oid(cert[0]) === OID.x509 ? [lerCertificado(octetos(filhos(cert[1])[0]))] : [];
  });
  if (certificados.length === 0) return falha();

  // O arquivo costuma trazer a cadeia (ACs): vale o da empresa que vence por último.
  const [meu] = certificados.filter((c) => c.cnpj && !c.ac).sort((a, b) => b.vence.getTime() - a.vence.getTime());
  if (!meu?.cnpj) throw new ErroPfx("sem_cnpj");
  const validade = dataBrasilia(meu.vence.toISOString());
  return validade ? { cnpj: meu.cnpj, validade } : falha();
}

/** Abre o .pfx e devolve CNPJ e validade. Só lança ErroPfx (sem detalhe da biblioteca). */
export function lerPfx(bytes: Uint8Array, senha: string): DadosPfx {
  try {
    return ler(bytes, senha);
  } catch (err) {
    throw err instanceof ErroPfx ? err : new ErroPfx("arquivo");
  }
}
