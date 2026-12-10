/**
 * Conversión de imagen (escala de grises) a comandos ESC/POS raster,
 * aplicando dithering Floyd-Steinberg para simular tonos en una
 * impresora térmica que solo imprime blanco/negro puro.
 *
 * Uso típico: PDF → renderizar página a imagen → escalar a 384px de
 * ancho (58mm) → convertir a escala de grises → pasar por estas
 * funciones → enviar los bytes resultantes por BLE, troceados de 20 en 20.
 */

/** Ancho estándar en píxeles para papel térmico de 58mm */
export const PRINTER_WIDTH_PX = 384;

/**
 * Aplica dithering Floyd-Steinberg sobre un arreglo de píxeles en
 * escala de grises (0-255). Devuelve un nuevo arreglo donde cada
 * valor es 0 (negro) o 255 (blanco) — no hay grises intermedios.
 */
export function floydSteinbergDither(
  pixels: ArrayLike<number>,
  width: number,
  height: number
): Float32Array {
  const buf = Float32Array.from(pixels);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const oldPixel = buf[idx];
      const newPixel = oldPixel < 128 ? 0 : 255;
      buf[idx] = newPixel;
      const error = oldPixel - newPixel;

      // Distribuir el error de cuantización a los píxeles vecinos
      if (x + 1 < width) {
        buf[idx + 1] += error * (7 / 16);
      }
      if (x - 1 >= 0 && y + 1 < height) {
        buf[idx - 1 + width] += error * (3 / 16);
      }
      if (y + 1 < height) {
        buf[idx + width] += error * (5 / 16);
      }
      if (x + 1 < width && y + 1 < height) {
        buf[idx + 1 + width] += error * (1 / 16);
      }
    }
  }

  return buf;
}

/**
 * Empaqueta píxeles ya "ditherizados" (solo 0 o 255) en el formato
 * de comando ESC/POS raster: GS v 0 (impresión de imagen bit a bit).
 * Cada bit representa un píxel: 1 = imprime (negro), 0 = no imprime (blanco).
 */
export function packToEscPosRaster(
  ditheredPixels: ArrayLike<number>,
  width: number,
  height: number
): Uint8Array {
  const bytesPerRow = Math.ceil(width / 8);
  const imageData = new Uint8Array(bytesPerRow * height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const pixel = ditheredPixels[y * width + x];
      const isBlack = pixel < 128 ? 1 : 0;
      if (isBlack) {
        const byteIndex = y * bytesPerRow + Math.floor(x / 8);
        const bitIndex = 7 - (x % 8); // MSB primero, como espera ESC/POS
        imageData[byteIndex] |= 1 << bitIndex;
      }
    }
  }

  // Cabecera del comando: GS v 0, modo normal, ancho y alto en bytes little-endian
  const xL = bytesPerRow & 0xff;
  const xH = (bytesPerRow >> 8) & 0xff;
  const yL = height & 0xff;
  const yH = (height >> 8) & 0xff;

  const header = new Uint8Array([0x1d, 0x76, 0x30, 0x00, xL, xH, yL, yH]);
  const result = new Uint8Array(header.length + imageData.length);
  result.set(header, 0);
  result.set(imageData, header.length);
  return result;
}

/**
 * Función de conveniencia: toma píxeles en escala de grises y devuelve
 * directamente los bytes ESC/POS listos para enviar a la impresora.
 */
export function grayscaleImageToEscPos(
  pixels: ArrayLike<number>,
  width: number,
  height: number
): Uint8Array {
  const dithered = floydSteinbergDither(pixels, width, height);
  return packToEscPosRaster(dithered, width, height);
}