import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, Animated, AppState, Image, KeyboardAvoidingView, Linking, Modal, Platform,
  ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather, Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as DocumentPicker from 'expo-document-picker';
import { Asset } from 'expo-asset';

SplashScreen.preventAutoHideAsync();

import ComposerModal from './components/ComposerModal';
import PrinterService, { PrinterStatus } from './services/PrinterService';
import { getPDFPageCount, renderPDFPageAsEscPosBytes, renderPDFPageAsPng } from './services/PDFRasterizer';
import { checkPendingPDF, clearPendingPDF } from './services/AppGroupBridge';
import { loadImageAsGrayscale } from './services/ImageLoader';
import { grayscaleImageToEscPos } from './services/ImagePrinting';
import { textToPrinterBytes } from './services/TextEncoding';
import {
  loadSettings, saveSettings, loadHistory, addHistoryEntry, clearHistory,
  saveLastPDF, getLastPDF, clearLastPDF, DEFAULT_SETTINGS,
} from './services/AppStorage';
import type { AppSettings, PrintHistoryEntry } from './services/AppStorage';

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatDate(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const time = d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === today.toDateString())     return `Hoy ${time}`;
  if (d.toDateString() === yesterday.toDateString()) return `Ayer ${time}`;
  return d.toLocaleDateString('es', { day: 'numeric', month: 'short' }) + ' ' + time;
}

function concatUint8(arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) { out.set(a, off); off += a.length; }
  return out;
}

// ── Status config ─────────────────────────────────────────────────────────────

const DOT_COLOR: Record<PrinterStatus, string> = {
  [PrinterStatus.DISCONNECTED]: '#B4B6BB',
  [PrinterStatus.BLUETOOTH_OFF]: '#f59e0b',
  [PrinterStatus.SCANNING]:     '#60a5fa',
  [PrinterStatus.CONNECTING]:   '#60a5fa',
  [PrinterStatus.CONNECTED]:    '#7CF29C',
  [PrinterStatus.PRINTING]:     '#a78bfa',
  [PrinterStatus.ERROR]:        '#ef4444',
};

const STATUS_LABEL: Record<PrinterStatus, string> = {
  [PrinterStatus.DISCONNECTED]: 'Sin conectar',
  [PrinterStatus.BLUETOOTH_OFF]: 'Bluetooth apagado',
  [PrinterStatus.SCANNING]:     'Buscando impresora…',
  [PrinterStatus.CONNECTING]:   'Conectando…',
  [PrinterStatus.CONNECTED]:    'MP210 conectada · 58mm',
  [PrinterStatus.PRINTING]:     'Imprimiendo…',
  [PrinterStatus.ERROR]:        'Error de conexión',
};

// ── Logo programático ─────────────────────────────────────────────────────────

function AppIconBadge() {
  return (
    <LinearGradient
      colors={['#1E40AF', '#2563EB', '#3B82F6']}
      start={{ x: 0.1, y: 0 }}
      end={{ x: 0.9, y: 1 }}
      style={badgeStyles.badge}
    >
      {/* Ícono de impresora */}
      <Feather name="printer" size={48} color="rgba(255,255,255,0.95)" />

      {/* Recibo saliendo por debajo */}
      <View style={badgeStyles.receiptBlock}>
        {[1, 0.65, 0.88, 0.5].map((w, i) => (
          <View key={i} style={[badgeStyles.receiptLine, { width: w * 54 }]} />
        ))}
      </View>
    </LinearGradient>
  );
}

const badgeStyles = StyleSheet.create({
  badge: {
    width: 118,
    height: 118,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  receiptBlock: {
    position: 'absolute',
    bottom: 13,
    alignItems: 'flex-start',
    gap: 4,
  },
  receiptLine: {
    height: 2.5,
    backgroundColor: 'rgba(255,255,255,0.6)',
    borderRadius: 2,
  },
});

// ── Onda BLE ──────────────────────────────────────────────────────────────────

function BleRipple({ startDelay }: { startDelay: number }) {
  const scale   = useRef(new Animated.Value(0.7)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const t = setTimeout(() => {
      Animated.loop(
        Animated.parallel([
          Animated.timing(scale,   { toValue: 2.8, duration: 1800, useNativeDriver: true }),
          Animated.sequence([
            Animated.timing(opacity, { toValue: 0.4, duration: 80,   useNativeDriver: true }),
            Animated.timing(opacity, { toValue: 0,   duration: 1720, useNativeDriver: true }),
          ]),
        ])
      ).start();
    }, startDelay);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Animated.View style={[sStyles.ripple, { opacity, transform: [{ scale }] }]} />
  );
}

// ── Pantalla de carga ─────────────────────────────────────────────────────────

function SplashView() {
  const badgeScale   = useRef(new Animated.Value(0.45)).current;
  const badgeOpacity = useRef(new Animated.Value(0)).current;
  const titleY       = useRef(new Animated.Value(20)).current;
  const titleOpacity = useRef(new Animated.Value(0)).current;
  const tagOpacity   = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.sequence([
      Animated.parallel([
        Animated.spring(badgeScale,   { toValue: 1, friction: 6, tension: 38, useNativeDriver: true }),
        Animated.timing(badgeOpacity, { toValue: 1, duration: 380, useNativeDriver: true }),
      ]),
      Animated.parallel([
        Animated.spring(titleY,       { toValue: 0, friction: 10, tension: 50, useNativeDriver: true }),
        Animated.timing(titleOpacity, { toValue: 1, duration: 320, useNativeDriver: true }),
      ]),
      Animated.timing(tagOpacity, { toValue: 1, duration: 280, useNativeDriver: true }),
    ]).start();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View style={sStyles.root}>
      <StatusBar style="dark" />

      {/* Badge con ondas BLE expandiéndose */}
      <View style={sStyles.logoArea}>
        <BleRipple startDelay={500} />
        <BleRipple startDelay={1100} />
        <BleRipple startDelay={1700} />
        <Animated.View style={[sStyles.badgeShadow, {
          opacity: badgeOpacity,
          transform: [{ scale: badgeScale }],
        }]}>
          <AppIconBadge />
        </Animated.View>
      </View>

      {/* Tipografía */}
      <Animated.View style={[sStyles.textBlock, {
        opacity: titleOpacity,
        transform: [{ translateY: titleY }],
      }]}>
        <Text style={sStyles.appTitle}>MP210</Text>
        <Text style={sStyles.appSub}>PRINTER</Text>
      </Animated.View>

      {/* Spinner */}
      <Animated.View style={[sStyles.loadingRow, { opacity: tagOpacity }]}>
        <ActivityIndicator size="small" color="#2563EB" />
        <Text style={sStyles.loadingLabel}>Iniciando…</Text>
      </Animated.View>
    </View>
  );
}

