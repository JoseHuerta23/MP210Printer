import { BleManager, Device, State as BleState } from 'react-native-ble-plx';
import base64 from 'base64-js';
import { textToPrinterBytes } from './TextEncoding';
import { grayscaleImageToEscPos } from './ImagePrinting';

const SERVICE_UUID = '49535343-FE7D-4AE5-8FA9-9FAFD205E455';
const WRITE_CHAR_UUID = '49535343-8841-43F4-A8D4-ECBE34729BB3';

export type DiscoveredDevice = {
  id: string;
  name: string;
  rssi: number | null;
};

// Milisegundos de pausa entre chunks. Ajustar hacia abajo (ej. 10) si la
// impresora no muestra artefactos; subir (ej. 30) si se corrompen líneas.
// El delay se calcula dinámicamente en función del chunk size (ver chunkDelayMs).
// No existe un valor fijo óptimo porque depende del tamaño del chunk negociado.

export enum PrinterStatus {
  DISCONNECTED = 'DISCONNECTED',
  BLUETOOTH_OFF = 'BLUETOOTH_OFF',
  SCANNING = 'SCANNING',
  CONNECTING = 'CONNECTING',
  CONNECTED = 'CONNECTED',
  PRINTING = 'PRINTING',
  ERROR = 'ERROR',
}

export type StatusListener = (status: PrinterStatus, message?: string) => void;

/** Concatena varios arrays de bytes en uno solo, sin depender de Buffer */
function concatBytes(chunks: number[][]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    result.set(c, offset);
    offset += c.length;
  }
  return result;
}

class PrinterService {
  private manager = new BleManager();
  private device: Device | null = null;
  private listeners: StatusListener[] = [];
  private currentStatus: PrinterStatus = PrinterStatus.DISCONNECTED;
  // iOS negocia el MTU automáticamente al conectar; se actualiza en scanAndConnect.
  // Default conservador de 20 bytes (mínimo BLE) por si la negociación falla.
  private chunkSize = 20;

  private customDelayMs: number | null = null;

  // Delay mínimo para que el chip BLE (CC41/HM-10) pueda drenar el buffer UART.
  // Asumimos UART a ~115200 baud (11.5 bytes/ms) como escenario optimista.
  // Fórmula: ceil(chunkSize / 10) → mínimo 2ms para chunks muy pequeños.
  // Si customDelayMs está configurado (desde Ajustes), ese valor tiene prioridad.
  private get chunkDelayMs(): number {
    if (this.customDelayMs !== null) return this.customDelayMs;
    return Math.max(2, Math.ceil(this.chunkSize / 10));
  }

  setCustomDelay(ms: number | null) { this.customDelayMs = ms; }

  getChunkSize() { return this.chunkSize; }

