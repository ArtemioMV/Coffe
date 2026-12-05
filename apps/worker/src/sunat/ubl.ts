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

export type BuiltUblDocument = {
  /** Código de tipo de comprobante SUNAT: "01" Factura, "03" Boleta. */
  typeCode: "01" | "03";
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

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function toCents(value: string | number | undefined): number {
  if (value === undefined || value === null || value === "") return 0;
  const str = typeof value === "number" ? value.toFixed(2) : String(value).trim();
  const neg = str.startsWith("-");
  const clean = neg ? str.slice(1) : str;
  const [whole, frac = ""] = clean.split(".");
  const parsed = Number(whole || 0) * 100 + Number((frac + "00").slice(0, 2));
  return neg ? -parsed : parsed;
}

function fmt2(centsValue: number): string {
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

/**
 * Construye el XML UBL 2.1 oficial de SUNAT (Boleta 03 o Factura 01, venta interna 0101, IGV incluido).
 * Todos los cálculos monetarios se ejecutan en céntimos enteros para garantizar cuadre exacto.
 */
export function buildUblInvoice(input: SunatDocumentInput): BuiltUblDocument {
  const { snapshot } = input;
  const ruc = snapshot.business.ruc.trim();
  if (!/^\d{11}$/.test(ruc)) throw new Error("RUC del emisor inválido (se requieren 11 dígitos)");

  const typeCode: "01" | "03" = input.type === "FACTURA" ? "01" : "03";
  const series = input.series.trim().toUpperCase();
  const paddedNumber = String(input.number).padStart(8, "0");
  const docId = `${series}-${paddedNumber}`;
  const fileName = `${ruc}-${typeCode}-${docId}`;
  const currency = snapshot.currency || "PEN";
  const taxRate = Number.isFinite(snapshot.taxRate) && snapshot.taxRate > 0 ? snapshot.taxRate : 0.18;
  const taxPercent = (taxRate * 100).toFixed(2);
  const { issueDate, issueTime } = limaDateTime(input.createdAt);

  const customer = resolveCustomerDoc(input.type, snapshot.customer.document, snapshot.customer.name);

  // Construimos las líneas con precios con IGV y valor venta sin IGV exactos.
  const rawItems = snapshot.items.length
    ? snapshot.items
    : [{ id: "consumo", name: "Consumo en restaurante", quantity: 1, unitPrice: snapshot.total }];

  const totalCents = toCents(snapshot.total);
  const baseCents = Math.round(totalCents / (1 + taxRate));

  // Distribuimos las líneas y ajustamos redondeo de céntimos si hay descuentos/recargos globales.
  const lineEntries = rawItems.map((item, idx) => {
    const qty = Math.max(1, item.quantity);
    const unitWithTaxCents = toCents(item.unitPrice);
    const lineGrossCents = unitWithTaxCents * qty;
    const lineBaseCents = Math.round(lineGrossCents / (1 + taxRate));
    const lineTaxCents = lineGrossCents - lineBaseCents;
    const unitBaseValue = (unitWithTaxCents / 100 / (1 + taxRate)).toFixed(6);
    const mods = item.modifiers?.length ? ` (${item.modifiers.map(m => m.name).join(", ")})` : "";
    return {
      index: idx + 1,
      code: item.id.slice(0, 30),
      name: `${item.name}${mods}`.slice(0, 250),
      qty,
      unitWithTax: fmt2(unitWithTaxCents),
      unitBaseValue,
      lineGrossCents,
      lineBaseCents,
      lineTaxCents
    };
  });

  const sumLinesGross = lineEntries.reduce((s, l) => s + l.lineGrossCents, 0);
  const sumLinesBase = lineEntries.reduce((s, l) => s + l.lineBaseCents, 0);
  const diffGross = totalCents - sumLinesGross;

  // Si existe descuento global o recargo/propina global que altere el total, agregamos línea o AllowanceCharge.
  // Para mantener compatibilidad estricta con reglas UBL 2.1 de SUNAT (donde LineExtensionAmount == suma de líneas),
  // si diffGross !== 0 ajustamos con una línea de recargo o descuento global en AllowanceCharge (código 02).
  let globalDiscountBase = 0;
  let globalChargeBase = 0;
  if (diffGross < 0) {
    globalDiscountBase = Math.max(0, sumLinesBase - baseCents);
  } else if (diffGross > 0) {
    // Recargo de servicio / propina incluido en el comprobante como línea adicional gravada
    const extraGross = diffGross;
    const extraBase = Math.max(0, baseCents - sumLinesBase);
    const extraTax = extraGross - extraBase;
    lineEntries.push({
      index: lineEntries.length + 1,
      code: "SERVICIO",
      name: "Recargo de servicio / otros cargos",
      qty: 1,
      unitWithTax: fmt2(extraGross),
      unitBaseValue: (extraBase / 100).toFixed(6),
      lineGrossCents: extraGross,
      lineBaseCents: extraBase,
      lineTaxCents: extraTax
    });
    globalChargeBase = 0;
  }

  const finalLineExtensionCents = lineEntries.reduce((s, l) => s + l.lineBaseCents, 0);
  const effectiveTaxableBaseCents = finalLineExtensionCents - globalDiscountBase + globalChargeBase;
  const effectiveTaxCents = totalCents - effectiveTaxableBaseCents;

  const ubigeo = (input.ubigeo || "060101").trim();
  const localCode = (input.localCode || "0000").trim();
  const department = escapeXml((input.department || "CAJAMARCA").trim());
  const province = escapeXml((input.province || "CAJAMARCA").trim());
  const district = escapeXml((input.district || "CAJAMARCA").trim());
  const businessName = escapeXml(snapshot.business.name.trim());
  const businessAddress = escapeXml(snapshot.business.address.trim());
  const customerName = escapeXml(customer.name);
  const legend = escapeXml(montoEnLetras(totalCents));

  const allowanceXml = globalDiscountBase > 0 ? `
  <cac:AllowanceCharge>
    <cbc:ChargeIndicator>false</cbc:ChargeIndicator>
    <cbc:AllowanceChargeReasonCode listAgencyName="PE:SUNAT" listName="Cargo/descuento" listURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo53">02</cbc:AllowanceChargeReasonCode>
    <cbc:MultiplierFactorNumeric>${(globalDiscountBase / Math.max(1, finalLineExtensionCents)).toFixed(5)}</cbc:MultiplierFactorNumeric>
    <cbc:Amount currencyID="${currency}">${fmt2(globalDiscountBase)}</cbc:Amount>
    <cbc:BaseAmount currencyID="${currency}">${fmt2(finalLineExtensionCents)}</cbc:BaseAmount>
  </cac:AllowanceCharge>` : "";

  const linesXml = lineEntries.map(line => `
  <cac:InvoiceLine>
    <cbc:ID>${line.index}</cbc:ID>
    <cbc:InvoicedQuantity unitCode="NIU" unitCodeListID="UN/ECE rec 20" unitCodeListAgencyName="United Nations Economic Commission for Europe">${line.qty}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="${currency}">${fmt2(line.lineBaseCents)}</cbc:LineExtensionAmount>
    <cac:PricingReference>
      <cac:AlternativeConditionPrice>
        <cbc:PriceAmount currencyID="${currency}">${line.unitWithTax}</cbc:PriceAmount>
        <cbc:PriceTypeCode listName="Tipo de Precio" listAgencyName="PE:SUNAT" listURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo16">01</cbc:PriceTypeCode>
      </cac:AlternativeConditionPrice>
    </cac:PricingReference>
    <cac:TaxTotal>
      <cbc:TaxAmount currencyID="${currency}">${fmt2(line.lineTaxCents)}</cbc:TaxAmount>
      <cac:TaxSubtotal>
        <cbc:TaxableAmount currencyID="${currency}">${fmt2(line.lineBaseCents)}</cbc:TaxableAmount>
        <cbc:TaxAmount currencyID="${currency}">${fmt2(line.lineTaxCents)}</cbc:TaxAmount>
        <cac:TaxCategory>
          <cbc:ID schemeID="UN/ECE 5305" schemeName="Tax Category Identifier" schemeAgencyName="United Nations Economic Commission for Europe">S</cbc:ID>
          <cbc:Percent>${taxPercent}</cbc:Percent>
          <cbc:TaxExemptionReasonCode listAgencyName="PE:SUNAT" listName="Afectacion del IGV" listURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo07">10</cbc:TaxExemptionReasonCode>
          <cac:TaxScheme>
            <cbc:ID schemeID="UN/ECE 5153" schemeName="Codigo de tributos" schemeAgencyName="PE:SUNAT">1000</cbc:ID>
            <cbc:Name>IGV</cbc:Name>
            <cbc:TaxTypeCode>VAT</cbc:TaxTypeCode>
          </cac:TaxScheme>
        </cac:TaxCategory>
      </cac:TaxSubtotal>
    </cac:TaxTotal>
    <cac:Item>
      <cbc:Description><![CDATA[${line.name}]]></cbc:Description>
      <cac:SellersItemIdentification>
        <cbc:ID>${escapeXml(line.code)}</cbc:ID>
      </cac:SellersItemIdentification>
    </cac:Item>
    <cac:Price>
      <cbc:PriceAmount currencyID="${currency}">${line.unitBaseValue}</cbc:PriceAmount>
    </cac:Price>
  </cac:InvoiceLine>`).join("");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
  xmlns:ds="http://www.w3.org/2000/09/xmldsig#"
  xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2">
  <ext:UBLExtensions>
    <ext:UBLExtension>
      <ext:ExtensionContent></ext:ExtensionContent>
    </ext:UBLExtension>
  </ext:UBLExtensions>
  <cbc:UBLVersionID>2.1</cbc:UBLVersionID>
  <cbc:CustomizationID>2.0</cbc:CustomizationID>
  <cbc:ID>${docId}</cbc:ID>
  <cbc:IssueDate>${issueDate}</cbc:IssueDate>
  <cbc:IssueTime>${issueTime}</cbc:IssueTime>
  <cbc:InvoiceTypeCode listID="0101" listAgencyName="PE:SUNAT" listName="Tipo de Documento" listURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo01">${typeCode}</cbc:InvoiceTypeCode>
  <cbc:Note languageLocaleID="1000">${legend}</cbc:Note>
  <cbc:DocumentCurrencyCode listID="ISO 4217 Alpha" listName="Currency" listAgencyName="United Nations Economic Commission for Europe">${currency}</cbc:DocumentCurrencyCode>
  <cac:Signature>
    <cbc:ID>${docId}</cbc:ID>
    <cac:SignatoryParty>
      <cac:PartyIdentification>
        <cbc:ID>${ruc}</cbc:ID>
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
  </cac:Signature>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyIdentification>
        <cbc:ID schemeID="6" schemeName="Documento de Identidad" schemeAgencyName="PE:SUNAT" schemeURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo06">${ruc}</cbc:ID>
      </cac:PartyIdentification>
      <cac:PartyName>
        <cbc:Name>${businessName}</cbc:Name>
      </cac:PartyName>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${businessName}</cbc:RegistrationName>
        <cac:RegistrationAddress>
          <cbc:ID schemeName="Ubigeos" schemeAgencyName="PE:INEI">${escapeXml(ubigeo)}</cbc:ID>
          <cbc:AddressTypeCode listAgencyName="PE:SUNAT" listName="Establecimientos anexos">${escapeXml(localCode)}</cbc:AddressTypeCode>
          <cbc:CitySubdivisionName>-</cbc:CitySubdivisionName>
          <cbc:CityName>${province}</cbc:CityName>
          <cbc:CountrySubentity>${department}</cbc:CountrySubentity>
          <cbc:District>${district}</cbc:District>
          <cac:AddressLine>
            <cbc:Line>${businessAddress}</cbc:Line>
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
        <cbc:ID schemeID="${customer.docType}" schemeName="Documento de Identidad" schemeAgencyName="PE:SUNAT" schemeURI="urn:pe:gob:sunat:cpe:see:gem:catalogos:catalogo06">${escapeXml(customer.docNumber)}</cbc:ID>
      </cac:PartyIdentification>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${customerName}</cbc:RegistrationName>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:PaymentTerms>
    <cbc:ID>FormaPago</cbc:ID>
    <cbc:PaymentMeansID>Contado</cbc:PaymentMeansID>
  </cac:PaymentTerms>${allowanceXml}
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="${currency}">${fmt2(effectiveTaxCents)}</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="${currency}">${fmt2(effectiveTaxableBaseCents)}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="${currency}">${fmt2(effectiveTaxCents)}</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID schemeID="UN/ECE 5305" schemeName="Tax Category Identifier" schemeAgencyName="United Nations Economic Commission for Europe">S</cbc:ID>
        <cac:TaxScheme>
          <cbc:ID schemeID="UN/ECE 5153" schemeName="Codigo de tributos" schemeAgencyName="PE:SUNAT">1000</cbc:ID>
          <cbc:Name>IGV</cbc:Name>
          <cbc:TaxTypeCode>VAT</cbc:TaxTypeCode>
        </cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="${currency}">${fmt2(effectiveTaxableBaseCents)}</cbc:LineExtensionAmount>
    <cbc:TaxInclusiveAmount currencyID="${currency}">${fmt2(totalCents)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="${currency}">${fmt2(totalCents)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>${linesXml}
</Invoice>`;

  return {
    typeCode,
    paddedNumber,
    fileName,
    issueDate,
    customerDocType: customer.docType,
    customerDocNumber: customer.docNumber,
    taxAmount: fmt2(effectiveTaxCents),
    payableAmount: fmt2(totalCents),
    xml
  };
}

/** Cadena oficial del código QR de SUNAT para la representación impresa. */
export function buildQrText(params: {
  ruc: string;
  typeCode: "01" | "03";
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
