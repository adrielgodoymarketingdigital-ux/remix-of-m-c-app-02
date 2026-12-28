// .pfx FICTÍCIOS gerados na hora, em memória (nenhum certificado fica no repositório).
import forge from "https://esm.sh/node-forge@1.5.0";

const par = await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
  true,
  ["sign", "verify"],
);
const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", par.privateKey));
const chave = forge.pki.privateKeyFromAsn1(
  forge.asn1.fromDer(forge.util.createBuffer(forge.util.binary.raw.encode(pkcs8))),
) as forge.pki.rsa.PrivateKey;

const { Class, Type, create, oidToDer, toDer } = forge.asn1;

/** subjectAltName com os otherName da ICP-Brasil (nome do responsável e CNPJ). */
function san(cnpj: string) {
  const outro = (id: string, tipo: forge.asn1.Type, v: string) =>
    create(Class.CONTEXT_SPECIFIC, 0 as forge.asn1.Type, true, [
      create(Class.UNIVERSAL, Type.OID, false, oidToDer(id).getBytes()),
      create(Class.CONTEXT_SPECIFIC, 0 as forge.asn1.Type, true, [create(Class.UNIVERSAL, tipo, false, v)]),
    ]);
  return toDer(create(Class.UNIVERSAL, Type.SEQUENCE, true, [
    outro("2.16.76.1.3.2", Type.PRINTABLESTRING, "FULANO FICTICIO"),
    outro("2.16.76.1.3.3", Type.OCTETSTRING, cnpj),
  ])).getBytes();
}

function certificado(o: { cnpj?: string; vence: string; ac?: boolean }) {
  const c = forge.pki.createCertificate();
  c.publicKey = forge.pki.setRsaPublicKey(chave.n, chave.e);
  c.serialNumber = "01";
  c.validity.notBefore = new Date("2026-01-01T12:00:00Z");
  c.validity.notAfter = new Date(o.vence);
  const nome = [{ name: "commonName", value: "EMPRESA FICTICIA" }];
  c.setSubject(nome);
  c.setIssuer(nome);
  c.setExtensions([
    { name: "basicConstraints", cA: o.ac === true },
    ...(o.cnpj ? [{ id: "2.5.29.17", critical: false, value: san(o.cnpj) }] : []),
  ]);
  c.sign(chave, forge.md.sha256.create());
  return c;
}

export interface OpPfx {
  cnpj?: string;
  vence?: string;
  senha?: string;
  iteracoes?: number;
  algoritmo?: "3des" | "aes256";
  /** Certificado dentro de EncryptedData (como as certificadoras e o OpenSSL fazem), com estas iterações. */
  iteracoesCertificado?: number;
  /** Contador MENTIROSO gravado no arquivo sem calcular nada (bytes do INTEGER), no MAC ou no certificado. */
  contadorForjado?: { onde: "mac" | "certificado"; bytes: string };
  /** Inclui também um certificado de AC, que vence depois. */
  comCadeia?: boolean;
}

export function pfxFake(o: OpPfx = {}): Uint8Array<ArrayBuffer> {
  const certs = [certificado({ cnpj: o.cnpj, vence: o.vence ?? "2027-06-01T12:00:00Z" })];
  if (o.comCadeia) certs.unshift(certificado({ cnpj: "00000000000191", vence: "2035-01-01T12:00:00Z", ac: true }));
  const asn = forge.pkcs12.toPkcs12Asn1(chave, certs, o.senha ?? "senha-ficticia", { algorithm: o.algoritmo ?? "3des", count: o.iteracoes ?? 2048 });
  if (o.iteracoesCertificado) cifrarCertificados(asn, o);
  if (o.contadorForjado?.onde === "mac") lista(lista(asn)[2])[2].value = o.contadorForjado.bytes;
  return new Uint8Array(forge.util.binary.raw.decode(toDer(asn).getBytes()));
}

const lista = (n: forge.asn1.Asn1) => n.value as forge.asn1.Asn1[];

/** Troca a parte aberta dos certificados por EncryptedData e refaz o MAC (SHA-1, como no arquivo original). */
function cifrarCertificados(pfx: forge.asn1.Asn1, o: OpPfx) {
  const senha = o.senha ?? "senha-ficticia";
  const octeto = lista(lista(lista(pfx)[1])[1])[0];
  const partes = forge.asn1.fromDer(octeto.value as string);
  const i = lista(partes).findIndex((p) => toDer(p).getBytes().includes(oidToDer("1.2.840.113549.1.12.10.1.3").getBytes()));
  const aberta = forge.asn1.fromDer(lista(lista(lista(partes)[i])[1])[0].value as string);
  const algoritmo = o.algoritmo ?? "3des";
  const [alg, dados] = lista(forge.pki.encryptPrivateKeyInfo(aberta, algoritmo === "3des" ? senha : forge.util.encodeUtf8(senha), {
    algorithm: algoritmo,
    count: o.iteracoesCertificado,
  }));
  // PBE do PKCS#12 (3des): params = { salt, iterações }.
  if (o.contadorForjado?.onde === "certificado") lista(lista(alg)[1])[1].value = o.contadorForjado.bytes;
  const id = (v: string) => create(Class.UNIVERSAL, Type.OID, false, oidToDer(v).getBytes());
  lista(partes)[i] = create(Class.UNIVERSAL, Type.SEQUENCE, true, [
    id("1.2.840.113549.1.7.6"),
    create(Class.CONTEXT_SPECIFIC, 0 as forge.asn1.Type, true, [
      create(Class.UNIVERSAL, Type.SEQUENCE, true, [
        create(Class.UNIVERSAL, Type.INTEGER, false, "\0"),
        create(Class.UNIVERSAL, Type.SEQUENCE, true, [
          id("1.2.840.113549.1.7.1"),
          alg,
          create(Class.CONTEXT_SPECIFIC, 0 as forge.asn1.Type, false, dados.value as string),
        ]),
      ]),
    ]),
  ]);
  octeto.value = toDer(partes).getBytes();
  const mac = lista(lista(pfx)[2]);
  const iter = forge.util.createBuffer(mac[2].value as string).getInt((mac[2].value as string).length * 8);
  const chaveMac = forge.pkcs12.generateKey(senha, forge.util.createBuffer(mac[1].value as string), 3, iter, 20);
  const hmac = forge.hmac.create();
  hmac.start(forge.md.sha1.create(), chaveMac);
  hmac.update(octeto.value);
  lista(mac[0])[1].value = hmac.getMac().getBytes();
}
