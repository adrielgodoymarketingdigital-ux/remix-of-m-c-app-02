// deno test supabase/functions/_shared/cpfHmac.test.ts
import { assertEquals, assertMatch, assertNotEquals, assertRejects } from "jsr:@std/assert@1";
import {
  calcularCpfHmac,
  ChaveCpfHmacAusenteError,
  CpfInvalidoParaHmacError,
  lerChaveCpfHmac,
  NOME_CHAVE_CPF_HMAC,
} from "./cpfHmac.ts";

// CPF de exemplo público (dígitos verificadores válidos), não é de cliente.
const CPF = "52998224725";
const CHAVE = "chave-de-teste-chave-de-teste-chave-de-teste-"; // 45 caracteres
const OUTRA_CHAVE = "outra-chave-de-teste-com-32-chars!"; // 34 caracteres
// Referência independente, calculada com:
//   printf 'indicacao-cpf-v1|52998224725' | openssl dgst -sha256 -hmac "<chave>"
const ESPERADO = "57e3ca645fd0573296e53535f7953a170ddfbc37583c0dbb659331ac8ded6a90";
const ESPERADO_OUTRA = "db5b34d4a8cbe7fb8654b44a680f72fc0575ab40fa899a504dced10eb7d75cc4";

async function sha256Hex(texto: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Roda fn com console.* trocado por um gravador; devolve tudo que foi escrito. */
async function semLog(fn: () => Promise<unknown>): Promise<string> {
  const original = { log: console.log, error: console.error, warn: console.warn, info: console.info, debug: console.debug };
  const escrito: string[] = [];
  const gravar = (...a: unknown[]) => { escrito.push(a.map(String).join(" ")); };
  Object.assign(console, { log: gravar, error: gravar, warn: gravar, info: gravar, debug: gravar });
  try { await fn().catch(() => {}); } finally { Object.assign(console, original); }
  return escrito.join("\n");
}

Deno.test("valor conhecido (bate com o openssl) e hex minúsculo de 64", async () => {
  const h = await calcularCpfHmac(CPF, CHAVE);
  assertEquals(h, ESPERADO);
  assertMatch(h, /^[0-9a-f]{64}$/);
});

Deno.test("muda com a chave", async () => {
  const h = await calcularCpfHmac(CPF, OUTRA_CHAVE);
  assertEquals(h, ESPERADO_OUTRA);
  assertNotEquals(h, ESPERADO);
});

Deno.test("diferente de sha256 simples (com e sem o prefixo)", async () => {
  const h = await calcularCpfHmac(CPF, CHAVE);
  assertNotEquals(h, await sha256Hex(CPF));
  assertNotEquals(h, await sha256Hex("indicacao-cpf-v1|" + CPF));
  assertNotEquals(h, await sha256Hex(CHAVE + CPF));
});

Deno.test("não contém os dígitos do CPF", async () => {
  const h = await calcularCpfHmac(CPF, CHAVE);
  assertEquals(h.includes(CPF), false);
  assertEquals(h.includes(CPF.slice(0, 9)), false);
});

Deno.test("CPF formatado dá o mesmo HMAC; CPFs diferentes dão HMACs diferentes", async () => {
  assertEquals(await calcularCpfHmac("529.982.247-25", CHAVE), ESPERADO);
  assertNotEquals(await calcularCpfHmac("11144477735", CHAVE), ESPERADO);
});

Deno.test("sem chave, chave vazia ou curta → erro explícito (sem a chave na mensagem)", async () => {
  for (const chave of [undefined, null, "", "x".repeat(31)]) {
    const e = await assertRejects(() => calcularCpfHmac(CPF, chave), ChaveCpfHmacAusenteError);
    assertEquals(e.message.includes(CPF), false);
    if (chave) assertEquals(e.message.includes(chave), false);
  }
  assertEquals(new ChaveCpfHmacAusenteError().message.includes(NOME_CHAVE_CPF_HMAC), true);
});

Deno.test("CPF sem 11 dígitos → erro sem os dígitos na mensagem", async () => {
  for (const cpf of ["5299822472", "529982247250", "", "abc", "529.982.247"]) {
    const e = await assertRejects(() => calcularCpfHmac(cpf, CHAVE), CpfInvalidoParaHmacError);
    const digitos = cpf.replace(/\D/g, "");
    if (digitos) assertEquals(e.message.includes(digitos), false);
  }
  await assertRejects(() => calcularCpfHmac(52998224725 as unknown as string, CHAVE), CpfInvalidoParaHmacError);
});

Deno.test("nunca escreve no log (sucesso e erros)", async () => {
  const escrito = await semLog(async () => {
    await calcularCpfHmac(CPF, CHAVE);
    await calcularCpfHmac(CPF, null).catch(() => {});
    await calcularCpfHmac("123", CHAVE).catch(() => {});
  });
  assertEquals(escrito, "");
});

Deno.test("lerChaveCpfHmac: lê INDICACAO_CPF_HMAC_KEY; ausente ou vazia = null", () => {
  assertEquals(lerChaveCpfHmac((n) => (n === "INDICACAO_CPF_HMAC_KEY" ? CHAVE : undefined)), CHAVE);
  assertEquals(lerChaveCpfHmac(() => undefined), null);
  assertEquals(lerChaveCpfHmac(() => ""), null);
});
