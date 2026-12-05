# Certificado digital SUNAT

Copia aquí el certificado como `certificado.pfx`. Git ignora todo lo demás en esta carpeta.

- Con Docker (`npm run stack:up`), el worker monta esta carpeta en `/run/sunat`, en modo solo lectura. Basta con que `SUNAT_CERT_PATH` no esté vacía en `.env`.
- Con `npm run dev`, usa `SUNAT_CERT_PATH=./infra/sunat/certificado.pfx`.
- La web no recibe la clave SOL ni la del certificado. Solo el worker firma y envía.

Guía completa en `docs/FACTURACION_SUNAT.md`.
