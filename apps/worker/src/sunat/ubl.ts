import { montoEnLetras } from "./letras";

export type SunatSnapshot = {
  currency?: string;
  business: { name: string; ruc: string; address: string };
  customer: { name: string; document: string };
  taxRate: number;
  taxableBase: string;
  tax: string;
  discount?: string;
  serviceCharge?: string;
  tip?: string;
  total: string;
  items: {
    id: string;
    name: string;
    quantity: number;
    unitPrice: string;
    modifiers?: { name: string; priceExtra?: string }[];
  }[];
};

export type SunatDocumentInput = {
  type: "BOLETA" | "FACTURA";
  series: string;
  number: number;
  createdAt: Date;
  snapshot: SunatSnapshot;
  ubigeo?: string;
  localCode?: string;
  department?: string;
  province?: string;
  district?: string;
};

/** Nota de crédito total sobre una boleta o factura ya aceptada. */
export type SunatCreditNoteInput = Omit<SunatDocumentInput, "type"> & {
  /** Tipo del comprobante afectado. */
  referenceType: "BOLETA" | "FACTURA";
  referenceSeries: string;
  referenceNumber: number;
  /** Catálogo 09: "01" anulación de la operación, "06" devolución total… */
  reasonCode: string;
  reason: string;
};

export type DocumentTypeCode = "01" | "03" | "07";

export type BuiltUblDocument = {
  /** Código de tipo de comprobante SUNAT: "01" Factura, "03" Boleta, "07" Nota de crédito. */
  typeCode: DocumentTypeCode;
  /** Correlativo con 8 dígitos: ej. "00000001". */
  paddedNumber: string;
  /** Nombre oficial del archivo sin extensión: "{RUC}-{TIPO}-{SERIE}-{NUMERO}". */
  fileName: string;
  /** Fecha de emisión en America/Lima (YYYY-MM-DD). */
  issueDate: string;
  /** Tipo de documento del receptor según catálogo 06 ("6" RUC, "1" DNI, "4" CE, "-" sin doc). */
  customerDocType: string;
  /** Número de documento del receptor. */
  customerDocNumber: string;
  /** IGV total formateado a 2 decimales. */
  taxAmount: string;
  /** Importe total formateado a 2 decimales. */
  payableAmount: string;
  /** XML UBL 2.1 listo para firma XMLDSig. */
  xml: string;
};

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function toCents(value: string | number | undefined): number {
  if (value === undefined || value === null || value === "") return 0;
  const str = typeof value === "number" ? value.toFixed(2) : String(value).trim();
  const neg = str.startsWith("-");
  const clean = neg ? str.slice(1) : str;
  const [whole, frac = ""] = clean.split(".");
  const parsed = Number(whole || 0) * 100 + Number((frac + "00").slice(0, 2));
  return neg ? -parsed : parsed;
}

