import {
  createContext, useCallback, useContext, useEffect, useMemo,
  useRef, useState, type Dispatch, type SetStateAction,
} from 'react';
import { Alert, AppState, Linking } from 'react-native';
import { Asset } from 'expo-asset';

import PrinterService, { PrinterStatus, type DiscoveredDevice } from '../services/PrinterService';
import { getPDFPageCount, renderPDFPageAsEscPosBytes, renderPDFPageAsPng } from '../services/PDFRasterizer';
import { checkPendingPDF, clearPendingPDF } from '../services/AppGroupBridge';
import { loadImageAsGrayscale } from '../services/ImageLoader';
import { grayscaleImageToEscPos } from '../services/ImagePrinting';
import { textToPrinterBytes } from '../services/TextEncoding';
import {
  loadSettings, saveSettings, loadHistory, addHistoryEntry, clearHistory,
  saveLastPDF, getLastPDF, clearLastPDF, DEFAULT_SETTINGS,
  savePDFForEntry, getPDFForEntry,
} from '../services/AppStorage';
import type { AppSettings, PrintHistoryEntry } from '../services/AppStorage';

// ── Tipos ─────────────────────────────────────────────────────────────────────

export type PreviewData = {
  uri: string;
  dataUri: string | null;
  filename: string;
  pageCount: number;
  aspectRatio: number;
};

type AppContextValue = {
  appReady: boolean;
  status: PrinterStatus;
  progress: string;
  settings: AppSettings;
  history: PrintHistoryEntry[];
  pendingInfo: { uri: string; label: string } | null;
  previewVisible: boolean;
  previewData: PreviewData | null;
  showComposer: boolean;
  isBusy: boolean;
  isConnected: boolean;
  discoveredDevices: DiscoveredDevice[];
  showDevicePicker: boolean;
  connect: () => Promise<void>;
  selectDevice: (device: DiscoveredDevice) => Promise<void>;
  cancelDevicePicker: () => void;
  disconnect: () => void;
  applySettings: (s: AppSettings) => void;
  clearCache: () => void;
  clearPrintHistory: () => void;
  showPreview: (uri: string, filename?: string) => Promise<void>;
  handlePrintFromPreview: (fast: boolean) => void;
  handleReprint: () => void;
  printTestPage: () => Promise<void>;
  deletePending: () => Promise<void>;
  reprintEntry: (entry: PrintHistoryEntry) => void;
  setShowComposer: Dispatch<SetStateAction<boolean>>;
  setPreviewVisible: Dispatch<SetStateAction<boolean>>;
  setPreviewData: Dispatch<SetStateAction<PreviewData | null>>;
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function concatUint8(arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) { out.set(a, off); off += a.length; }
  return out;
}

// ── Contexto ──────────────────────────────────────────────────────────────────

const AppContext = createContext<AppContextValue | null>(null);

export function useAppContext(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useAppContext must be used within AppProvider');
  return ctx;
}

