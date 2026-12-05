import { readFileSync } from "node:fs";
import forge from "node-forge";
import { SignedXml } from "xml-crypto";
import { DOMParser } from "@xmldom/xmldom";

export type LoadedCertificate = {
  privateKeyPem: string;
  certificatePem: string;
  certificateBase64: string;
};

/** Carga un certificado digital PKCS#12 (.pfx / .p12) y extrae clave privada + certificado X.509. */
export function loadPfxBuffer(pfxBuffer: Buffer, password: string): LoadedCertificate {
  const der = pfxBuffer.toString("binary");
  const asn1 = forge.asn1.fromDer(der);
  const p12 = forge.pkcs12.pkcs12FromAsn1(asn1, false, password);

  const keyBags = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] ?? []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ?? [])
  ];
  const certBags = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? [];

  const keyBag = keyBags.find(b => b.key);
  const certBag = certBags.find(b => b.cert);
  if (!keyBag?.key || !certBag?.cert) {
    throw new Error("El archivo .pfx no contiene una clave privada y certificado X.509 válidos");
  }

  const privateKeyPem = forge.pki.privateKeyToPem(keyBag.key);
  const certificatePem = forge.pki.certificateToPem(certBag.cert);
  const certificateBase64 = certificatePem
    .replace(/-----BEGIN CERTIFICATE-----/g, "")
    .replace(/-----END CERTIFICATE-----/g, "")
    .replace(/\s+/g, "");

  return { privateKeyPem, certificatePem, certificateBase64 };
}

export function loadPfxFile(filePath: string, password: string): LoadedCertificate {
  return loadPfxBuffer(readFileSync(filePath), password);
}

/**
 * Firma el XML UBL 2.1 con XMLDSig (enveloped-signature + exc-c14n) dentro de ext:ExtensionContent.
 * Devuelve el XML firmado y el DigestValue (hash base64 usado en el código QR de SUNAT).
 */
export function signUblXml(xml: string, cert: LoadedCertificate): { signedXml: string; hash: string } {
  const sig = new SignedXml({
    privateKey: cert.privateKeyPem,
    publicCert: cert.certificatePem,
    signatureAlgorithm: "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
    canonicalizationAlgorithm: "http://www.w3.org/2001/10/xml-exc-c14n#",
    getKeyInfoContent: () =>
      `<ds:X509Data><ds:X509Certificate>${cert.certificateBase64}</ds:X509Certificate></ds:X509Data>`
  });

  sig.addReference({
    xpath: "/*",
    transforms: [
      "http://www.w3.org/2000/09/xmldsig#enveloped-signature",
      "http://www.w3.org/2001/10/xml-exc-c14n#"
    ],
    digestAlgorithm: "http://www.w3.org/2001/04/xmlenc#sha256",
    isEmptyUri: true
  });

  sig.computeSignature(xml, {
    prefix: "ds",
    attrs: { Id: "SignatureSP" },
    location: {
      reference: "//*[local-name(.)='ExtensionContent']",
      action: "append"
    }
  });

  const signedXml = sig.getSignedXml();
  const doc = new DOMParser().parseFromString(signedXml, "text/xml");
  const digestNodes = doc.getElementsByTagNameNS("http://www.w3.org/2000/09/xmldsig#", "DigestValue");
  const hash = digestNodes.item(0)?.textContent?.trim() || "";
  if (!hash) throw new Error("No se pudo extraer el DigestValue de la firma digital");

  return { signedXml, hash };
}