export function fmt2(centsValue: number): string {
  const neg = centsValue < 0;
  const abs = Math.abs(Math.round(centsValue));
  return `${neg ? "-" : ""}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

function limaDateTime(date: Date): { issueDate: string; issueTime: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).formatToParts(date);
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? "00";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return {
    issueDate: `${get("year")}-${get("month")}-${get("day")}`,
    issueTime: `${hour}:${get("minute")}:${get("second")}`
  };
}

function resolveCustomerDoc(type: "BOLETA" | "FACTURA", rawDoc: string, rawName: string) {
  const doc = rawDoc.trim();
  const name = rawName.trim();
  if (type === "FACTURA") {
    if (!/^\d{11}$/.test(doc)) throw new Error("La factura electrónica requiere RUC de 11 dígitos");
    return { docType: "6", docNumber: doc, name: name || "CLIENTE" };
  }
  if (/^\d{11}$/.test(doc)) return { docType: "6", docNumber: doc, name: name || "CLIENTE" };
  if (/^\d{8}$/.test(doc)) return { docType: "1", docNumber: doc, name: name || "CLIENTE" };
  if (/^[A-Za-z0-9]{9,12}$/.test(doc)) return { docType: "4", docNumber: doc, name: name || "CLIENTE" };
  return { docType: "-", docNumber: "-", name: name || "CLIENTES VARIOS" };
}

type Line = { index: number; code: string; name: string; qty: number; unitWithTax: string; unitBaseValue: string; lineGrossCents: number; lineBaseCents: number; lineTaxCents: number };

/**
 * Importes del comprobante en céntimos enteros.
 * - La propina NO forma parte de la venta: no se incluye en el comprobante.
 * - El recargo al consumo (cargo por servicio) no integra la base del IGV: va como cargo global
 *   código 46 del catálogo 53 y suma al importe total, sin IGV.
 * - El descuento de la cuenta reduce la base imponible: descuento global código 02.
 */
export function documentAmounts(snapshot: SunatSnapshot) {
  const taxRate = Number.isFinite(snapshot.taxRate) && snapshot.taxRate > 0 ? snapshot.taxRate : 0.18;
  const serviceCents = Math.max(0, toCents(snapshot.serviceCharge));
  const tipCents = Math.max(0, toCents(snapshot.tip));
  // Venta gravada con IGV incluido = total cobrado − propina − recargo al consumo.
  const saleCents = toCents(snapshot.total) - tipCents - serviceCents;
  if (saleCents <= 0) throw new Error("El comprobante no tiene un importe de venta positivo");
  const saleBaseCents = Math.round(saleCents / (1 + taxRate));

  const rawItems = snapshot.items.length
    ? snapshot.items
    : [{ id: "consumo", name: "Consumo en restaurante", quantity: 1, unitPrice: fmt2(saleCents) }];
  const lines: Line[] = rawItems.map((item, idx) => {
    const qty = Math.max(1, item.quantity);
    const unitWithTaxCents = toCents(item.unitPrice);
    const lineGrossCents = unitWithTaxCents * qty;
    const lineBaseCents = Math.round(lineGrossCents / (1 + taxRate));
    const mods = item.modifiers?.length ? ` (${item.modifiers.map(m => m.name).join(", ")})` : "";
    return {
      index: idx + 1,
      code: item.id.slice(0, 30),
      name: `${item.name}${mods}`.slice(0, 250),
      qty,
      unitWithTax: fmt2(unitWithTaxCents),
      unitBaseValue: (unitWithTaxCents / 100 / (1 + taxRate)).toFixed(6),
      lineGrossCents,
      lineBaseCents,
      lineTaxCents: lineGrossCents - lineBaseCents
    };
  });

  const linesGross = lines.reduce((s, l) => s + l.lineGrossCents, 0);
  if (saleCents > linesGross) {
    // Consumo cobrado que no figura en las líneas (no debería ocurrir): se declara como línea gravada.
    const extraGross = saleCents - linesGross;
    const extraBase = Math.round(extraGross / (1 + taxRate));
    lines.push({ index: lines.length + 1, code: "OTROS", name: "Otros consumos", qty: 1, unitWithTax: fmt2(extraGross), unitBaseValue: (extraBase / 100).toFixed(6), lineGrossCents: extraGross, lineBaseCents: extraBase, lineTaxCents: extraGross - extraBase });
  }
  const linesBaseCents = lines.reduce((s, l) => s + l.lineBaseCents, 0);
  // Descuento global que afecta la base: diferencia entre la base de las líneas y la base de la venta.
  const discountBaseCents = Math.max(0, linesBaseCents - saleBaseCents);
  const taxableBaseCents = linesBaseCents - discountBaseCents;
  const taxCents = saleCents - taxableBaseCents;
  return { taxRate, lines, linesBaseCents, discountBaseCents, taxableBaseCents, taxCents, saleCents, serviceCents, payableCents: saleCents + serviceCents };
}

type Common = {
  ruc: string;
  series: string;
  paddedNumber: string;
  docId: string;
  issueDate: string;
  issueTime: string;
  currency: string;
  customer: { docType: string; docNumber: string; name: string };
  amounts: ReturnType<typeof documentAmounts>;
};

function common(input: SunatDocumentInput | SunatCreditNoteInput, customerType: "BOLETA" | "FACTURA"): Common {
  const { snapshot } = input;
  const ruc = snapshot.business.ruc.trim();
  if (!/^\d{11}$/.test(ruc)) throw new Error("RUC del emisor inválido (se requieren 11 dígitos)");
  const series = input.series.trim().toUpperCase();
  const paddedNumber = String(input.number).padStart(8, "0");
  return {
    ruc,
    series,
    paddedNumber,
    docId: `${series}-${paddedNumber}`,
    ...limaDateTime(input.createdAt),
    currency: snapshot.currency || "PEN",
    customer: resolveCustomerDoc(customerType, snapshot.customer.document, snapshot.customer.name),
    amounts: documentAmounts(snapshot)
  };
}

function headerXml(c: Common, input: SunatDocumentInput | SunatCreditNoteInput) {
  const businessName = escapeXml(input.snapshot.business.name.trim());
  return {
    signature: `
  <cac:Signature>
    <cbc:ID>${c.docId}</cbc:ID>
    <cac:SignatoryParty>
      <cac:PartyIdentification>
        <cbc:ID>${c.ruc}</cbc:ID>
      </cac:PartyIdentification>
      <cac:PartyName>
        <cbc:Name>${businessName}</cbc:Name>
      </cac:PartyName>
    </cac:SignatoryParty>
    <cac:DigitalSignatureAttachment>
      <cac:ExternalReference>
        <cbc:URI>#SignatureSP</cbc:URI>
      </cac:ExternalReference>
    </cac:DigitalSignatureAttachment>
  </cac:Signature>`,
    parties: `
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyIdentification>
        <cbc:ID schemeID="6" schemeName="Documento de Identidad" schemeAgencyName="PE:SUNAT" schemeURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo06">${c.ruc}</cbc:ID>
      </cac:PartyIdentification>
      <cac:PartyName>
        <cbc:Name>${businessName}</cbc:Name>
      </cac:PartyName>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${businessName}</cbc:RegistrationName>
        <cac:RegistrationAddress>
          <cbc:ID schemeName="Ubigeos" schemeAgencyName="PE:INEI">${escapeXml((input.ubigeo || "060101").trim())}</cbc:ID>
          <cbc:AddressTypeCode listAgencyName="PE:SUNAT" listName="Establecimientos anexos">${escapeXml((input.localCode || "0000").trim())}</cbc:AddressTypeCode>
          <cbc:CitySubdivisionName>-</cbc:CitySubdivisionName>
          <cbc:CityName>${escapeXml((input.province || "CAJAMARCA").trim())}</cbc:CityName>
          <cbc:CountrySubentity>${escapeXml((input.department || "CAJAMARCA").trim())}</cbc:CountrySubentity>
          <cbc:District>${escapeXml((input.district || "CAJAMARCA").trim())}</cbc:District>
          <cac:AddressLine>
            <cbc:Line>${escapeXml(input.snapshot.business.address.trim())}</cbc:Line>
          </cac:AddressLine>
          <cac:Country>
            <cbc:IdentificationCode listID="ISO 3166-1" listAgencyName="United Nations Economic Commission for Europe" listName="Country">PE</cbc:IdentificationCode>
          </cac:Country>
        </cac:RegistrationAddress>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PartyIdentification>
        <cbc:ID schemeID="${c.customer.docType}" schemeName="Documento de Identidad" schemeAgencyName="PE:SUNAT" schemeURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo06">${escapeXml(c.customer.docNumber)}</cbc:ID>
      </cac:PartyIdentification>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${escapeXml(c.customer.name)}</cbc:RegistrationName>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingCustomerParty>`
  };
}

function igvCategory(percent?: string) {
  return `
        <cac:TaxCategory>
          <cbc:ID schemeID="UN/ECE 5305" schemeName="Tax Category Identifier" schemeAgencyName="United Nations Economic Commission for Europe">S</cbc:ID>${percent ? `
          <cbc:Percent>${percent}</cbc:Percent>
          <cbc:TaxExemptionReasonCode listAgencyName="PE:SUNAT" listName="Afectacion del IGV" listURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo07">10</cbc:TaxExemptionReasonCode>` : ""}
          <cac:TaxScheme>
            <cbc:ID schemeID="UN/ECE 5153" schemeName="Codigo de tributos" schemeAgencyName="PE:SUNAT">1000</cbc:ID>
            <cbc:Name>IGV</cbc:Name>
            <cbc:TaxTypeCode>VAT</cbc:TaxTypeCode>
          </cac:TaxScheme>
        </cac:TaxCategory>`;
}

/** Descuentos y cargos globales, totales de impuestos y totales monetarios. */
function totalsXml(c: Common, monetaryTotalTag: "LegalMonetaryTotal") {
  const a = c.amounts;
  const cur = c.currency;
  const discount = a.discountBaseCents > 0 ? `
  <cac:AllowanceCharge>
    <cbc:ChargeIndicator>false</cbc:ChargeIndicator>
    <cbc:AllowanceChargeReasonCode listAgencyName="PE:SUNAT" listName="Cargo/descuento" listURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo53">02</cbc:AllowanceChargeReasonCode>
    <cbc:MultiplierFactorNumeric>${(a.discountBaseCents / Math.max(1, a.linesBaseCents)).toFixed(5)}</cbc:MultiplierFactorNumeric>
    <cbc:Amount currencyID="${cur}">${fmt2(a.discountBaseCents)}</cbc:Amount>
    <cbc:BaseAmount currencyID="${cur}">${fmt2(a.linesBaseCents)}</cbc:BaseAmount>
  </cac:AllowanceCharge>` : "";
  const service = a.serviceCents > 0 ? `
  <cac:AllowanceCharge>
    <cbc:ChargeIndicator>true</cbc:ChargeIndicator>
    <cbc:AllowanceChargeReasonCode listAgencyName="PE:SUNAT" listName="Cargo/descuento" listURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo53">46</cbc:AllowanceChargeReasonCode>
    <cbc:MultiplierFactorNumeric>${(a.serviceCents / Math.max(1, a.taxableBaseCents)).toFixed(5)}</cbc:MultiplierFactorNumeric>
    <cbc:Amount currencyID="${cur}">${fmt2(a.serviceCents)}</cbc:Amount>
    <cbc:BaseAmount currencyID="${cur}">${fmt2(a.taxableBaseCents)}</cbc:BaseAmount>
  </cac:AllowanceCharge>` : "";
  return `${discount}${service}
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="${cur}">${fmt2(a.taxCents)}</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="${cur}">${fmt2(a.taxableBaseCents)}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="${cur}">${fmt2(a.taxCents)}</cbc:TaxAmount>${igvCategory()}
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:${monetaryTotalTag}>
    <cbc:LineExtensionAmount currencyID="${cur}">${fmt2(a.taxableBaseCents)}</cbc:LineExtensionAmount>
    <cbc:TaxInclusiveAmount currencyID="${cur}">${fmt2(a.saleCents)}</cbc:TaxInclusiveAmount>${a.serviceCents > 0 ? `
    <cbc:ChargeTotalAmount currencyID="${cur}">${fmt2(a.serviceCents)}</cbc:ChargeTotalAmount>` : ""}
    <cbc:PayableAmount currencyID="${cur}">${fmt2(a.payableCents)}</cbc:PayableAmount>
  </cac:${monetaryTotalTag}>`;
}

function linesXml(c: Common, lineTag: "InvoiceLine" | "CreditNoteLine", qtyTag: "InvoicedQuantity" | "CreditedQuantity") {
  const cur = c.currency;
  const percent = (c.amounts.taxRate * 100).toFixed(2);
  return c.amounts.lines.map(line => `
  <cac:${lineTag}>
    <cbc:ID>${line.index}</cbc:ID>
    <cbc:${qtyTag} unitCode="NIU" unitCodeListID="UN/ECE rec 20" unitCodeListAgencyName="United Nations Economic Commission for Europe">${line.qty}</cbc:${qtyTag}>
    <cbc:LineExtensionAmount currencyID="${cur}">${fmt2(line.lineBaseCents)}</cbc:LineExtensionAmount>
    <cac:PricingReference>
      <cac:AlternativeConditionPrice>
        <cbc:PriceAmount currencyID="${cur}">${line.unitWithTax}</cbc:PriceAmount>
        <cbc:PriceTypeCode listName="Tipo de Precio" listAgencyName="PE:SUNAT" listURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo16">01</cbc:PriceTypeCode>
      </cac:AlternativeConditionPrice>
    </cac:PricingReference>
    <cac:TaxTotal>
      <cbc:TaxAmount currencyID="${cur}">${fmt2(line.lineTaxCents)}</cbc:TaxAmount>
      <cac:TaxSubtotal>
        <cbc:TaxableAmount currencyID="${cur}">${fmt2(line.lineBaseCents)}</cbc:TaxableAmount>
        <cbc:TaxAmount currencyID="${cur}">${fmt2(line.lineTaxCents)}</cbc:TaxAmount>${igvCategory(percent)}
      </cac:TaxSubtotal>
    </cac:TaxTotal>
    <cac:Item>
      <cbc:Description><![CDATA[${line.name.replace(/]]>/g, "]] >")}]]></cbc:Description>
      <cac:SellersItemIdentification>
        <cbc:ID>${escapeXml(line.code)}</cbc:ID>
      </cac:SellersItemIdentification>
    </cac:Item>
    <cac:Price>
      <cbc:PriceAmount currencyID="${cur}">${line.unitBaseValue}</cbc:PriceAmount>
    </cac:Price>
  </cac:${lineTag}>`).join("");
}

const NS = `xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
  xmlns:ds="http://www.w3.org/2000/09/xmldsig#"
  xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2"`;