// ── Provider ──────────────────────────────────────────────────────────────────

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [appReady, setAppReady]       = useState(false);
  const [status, setStatus]           = useState<PrinterStatus>(PrinterService.getStatus());
  const [progress, setProgress]       = useState('');
  const [settings, setSettings]       = useState<AppSettings>(DEFAULT_SETTINGS);
  const [history, setHistory]         = useState<PrintHistoryEntry[]>([]);
  const [pendingInfo, setPendingInfo] = useState<{ uri: string; label: string } | null>(null);
  const [previewVisible, setPreviewVisible] = useState(false);
  const [previewData, setPreviewData]       = useState<PreviewData | null>(null);
  const [showComposer, setShowComposer]     = useState(false);
  const [discoveredDevices, setDiscoveredDevices] = useState<DiscoveredDevice[]>([]);
  const [showDevicePicker, setShowDevicePicker]   = useState(false);

  const appState    = useRef(AppState.currentState);
  const printing    = useRef(false);
  const pendingURI  = useRef<string | null>(null);
  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);

  const isBusy      = [PrinterStatus.SCANNING, PrinterStatus.CONNECTING, PrinterStatus.PRINTING].includes(status);
  const isConnected = status === PrinterStatus.CONNECTED;

  // ── Settings ──────────────────────────────────────────────────────────────
  const applySettings = useCallback((s: AppSettings) => {
    setSettings(s);
    settingsRef.current = s;
    PrinterService.setCustomDelay(s.bleDelayMs);
    saveSettings(s);
  }, []);

  // ── PDF printing pipeline ─────────────────────────────────────────────────
  const printPDF = useCallback(async (uri: string, fast: boolean, filename = 'Ticket') => {
    if (printing.current) return;
    printing.current = true;
    let success = false;
    let pageCount = 1;
    const s = settingsRef.current;
    try {
      pageCount = await getPDFPageCount(uri);

      if (s.headerText.trim()) {
        await PrinterService.sendRaw(concatUint8([
          new Uint8Array([0x1b, 0x40]),
          new Uint8Array([0x1b, 0x61, 0x01]),
          new Uint8Array(textToPrinterBytes(s.headerText + '\n')),
          new Uint8Array(textToPrinterBytes('--------------------------------\n')),
          new Uint8Array([0x1b, 0x61, 0x00]),
        ]));
      }

      for (let i = 0; i < pageCount; i++) {
        setProgress(pageCount > 1 ? `Procesando pág ${i + 1}/${pageCount}…` : 'Procesando PDF…');
        const escPosBytes = await renderPDFPageAsEscPosBytes(uri, i, fast ? 0.65 : 1.0);
        if (!escPosBytes) continue;
        setProgress(pageCount > 1
          ? `Imprimiendo pág ${i + 1}/${pageCount} (${(escPosBytes.length / 1024).toFixed(1)} KB)…`
          : `Imprimiendo… (${(escPosBytes.length / 1024).toFixed(1)} KB)`);
        await PrinterService.printRawEscPos(escPosBytes);
      }

      const feed = new Uint8Array(s.paperFeed).fill(0x0a);
      if (s.footerText.trim()) {
        await PrinterService.sendRaw(concatUint8([
          new Uint8Array([0x1b, 0x61, 0x01]),
          new Uint8Array(textToPrinterBytes('--------------------------------\n')),
          new Uint8Array(textToPrinterBytes(s.footerText + '\n')),
          new Uint8Array([0x1b, 0x61, 0x00]),
          feed,
        ]));
      } else {
        await PrinterService.sendRaw(feed);
      }

      await saveLastPDF(uri);
      await clearPendingPDF();
      pendingURI.current = null;
      setPendingInfo(null);
      success = true;
      setProgress('');
    } catch (e: any) {
      setProgress('');
      Alert.alert('Error al imprimir PDF', e.message ?? String(e));
    } finally {
      printing.current = false;
      const entryId = Date.now().toString();
      let savedUri: string | undefined;
      if (success) {
        await savePDFForEntry(entryId, uri);
        savedUri = getPDFForEntry(entryId) ?? undefined;
      }
      const entry: PrintHistoryEntry = {
        id: entryId, filename,
        date: new Date().toISOString(), pages: pageCount, success,
        uri: savedUri,
      };
      addHistoryEntry(entry, s.historyLimit);
      setHistory(prev => [entry, ...prev].slice(0, s.historyLimit));
    }
  }, []);

  // ── Vista previa ──────────────────────────────────────────────────────────
  const showPreview = useCallback(async (uri: string, filename = 'Ticket') => {
    setPreviewData({ uri, dataUri: null, filename, pageCount: 1, aspectRatio: 0.77 });
    setPreviewVisible(true);
    try {
      const [count, png] = await Promise.all([
        getPDFPageCount(uri),
        renderPDFPageAsPng(uri, 0, 600),
      ]);
      setPreviewData(prev => prev ? {
        ...prev,
        pageCount: count,
        dataUri: png?.dataUri ?? null,
        aspectRatio: png ? png.width / png.height : 0.77,
      } : null);
    } catch { /* la vista previa puede fallar sin bloquear la impresión */ }
  }, []);

  const handlePrintFromPreview = useCallback((fast: boolean) => {
    setPreviewVisible(false);
    setPreviewData(d => { if (d) printPDF(d.uri, fast, d.filename); return d; });
  }, [printPDF]);

  // ── PDF pendiente de Share Extension ─────────────────────────────────────
  const handlePendingPDF = useCallback(async () => {
    const uri = await checkPendingPDF();
    if (!uri) { setPendingInfo(null); return; }
    pendingURI.current = uri;
    setPendingInfo({ uri, label: 'Ticket compartido' });
    if (PrinterService.getStatus() !== PrinterStatus.CONNECTED) return;
    let pageCount = 1;
    try { pageCount = await getPDFPageCount(uri); }
    catch {
      await clearPendingPDF();
      pendingURI.current = null;
      setPendingInfo(null);
      Alert.alert('No se pudo abrir el PDF', 'El archivo recibido no es un PDF válido o está dañado. Intenta compartirlo de nuevo.');
      return;
    }
    void pageCount;
    showPreview(uri, 'Ticket compartido');
  }, [showPreview]);

  // ── Reimprimir ───────────────────────────────────────────────────────────
  const handleReprint = useCallback(() => {
    const lastUri = getLastPDF();
    if (!lastUri) {
      Alert.alert('Sin impresión previa', 'Aún no hay ningún ticket guardado para reimprimir.');
      return;
    }
    showPreview(lastUri, 'Reimpresión');
  }, [showPreview]);

  // ── Limpiar caché ────────────────────────────────────────────────────────
  const clearCache = useCallback(() => {
    Alert.alert('Limpiar caché', '¿Eliminar los PDFs temporales guardados en el dispositivo?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Limpiar', style: 'destructive',
        onPress: () => {
          clearPendingPDF();
          clearLastPDF();
          pendingURI.current = null;
          setPendingInfo(null);
        },
      },
    ]);
  }, []);

  // ── Limpiar historial ────────────────────────────────────────────────────
  const clearPrintHistory = useCallback(async () => {
    await clearHistory();
    setHistory([]);
  }, []);

  // ── Reimprimir entrada del historial ─────────────────────────────────────
  const reprintEntry = useCallback((entry: PrintHistoryEntry) => {
    if (entry.uri) showPreview(entry.uri, entry.filename);
  }, [showPreview]);

  // ── Eliminar pendiente ───────────────────────────────────────────────────
  const deletePending = useCallback(async () => {
    Alert.alert('Eliminar pendiente', '¿Eliminar el ticket sin imprimirlo?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Eliminar', style: 'destructive',
        onPress: async () => {
          await clearPendingPDF();
          pendingURI.current = null;
          setPendingInfo(null);
        },
      },
    ]);
  }, []);

  // ── Prueba de impresión ──────────────────────────────────────────────────
  const printTestPage = useCallback(async () => {
    try {
      setProgress('Preparando página de prueba…');
      let logoBytes: Uint8Array | null = null;
      try {
        const [asset] = await Asset.loadAsync(require('../assets/mp210-logo-ticket.png'));
        if (asset.localUri) {
          const { pixels, width, height } = await loadImageAsGrayscale(asset.localUri);
          logoBytes = grayscaleImageToEscPos(pixels, width, height);
        }
      } catch { /* logo es opcional */ }

      const now = new Date().toLocaleString('es', {
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
      });
      const headerText = [
        '--------------------------------',
        '   PRUEBA DE IMPRESION MP210    ',
        '--------------------------------',
        '', `Fecha: ${now}`, 'Papel: 58mm  Ancho: 384px',
        `MTU: ${PrinterService.getChunkSize() + 3} bytes`,
        '', '--------------------------------',
        ' Todo funciona correctamente!  ',
        '--------------------------------', '',
      ].join('\n');

      const parts: Uint8Array[] = [
        new Uint8Array([0x1b, 0x40]),
        new Uint8Array([0x1b, 0x61, 0x00]),
        new Uint8Array(textToPrinterBytes(headerText)),
      ];
      if (logoBytes) parts.push(new Uint8Array([0x0a, 0x0a, 0x1b, 0x61, 0x01]), logoBytes, new Uint8Array([0x1b, 0x61, 0x00]));
      parts.push(new Uint8Array([0x0a, 0x0a, 0x0a, 0x0a]));

      await PrinterService.sendRaw(concatUint8(parts));
      setProgress('');
    } catch (e: any) {
      setProgress('');
      Alert.alert('Error en prueba', e.message);
    }
  }, []);

  // ── Conectar / Desconectar ────────────────────────────────────────────────
  const connect = useCallback(async () => {
    const s = settingsRef.current;
    try {
      const devices = await PrinterService.scanDevices({
        nameFilter: s.printerName || 'MP210',
        savedDeviceId: s.savedDeviceId,
      });

      if (devices.length === 0) {
        Alert.alert(
          'No se encontró impresora',
          'Verifica que esté encendida y cerca del teléfono.\n\nSi cambiaste el nombre del dispositivo, actualízalo en Ajustes → Nombre de impresora.'
        );
        return;
      }

      // Si hay una impresora guardada en la lista, conectar directamente.
      // Si solo hay una, conectar también directamente. Solo mostrar el
      // selector cuando hay múltiples y ninguna es la guardada.
      const savedDevice = s.savedDeviceId
        ? devices.find(d => d.id === s.savedDeviceId)
        : null;

      if (savedDevice || devices.length === 1) {
        const target = savedDevice ?? devices[0];
        await PrinterService.connectToDevice(target);
        if (target.id !== s.savedDeviceId) {
          applySettings({ ...s, savedDeviceId: target.id });
        }
      } else {
        setDiscoveredDevices(devices);
        setShowDevicePicker(true);
      }
    } catch (e: any) {
      Alert.alert('No se pudo conectar', e.message);
    }
  }, [applySettings]);

  const selectDevice = useCallback(async (device: DiscoveredDevice) => {
    setShowDevicePicker(false);
    setDiscoveredDevices([]);
    try {
      await PrinterService.connectToDevice(device);
      applySettings({ ...settingsRef.current, savedDeviceId: device.id });
    } catch (e: any) {
      Alert.alert('No se pudo conectar', e.message);
    }
  }, [applySettings]);

  const cancelDevicePicker = useCallback(() => {
    setShowDevicePicker(false);
    setDiscoveredDevices([]);
  }, []);

  const disconnect = useCallback(() => {
    PrinterService.disconnect();
  }, []);

  // ── Main effect ──────────────────────────────────────────────────────────
  useEffect(() => {
    Promise.all([loadSettings(), loadHistory()]).then(([s, h]) => {
      applySettings(s);
      setHistory(h);
      if (s.autoConnect) {
        PrinterService.scanAndConnect({
          nameFilter: s.printerName || 'MP210',
          savedDeviceId: s.savedDeviceId,
        }).then(() => {
          // Si conectó a un dispositivo nuevo (no guardado), lo guardamos
          // Sin embargo scanAndConnect ya conecta al savedDeviceId si existe
        }).catch(() => { /* silencioso en auto-connect */ });
      }
      setAppReady(true);
    });

    const unsubPrinter = PrinterService.onStatusChange((s, msg) => {
      setStatus(s);
      if (msg) setProgress(msg);
      if (s === PrinterStatus.CONNECTED) {
        setProgress('');
        if (pendingURI.current) {
          Alert.alert('Impresora conectada', '¿Ver el PDF para imprimir?', [
            { text: 'Ahora no', style: 'cancel' },
            { text: 'Ver PDF', onPress: () => showPreview(pendingURI.current!, 'Ticket compartido') },
          ]);
        }
      }
    });

    const urlSub = Linking.addEventListener('url', ({ url }) => {
      if (url.startsWith('mp210printer://print')) handlePendingPDF();
    });

    const appStateSub = AppState.addEventListener('change', (next) => {
      if (appState.current.match(/inactive|background/) && next === 'active') handlePendingPDF();
      appState.current = next;
    });

    handlePendingPDF();
    return () => { unsubPrinter(); urlSub.remove(); appStateSub.remove(); };
  }, [handlePendingPDF, showPreview, applySettings]);

  // ── Valor del contexto ────────────────────────────────────────────────────
  const value = useMemo<AppContextValue>(() => ({
    appReady, status, progress, settings, history, pendingInfo,
    previewVisible, previewData, showComposer,
    isBusy, isConnected,
    discoveredDevices, showDevicePicker,
    connect, selectDevice, cancelDevicePicker, disconnect,
    applySettings, clearCache, clearPrintHistory,
    showPreview, handlePrintFromPreview, handleReprint, printTestPage, deletePending,
    reprintEntry,
    setShowComposer, setPreviewVisible, setPreviewData,
  }), [
    appReady, status, progress, settings, history, pendingInfo,
    previewVisible, previewData, showComposer, isBusy, isConnected,
    discoveredDevices, showDevicePicker,
    connect, selectDevice, cancelDevicePicker, disconnect,
    applySettings, clearCache, clearPrintHistory,
    showPreview, handlePrintFromPreview, handleReprint, printTestPage, deletePending,
    reprintEntry,
  ]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
