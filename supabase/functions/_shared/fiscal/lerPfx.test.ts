// deno test --allow-net=esm.sh supabase/functions/_shared/fiscal/lerPfx.test.ts
// Certificados FICTÍCIOS, gerados na hora.
import { assert, assertEquals, assertThrows } from "jsr:@std/assert@1";
import { ErroPfx, lerPfx, LIMITE_ITERACOES, type MotivoPfx } from "./lerPfx.ts";
import { pfxFake } from "../testes/pfxFake.ts";

const SENHA = "senha-ficticia";
const CNPJ = "11222333000181";
const recusa = (b: Uint8Array, senha: string, motivo: MotivoPfx) => {
  const e = assertThrows(() => lerPfx(b, senha), ErroPfx);
  assertEquals(e.motivo, motivo);
  assert(!e.message.includes(senha) || senha === "", "senha na mensagem");
  assertEquals(e.cause, undefined);
};

Deno.test("lê CNPJ e validade (3DES e AES-256), inclusive com a cadeia da AC junto", () => {
  for (const algoritmo of ["3des", "aes256"] as const) {
    assertEquals(lerPfx(pfxFake({ cnpj: CNPJ, algoritmo }), SENHA), { cnpj: CNPJ, validade: "2027-06-01" });
    // Formato das certificadoras: certificado também cifrado. Com senha acentuada.
    assertEquals(lerPfx(pfxFake({ cnpj: CNPJ, algoritmo, iteracoesCertificado: 2048, senha: "çenha-ã" }), "çenha-ã"), { cnpj: CNPJ, validade: "2027-06-01" });
  }
  assertEquals(lerPfx(pfxFake({ cnpj: CNPJ, comCadeia: true }), SENHA).cnpj, CNPJ);
  // 01:00 UTC ainda é o dia anterior em Brasília.
  assertEquals(lerPfx(pfxFake({ cnpj: CNPJ, vence: "2027-06-01T01:00:00Z" }), SENHA).validade, "2027-05-31");
  // Vencido é lido normalmente: quem decide é a trava do certificado.
  assertEquals(lerPfx(pfxFake({ cnpj: CNPJ, vence: "2026-02-01T12:00:00Z" }), SENHA).validade, "2026-02-01");
});

Deno.test("CNPJ alfanumérico; senha com acento", () => {
  assertEquals(lerPfx(pfxFake({ cnpj: "12ABC34501DE35", senha: "çenha-ã" }), "çenha-ã").cnpj, "12ABC34501DE35");
});

Deno.test("senha errada ou vazia: motivo 'senha'; e-CPF/sem CNPJ: 'sem_cnpj'; lixo: 'arquivo'", () => {
  const b = pfxFake({ cnpj: CNPJ });
  recusa(b, "outra-senha", "senha");
  recusa(b, "", "senha");
  recusa(pfxFake(), SENHA, "sem_cnpj");
  recusa(new TextEncoder().encode("pfx-falso"), SENHA, "arquivo");
  recusa(new Uint8Array(0), SENHA, "arquivo");
  recusa(new Uint8Array(200 * 1024), SENHA, "arquivo");
  for (const n of [1, 10, 100, 1000, b.length - 1]) recusa(b.slice(0, n), SENHA, "arquivo");
});

Deno.test("adulterado: um byte trocado no conteúdo não abre", () => {
  const b = pfxFake({ cnpj: CNPJ });
  b[300] ^= 1;
  assertThrows(() => lerPfx(b, SENHA), ErroPfx);
});

Deno.test("iterações demais são recusadas ANTES de abrir: resposta imediata, com senha certa ou errada", () => {
  const arquivos = [
    // Cada parte sozinha passaria; a soma não.
    pfxFake({ cnpj: CNPJ, iteracoes: 0x2222, iteracoesCertificado: 95_000 }),
  ];
  for (const onde of ["mac", "certificado"] as const) {
    // 8 milhões, 2,1 bilhões e um número de 6 bytes.
    for (const bytes of ["\x7f\xff\xff", "\x7f\xff\xff\xff", "\x7f\xff\xff\xff\xff\xff"]) {
      arquivos.push(pfxFake({ cnpj: CNPJ, iteracoesCertificado: 2048, contadorForjado: { onde, bytes } }));
    }
  }
  const t = performance.now();
  for (const a of arquivos) {
    recusa(a, SENHA, "pesado");
    recusa(a, "errada", "pesado");
  }
  const ms = performance.now() - t;
  assert(ms < 150, `demorou ${ms} ms: abriu antes de conferir`);
  assert(LIMITE_ITERACOES <= 100_000);
});

Deno.test("iterações dentro do limite abrem", () => {
  assertEquals(lerPfx(pfxFake({ cnpj: CNPJ, iteracoes: 10_000 }), SENHA).cnpj, CNPJ);
});
