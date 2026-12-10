import { NativeModules } from 'react-native';

const Native = NativeModules.AppGroupBridge as {
  checkPendingPDF(): Promise<string | null>;
  clearPendingPDF(): Promise<void>;
} | undefined;

/** Devuelve el file:// URI del PDF guardado por la Share Extension, o null. */
export async function checkPendingPDF(): Promise<string | null> {
  return Native?.checkPendingPDF() ?? null;
}

/** Elimina el PDF pendiente tras imprimirlo. */
export async function clearPendingPDF(): Promise<void> {
  await Native?.clearPendingPDF();
}
