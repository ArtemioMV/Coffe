import { describe, expect, it } from "vitest";
import forge from "node-forge";
import JSZip from "jszip";
import { montoEnLetras } from "../../apps/worker/src/sunat/letras";
import { buildQrText, buildUblCreditNote, buildUblInvoice, documentAmounts, type SunatSnapshot } from "../../apps/worker/src/sunat/ubl";
import { loadPfxBuffer, signUblXml } from "../../apps/worker/src/sunat/sign";
import { buildSendBillEnvelope, faultNumber, parseSendBillResponse, SunatFault, zipSignedXml } from "../../apps/worker/src/sunat/soap";

function createTestPfx(password: string): Buffer {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = "01";
  cert.validity.notBefore = new Date(Date.now() - 60_000);
  cert.validity.notAfter = new Date(Date.now() + 365 * 24 * 3600_000);
  const attrs = [{ name: "commonName", value: "La Posada Prueba SUNAT" }, { name: "countryName", value: "PE" }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], password, { algorithm: "3des" });
  return Buffer.from(forge.asn1.toDer(asn1).getBytes(), "binary");
}

const baseSnapshot: SunatSnapshot = {
  currency: "PEN",
  business: { name: "LA POSADA CAJAMARQUINA S.A.C.", ruc: "20123456789", address: "Jr. Los Andes 123, Cajamarca" },
  customer: { name: "EMPRESA CLIENTE S.A.C.", document: "20987654321" },
  taxRate: 0.18,
  taxableBase: "100.00",
  tax: "18.00",
  total: "118.00",
  items: [
    { id: "item-1", name: "Cuy frito con papas", quantity: 2, unitPrice: "59.00" }
  ]
};