const sStyles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 32,
  },
  logoArea: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  ripple: {
    position: 'absolute',
    width: 118,
    height: 118,
    borderRadius: 59,
    borderWidth: 1.5,
    borderColor: '#2563EB',
  },
  badgeShadow: {
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.45,
    shadowRadius: 24,
    elevation: 20,
  },
  textBlock: {
    alignItems: 'center',
    gap: 2,
  },
  appTitle: {
    color: '#111827',
    fontSize: 46,
    fontWeight: '900',
    letterSpacing: -1.5,
    lineHeight: 48,
  },
  appSub: {
    color: '#9CA3AF',
    fontSize: 14,
    fontWeight: '400',
    letterSpacing: 5,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  loadingLabel: {
    color: '#2563EB',
    fontSize: 13,
    fontWeight: '500',
  },
});

// ── Preview Modal ─────────────────────────────────────────────────────────────

type PreviewData = {
  uri: string;
  dataUri: string | null;
  filename: string;
  pageCount: number;
  aspectRatio: number;
};

function PreviewModal({ visible, data, defaultQuality, onClose, onPrint }: {
  visible: boolean;
  data: PreviewData | null;
  defaultQuality: AppSettings['defaultQuality'];
  onClose: () => void;
  onPrint: (fast: boolean) => void;
}) {
  if (!data) return null;
  const { dataUri, filename, pageCount, aspectRatio } = data;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: '#F3F4F6' }}>

        {/* Header */}
        <View style={pStyles.header}>
          <TouchableOpacity onPress={onClose} style={pStyles.closeBtn}>
            <Feather name="x" size={22} color="#141517" />
          </TouchableOpacity>
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={pStyles.filename} numberOfLines={1}>{filename}</Text>
            <Text style={pStyles.pageMeta}>
              {pageCount} {pageCount !== 1 ? 'páginas' : 'página'} · Vista previa pág. 1
            </Text>
          </View>
        </View>

        {/* Preview */}
        <ScrollView
          contentContainerStyle={pStyles.previewScroll}
          showsVerticalScrollIndicator={false}
        >
          <View style={pStyles.pageCard}>
            {dataUri ? (
              <Image
                source={{ uri: dataUri }}
                style={[pStyles.previewImage, { aspectRatio }]}
                resizeMode="cover"
              />
            ) : (
              <View style={[pStyles.previewImage, { aspectRatio: 0.77, justifyContent: 'center', alignItems: 'center' }]}>
                <ActivityIndicator size="large" color="#2E6BEA" />
                <Text style={pStyles.loadingText}>Generando vista previa…</Text>
              </View>
            )}
          </View>

          {pageCount > 1 && (
            <View style={pStyles.morePagesNote}>
              <Feather name="file-text" size={14} color="#8E9199" />
              <Text style={pStyles.morePageText}>
                + {pageCount - 1} {pageCount - 1 > 1 ? 'páginas más' : 'página más'} se imprimirán a continuación
              </Text>
            </View>
          )}
        </ScrollView>

        {/* Print buttons */}
        <View style={pStyles.footer}>
          {/* Rápido */}
          <TouchableOpacity
            style={[pStyles.printBtn, defaultQuality === 'fast' && pStyles.printBtnFastActive]}
            onPress={() => onPrint(true)}
            activeOpacity={0.8}
          >
            <Feather
              name="wind"
              size={18}
              color={defaultQuality === 'fast' ? '#fff' : '#5A5D63'}
            />
            <Text style={[pStyles.printBtnText, defaultQuality === 'fast' && pStyles.printBtnTextWhite]}>
              Rápido
            </Text>
            <Text style={[pStyles.printBtnSub, defaultQuality === 'fast' && { color: 'rgba(255,255,255,0.7)' }]}>
              Más veloz
            </Text>
          </TouchableOpacity>

          {/* Calidad */}
          <TouchableOpacity
            style={[pStyles.printBtn, pStyles.printBtnQuality, defaultQuality === 'quality' && pStyles.printBtnQualityActive]}
            onPress={() => onPrint(false)}
            activeOpacity={0.8}
          >
            <Feather
              name="award"
              size={18}
              color={defaultQuality === 'quality' ? '#fff' : '#2E6BEA'}
            />
            <Text style={[pStyles.printBtnText, pStyles.printBtnTextBlue, defaultQuality === 'quality' && pStyles.printBtnTextWhite]}>
              Calidad
            </Text>
            <Text style={[pStyles.printBtnSub, { color: defaultQuality === 'quality' ? 'rgba(255,255,255,0.7)' : '#8E9199' }]}>
              Imagen completa
            </Text>
          </TouchableOpacity>
        </View>

      </SafeAreaView>
    </Modal>
  );
}

// ── History Modal ─────────────────────────────────────────────────────────────

function HistoryModal({ visible, history, onClose, onClear }: {
  visible: boolean; history: PrintHistoryEntry[]; onClose: () => void; onClear: () => void;
}) {
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: '#fff' }}>
        <View style={mStyles.header}>
          <Text style={mStyles.title}>Historial</Text>
          <TouchableOpacity onPress={onClose} style={mStyles.closeBtn}>
            <Feather name="x" size={22} color="#141517" />
          </TouchableOpacity>
        </View>
        {history.length === 0 ? (
          <View style={mStyles.emptyState}>
            <Feather name="clock" size={52} color="#D0D2D6" />
            <Text style={mStyles.emptyTitle}>Sin impresiones registradas</Text>
            <Text style={mStyles.emptyHint}>Las impresiones aparecerán aquí</Text>
          </View>
        ) : (
          <>
            <ScrollView contentContainerStyle={{ paddingBottom: 20 }}>
              {history.map((entry, idx) => (
                <View key={entry.id} style={[mStyles.historyRow, idx > 0 && mStyles.historyRowBorder]}>
                  <View style={[mStyles.historyDot, { backgroundColor: entry.success ? '#12B76A' : '#ef4444' }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={mStyles.historyFilename} numberOfLines={1}>{entry.filename}</Text>
                    <Text style={mStyles.historyMeta}>
                      {formatDate(entry.date)} · {entry.pages} {entry.pages !== 1 ? 'páginas' : 'página'}
                    </Text>
                  </View>
                  {!entry.success && (
                    <View style={mStyles.failBadge}><Text style={mStyles.failBadgeText}>Error</Text></View>
                  )}
                </View>
              ))}
            </ScrollView>
            <View style={mStyles.footer}>
              <TouchableOpacity style={mStyles.clearBtn} onPress={onClear} activeOpacity={0.7}>
                <Feather name="trash-2" size={15} color="#ef4444" />
                <Text style={mStyles.clearBtnText}>Limpiar historial</Text>
              </TouchableOpacity>
            </View>
          </>
        )}
      </SafeAreaView>
    </Modal>
  );
}

