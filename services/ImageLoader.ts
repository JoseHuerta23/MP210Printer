import { Asset } from 'expo-asset';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { File } from 'expo-file-system';
import { PRINTER_WIDTH_PX } from './ImagePrinting';

// @ts-ignore — upng-js no tiene tipos declarados
import UPNG from 'upng-js';

/**
 * Carga una imagen por URI local, la redimensiona a 384 px de ancho
 * (ancho de papel 58 mm) y devuelve los píxeles en escala de grises (0-255).
 * Los píxeles transparentes se convierten a blanco (fondo de papel).
 */
export async function loadImageAsGrayscale(uri: string): Promise<{
  pixels: Uint8Array;
  width: number;
  height: number;
}> {
  const context = ImageManipulator.manipulate(uri);
  context.resize({ width: PRINTER_WIDTH_PX });
  const imageRef = await context.renderAsync();
  const resized = await imageRef.saveAsync({ format: SaveFormat.PNG });
  context.release();
  imageRef.release();

  // File.arrayBuffer() evita la ida y vuelta por base64
  const arrayBuffer = await new File(resized.uri).arrayBuffer();

  const decoded = UPNG.decode(arrayBuffer);
  const rgba = new Uint8Array(UPNG.toRGBA8(decoded)[0]);

  const { width, height } = decoded;
  const grayscale = new Uint8Array(width * height);

  for (let i = 0; i < width * height; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    const a = rgba[i * 4 + 3];
    grayscale[i] = a < 128
      ? 255
      : Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  }

  return { pixels: grayscale, width, height };
}

/**
 * Carga el ícono de la app como imagen de prueba.
 * Usa assets/icon.png que ya está en el proyecto.
 */
export async function loadTestImage(): Promise<{
  pixels: Uint8Array;
  width: number;
  height: number;
}> {
  const [asset] = await Asset.loadAsync(require('../assets/icon.png'));
  if (!asset.localUri) {
    throw new Error('No se pudo cargar el asset localmente — intenta en un build de desarrollo');
  }
  return loadImageAsGrayscale(asset.localUri);
}