describe("SUNAT directo (SEE – Del Contribuyente)", () => {
  it("convierte importes en céntimos a letras según catálogo 52", () => {
    expect(montoEnLetras(0)).toBe("CERO CON 00/100 SOLES");
    expect(montoEnLetras(100)).toBe("UNO CON 00/100 SOLES");
    expect(montoEnLetras(2150)).toBe("VEINTIUNO CON 50/100 SOLES");
    expect(montoEnLetras(10000)).toBe("CIEN CON 00/100 SOLES");
    expect(montoEnLetras(125090)).toBe("MIL DOSCIENTOS CINCUENTA CON 90/100 SOLES");
    expect(montoEnLetras(100000000)).toBe("UN MILLON CON 00/100 SOLES");
  });

  it("genera XML UBL 2.1 válido para Factura (01) con IGV y forma de pago Contado", () => {
    const built = buildUblInvoice({
      type: "FACTURA",
      series: "F001",
      number: 42,
      createdAt: new Date("2026-12-05T15:30:00Z"),
      snapshot: baseSnapshot
    });

    expect(built.typeCode).toBe("01");
    expect(built.fileName).toBe("20123456789-01-F001-00000042");
    expect(built.issueDate).toBe("2026-12-05");
    expect(built.customerDocType).toBe("6");
    expect(built.taxAmount).toBe("18.00");
    expect(built.payableAmount).toBe("118.00");
    expect(built.xml).toContain("<cbc:UBLVersionID>2.1</cbc:UBLVersionID>");
    expect(built.xml).toContain("<cbc:CustomizationID>2.0</cbc:CustomizationID>");
    expect(built.xml).toContain("<cbc:ID>F001-00000042</cbc:ID>");
    expect(built.xml).toContain(">01</cbc:InvoiceTypeCode>");
    expect(built.xml).toContain("<cbc:PaymentMeansID>Contado</cbc:PaymentMeansID>");
    expect(built.xml).toContain("CIENTO DIECIOCHO CON 00/100 SOLES");
  });

  it("genera Boleta (03) sin documento como CLIENTES VARIOS y con DNI como tipo 1", () => {
    const anon = buildUblInvoice({
      type: "BOLETA",
      series: "B001",
      number: 1,
      createdAt: new Date("2026-12-05T16:00:00Z"),
      snapshot: { ...baseSnapshot, customer: { name: "", document: "" } }
    });
    expect(anon.typeCode).toBe("03");
    expect(anon.customerDocType).toBe("-");
    expect(anon.customerDocNumber).toBe("-");
    expect(anon.xml).toContain("<cbc:RegistrationName>CLIENTES VARIOS</cbc:RegistrationName>");

    const dni = buildUblInvoice({
      type: "BOLETA",
      series: "B001",
      number: 2,
      createdAt: new Date("2026-12-05T16:00:00Z"),
      snapshot: { ...baseSnapshot, customer: { name: "Juan Perez", document: "45678912" } }
    });
    expect(dni.customerDocType).toBe("1");
    expect(dni.customerDocNumber).toBe("45678912");
  });

  it("firma XML UBL 2.1 con certificado .pfx, genera hash y arma cadena QR oficial", async () => {
    const built = buildUblInvoice({
      type: "FACTURA",
      series: "F001",
      number: 7,
      createdAt: new Date("2026-12-05T18:00:00Z"),
      snapshot: baseSnapshot
    });

    const pfx = createTestPfx("clave-prueba-123");
    const cert = loadPfxBuffer(pfx, "clave-prueba-123");
    const { signedXml, hash } = signUblXml(built.xml, cert);

    expect(hash.length).toBeGreaterThan(20);
    expect(signedXml).toContain('Id="SignatureSP"');
    expect(signedXml).toContain("<ds:SignatureValue>");
    expect(signedXml).toContain("<ds:X509Certificate>");

    const qr = buildQrText({
      ruc: baseSnapshot.business.ruc,
      typeCode: built.typeCode,
      series: "F001",
      paddedNumber: built.paddedNumber,
      taxAmount: built.taxAmount,
      payableAmount: built.payableAmount,
      issueDate: built.issueDate,
      customerDocType: built.customerDocType,
      customerDocNumber: built.customerDocNumber,
      hash
    });
    expect(qr).toBe(`20123456789|01|F001|00000007|18.00|118.00|2026-12-05|6|20987654321|${hash}|`);

    const zipB64 = await zipSignedXml(built.fileName, signedXml);
    const envelope = buildSendBillEnvelope({
      ruc: baseSnapshot.business.ruc,
      solUser: "MODDATOS",
      solPass: "moddatos",
      fileName: built.fileName,
      zipBase64: zipB64
    });
    expect(envelope).toContain("<wsse:Username>20123456789MODDATOS</wsse:Username>");
    expect(envelope).toContain("<fileName>20123456789-01-F001-00000007.zip</fileName>");
    // Generar la clave RSA en JavaScript tarda un tiempo aleatorio: bajo carga puede pasar de 5 s.
  }, 30_000);

  it("parsea correctamente un CDR aceptado, un CDR rechazado y un SOAP Fault", async () => {
    const makeSoapWithCdr = async (code: string, description: string) => {
      const cdrXml = `<?xml version="1.0" encoding="UTF-8"?>
        <ar:ApplicationResponse xmlns:ar="urn:oasis:names:specification:ubl:schema:xsd:ApplicationResponse-2"
          xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
          xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
          <cac:DocumentResponse>
            <cac:Response>
              <cbc:ResponseCode>${code}</cbc:ResponseCode>
              <cbc:Description>${description}</cbc:Description>
            </cac:Response>
          </cac:DocumentResponse>
        </ar:ApplicationResponse>`;
      const zip = new JSZip();
      zip.file("R-20123456789-01-F001-00000007.xml", cdrXml);
      const b64 = await zip.generateAsync({ type: "base64" });
      return `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><br:sendBillResponse xmlns:br="http://service.sunat.gob.pe"><applicationResponse>${b64}</applicationResponse></br:sendBillResponse></soap:Body></soap:Envelope>`;
    };

    const ok = await parseSendBillResponse(await makeSoapWithCdr("0", "La Factura numero F001-00000007, ha sido aceptada"));
    expect(ok.accepted).toBe(true);
    expect(ok.cdrCode).toBe("0");
    expect(ok.cdrDescription).toContain("aceptada");

    const rejected = await parseSendBillResponse(await makeSoapWithCdr("2335", "El RUC del receptor no existe"));
    expect(rejected.accepted).toBe(false);
    expect(rejected.cdrCode).toBe("2335");

    const faultSoap = `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><soap:Fault><faultcode>soap-env:Client.0100</faultcode><faultstring>El sistema no puede responder su solicitud</faultstring></soap:Fault></soap:Body></soap:Envelope>`;
    await expect(parseSendBillResponse(faultSoap)).rejects.toMatchObject({ code: 100 });
    await expect(parseSendBillResponse(faultSoap)).rejects.toBeInstanceOf(SunatFault);

    // 4000+ = aceptado con observaciones.
    expect((await parseSendBillResponse(await makeSoapWithCdr("4252", "Observación"))).accepted).toBe(true);
  });

  it("extrae el código numérico del SOAP Fault", () => {
    expect(faultNumber("soap-env:Client.1033", "")).toBe(1033);
    expect(faultNumber("soap-env:Server", "0109 El servicio no está disponible")).toBe(109);
    expect(faultNumber("", "")).toBeNull();
  });

  it("la propina no va al comprobante y el recargo al consumo es un cargo sin IGV (código 46)", () => {
    // Consumo 118.00 con IGV + recargo 10.00 + propina 5.00 = 133.00 cobrados.
    const a = documentAmounts({ ...baseSnapshot, total: "133.00", serviceCharge: "10.00", tip: "5.00" });
    expect(a).toMatchObject({ saleCents: 11800, taxableBaseCents: 10000, taxCents: 1800, serviceCents: 1000, payableCents: 12800 });
    const xml = buildUblInvoice({ type: "FACTURA", series: "F001", number: 1, createdAt: new Date("2026-12-05T15:00:00Z"), snapshot: { ...baseSnapshot, total: "133.00", serviceCharge: "10.00", tip: "5.00" } }).xml;
    expect(xml).toContain(">46</cbc:AllowanceChargeReasonCode>");
    expect(xml).toContain('<cbc:ChargeTotalAmount currencyID="PEN">10.00</cbc:ChargeTotalAmount>');
    expect(xml).toContain('<cbc:PayableAmount currencyID="PEN">128.00</cbc:PayableAmount>');
    expect(xml).toContain('<cbc:TaxAmount currencyID="PEN">18.00</cbc:TaxAmount>');
    expect(xml).not.toContain("Recargo de servicio / otros cargos");
  });

  it("el descuento reduce la base imponible (código 02) y los totales cuadran al céntimo", () => {
    // Líneas 118.00, descuento 18.00 → venta 100.00 con IGV: base 84.75, IGV 15.25.
    const a = documentAmounts({ ...baseSnapshot, total: "100.00", discount: "18.00" });
    expect(a.taxableBaseCents + a.taxCents).toBe(10000);
    expect(a).toMatchObject({ linesBaseCents: 10000, taxableBaseCents: 8475, discountBaseCents: 1525, taxCents: 1525 });
  });

  it("nota de crédito: referencia al comprobante, motivo del catálogo 09 y serie con la misma letra", () => {
    const input = { series: "FC01", number: 3, createdAt: new Date("2026-12-05T15:00:00Z"), snapshot: baseSnapshot, referenceType: "FACTURA" as const, referenceSeries: "F001", referenceNumber: 7, reasonCode: "01", reason: "Anulación de la operación" };
    const built = buildUblCreditNote(input);
    expect(built.typeCode).toBe("07");
    expect(built.fileName).toBe("20123456789-07-FC01-00000003");
    expect(built.xml).toContain("<CreditNote");
    expect(built.xml).toContain("<cbc:ReferenceID>F001-00000007</cbc:ReferenceID>");
    expect(built.xml).toContain(">01</cbc:ResponseCode>");
    expect(built.xml).toContain("<cac:CreditNoteLine>");
    expect(() => buildUblCreditNote({ ...input, series: "BC01" })).toThrow(/empezar con F/);
  });
});