  onStatusChange(listener: StatusListener) {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private setStatus(status: PrinterStatus, message?: string) {
    this.currentStatus = status;
    this.listeners.forEach((l) => l(status, message));
  }

  getStatus() {
    return this.currentStatus;
  }

  private async checkBluetoothOn(): Promise<boolean> {
    const state = await this.manager.state();
    if (state !== BleState.PoweredOn) {
      this.setStatus(PrinterStatus.BLUETOOTH_OFF, 'El Bluetooth del teléfono está apagado');
      return false;
    }
    return true;
  }

  /**
   * Escanea dispositivos BLE cercanos y devuelve los que coincidan con alguno
   * de estos criterios: nombre contiene nameFilter, anuncian el SERVICE_UUID,
   * o su ID coincide con savedDeviceId (impresora guardada previamente).
   */
  async scanDevices(opts: {
    timeoutMs?: number;
    nameFilter?: string;
    savedDeviceId?: string | null;
  } = {}): Promise<DiscoveredDevice[]> {
    const btReady = await this.checkBluetoothOn();
    if (!btReady) throw new Error('Activa el Bluetooth de tu teléfono para continuar');

    const { timeoutMs = 8000, nameFilter = 'MP210', savedDeviceId = null } = opts;
    this.setStatus(PrinterStatus.SCANNING);

    return new Promise((resolve, reject) => {
      const found = new Map<string, DiscoveredDevice>();

      const finish = () => {
        this.manager.stopDeviceScan();
        this.setStatus(PrinterStatus.DISCONNECTED);
        resolve(
          [...found.values()].sort((a, b) => (b.rssi ?? -100) - (a.rssi ?? -100))
        );
      };

      const timer = setTimeout(finish, timeoutMs);

      this.manager.startDeviceScan(null, { allowDuplicates: false }, (error, device) => {
        if (error) {
          clearTimeout(timer);
          this.manager.stopDeviceScan();
          this.setStatus(PrinterStatus.ERROR, error.message);
          reject(new Error('Error al escanear: ' + error.message));
          return;
        }
        if (!device) return;

        const nameOk = nameFilter
          ? device.name?.toLowerCase().includes(nameFilter.toLowerCase())
          : false;
        // Algunos chips CC41/HM-10 anuncian el UUID del servicio en el paquete de advertisement
        const serviceOk = device.serviceUUIDs?.some(
          u => u.toUpperCase() === SERVICE_UUID.toUpperCase()
        );
        const isSaved = savedDeviceId ? device.id === savedDeviceId : false;

        if (nameOk || serviceOk || isSaved) {
          found.set(device.id, {
            id: device.id,
            name: device.name ?? `Dispositivo ${device.id.slice(-4).toUpperCase()}`,
            rssi: device.rssi ?? null,
          });
        }
      });
    });
  }

  /** Conecta a un dispositivo específico por su ID BLE. */
  async connectToDevice(device: DiscoveredDevice): Promise<void> {
    this.setStatus(PrinterStatus.CONNECTING);
    try {
      const connected = await this.manager.connectToDevice(device.id);
      await connected.discoverAllServicesAndCharacteristics();

      try { await connected.requestMTU(512); } catch { /* chip no lo soporta */ }

      this.chunkSize = Math.max(20, connected.mtu - 3);
      this.device = connected;

      this.setStatus(PrinterStatus.CONNECTING,
        `MTU: ${connected.mtu}B → chunk: ${this.chunkSize}B, delay: ${this.chunkDelayMs}ms`);

      connected.onDisconnected((disconnectError) => {
        this.device = null;
        this.chunkSize = 20;
        this.setStatus(
          PrinterStatus.DISCONNECTED,
          disconnectError ? 'La impresora se desconectó inesperadamente' : 'Impresora desconectada'
        );
      });

      this.setStatus(PrinterStatus.CONNECTED);
    } catch (e: any) {
      this.setStatus(PrinterStatus.ERROR, e.message);
      throw new Error('No se pudo conectar a la impresora: ' + e.message);
    }
  }

  /**
   * Auto-connect silencioso al iniciar la app.
   * Solo conecta si el dispositivo previamente guardado (por ID) está visible.
   * No auto-conecta a dispositivos desconocidos: requiere confirmación manual
   * la primera vez para evitar que un dispositivo cercano con el mismo nombre
   * o UUID genérico sea tomado como la impresora válida.
   */
  async scanAndConnect(opts: {
    nameFilter?: string;
    savedDeviceId?: string | null;
  } = {}): Promise<void> {
    if (!opts.savedDeviceId) {
      this.setStatus(PrinterStatus.DISCONNECTED);
      throw new Error('Conecta la impresora manualmente la primera vez.');
    }
    const devices = await this.scanDevices({ ...opts, timeoutMs: 8000 });
    const savedDevice = devices.find(d => d.id === opts.savedDeviceId) ?? null;
    if (!savedDevice) {
      this.setStatus(PrinterStatus.DISCONNECTED);
      throw new Error('No se encontró la impresora guardada. Conéctala manualmente.');
    }
    await this.connectToDevice(savedDevice);
  }

  /** Envía un payload completo en chunks del tamaño MTU negociado. */
  private async sendBytes(payload: Uint8Array): Promise<void> {
    // Pipelining: envía PIPELINE chunks en paralelo por cada "ráfaga".
    // Cuando el chip BLE tiene espacio en la ventana de conexión, varios
    // chunks pueden ir en el mismo evento BLE, reduciendo el tiempo total.
    const PIPELINE = 6;
    const batchDelay = this.chunkDelayMs * PIPELINE;

    for (let i = 0; i < payload.length; i += this.chunkSize * PIPELINE) {
      const writes: Promise<void>[] = [];
      for (let p = 0; p < PIPELINE; p++) {
        const start = i + p * this.chunkSize;
        if (start >= payload.length) break;
        const chunk = payload.subarray(start, Math.min(start + this.chunkSize, payload.length));
        writes.push(this.writeChunkWithRetry(base64.fromByteArray(chunk), 3));
      }
      await Promise.all([
        Promise.all(writes),
        new Promise((r) => setTimeout(r, batchDelay)),
      ]);
    }
  }

  /** Envía bytes ESC/POS crudos sin encabezado ni pie — para payloads compuestos (logo + texto). */
  async sendRaw(payload: Uint8Array): Promise<void> {
    if (!this.device) {
      this.setStatus(PrinterStatus.ERROR, 'Sin conexión');
      throw new Error('La impresora no está conectada. Conéctala primero.');
    }
    this.setStatus(PrinterStatus.PRINTING);
    try {
      await this.sendBytes(payload);
      this.setStatus(PrinterStatus.CONNECTED, 'Enviado correctamente');
    } catch (e: any) {
      this.setStatus(PrinterStatus.ERROR, e.message);
      throw new Error('Falló el envío a la impresora: ' + e.message);
    }
  }

  async print(text: string): Promise<void> {
    if (!this.device) {
      this.setStatus(PrinterStatus.ERROR, 'Intento de imprimir sin conexión');
      throw new Error('La impresora no está conectada. Conéctala primero.');
    }
    this.setStatus(PrinterStatus.PRINTING);
    try {
      const escInit = [0x1b, 0x40];
      const textBytes = textToPrinterBytes(text + '\n\n\n');
      const cut = [0x1d, 0x56, 0x00];
      await this.sendBytes(concatBytes([escInit, textBytes, cut]));
      this.setStatus(PrinterStatus.CONNECTED, 'Impresión enviada correctamente');
    } catch (e: any) {
      this.setStatus(PrinterStatus.ERROR, 'Error al imprimir: ' + e.message);
      throw new Error('Falló el envío a la impresora. Verifica que tenga papel y esté encendida, e intenta de nuevo.');
    }
  }

  /** Envía bytes ESC/POS ya preparados (sin dithering en JS). Usar con renderPDFPageAsEscPosBytes. */
  async printRawEscPos(escPosBytes: Uint8Array): Promise<void> {
    if (!this.device) {
      this.setStatus(PrinterStatus.ERROR, 'Intento de imprimir sin conexión');
      throw new Error('La impresora no está conectada. Conéctala primero.');
    }
    this.setStatus(PrinterStatus.PRINTING);
    try {
      const escInit       = new Uint8Array([0x1b, 0x40]); // init
      const resetSpacing  = new Uint8Array([0x1b, 0x32]); // ESC 2: spacing estándar
      // 4 LF × ~3.5 mm = ~14 mm de papel en blanco para cortar limpio
      const feed          = new Uint8Array(4).fill(0x0a);

      const payload = new Uint8Array(
        escInit.length + escPosBytes.length + resetSpacing.length + feed.length
      );
      payload.set(escInit, 0);
      payload.set(escPosBytes, escInit.length);
      payload.set(resetSpacing, escInit.length + escPosBytes.length);
      payload.set(feed, escInit.length + escPosBytes.length + resetSpacing.length);

      await this.sendBytes(payload);
      this.setStatus(PrinterStatus.CONNECTED, 'Imagen enviada correctamente');
    } catch (e: any) {
      this.setStatus(PrinterStatus.ERROR, 'Error al imprimir: ' + e.message);
      throw new Error('Falló el envío a la impresora. Verifica que tenga papel y esté encendida.');
    }
  }

  async printImage(pixels: ArrayLike<number>, width: number, height: number): Promise<void> {
    if (!this.device) {
      this.setStatus(PrinterStatus.ERROR, 'Intento de imprimir sin conexión');
      throw new Error('La impresora no está conectada. Conéctala primero.');
    }
    this.setStatus(PrinterStatus.PRINTING);
    try {
      const escInit = new Uint8Array([0x1b, 0x40]);
      const imageBytes = grayscaleImageToEscPos(pixels, width, height);
      const feed = new Uint8Array([0x0a, 0x0a, 0x0a]);

      const payload = new Uint8Array(escInit.length + imageBytes.length + feed.length);
      payload.set(escInit, 0);
      payload.set(imageBytes, escInit.length);
      payload.set(feed, escInit.length + imageBytes.length);

      await this.sendBytes(payload);
      this.setStatus(PrinterStatus.CONNECTED, 'Imagen enviada correctamente');
    } catch (e: any) {
      this.setStatus(PrinterStatus.ERROR, 'Error al imprimir imagen: ' + e.message);
      throw new Error('Falló el envío de la imagen. Verifica que la impresora tenga papel y esté encendida.');
    }
  }

  private async writeChunkWithRetry(base64Chunk: string, retries: number): Promise<void> {
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        if (!this.device) throw new Error('Dispositivo desconectado durante la impresión');
        await this.device.writeCharacteristicWithoutResponseForService(
          SERVICE_UUID,
          WRITE_CHAR_UUID,
          base64Chunk
        );
        return;
      } catch (e) {
        if (attempt === retries) throw e;
        await new Promise((r) => setTimeout(r, 100 * attempt));
      }
    }
  }

  disconnect() {
    this.device?.cancelConnection();
    this.device = null;
    this.chunkSize = 20;
    this.setStatus(PrinterStatus.DISCONNECTED);
  }
}

export default new PrinterService();
