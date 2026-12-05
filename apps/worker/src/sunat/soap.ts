import JSZip from "jszip";
import { DOMParser } from "@xmldom/xmldom";

export const SUNAT_ENDPOINTS = {
  beta: "https://e-beta.sunat.gob.pe/ol-ti-itcpfegem-beta/billService",
  prod: "https://e-factura.sunat.gob.pe/ol-ti-itcpfegem/billService"
} as const;

export type SunatEnv = keyof typeof SUNAT_ENDPOINTS;

export type SunatSendResult = {
  accepted: boolean;
  cdrCode: string;
  cdrDescription: string;
  notes: string[];
  cdrXml: string;
};

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Empaqueta el XML firmado en un ZIP con nombre "{fileName}.xml" y devuelve su base64. */
export async function zipSignedXml(fileName: string, signedXml: string): Promise<string> {
  const zip = new JSZip();
  zip.file(`${fileName}.xml`, Buffer.from(signedXml, "utf8"));
  return zip.generateAsync({ type: "base64", compression: "DEFLATE" });
}

/** Construye el sobre SOAP 1.1 sendBill con cabecera WS-Security (UsernameToken). */
export function buildSendBillEnvelope(params: {
  ruc: string;
  solUser: string;
  solPass: string;
  fileName: string;
  zipBase64: string;
}): string {
  const username = `${params.ruc.trim()}${params.solUser.trim()}`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"
  xmlns:ser="http://service.sunat.gob.pe"
  xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd">
  <soapenv:Header>
    <wsse:Security>
      <wsse:UsernameToken>
        <wsse:Username>${escapeXml(username)}</wsse:Username>
        <wsse:Password>${escapeXml(params.solPass)}</wsse:Password>
      </wsse:UsernameToken>
    </wsse:Security>
  </soapenv:Header>
  <soapenv:Body>
    <ser:sendBill>
      <fileName>${escapeXml(params.fileName)}.zip</fileName>
      <contentFile>${params.zipBase64}</contentFile>
    </ser:sendBill>
  </soapenv:Body>
</soapenv:Envelope>`;
}

/** Parsea la respuesta SOAP de SUNAT y extrae el CDR (Constancia de Recepción) del ZIP base64. */
export async function parseSendBillResponse(soapXml: string): Promise<SunatSendResult> {
  const doc = new DOMParser().parseFromString(soapXml, "text/xml");

  const faultString = doc.getElementsByTagName("faultstring").item(0)?.textContent?.trim();
  const faultCode = doc.getElementsByTagName("faultcode").item(0)?.textContent?.trim();
  if (faultString || faultCode) {
    throw new Error(`SUNAT SOAP Fault (${faultCode || "error"}): ${faultString || "solicitud rechazada"}`);
  }

  const appResponse = doc.getElementsByTagName("applicationResponse").item(0)?.textContent?.trim();
  if (!appResponse) {
    throw new Error("Respuesta SOAP de SUNAT sin applicationResponse (CDR)");
  }

  const cdrZip = await JSZip.loadAsync(Buffer.from(appResponse, "base64"));
  const xmlEntry = Object.values(cdrZip.files).find(f => !f.dir && f.name.toLowerCase().endsWith(".xml"));
  if (!xmlEntry) throw new Error("El ZIP de respuesta SUNAT no contiene un archivo XML CDR");

  const cdrXml = await xmlEntry.async("string");
  const cdrDoc = new DOMParser().parseFromString(cdrXml, "text/xml");
  const codeNode = cdrDoc.getElementsByTagNameNS("*", "ResponseCode").item(0);
  const descNode = cdrDoc.getElementsByTagNameNS("*", "Description").item(0);
  const noteNodes = cdrDoc.getElementsByTagNameNS("*", "Note");

  const cdrCode = codeNode?.textContent?.trim() ?? "";
  const cdrDescription = descNode?.textContent?.trim() ?? "";
  const notes: string[] = [];
  for (let i = 0; i < noteNodes.length; i++) {
    const text = noteNodes.item(i)?.textContent?.trim();
    if (text) notes.push(text);
  }

  if (!cdrCode) throw new Error("No se encontró ResponseCode en el CDR de SUNAT");

  return {
    accepted: cdrCode === "0",
    cdrCode,
    cdrDescription,
    notes,
    cdrXml
  };
}

/** Envía el comprobante firmado directamente al servicio SOAP sendBill de SUNAT (beta o prod). */
export async function sendBillToSunat(params: {
  env: SunatEnv;
  ruc: string;
  solUser: string;
  solPass: string;
  fileName: string;
  signedXml: string;
}): Promise<SunatSendResult> {
  const endpoint = SUNAT_ENDPOINTS[params.env];
  const zipBase64 = await zipSignedXml(params.fileName, params.signedXml);
  const envelope = buildSendBillEnvelope({
    ruc: params.ruc,
    solUser: params.solUser,
    solPass: params.solPass,
    fileName: params.fileName,
    zipBase64
  });

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "text/xml; charset=utf-8",
      SOAPAction: "urn:sendBill"
    },
    body: envelope,
    signal: AbortSignal.timeout(25000),
    redirect: "error"
  });

  const bodyText = await response.text();
  if (!response.ok && !bodyText.includes("Fault") && !bodyText.includes("applicationResponse")) {
    throw new Error(`SUNAT respondió HTTP ${response.status}`);
  }
  return parseSendBillResponse(bodyText);
}