const EXTENSIONS = `
  <ext:UBLExtensions>
    <ext:UBLExtension>
      <ext:ExtensionContent></ext:ExtensionContent>
    </ext:UBLExtension>
  </ext:UBLExtensions>
  <cbc:UBLVersionID>2.1</cbc:UBLVersionID>
  <cbc:CustomizationID>2.0</cbc:CustomizationID>`;

function result(c: Common, typeCode: DocumentTypeCode, xml: string): BuiltUblDocument {
  return {
    typeCode,
    paddedNumber: c.paddedNumber,
    fileName: `${c.ruc}-${typeCode}-${c.docId}`,
    issueDate: c.issueDate,
    customerDocType: c.customer.docType,
    customerDocNumber: c.customer.docNumber,
    taxAmount: fmt2(c.amounts.taxCents),
    payableAmount: fmt2(c.amounts.payableCents),
    xml
  };
}

/**
 * Construye el XML UBL 2.1 oficial de SUNAT (Boleta 03 o Factura 01, venta interna 0101, IGV incluido).
 * Todos los cálculos monetarios se ejecutan en céntimos enteros para garantizar cuadre exacto.
 */
export function buildUblInvoice(input: SunatDocumentInput): BuiltUblDocument {
  const typeCode = input.type === "FACTURA" ? "01" : "03";
  const c = common(input, input.type);
  const h = headerXml(c, input);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  ${NS}>${EXTENSIONS}
  <cbc:ID>${c.docId}</cbc:ID>
  <cbc:IssueDate>${c.issueDate}</cbc:IssueDate>
  <cbc:IssueTime>${c.issueTime}</cbc:IssueTime>
  <cbc:InvoiceTypeCode listID="0101" listAgencyName="PE:SUNAT" listName="Tipo de Documento" listURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo01">${typeCode}</cbc:InvoiceTypeCode>
  <cbc:Note languageLocaleID="1000">${escapeXml(montoEnLetras(c.amounts.payableCents))}</cbc:Note>
  <cbc:DocumentCurrencyCode listID="ISO 4217 Alpha" listName="Currency" listAgencyName="United Nations Economic Commission for Europe">${c.currency}</cbc:DocumentCurrencyCode>${h.signature}${h.parties}
  <cac:PaymentTerms>
    <cbc:ID>FormaPago</cbc:ID>
    <cbc:PaymentMeansID>Contado</cbc:PaymentMeansID>
  </cac:PaymentTerms>${totalsXml(c, "LegalMonetaryTotal")}${linesXml(c, "InvoiceLine", "InvoicedQuantity")}
</Invoice>`;
  return result(c, typeCode, xml);
}

/** Nota de crédito (07) por el total del comprobante afectado; la serie empieza con la misma letra (F o B). */
export function buildUblCreditNote(input: SunatCreditNoteInput): BuiltUblDocument {
  const c = common(input, input.referenceType);
  const letter = input.referenceType === "FACTURA" ? "F" : "B";
  if (!c.series.startsWith(letter)) throw new Error(`La serie de la nota de crédito debe empezar con ${letter}`);
  if (!/^\d{2}$/.test(input.reasonCode)) throw new Error("Motivo de nota de crédito inválido (catálogo 09)");
  const reference = `${input.referenceSeries.trim().toUpperCase()}-${String(input.referenceNumber).padStart(8, "0")}`;
  const referenceTypeCode = input.referenceType === "FACTURA" ? "01" : "03";
  const h = headerXml(c, input);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<CreditNote xmlns="urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2"
  ${NS}>${EXTENSIONS}
  <cbc:ID>${c.docId}</cbc:ID>
  <cbc:IssueDate>${c.issueDate}</cbc:IssueDate>
  <cbc:IssueTime>${c.issueTime}</cbc:IssueTime>
  <cbc:Note languageLocaleID="1000">${escapeXml(montoEnLetras(c.amounts.payableCents))}</cbc:Note>
  <cbc:DocumentCurrencyCode listID="ISO 4217 Alpha" listName="Currency" listAgencyName="United Nations Economic Commission for Europe">${c.currency}</cbc:DocumentCurrencyCode>
  <cac:DiscrepancyResponse>
    <cbc:ReferenceID>${reference}</cbc:ReferenceID>
    <cbc:ResponseCode listAgencyName="PE:SUNAT" listName="Tipo de nota de credito" listURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo09">${input.reasonCode}</cbc:ResponseCode>
    <cbc:Description>${escapeXml(input.reason.trim().slice(0, 250))}</cbc:Description>
  </cac:DiscrepancyResponse>
  <cac:BillingReference>
    <cac:InvoiceDocumentReference>
      <cbc:ID>${reference}</cbc:ID>
      <cbc:DocumentTypeCode listAgencyName="PE:SUNAT" listName="Tipo de Documento" listURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo01">${referenceTypeCode}</cbc:DocumentTypeCode>
    </cac:InvoiceDocumentReference>
  </cac:BillingReference>${h.signature}${h.parties}${totalsXml(c, "LegalMonetaryTotal")}${linesXml(c, "CreditNoteLine", "CreditedQuantity")}
</CreditNote>`;
  return result(c, "07", xml);
}

/** Cadena oficial del código QR de SUNAT para la representación impresa. */
export function buildQrText(params: {
  ruc: string;
  typeCode: DocumentTypeCode;
  series: string;
  paddedNumber: string;
  taxAmount: string;
  payableAmount: string;
  issueDate: string;
  customerDocType: string;
  customerDocNumber: string;
  hash: string;
}): string {
  return [
    params.ruc,
    params.typeCode,
    params.series.toUpperCase(),
    params.paddedNumber,
    params.taxAmount,
    params.payableAmount,
    params.issueDate,
    params.customerDocType,
    params.customerDocNumber,
    params.hash,
    ""
  ].join("|");
}
