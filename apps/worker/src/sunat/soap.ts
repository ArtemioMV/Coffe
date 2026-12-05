import JSZip from "jszip";
import { DOMParser } from "@xmldom/xmldom";

export const SUNAT_ENDPOINTS = {
  beta: "https://e-beta.sunat.gob.pe/ol-ti-itcpfegem-beta/billService",
  prod: "https://e-factura.sunat.gob.pe/ol-ti-itcpfegem/billService"
} as const;
/** Consulta de CDR: solo existe en producción y solo para facturas y sus notas (series F). */
export const SUNAT_CONSULT_ENDPOINT = "https://e-factura.sunat.gob.pe/ol-it-wsconscpegem/billConsultService";

export type SunatEnv = keyof typeof SUNAT_ENDPOINTS;

/**
 * Error devuelto por SUNAT como SOAP Fault. `code` es el número del catálogo de códigos de retorno
 * (p. ej. "soap-env:Client.1033" → 1033). Rangos: 0100–1999 excepción (no se registró; corregir y
 * reenviar el mismo número), 2000–3999 rechazo (emitir un número nuevo), 4000+ observación.
 */
export class SunatFault extends Error {
  constructor(readonly code: number | null, readonly faultString: string) {
    super(`SUNAT ${code ?? "sin código"}: ${faultString || "solicitud rechazada"}`);
  }
}

/** Extrae el código numérico de un faultcode o, si no lo trae, del faultstring. */
export function faultNumber(faultCode: string, faultString: string): number | null {
  const digits = faultCode.replace(/[^0-9]+/g, "") || faultString.match(/\b(\d{3,4})\b/)?.[1] || "";
  return digits ? Number(digits) : null;
}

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
    throw new SunatFault(faultNumber(faultCode ?? "", faultString ?? ""), faultString ?? "");
  }

  const appResponse = doc.getElementsByTagName("applicationResponse").item(0)?.textContent?.trim();
  if (!appResponse) {
    throw new Error("Respuesta SOAP de SUNAT sin applicationResponse (CDR)");
  }
  return readCdrZip(appResponse);
}

/** Lee el ZIP del CDR (base64) y devuelve código, descripción y observaciones. */
export async function readCdrZip(base64Zip: string): Promise<SunatSendResult> {
  const cdrZip = await JSZip.loadAsync(Buffer.from(base64Zip, "base64"));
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

  const numeric = Number(cdrCode);
  return {
    // 0 = aceptado; 4000+ = aceptado con observaciones (corregir en comprobantes futuros).
    accepted: numeric === 0 || numeric >= 4000,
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

  return parseSendBillResponse(await postSoap(endpoint, "urn:sendBill", envelope));
}

/**
 * Error de transporte: la solicitud pudo llegar o no a SUNAT (timeout, red caída, HTTP 5xx sin
 * SOAP Fault). El comprobante queda «por confirmar» y se reconcilia antes de reenviarlo.
 */
export class SunatTransportError extends Error {}

async function postSoap(endpoint: string, action: string, envelope: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: action },
      body: envelope,
      signal: AbortSignal.timeout(Number(process.env.SUNAT_TIMEOUT_MS || 30000)),
      redirect: "error"
    });
  } catch (error) {
    const reason = error instanceof Error && error.name === "TimeoutError" ? "SUNAT no respondió a tiempo" : "No se pudo conectar con SUNAT";
    throw new SunatTransportError(reason);
  }
  // 401: usuario SOL o clave incorrectos (equivale al código 0102).
  if (response.status === 401) throw new SunatFault(102, "Usuario o contraseña SOL incorrectos");
  const bodyText = await response.text().catch(() => "");
  if (!response.ok && !bodyText.includes("Fault")) throw new SunatTransportError(`SUNAT respondió HTTP ${response.status}`);
  return bodyText;
}

export type SunatStatusResult = {
  /** Código de la consulta (p. ej. "0001" existe y está aceptado). */
  statusCode: string;
  statusMessage: string;
  /** CDR recuperado, si SUNAT lo devolvió. */
  cdr: SunatSendResult | null;
};

/**
 * Consulta el estado y el CDR de un comprobante ya enviado (getStatusCdr). Solo producción y solo
 * facturas (01) y notas de crédito o débito de facturas: SUNAT no ofrece este servicio en beta ni
 * para boletas.
 */
export async function getStatusCdr(params: {
  ruc: string;
  solUser: string;
  solPass: string;
  typeCode: string;
  series: string;
  number: number;
}): Promise<SunatStatusResult> {
  const envelope = `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"
  xmlns:ser="http://service.sunat.gob.pe"
  xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd">
  <soapenv:Header>
    <wsse:Security>
      <wsse:UsernameToken>
        <wsse:Username>${escapeXml(`${params.ruc.trim()}${params.solUser.trim()}`)}</wsse:Username>
        <wsse:Password>${escapeXml(params.solPass)}</wsse:Password>
      </wsse:UsernameToken>
    </wsse:Security>
  </soapenv:Header>
  <soapenv:Body>
    <ser:getStatusCdr>
      <rucComprobante>${escapeXml(params.ruc.trim())}</rucComprobante>
      <tipoComprobante>${escapeXml(params.typeCode)}</tipoComprobante>
      <serieComprobante>${escapeXml(params.series)}</serieComprobante>
      <numeroComprobante>${params.number}</numeroComprobante>
    </ser:getStatusCdr>
  </soapenv:Body>
</soapenv:Envelope>`;
  const body = await postSoap(SUNAT_CONSULT_ENDPOINT, "urn:getStatusCdr", envelope);
  return parseStatusCdrResponse(body);
}

export async function parseStatusCdrResponse(soapXml: string): Promise<SunatStatusResult> {
  const doc = new DOMParser().parseFromString(soapXml, "text/xml");
  const faultString = doc.getElementsByTagName("faultstring").item(0)?.textContent?.trim();
  const faultCode = doc.getElementsByTagName("faultcode").item(0)?.textContent?.trim();
  if (faultString || faultCode) throw new SunatFault(faultNumber(faultCode ?? "", faultString ?? ""), faultString ?? "");
  const text = (tag: string) => doc.getElementsByTagName(tag).item(0)?.textContent?.trim() ?? "";
  const content = text("content");
  return { statusCode: text("statusCode"), statusMessage: text("statusMessage"), cdr: content ? await readCdrZip(content) : null };
}