// ── Settings Modal ────────────────────────────────────────────────────────────

const QUALITY_OPTIONS: { value: AppSettings['defaultQuality']; label: string }[] = [
  { value: 'ask',     label: 'Preguntar' },
  { value: 'fast',    label: '⚡ Rápido' },
  { value: 'quality', label: '🖼 Calidad' },
];

const DELAY_OPTIONS: { value: number | null; label: string }[] = [
  { value: null, label: 'Auto' },
  { value: 10,   label: '10 ms' },
  { value: 20,   label: '20 ms' },
  { value: 30,   label: '30 ms' },
  { value: 50,   label: '50 ms' },
];

function SettingsModal({ visible, settings, onClose, onChange, onClearCache, isConnected, chunkSize }: {
  visible: boolean;
  settings: AppSettings;
  onClose: () => void;
  onChange: (s: AppSettings) => void;
  onClearCache: () => void;
  isConnected: boolean;
  chunkSize: number;
}) {
  const update = (partial: Partial<AppSettings>) => onChange({ ...settings, ...partial });

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: '#FAFAFB' }}>
        <View style={[mStyles.header, { backgroundColor: '#FAFAFB' }]}>
          <Text style={mStyles.title}>Ajustes</Text>
          <TouchableOpacity onPress={onClose} style={mStyles.closeBtn}>
            <Feather name="x" size={22} color="#141517" />
          </TouchableOpacity>
        </View>

        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={mStyles.settingsContent} keyboardShouldPersistTaps="handled">

            {/* ── IMPRESORA ─────────────────────────────────── */}
            <View style={mStyles.settingsCard}>
              <Text style={mStyles.sectionLabel}>IMPRESORA</Text>

              <View style={mStyles.fieldRow}>
                <Text style={mStyles.fieldLabel}>Nombre</Text>
                <TextInput
                  style={mStyles.fieldInput}
                  value={settings.printerName}
                  onChangeText={v => update({ printerName: v })}
                  placeholder="MP210"
                  placeholderTextColor="#C0C2C7"
                  maxLength={30}
                />
              </View>

              <View style={mStyles.cardDivider} />

              <Text style={mStyles.fieldLabel}>Avance de papel al final</Text>
              <Text style={mStyles.sectionHint}>Líneas en blanco tras imprimir para facilitar el rasgado</Text>
              <View style={[mStyles.optionRow, { marginTop: 10 }]}>
                {([2, 4, 6, 8] as const).map(n => {
                  const active = settings.paperFeed === n;
                  return (
                    <TouchableOpacity key={n}
                      style={[mStyles.optionBtn, mStyles.optionBtnDelay, active && mStyles.optionBtnActive]}
                      onPress={() => update({ paperFeed: n })} activeOpacity={0.7}>
                      <Text style={[mStyles.optionBtnText, active && mStyles.optionBtnTextActive]}>{n} lín.</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* ── TICKET ───────────────────────────────────── */}
            <View style={mStyles.settingsCard}>
              <Text style={mStyles.sectionLabel}>TICKET</Text>
              <Text style={mStyles.sectionHint}>Texto que se añade automáticamente al inicio y final de cada PDF impreso</Text>

              <View style={mStyles.fieldRow}>
                <Text style={mStyles.fieldLabel}>Encabezado</Text>
                <TextInput
                  style={mStyles.fieldInput}
                  value={settings.headerText}
                  onChangeText={v => update({ headerText: v })}
                  placeholder="Nombre del negocio, dirección…"
                  placeholderTextColor="#C0C2C7"
                  maxLength={80}
                />
              </View>

              <View style={mStyles.cardDivider} />

              <View style={mStyles.fieldRow}>
                <Text style={mStyles.fieldLabel}>Pie de página</Text>
                <TextInput
                  style={mStyles.fieldInput}
                  value={settings.footerText}
                  onChangeText={v => update({ footerText: v })}
                  placeholder="Gracias por su compra…"
                  placeholderTextColor="#C0C2C7"
                  maxLength={80}
                />
              </View>
            </View>

            {/* ── GENERAL ──────────────────────────────────── */}
            <View style={mStyles.settingsCard}>
              <Text style={mStyles.sectionLabel}>GENERAL</Text>

              <Text style={mStyles.fieldLabel}>Calidad por defecto</Text>
              <Text style={mStyles.sectionHint}>Botón resaltado en la vista previa antes de imprimir</Text>
              <View style={[mStyles.optionRow, { marginTop: 10 }]}>
                {QUALITY_OPTIONS.map(opt => {
                  const active = settings.defaultQuality === opt.value;
                  return (
                    <TouchableOpacity key={opt.value}
                      style={[mStyles.optionBtn, active && mStyles.optionBtnActive]}
                      onPress={() => update({ defaultQuality: opt.value })} activeOpacity={0.7}>
                      <Text style={[mStyles.optionBtnText, active && mStyles.optionBtnTextActive]}>{opt.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={mStyles.cardDivider} />

              <Text style={mStyles.fieldLabel}>Delay BLE</Text>
              <Text style={mStyles.sectionHint}>Pausa entre paquetes. Aumenta si la impresión sale con líneas corruptas</Text>
              <View style={[mStyles.optionRow, { flexWrap: 'wrap', gap: 8, marginTop: 10 }]}>
                {DELAY_OPTIONS.map(opt => {
                  const active = settings.bleDelayMs === opt.value;
                  return (
                    <TouchableOpacity key={String(opt.value)}
                      style={[mStyles.optionBtn, mStyles.optionBtnDelay, active && mStyles.optionBtnActive]}
                      onPress={() => update({ bleDelayMs: opt.value })} activeOpacity={0.7}>
                      <Text style={[mStyles.optionBtnText, active && mStyles.optionBtnTextActive]}>{opt.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={mStyles.cardDivider} />

              <Text style={mStyles.fieldLabel}>Límite del historial</Text>
              <View style={[mStyles.optionRow, { gap: 8, marginTop: 10 }]}>
                {([25, 50, 100] as const).map(n => {
                  const active = settings.historyLimit === n;
                  return (
                    <TouchableOpacity key={n}
                      style={[mStyles.optionBtn, mStyles.optionBtnDelay, active && mStyles.optionBtnActive]}
                      onPress={() => update({ historyLimit: n })} activeOpacity={0.7}>
                      <Text style={[mStyles.optionBtnText, active && mStyles.optionBtnTextActive]}>{n} entradas</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={mStyles.cardDivider} />

              <View style={mStyles.settingRow}>
                <View style={{ flex: 1 }}>
                  <Text style={mStyles.settingRowLabel}>Auto-conectar</Text>
                  <Text style={mStyles.sectionHint}>Buscar y conectar la MP210 automáticamente al abrir la app</Text>
                </View>
                <Switch value={settings.autoConnect} onValueChange={v => update({ autoConnect: v })}
                  trackColor={{ false: '#D0D2D6', true: '#2E6BEA' }} thumbColor="#fff" />
              </View>

              <View style={mStyles.cardDivider} />

              <TouchableOpacity style={mStyles.dangerBtn} onPress={onClearCache} activeOpacity={0.7}>
                <Feather name="trash-2" size={15} color="#ef4444" />
                <Text style={mStyles.dangerBtnText}>Limpiar caché</Text>
              </TouchableOpacity>
            </View>

            {/* ── SOBRE LA APP ─────────────────────────────── */}
            <View style={mStyles.settingsCard}>
              <Text style={mStyles.sectionLabel}>SOBRE LA APP</Text>
              <View style={mStyles.aboutCard}>
                {/* eslint-disable-next-line @typescript-eslint/no-require-imports */}
                <Image source={require('./assets/LOGO.png')} style={mStyles.aboutLogo} resizeMode="contain" />
                <Text style={mStyles.aboutAppName}>MP210 Printer</Text>
                <Text style={mStyles.aboutVersion}>Versión 1.0.0</Text>

                <View style={mStyles.aboutDivider} />

                <View style={mStyles.aboutInfoRow}>
                  <Feather name="printer" size={13} color="#8E9199" />
                  <Text style={mStyles.aboutInfoText}>Modelo: {settings.printerName} · 58mm · 384px</Text>
                </View>
                {isConnected && (
                  <View style={mStyles.aboutInfoRow}>
                    <Ionicons name="bluetooth" size={13} color="#8E9199" />
                    <Text style={mStyles.aboutInfoText}>
                      MTU: {chunkSize + 3} bytes · Payload: {chunkSize} bytes
                    </Text>
                  </View>
                )}

                <View style={mStyles.aboutDivider} />

                <Text style={mStyles.aboutDevLabel}>Desarrollado por</Text>
                <Text style={mStyles.aboutDevName}>SIPTLAX</Text>
              </View>
            </View>

          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

// ── Main App ──────────────────────────────────────────────────────────────────

export default function App() {
  const [appReady, setAppReady]         = useState(false);
  const [status, setStatus]             = useState<PrinterStatus>(PrinterService.getStatus());
  const [progress, setProgress]         = useState('');
  const [activeTab, setActiveTab]       = useState(0);
  const [showHistory, setShowHistory]   = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showComposer, setShowComposer] = useState(false);
  const [settings, setSettings]         = useState<AppSettings>(DEFAULT_SETTINGS);
  const [history, setHistory]           = useState<PrintHistoryEntry[]>([]);
  const [previewVisible, setPreviewVisible] = useState(false);
  const [previewData, setPreviewData]   = useState<PreviewData | null>(null);
  const [pendingInfo, setPendingInfo]   = useState<{ uri: string; label: string } | null>(null);

  const appState    = useRef(AppState.currentState);
  const printing    = useRef(false);
  const pendingURI  = useRef<string | null>(null);
  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);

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

      // Encabezado automático
      if (s.headerText.trim()) {
        await PrinterService.sendRaw(concatUint8([
          new Uint8Array([0x1b, 0x40]),                                           // ESC @ reset
          new Uint8Array([0x1b, 0x61, 0x01]),                                     // centrar
          new Uint8Array(textToPrinterBytes(s.headerText + '\n')),
          new Uint8Array(textToPrinterBytes('--------------------------------\n')),
          new Uint8Array([0x1b, 0x61, 0x00]),                                     // izquierda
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

      // Pie automático + avance de papel
      const feed = new Uint8Array(s.paperFeed).fill(0x0a);
      if (s.footerText.trim()) {
        await PrinterService.sendRaw(concatUint8([
          new Uint8Array([0x1b, 0x61, 0x01]),                                     // centrar
          new Uint8Array(textToPrinterBytes('--------------------------------\n')),
          new Uint8Array(textToPrinterBytes(s.footerText + '\n')),
          new Uint8Array([0x1b, 0x61, 0x00]),                                     // izquierda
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
      const entry: PrintHistoryEntry = {
        id: Date.now().toString(), filename,
        date: new Date().toISOString(), pages: pageCount, success,
      };
      addHistoryEntry(entry, s.historyLimit);
      setHistory(prev => [entry, ...prev].slice(0, s.historyLimit));
    }
  }, []);

  // ── Mostrar vista previa antes de imprimir ────────────────────────────────
  const showPreview = useCallback(async (uri: string, filename = 'Ticket') => {
    // Abre el modal inmediatamente con estado de carga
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
    } catch {
      // La vista previa puede fallar sin bloquear la impresión
    }
  }, []);

  const handlePrintFromPreview = useCallback((fast: boolean) => {
    setPreviewVisible(false);
    if (previewData) printPDF(previewData.uri, fast, previewData.filename);
  }, [previewData, printPDF]);

  // ── PDF pendiente de Share Extension ─────────────────────────────────────
  const handlePendingPDF = useCallback(async () => {
    const uri = await checkPendingPDF();
    if (!uri) {
      setPendingInfo(null);
      return;
    }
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

  // ── Eliminar pendiente sin imprimir ──────────────────────────────────────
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

  // ── Test de impresión con logo ────────────────────────────────────────────
  const printTestPage = useCallback(async () => {
    try {
      setProgress('Preparando página de prueba…');

      // Cargar el logo (si falla, sigue sin él)
      let logoBytes: Uint8Array | null = null;
      try {
        const [asset] = await Asset.loadAsync(require('./assets/LOGO.png'));
        if (asset.localUri) {
          const { pixels, width, height } = await loadImageAsGrayscale(asset.localUri);
          logoBytes = grayscaleImageToEscPos(pixels, width, height);
        }
      } catch { /* logo es opcional */ }

      const now = new Date().toLocaleString('es', {
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
      });

      // Encabezado (texto + info)
      const headerText = [
        '--------------------------------',
        '   PRUEBA DE IMPRESION MP210    ',
        '--------------------------------',
        '',
        `Fecha: ${now}`,
        'Papel: 58mm  Ancho: 384px',
        `MTU: ${PrinterService.getChunkSize() + 3} bytes`,
        '',
        '--------------------------------',
        ' Todo funciona correctamente!  ',
        '--------------------------------',
        '',
      ].join('\n');

      const escInit   = new Uint8Array([0x1b, 0x40]);       // ESC @ reset
      const escCenter = new Uint8Array([0x1b, 0x61, 0x01]); // ESC a 1 centrar
      const escLeft   = new Uint8Array([0x1b, 0x61, 0x00]); // ESC a 0 izquierda
      const lf2       = new Uint8Array([0x0a, 0x0a]);
      const feed      = new Uint8Array([0x0a, 0x0a, 0x0a, 0x0a]);

      const headerBytes = new Uint8Array(textToPrinterBytes(headerText));

      // Layout: encabezado → logo al final
      const parts: Uint8Array[] = [escInit, escLeft, headerBytes];
      if (logoBytes) {
        parts.push(lf2, escCenter, logoBytes, escLeft);
      }
      parts.push(feed);

      await PrinterService.sendRaw(concatUint8(parts));
      setProgress('');
    } catch (e: any) {
      setProgress('');
      Alert.alert('Error en prueba', e.message);
    }
  }, []);

  // ── Main effect ──────────────────────────────────────────────────────────
  useEffect(() => {
    Promise.all([loadSettings(), loadHistory(), new Promise(r => setTimeout(r, 2000))]).then(([s, h]) => {
      applySettings(s);
      setHistory(h);
      if (s.autoConnect) PrinterService.scanAndConnect().catch(() => {});
      // Ocultar el splash nativo y mostrar la app una vez todo está listo
      setAppReady(true);
      SplashScreen.hideAsync();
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

  // ── UI ────────────────────────────────────────────────────────────────────
  const connect = async () => {
    try { await PrinterService.scanAndConnect(); }
    catch (e: any) { Alert.alert('No se pudo conectar', e.message); }
  };

  const pickAndPrint = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
      if (result.canceled) return;
      const asset = result.assets[0];
      showPreview(asset.uri, asset.name ?? 'Documento.pdf');
    } catch (e: any) { Alert.alert('Error', e.message); }
  };

  const toggleQuality = (q: 'fast' | 'quality') => {
    applySettings({ ...settingsRef.current, defaultQuality: q });
  };

  // Mostrar pantalla de carga hasta que ajustes e historial estén listos
  if (!appReady) {
    return (
      <SafeAreaProvider>
        <SplashView />
      </SafeAreaProvider>
    );
  }

  const isBusy      = [PrinterStatus.SCANNING, PrinterStatus.CONNECTING, PrinterStatus.PRINTING].includes(status);
  const isConnected = status === PrinterStatus.CONNECTED;
  const isFast      = settings.defaultQuality === 'fast';
  const isQuality   = settings.defaultQuality === 'quality';

  const todayCount    = history.filter(e => e.success && new Date(e.date).toDateString() === new Date().toDateString()).length;
  const recentHistory = history.slice(0, 3);

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <View style={{ flex: 1, backgroundColor: '#1B4FC2' }}>

        {/* Modales */}
        <PreviewModal
          visible={previewVisible}
          data={previewData}
          defaultQuality={settings.defaultQuality}
          onClose={() => { setPreviewVisible(false); setPreviewData(null); }}
          onPrint={handlePrintFromPreview}
        />
        <HistoryModal
          visible={showHistory} history={history}
          onClose={() => { setShowHistory(false); setActiveTab(0); }}
          onClear={() => { clearHistory(); setHistory([]); }}
        />
        <SettingsModal
          visible={showSettings} settings={settings}
          onClose={() => { setShowSettings(false); setActiveTab(0); }}
          onChange={applySettings}
          onClearCache={clearCache}
          isConnected={isConnected}
          chunkSize={PrinterService.getChunkSize()}
        />
        <ComposerModal
          visible={showComposer}
          onClose={() => { setShowComposer(false); setActiveTab(0); }}
          isConnected={isConnected}
          isBusy={isBusy}
        />

        {/* ── Header ──────────────────────────────────────────────────────── */}
        <LinearGradient colors={['#2E6BEA', '#1B4FC2']}>
          <SafeAreaView edges={['top']}>
            <View style={styles.headerInner}>
              <View style={styles.headerTopRow}>
                <Text style={styles.headerTitle}>Imprimir</Text>
                <TouchableOpacity
                  style={[styles.btBox, isConnected && styles.btBoxConnected]}
                  onPress={connect} activeOpacity={0.7}
                >
                  <Ionicons name="bluetooth" size={20} color="#fff" />
                </TouchableOpacity>
              </View>
              <View style={styles.statusRow}>
                {isBusy
                  ? <ActivityIndicator size={10} color="#7CF29C" style={{ marginRight: 6 }} />
                  : <View style={[styles.dot, { backgroundColor: DOT_COLOR[status] }]} />}
                <Text style={styles.statusText}>{progress || STATUS_LABEL[status]}</Text>
                {!isConnected && !isBusy && (
                  <TouchableOpacity onPress={connect} style={styles.connectChip}>
                    <Text style={styles.connectChipText}>Conectar</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </SafeAreaView>
        </LinearGradient>

        {/* ── Contenido ────────────────────────────────────────────────────── */}
        <ScrollView style={styles.sheet} contentContainerStyle={styles.sheetContent}
          showsVerticalScrollIndicator={false} bounces={false}>

          {/* Botón principal */}
          <TouchableOpacity
            style={[styles.primaryBtn, (!isConnected || isBusy) && styles.primaryBtnDisabled]}
            onPress={pickAndPrint} disabled={!isConnected || isBusy} activeOpacity={0.85}
          >
            <LinearGradient
              colors={isConnected && !isBusy ? ['#2E6BEA', '#1B4FC2'] : ['#D0D2D6', '#B4B6BB']}
              style={styles.primaryBtnGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
            >
              {isBusy ? (
                <ActivityIndicator size="large" color="#fff" />
              ) : (
                <View style={styles.primaryBtnIcon}>
                  <Feather name="printer" size={32} color="#fff" />
                </View>
              )}
              <Text style={styles.primaryBtnLabel}>
                {isBusy ? (progress || 'Procesando…') : 'Imprimir PDF'}
              </Text>
              {!isBusy && (
                <Text style={styles.primaryBtnSub}>
                  {isConnected ? 'Toca para elegir un archivo y ver la vista previa' : 'Conecta la impresora primero'}
                </Text>
              )}
            </LinearGradient>
          </TouchableOpacity>

          {/* Toggle de calidad */}
          <View style={styles.qualitySection}>
            <Text style={styles.qualityLabel}>CALIDAD POR DEFECTO</Text>
            <View style={styles.qualityRow}>
              <TouchableOpacity
                style={[styles.qualityBtn, isFast && styles.qualityBtnFastActive]}
                onPress={() => toggleQuality('fast')} activeOpacity={0.7}
              >
                <Feather name="wind" size={15} color={isFast ? '#fff' : '#5A5D63'} />
                <Text style={[styles.qualityBtnText, isFast && styles.qualityBtnTextWhite]}>Rápido</Text>
              </TouchableOpacity>
              <View style={styles.qualityDivider} />
              <TouchableOpacity
                style={[styles.qualityBtn, styles.qualityBtnQualityBase, isQuality && styles.qualityBtnQualityActive]}
                onPress={() => toggleQuality('quality')} activeOpacity={0.7}
              >
                <Feather name="award" size={15} color={isQuality ? '#fff' : '#2E6BEA'} />
                <Text style={[styles.qualityBtnText, styles.qualityBtnTextBlue, isQuality && styles.qualityBtnTextWhite]}>Calidad</Text>
              </TouchableOpacity>
            </View>
            {settings.defaultQuality === 'ask' && (
              <Text style={styles.qualityHint}>Sin preferencia — preguntará en la vista previa</Text>
            )}
          </View>

          {/* Acciones secundarias */}
          <View style={styles.secondaryRow}>
            <TouchableOpacity
              style={[styles.secondaryBtn, (!isConnected || isBusy) && { opacity: 0.45 }]}
              onPress={handleReprint} disabled={!isConnected || isBusy} activeOpacity={0.75}
            >
              <View style={[styles.secondaryBtnIcon, { backgroundColor: '#FDE7F0' }]}>
                <Feather name="refresh-ccw" size={17} color="#DB5E92" />
              </View>
              <Text style={styles.secondaryBtnLabel}>Reimprimir</Text>
              <Text style={styles.secondaryBtnSub}>Último ticket</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.secondaryBtn, (!isConnected || isBusy) && { opacity: 0.45 }]}
              onPress={printTestPage} disabled={!isConnected || isBusy} activeOpacity={0.75}
            >
              <View style={[styles.secondaryBtnIcon, { backgroundColor: '#E4F7EE' }]}>
                <Feather name="check-square" size={17} color="#12B76A" />
              </View>
              <Text style={styles.secondaryBtnLabel}>Prueba</Text>
              <Text style={styles.secondaryBtnSub}>Página con logo</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={() => { setActiveTab(3); setShowComposer(true); }} activeOpacity={0.75}
            >
              <View style={[styles.secondaryBtnIcon, { backgroundColor: '#EBF1FE' }]}>
                <Feather name="edit-3" size={17} color="#2E6BEA" />
              </View>
              <Text style={styles.secondaryBtnLabel}>Compositor</Text>
              <Text style={styles.secondaryBtnSub}>Crear ticket</Text>
            </TouchableOpacity>
          </View>

          {/* Pendientes */}
          {pendingInfo && (
            <View style={styles.pendingSection}>
              <View style={styles.pendingSectionHeader}>
                <View style={styles.pendingPulse} />
                <Text style={styles.pendingSectionTitle}>PENDIENTE DE IMPRESIÓN</Text>
              </View>
              <View style={styles.pendingCard}>
                <View style={styles.pendingCardIcon}>
                  <Feather name="file-text" size={20} color="#E5633F" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.pendingFilename} numberOfLines={1}>
                    {pendingInfo.label}
                  </Text>
                  <Text style={styles.pendingSubtext}>Listo para imprimir</Text>
                </View>
                <View style={styles.pendingActions}>
                  <TouchableOpacity
                    style={[styles.pendingBtnPrint, (!isConnected || isBusy) && { opacity: 0.4 }]}
                    onPress={() => showPreview(pendingInfo.uri, pendingInfo.label)}
                    disabled={!isConnected || isBusy}
                    activeOpacity={0.75}
                  >
                    <Feather name="printer" size={13} color="#2E6BEA" />
                    <Text style={styles.pendingBtnPrintText}>Imprimir</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.pendingBtnDelete}
                    onPress={deletePending}
                    activeOpacity={0.75}
                  >
                    <Feather name="trash-2" size={15} color="#ef4444" />
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          )}

          {/* Mini historial */}
          <View style={styles.recentSection}>
            <View style={styles.recentHeader}>
              <Text style={styles.recentTitle}>
                Recientes
                {todayCount > 0 && <Text style={styles.recentCount}> · {todayCount} hoy</Text>}
              </Text>
              {history.length > 0 && (
                <TouchableOpacity onPress={() => setShowHistory(true)}>
                  <Text style={styles.recentLink}>Ver todo</Text>
                </TouchableOpacity>
              )}
            </View>

            {recentHistory.length === 0 ? (
              <View style={styles.recentEmpty}>
                <Feather name="inbox" size={28} color="#D0D2D6" />
                <Text style={styles.recentEmptyText}>Sin impresiones recientes</Text>
              </View>
            ) : (
              recentHistory.map((entry, idx) => (
                <View key={entry.id} style={[styles.recentItem, idx > 0 && styles.recentItemBorder]}>
                  <View style={[styles.recentDot, { backgroundColor: entry.success ? '#12B76A' : '#ef4444' }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.recentFilename} numberOfLines={1}>{entry.filename}</Text>
                    <Text style={styles.recentMeta}>
                      {formatDate(entry.date)} · {entry.pages} {entry.pages !== 1 ? 'págs.' : 'pág.'}
                    </Text>
                  </View>
                  {!entry.success && (
                    <View style={styles.failBadge}><Text style={styles.failBadgeText}>Error</Text></View>
                  )}
                </View>
              ))
            )}
          </View>

        </ScrollView>

        {/* ── Tab bar ──────────────────────────────────────────────────────── */}
        <SafeAreaView edges={['bottom']} style={styles.tabBarWrapper}>
          <View style={styles.tabBar}>
            {([
              { icon: 'home',     label: 'Inicio',    idx: 0, onPress: () => setActiveTab(0) },
              { icon: 'edit-3',   label: 'Crear',     idx: 3, onPress: () => { setActiveTab(3); setShowComposer(true); } },
              { icon: 'clock',    label: 'Historial', idx: 1, onPress: () => { setActiveTab(1); setShowHistory(true); } },
              { icon: 'settings', label: 'Ajustes',   idx: 2, onPress: () => { setActiveTab(2); setShowSettings(true); } },
            ] as const).map(tab => {
              const color = activeTab === tab.idx ? '#2E6BEA' : '#B4B6BB';
              return (
                <TouchableOpacity key={tab.label} style={styles.tabItem} onPress={tab.onPress} activeOpacity={0.7}>
                  <Feather name={tab.icon as any} size={21} color={color} />
                  <Text style={[styles.tabLabel, { color }]}>{tab.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </SafeAreaView>

      </View>
    </SafeAreaProvider>
  );
}

// ── App styles ────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  headerInner:     { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 28, gap: 10 },
  headerTopRow:    { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerTitle:     { color: '#fff', fontSize: 24, fontWeight: '700', letterSpacing: -0.3 },
  btBox:           { backgroundColor: 'rgba(255,255,255,0.16)', borderRadius: 12, padding: 10 },
  btBoxConnected:  { backgroundColor: 'rgba(124,242,156,0.25)' },
  statusRow:       { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot:             { width: 8, height: 8, borderRadius: 4 },
  statusText:      { color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '500', flex: 1 },
  connectChip:     { backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 },
  connectChipText: { color: '#fff', fontSize: 12, fontWeight: '600' },

  sheet:        { flex: 1, backgroundColor: '#FAFAFB', borderTopLeftRadius: 24, borderTopRightRadius: 24, marginTop: -20 },
  sheetContent: { padding: 20, paddingBottom: 32, gap: 16 },

  primaryBtn:         { borderRadius: 20, overflow: 'hidden' },
  primaryBtnDisabled: { opacity: 0.7 },
  primaryBtnGradient: { paddingVertical: 28, paddingHorizontal: 24, alignItems: 'center', gap: 8 },
  primaryBtnIcon:     { backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 16, padding: 12, marginBottom: 4 },
  primaryBtnLabel:    { color: '#fff', fontSize: 20, fontWeight: '800', letterSpacing: -0.3 },
  primaryBtnSub:      { color: 'rgba(255,255,255,0.7)', fontSize: 13, textAlign: 'center' },

  qualitySection:       { gap: 8 },
  qualityLabel:         { fontSize: 11, fontWeight: '700', color: '#8E9199', letterSpacing: 0.8 },
  qualityRow:              { flexDirection: 'row', backgroundColor: '#fff', borderRadius: 14, borderWidth: 1.5, borderColor: '#EDEDEF', overflow: 'hidden' },
  qualityBtn:              { flex: 1, paddingVertical: 12, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 6 },
  qualityBtnFastActive:    { backgroundColor: '#3D4147' },
  qualityBtnQualityBase:   { backgroundColor: '#D6E4FC', borderWidth: 1.5, borderColor: '#2E6BEA' },
  qualityBtnQualityActive: { backgroundColor: '#2E6BEA', borderWidth: 1.5, borderColor: '#2E6BEA' },
  qualityDivider:          { width: 1.5, backgroundColor: '#EDEDEF' },
  qualityBtnText:          { fontSize: 14, fontWeight: '600', color: '#5A5D63' },
  qualityBtnTextBlue:      { color: '#2E6BEA' },
  qualityBtnTextWhite:     { color: '#fff' },
  qualityHint:             { fontSize: 11, color: '#B4B6BB', textAlign: 'center' },

  secondaryRow:      { flexDirection: 'row', gap: 12 },
  secondaryBtn:      { flex: 1, backgroundColor: '#fff', borderRadius: 16, padding: 16, gap: 6, borderWidth: 1, borderColor: '#EDEDEF' },
  secondaryBtnIcon:  { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
  secondaryBtnLabel: { fontSize: 14, fontWeight: '700', color: '#141517' },
  secondaryBtnSub:   { fontSize: 11, color: '#8E9199' },

  recentSection:    { backgroundColor: '#fff', borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: '#EDEDEF' },
  recentHeader:     { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10 },
  recentTitle:      { fontSize: 13, fontWeight: '700', color: '#141517', letterSpacing: 0.3 },
  recentCount:      { color: '#2E6BEA', fontWeight: '600' },
  recentLink:       { fontSize: 13, fontWeight: '600', color: '#2E6BEA' },
  recentEmpty:      { alignItems: 'center', paddingVertical: 24, gap: 8 },
  recentEmptyText:  { fontSize: 13, color: '#B4B6BB' },
  recentItem:       { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, gap: 12 },
  recentItemBorder: { borderTopWidth: 1, borderTopColor: '#EDEDEF' },
  recentDot:        { width: 8, height: 8, borderRadius: 4, flexShrink: 0 },
  recentFilename:   { fontSize: 13, fontWeight: '600', color: '#141517' },
  recentMeta:       { fontSize: 11, color: '#8E9199', marginTop: 1 },
  failBadge:        { backgroundColor: '#FEE2E2', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 },
  failBadgeText:    { fontSize: 10, fontWeight: '600', color: '#ef4444' },

  // Pendientes
  pendingSection:       { gap: 8 },
  pendingSectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pendingPulse:         { width: 7, height: 7, borderRadius: 4, backgroundColor: '#E5633F' },
  pendingSectionTitle:  { fontSize: 11, fontWeight: '700', color: '#E5633F', letterSpacing: 0.8 },
  pendingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 14,
    gap: 12,
    borderWidth: 1.5,
    borderColor: '#FFD6C8',
  },
  pendingCardIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#FFF1EC',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  pendingFilename:   { fontSize: 14, fontWeight: '600', color: '#141517' },
  pendingSubtext:    { fontSize: 11, color: '#8E9199', marginTop: 2 },
  pendingActions:    { flexDirection: 'row', gap: 8, alignItems: 'center' },
  pendingBtnPrint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#EBF1FE',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  pendingBtnPrintText: { fontSize: 12, fontWeight: '600', color: '#2E6BEA' },
  pendingBtnDelete: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },

  tabBarWrapper: { backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#EDEDEF' },
  tabBar:        { flexDirection: 'row', paddingVertical: 8 },
  tabItem:       { flex: 1, alignItems: 'center', gap: 3 },
  tabLabel:      { fontSize: 10, fontWeight: '600' },
});

// ── Preview styles ────────────────────────────────────────────────────────────

const pStyles = StyleSheet.create({
  header:       { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#EDEDEF' },
  closeBtn:     { padding: 4 },
  filename:     { fontSize: 15, fontWeight: '700', color: '#141517' },
  pageMeta:     { fontSize: 12, color: '#8E9199', marginTop: 2 },

  previewScroll: { padding: 20, alignItems: 'center', paddingBottom: 8 },
  pageCard: {
    width: '100%',
    borderRadius: 8,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 8,
    backgroundColor: '#fff',
  },
  previewImage:  { width: '100%' },
  loadingText:   { marginTop: 12, fontSize: 13, color: '#8E9199' },

  morePagesNote: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12, paddingHorizontal: 4 },
  morePageText:  { fontSize: 12, color: '#8E9199', flex: 1 },

  footer: { flexDirection: 'row', gap: 12, padding: 16, borderTopWidth: 1, borderTopColor: '#EDEDEF', backgroundColor: '#fff' },
  printBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    borderWidth: 1.5,
    borderColor: '#EDEDEF',
    gap: 3,
  },
  // Calidad: borde y fondo azul base
  printBtnQuality: {
    backgroundColor: '#D6E4FC',
    borderColor: '#2E6BEA',
  },
  // Rápido seleccionado: gris oscuro relleno
  printBtnFastActive: {
    backgroundColor: '#3D4147',
    borderColor: '#3D4147',
  },
  // Calidad seleccionado: azul sólido relleno
  printBtnQualityActive: {
    backgroundColor: '#2E6BEA',
    borderColor: '#2E6BEA',
  },
  printBtnText:      { fontSize: 15, fontWeight: '700', color: '#5A5D63' },
  printBtnTextBlue:  { color: '#2E6BEA' },
  printBtnTextWhite: { color: '#fff' },
  printBtnSub:       { fontSize: 10, color: '#8E9199' },
});

// ── Modal styles ──────────────────────────────────────────────────────────────

const mStyles = StyleSheet.create({
  header:       { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: '#EDEDEF', backgroundColor: '#fff' },
  title:        { fontSize: 18, fontWeight: '700', color: '#141517' },
  closeBtn:     { padding: 4 },
  emptyState:   { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  emptyTitle:   { fontSize: 16, fontWeight: '600', color: '#5A5D63' },
  emptyHint:    { fontSize: 13, color: '#B4B6BB' },
  historyRow:   { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 14, gap: 12, backgroundColor: '#fff' },
  historyRowBorder: { borderTopWidth: 1, borderTopColor: '#EDEDEF' },
  historyDot:   { width: 10, height: 10, borderRadius: 5, flexShrink: 0 },
  historyFilename: { fontSize: 14, fontWeight: '600', color: '#141517' },
  historyMeta:  { fontSize: 12, color: '#8E9199', marginTop: 2 },
  failBadge:    { backgroundColor: '#FEE2E2', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  failBadgeText:{ fontSize: 11, fontWeight: '600', color: '#ef4444' },
  footer:       { padding: 20, borderTopWidth: 1, borderTopColor: '#EDEDEF', backgroundColor: '#fff' },
  clearBtn:     { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, borderRadius: 12, backgroundColor: '#FEE2E2' },
  clearBtnText: { fontSize: 14, fontWeight: '600', color: '#ef4444' },
  settingsContent:  { padding: 16, gap: 14, paddingBottom: 40 },
  settingsSection:  { gap: 0 },
  settingsCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: '#EDEDEF',
  },
  sectionLabel:     { fontSize: 11, fontWeight: '700', color: '#8E9199', letterSpacing: 0.8 },
  sectionHint:      { fontSize: 12, color: '#B4B6BB', lineHeight: 16 },
  cardDivider:      { height: 1, backgroundColor: '#EDEDEF', marginVertical: 4 },

  // Field rows (label + input)
  fieldRow:   { gap: 6 },
  fieldLabel: { fontSize: 13, fontWeight: '600', color: '#5A5D63' },
  fieldInput: {
    backgroundColor: '#F3F4F6',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#141517',
    borderWidth: 1,
    borderColor: '#EDEDEF',
  },

  // Option chips
  optionRow:        { flexDirection: 'row', gap: 8 },
  optionBtn:        { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center', backgroundColor: '#F3F4F6', borderWidth: 1.5, borderColor: '#EDEDEF' },
  optionBtnDelay:   { flex: 0, paddingHorizontal: 14 },
  optionBtnActive:  { borderColor: '#2E6BEA', backgroundColor: '#EBF1FE' },
  optionBtnText:    { fontSize: 13, fontWeight: '600', color: '#5A5D63' },
  optionBtnTextActive: { color: '#2E6BEA' },

  // Setting row (label + switch)
  settingRow:      { flexDirection: 'row', alignItems: 'center', gap: 16 },
  settingRowLabel: { fontSize: 14, fontWeight: '600', color: '#141517', marginBottom: 2 },

  // Danger button
  dangerBtn:     { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 11, borderRadius: 10, backgroundColor: '#FEE2E2' },
  dangerBtnText: { fontSize: 13, fontWeight: '600', color: '#ef4444' },

  // About card
  aboutCard: {
    alignItems: 'center',
    paddingVertical: 8,
    gap: 6,
  },
  aboutLogo:     { width: 72, height: 72, borderRadius: 16, marginBottom: 4 },
  aboutAppName:  { fontSize: 17, fontWeight: '800', color: '#141517', letterSpacing: -0.3 },
  aboutVersion:  { fontSize: 12, color: '#8E9199', fontWeight: '500' },
  aboutDivider:  { width: 40, height: 1, backgroundColor: '#EDEDEF', marginVertical: 6 },
  aboutInfoRow:  { flexDirection: 'row', alignItems: 'center', gap: 6 },
  aboutInfoText: { fontSize: 12, color: '#8E9199' },
  aboutDevLabel: { fontSize: 12, color: '#B4B6BB', marginTop: 4 },
  aboutDevName:  { fontSize: 16, fontWeight: '800', color: '#2E6BEA', letterSpacing: 0.5 },
});
