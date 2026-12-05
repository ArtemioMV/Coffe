export const brandName = "La Posada Cajamarquina";
export const brandAssets = {
  logo: { src: "/brand/logo.webp", width: 1024, height: 1024, transparent: true },
  logoInverse: { src: "/brand/logo-inverso.webp", width: 1024, height: 1024, transparent: true },
  logoDark: { src: "/brand/logo-oscuro.webp", width: 1024, height: 1024, transparent: false },
  symbol: { src: "/brand/simbolo.webp", width: 1024, height: 1024, transparent: true },
  wordmark: { src: "/brand/texto.webp", width: 1500, height: 500, transparent: true },
  wordmarkInverse: { src: "/brand/texto-inverso.webp", width: 1500, height: 500, transparent: true },
  horizontal: { src: "/brand/horizontal.webp", width: 1500, height: 500, transparent: true },
  horizontalInverse: { src: "/brand/horizontal-inverso.webp", width: 1500, height: 500, transparent: true },
  bannerWhite: { src: "/brand/banner-blanco.webp", width: 1800, height: 600, transparent: false },
  bannerDark: { src: "/brand/banner-oscuro.webp", width: 1800, height: 600, transparent: false },
  bannerTransparent: { src: "/brand/banner-transparente.webp", width: 1800, height: 600, transparent: true },
} as const;

export const brandLogo = brandAssets.logo.src;
