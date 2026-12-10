/**
 * Convierte texto en español (UTF-8, como lo maneja JS normalmente) a
 * bytes compatibles con la tabla de caracteres CP437, que es la que
 * usan la mayoría de impresoras térmicas ESC/POS económicas (incluida
 * la MP210). Sin esto, acentos y ñ se imprimen como símbolos corruptos,
 * y los emojis no se pueden representar como texto en absoluto.
 */

// Mapeo de los caracteres especiales en español más comunes a su
// byte correspondiente en CP437 (Code Page 437 / DOS Latin US)
const CP437_MAP: Record<string, number> = {
  á: 0xa0, é: 0x82, í: 0xa1, ó: 0xa2, ú: 0xa3,
  Á: 0xb5, É: 0x90, Í: 0xd6, Ó: 0xe0, Ú: 0xe9,
  ñ: 0xa4, Ñ: 0xa5,
  ü: 0x81, Ü: 0x9a,
  '¿': 0xa8, '¡': 0xad,
};

/**
 * Convierte un string a un arreglo de bytes listo para imprimir.
 * - Letras/números/signos ASCII básicos: se mandan tal cual
 * - Acentos, ñ, ¿, ¡: se convierten a su byte CP437 correspondiente
 * - Emojis y otros caracteres no soportados: se omiten (no hay forma
 *   de representarlos como texto en una impresora térmica; si se
 *   necesitan, hay que imprimirlos como imagen usando el pipeline
 *   de dithering en ImagePrinting.ts)
 */
export function textToPrinterBytes(text: string): number[] {
  const bytes: number[] = [];

  for (const char of text) {
    const codePoint = char.codePointAt(0)!;

    if (codePoint <= 0x7f) {
      // ASCII básico: letras sin acento, números, signos de puntuación comunes
      bytes.push(codePoint);
    } else if (CP437_MAP[char] !== undefined) {
      bytes.push(CP437_MAP[char]);
    } else if (codePoint > 0xffff) {
      // Emoji u otro carácter fuera del rango básico multilingüe: se omite
      continue;
    } else {
      // Cualquier otro carácter especial no contemplado: se reemplaza por '?'
      bytes.push(0x3f);
    }
  }

  return bytes;
}