import { NativeModules } from 'react-native';
import base64 from 'base64-js';
import { PRINTER_WIDTH_PX } from './ImagePrinting';

const Native = NativeModules.PDFRasterizer as {
  renderPage(fileUri: string, pageIndex: number, targetWidth: number): Promise<{
    base64: string; width: number; height: number;
  }>;
  renderPageAsEscPos(fileUri: string, pageIndex: number, targetWidth: number, verticalScale: number): Promise<string>;
  renderPageAsPng(fileUri: string, pageIndex: number, maxWidth: number): Promise<{
    base64: string; width: number; height: number;
  }>;
  extractText(fileUri: string, pageIndex: number): Promise<string>;
  getPageCount(fileUri: string): Promise<number>;
} | undefined;

function assertNative(): NonNullable<typeof Native> {
  if (!Native) {
    throw new Error(
      'El módulo nativo PDFRasterizer no está disponible. ' +
      'Ejecuta `npx expo run:ios --device` para reconstruir.'
    );
  }
  return Native;
}

/**
 * Devuelve el número de páginas del PDF.
 */
export async function getPDFPageCount(fileUri: string): Promise<number> {
  return assertNative().getPageCount(fileUri);
}

/**
 * Renderiza una página del PDF a escala de grises (1 byte/px, 0=negro 255=blanco),
 * escalada a PRINTER_WIDTH_PX (384 px = 58 mm).
 */
export async function renderPDFPageAsGrayscale(
  fileUri: string,
  pageIndex = 0
): Promise<{ pixels: Uint8Array; width: number; height: number }> {
  const result = await assertNative().renderPage(fileUri, pageIndex, PRINTER_WIDTH_PX);
  const pixels = base64.toByteArray(result.base64);
  return { pixels, width: result.width, height: result.height };
}

/**
 * Versión optimizada: renderiza, dithering y empaquetado ESC/POS
 * ocurren en C nativo. Devuelve los bytes ESC/POS listos para enviar.
 * Usar en lugar de renderPDFPageAsGrayscale + printImage para máxima velocidad.
 */
/** Extrae el texto plano de una página — ~50x más rápido que modo imagen. */
export async function extractPDFPageText(fileUri: string, pageIndex = 0): Promise<string> {
  return assertNative().extractText(fileUri, pageIndex);
}

/**
 * Renderiza una página del PDF a PNG con fondo blanco.
 * Devuelve un data URI listo para usar en <Image source={{ uri }} /> de React Native.
 */
export async function renderPDFPageAsPng(
  fileUri: string,
  pageIndex = 0,
  maxWidth = 600
): Promise<{ dataUri: string; width: number; height: number } | null> {
  const result = await assertNative().renderPageAsPng(fileUri, pageIndex, maxWidth);
  if (!result?.base64) return null;
  return {
    dataUri: `data:image/jpeg;base64,${result.base64}`,
    width: result.width,
    height: result.height,
  };
}

/** verticalScale: 1.0 = calidad completa, 0.65 = modo rápido (~35% menos datos) */
export async function renderPDFPageAsEscPosBytes(
  fileUri: string,
  pageIndex = 0,
  verticalScale = 1.0
): Promise<Uint8Array | null> {
  const b64 = await assertNative().renderPageAsEscPos(fileUri, pageIndex, PRINTER_WIDTH_PX, verticalScale);
  if (!b64) return null;
  return base64.toByteArray(b64);
}
