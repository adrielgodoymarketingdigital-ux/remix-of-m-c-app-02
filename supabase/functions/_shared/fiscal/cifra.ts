// Cifra dos segredos fiscais (X-Api-Key da empresa na Spedy) antes de gravar em
// fiscal_segredos. AES-256-GCM via WebCrypto, IV aleatório de 12 bytes por gravação.
//
// Formato gravado (versionado, para trocar o algoritmo no futuro sem ambiguidade):
//   v1:<iv em base64>:<cifrado+tag em base64>
//
// Contexto (AAD): cada valor é amarrado ao id da linha de fiscal_config. Copiar o
// cifrado de uma loja para outra faz a decifragem falhar (a tag não confere).
//
// Chave de PRODUÇÃO de uma loja (D3) tem formato e contexto próprios:
//   v2:producao:<iv em base64>:<cifrado+tag em base64>
// amarrado ao ambiente, à loja, à fiscal_config e ao id da empresa no emissor
// (cifrarProducao/decifrarProducao). Uma versão nunca abre a outra: trocar o
// rótulo à mão falha, porque o contexto que a tag confere também é outro.
//
// A chave mestra vem SÓ do secret FISCAL_CIPHER_KEY (32 bytes em base64). Faltando
// ou inválida: ErroCifra, e quem chama não grava nem chama o provedor (falha fechada).
// Nunca registrar em log o texto aberto, a chave mestra nem o valor cifrado.

export class ErroCifra extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "ErroCifra";
  }
}

const VERSAO = "v1";
const TAMANHO_IV = 12;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

function deBase64(texto: string) {
  if (!BASE64.test(texto) || texto.length % 4 !== 0) throw new ErroCifra("base64 inválido");
  const bin = atob(texto);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function paraBase64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

const aad = (contexto: string) => new TextEncoder().encode(`mecapp-fiscal:${contexto}`);

/** Importa a chave mestra do secret. Lança ErroCifra se faltar ou não tiver 32 bytes. */
export async function importarChaveMestra(segredoBase64: string | undefined | null): Promise<CryptoKey> {
  const texto = (segredoBase64 ?? "").trim();
  if (!texto) throw new ErroCifra("FISCAL_CIPHER_KEY não configurada");
  let bytes: ReturnType<typeof deBase64>;
  try {
    bytes = deBase64(texto);
  } catch {
    throw new ErroCifra("FISCAL_CIPHER_KEY inválida: não é base64");
  }
  if (bytes.length !== 32) throw new ErroCifra("FISCAL_CIPHER_KEY inválida: precisa ter 32 bytes");
  return await crypto.subtle.importKey("raw", bytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function cifrar(textoAberto: string, chave: CryptoKey, contexto: string): Promise<string> {
  if (!contexto) throw new ErroCifra("contexto obrigatório");
  const iv = crypto.getRandomValues(new Uint8Array(TAMANHO_IV));
  const cifrado = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad(contexto) },
    chave,
    new TextEncoder().encode(textoAberto),
  );
  return `${VERSAO}:${paraBase64(iv)}:${paraBase64(new Uint8Array(cifrado))}`;
}

/** true se o texto tem o formato de um valor cifrado por cifrar() (não prova que decifra). */
export function pareceCifrado(valor: string | null | undefined): boolean {
  return typeof valor === "string" && valor.startsWith(`${VERSAO}:`) && valor.split(":").length === 3;
}

export async function decifrar(valor: string, chave: CryptoKey, contexto: string): Promise<string> {
  const partes = valor.split(":");
  if (partes.length !== 3 || partes[0] !== VERSAO) throw new ErroCifra("formato de cifrado desconhecido");
  const iv = deBase64(partes[1]);
  const dados = deBase64(partes[2]);
  if (iv.length !== TAMANHO_IV) throw new ErroCifra("IV inválido");
  try {
    const aberto = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: aad(contexto) }, chave, dados);
    return new TextDecoder().decode(aberto);
  } catch {
    // Tag não confere: valor adulterado, chave mestra errada ou contexto (loja) errado.
    throw new ErroCifra("não foi possível decifrar (adulterado ou chave errada)");
  }
}

// ---------------------------------------------------------------------------
// v2: chave da empresa de PRODUÇÃO da loja (fiscal_empresas_producao)
// ---------------------------------------------------------------------------

const PREFIXO_PRODUCAO = "v2:producao:";

/** A quem a chave de produção pertence. Tudo vem do banco, nunca da requisição. */
export interface DonoChaveProducao {
  configId: string;
  lojaId: string;
  /** Id da empresa no emissor, na produção. */
  empresaId: string;
}

function aadProducao(d: DonoChaveProducao) {
  if (!d.configId || !d.lojaId || !d.empresaId) throw new ErroCifra("contexto obrigatório");
  // JSON de lista: os três campos nunca se confundem, mesmo com separadores dentro.
  return new TextEncoder().encode(`mecapp-fiscal:v2:${JSON.stringify(["producao", d.configId, d.lojaId, d.empresaId])}`);
}

export async function cifrarProducao(textoAberto: string, chave: CryptoKey, dono: DonoChaveProducao): Promise<string> {
  if (!textoAberto) throw new ErroCifra("chave de produção vazia");
  const iv = crypto.getRandomValues(new Uint8Array(TAMANHO_IV));
  const cifrado = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aadProducao(dono) },
    chave,
    new TextEncoder().encode(textoAberto),
  );
  return `${PREFIXO_PRODUCAO}${paraBase64(iv)}:${paraBase64(new Uint8Array(cifrado))}`;
}

/** Só abre v2:producao, e só com os mesmos config, loja e empresa. Senão ErroCifra. */
export async function decifrarProducao(valor: unknown, chave: CryptoKey, dono: DonoChaveProducao): Promise<string> {
  if (typeof valor !== "string" || !valor.startsWith(PREFIXO_PRODUCAO)) throw new ErroCifra("não é uma chave de produção");
  const partes = valor.slice(PREFIXO_PRODUCAO.length).split(":");
  if (partes.length !== 2) throw new ErroCifra("formato de cifrado desconhecido");
  const iv = deBase64(partes[0]);
  const dados = deBase64(partes[1]);
  if (iv.length !== TAMANHO_IV) throw new ErroCifra("IV inválido");
  const additionalData = aadProducao(dono);
  try {
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData }, chave, dados));
  } catch {
    throw new ErroCifra("não foi possível decifrar (adulterado, de outra loja ou de outro ambiente)");
  }
}
