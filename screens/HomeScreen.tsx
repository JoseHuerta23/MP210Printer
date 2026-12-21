import { useMemo, useState } from 'react';
import {
  ActivityIndicator, Image, ScrollView, StyleSheet,
  Text, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather, Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import * as DocumentPicker from 'expo-document-picker';

import { useAppContext } from '../context/AppContext';
import { useTheme, type ColorTokens } from '../theme';
import { FLOAT_TAB_BOTTOM } from '../navigation/TabBar';
import { PrinterStatus } from '../services/PrinterService';
import PrinterService from '../services/PrinterService';
import PrinterOptionsSheet from '../components/PrinterOptionsSheet';
import WavesBackground from '../components/WavesBackground';
import type { RootTabParamList } from '../navigation/RootNavigator';
import type { AppSettings } from '../services/AppStorage';

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
}

// ── Tarjeta de impresora ──────────────────────────────────────────────────────

function PrinterCard({ status, colors, isDark }: {
  status: PrinterStatus;
  colors: ColorTokens;
  isDark: boolean;
}) {
  const isConnected = status === PrinterStatus.CONNECTED;
  const isBusy = [PrinterStatus.SCANNING, PrinterStatus.CONNECTING, PrinterStatus.PRINTING].includes(status);

  const statusLabels: Partial<Record<PrinterStatus, string>> = {
    [PrinterStatus.DISCONNECTED]: 'Sin conectar',
    [PrinterStatus.BLUETOOTH_OFF]: 'Bluetooth apagado',
    [PrinterStatus.SCANNING]:     'Buscando…',
    [PrinterStatus.CONNECTING]:   'Conectando…',
    [PrinterStatus.CONNECTED]:    'Conectada',
    [PrinterStatus.PRINTING]:     'Imprimiendo…',
    [PrinterStatus.ERROR]:        'Error',
  };

  const dotColor =
    isConnected ? colors.accent.green :
    isBusy      ? colors.accent.blue  :
    status === PrinterStatus.ERROR ? colors.accent.red :
    colors.text.secondary;

  const badgeBg =
    isConnected ? colors.alpha.accentGreen18 :
    isBusy      ? colors.alpha.accentBlue20 :
    status === PrinterStatus.ERROR ? colors.alpha.accentRed16 :
    isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';

  const cardBg = isDark ? colors.glass.fill8 : colors.fill.card;
  const cardBorder = isDark ? colors.glass.stroke14 : colors.fill.separator;

  return (
    <View style={[cardStyles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
      {/* Datos */}
      <View style={cardStyles.data}>
        <Text style={[cardStyles.name, { color: colors.text.primary }]}>MP210</Text>
        <View style={[cardStyles.badge, { backgroundColor: badgeBg }]}>
          <View style={[cardStyles.dot, { backgroundColor: dotColor }]} />
          <Text style={[cardStyles.badgeText, { color: dotColor }]}>
            {statusLabels[status] ?? 'Sin conectar'}
          </Text>
        </View>
        <Text style={[cardStyles.subtitle, { color: colors.text.secondary }]}>
          {isConnected ? 'Papel 58 mm · Bluetooth LE' : 'Enciéndela y acércala al teléfono'}
        </Text>
      </View>

      {/* Ilustración */}
      <Image
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source={require('../assets/printer-illustration.png')}
        style={cardStyles.illustration}
        resizeMode="contain"
      />
    </View>
  );
}

const cardStyles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 28,
    borderWidth: 1,
    paddingLeft: 20,
    paddingRight: 8,
    paddingVertical: 16,
  },
  data:     { flex: 1, gap: 10 },
  name:     { fontSize: 30, fontWeight: '700', letterSpacing: -0.3 },
  badge:    { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingLeft: 10, paddingRight: 12, paddingVertical: 5, borderRadius: 20 },
  dot:      { width: 7, height: 7, borderRadius: 3.5 },
  badgeText: { fontSize: 13, fontWeight: '600' },
  subtitle: { fontSize: 13, lineHeight: 17 },
  illustration: { width: 136, height: 120 },
});

// ── Banner pendiente ──────────────────────────────────────────────────────────

function PendingBanner({ label, uri, isBusy, isConnected, colors, isDark, onPrint, onDelete }: {
  label: string; uri: string; isBusy: boolean; isConnected: boolean;
  colors: ColorTokens; isDark: boolean;
  onPrint: () => void; onDelete: () => void;
}) {
  const bannerBg = isDark ? colors.glass.fill10 : colors.fill.card;
  const trashBg = isDark ? colors.glass.fill12 : colors.fill.input;
  const trashBorder = isDark ? colors.glass.stroke16 : colors.fill.separator;

  return (
    <View style={[pendingStyles.banner, {
      backgroundColor: bannerBg,
      borderColor: colors.alpha.accentOrange40,
    }]}>
      {/* Fila: ícono + textos */}
      <View style={pendingStyles.row}>
        <View style={[pendingStyles.iconCircle, { backgroundColor: colors.accent.orange }]}>
          <Feather name="file-text" size={20} color="#fff" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[pendingStyles.filename, { color: colors.text.primary }]} numberOfLines={1}>{label}</Text>
          <Text style={[pendingStyles.subtitle, { color: colors.text.secondary }]}>
            Listo para imprimir · llegó por Compartir
          </Text>
        </View>
      </View>

      {/* Acciones */}
      <View style={pendingStyles.actions}>
        <TouchableOpacity
          style={[pendingStyles.printBtn, { backgroundColor: colors.accent.orange, opacity: (!isConnected || isBusy) ? 0.4 : 1 }]}
          onPress={onPrint}
          disabled={!isConnected || isBusy}
          activeOpacity={0.8}
        >
          <Feather name="printer" size={16} color={isDark ? '#000' : '#fff'} />
          <Text style={[pendingStyles.printBtnText, { color: isDark ? '#000' : '#fff' }]}>Imprimir</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[pendingStyles.trashBtn, { backgroundColor: trashBg, borderColor: trashBorder }]}
          onPress={onDelete}
          activeOpacity={0.7}
        >
          <Feather name="trash-2" size={18} color={colors.text.secondary} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const pendingStyles = StyleSheet.create({
  banner:    { borderRadius: 26, borderWidth: 1, padding: 14, gap: 14 },
  row:       { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconCircle: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  filename:  { fontSize: 16, fontWeight: '600' },
  subtitle:  { fontSize: 13, marginTop: 2 },
  actions:   { flexDirection: 'row', gap: 10 },
  printBtn:  { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 44, borderRadius: 22 },
  printBtnText: { fontSize: 15, fontWeight: '600' },
  trashBtn:  { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
});

// ── Selector de calidad ───────────────────────────────────────────────────────

type Quality = AppSettings['defaultQuality'];

const QUALITY_CONFIG: { value: Quality; label: string; icon: keyof typeof Feather.glyphMap }[] = [
  { value: 'ask',     label: 'Preguntar', icon: 'help-circle' },
  { value: 'fast',    label: 'Rápido',    icon: 'zap' },
  { value: 'quality', label: 'Calidad',   icon: 'award' },
];

function QualityPicker({ value, colors, isDark, onChange }: {
  value: Quality; colors: ColorTokens; isDark: boolean; onChange: (q: Quality) => void;
}) {
  const containerBg = isDark ? colors.glass.fill8 : 'rgba(0,0,0,0.05)';
  const containerBorder = isDark ? colors.glass.stroke14 : colors.fill.separator;
  const activeBg = isDark ? colors.glass.fill18 : colors.fill.card;
  const activeBorder = isDark ? colors.glass.stroke20 : colors.fill.separator;

  return (
    <View style={qualityStyles.section}>
      <Text style={[qualityStyles.label, { color: colors.text.secondary }]}>Calidad de impresión</Text>
      <View style={[qualityStyles.container, { backgroundColor: containerBg, borderColor: containerBorder }]}>
        {QUALITY_CONFIG.map(({ value: val, label, icon }) => {
          const isActive = value === val;
          const textColor = isActive ? colors.text.primary : isDark ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.5)';
          return (
            <TouchableOpacity
              key={val}
              style={[
                qualityStyles.segment,
                isActive && { backgroundColor: activeBg, borderColor: activeBorder, borderWidth: 1 },
              ]}
              onPress={() => onChange(val)}
              activeOpacity={0.7}
            >
              <Feather name={icon} size={15} color={textColor} />
              <Text style={[qualityStyles.segmentText, { color: textColor, fontWeight: isActive ? '600' : '500' }]}>
                {label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const qualityStyles = StyleSheet.create({
  section:   { gap: 10 },
  label:     { fontSize: 15, fontWeight: '600', paddingLeft: 4 },
  container: { flexDirection: 'row', borderRadius: 24, borderWidth: 1, padding: 4, gap: 4 },
  segment:   { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: 20 },
  segmentText: { fontSize: 14 },
});

// ── Fila de historial ─────────────────────────────────────────────────────────

function HistoryRow({ filename, pages, date, success, isLast, colors, isDark }: {
  filename: string; pages: number; date: string; success: boolean;
  isLast: boolean; colors: ColorTokens; isDark: boolean;
}) {
  const circleBg = success ? colors.alpha.accentGreen18 : colors.alpha.accentRed16;
  const iconColor = success ? colors.accent.green : colors.accent.red;
  const sepColor = isDark ? 'rgba(84,84,88,0.6)' : colors.fill.separator;

  return (
    <View style={[
      rowStyles.row,
      !isLast && { borderBottomWidth: 0.5, borderBottomColor: sepColor },
    ]}>
      <View style={[rowStyles.circle, { backgroundColor: circleBg }]}>
        <Feather name={success ? 'check' : 'x'} size={18} color={iconColor} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[rowStyles.filename, { color: colors.text.primary }]} numberOfLines={1}>{filename}</Text>
        <Text style={[rowStyles.detail, { color: colors.text.secondary }]}>
          {pages} {pages !== 1 ? 'páginas' : 'página'}
        </Text>
      </View>
      <Text style={[rowStyles.time, { color: colors.text.secondary }]}>{formatTime(date)}</Text>
    </View>
  );
}

const rowStyles = StyleSheet.create({
  row:      { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, gap: 12 },
  circle:   { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  filename: { fontSize: 16, fontWeight: '600' },
  detail:   { fontSize: 13 },
  time:     { fontSize: 13 },
});

// ── HomeScreen ────────────────────────────────────────────────────────────────

export default function HomeScreen() {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<BottomTabNavigationProp<RootTabParamList>>();

  const [showSheet, setShowSheet] = useState(false);

  const {
    status, settings, history, pendingInfo, isBusy, isConnected,
    connect, disconnect, applySettings, showPreview, handleReprint, printTestPage,
    deletePending, setShowComposer,
  } = useAppContext();

  const recentHistory = history.slice(0, 3);
  const bottomPad = FLOAT_TAB_BOTTOM + insets.bottom + 8;

  const statusLine = useMemo(() => {
    if (isConnected) return `Conectada · Papel 58 mm · 384 px`;
    return 'Sin conectar';
  }, [isConnected]);

  const handleBtPress = () => {
    if (isConnected) {
      setShowSheet(true);
    } else {
      connect();
    }
  };

  const pickAndPrint = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
      if (result.canceled) return;
      const asset = result.assets[0];
      showPreview(asset.uri, asset.name ?? 'Documento.pdf');
    } catch { /* usuario canceló */ }
  };

  const handleMainCta = () => {
    if (isConnected) pickAndPrint();
    else connect();
  };

  const handleDisconnect = () => {
    setShowSheet(false);
    disconnect();
  };

  const handlePrintTest = () => {
    setShowSheet(false);
    printTestPage();
  };

  const handleSettingsFromSheet = () => {
    setShowSheet(false);
    navigation.navigate('Ajustes');
  };

  const toggleQuality = (q: Quality) => {
    applySettings({ ...settings, defaultQuality: q });
  };

  const glassBg = isDark ? colors.glass.fill8 : colors.fill.card;
  const glassBorder = isDark ? colors.glass.stroke14 : colors.fill.separator;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg.base }}>
      {/* Fondo de ondas BT (solo oscuro) */}
      <WavesBackground isDark={isDark} />

      {/* Header */}
      <SafeAreaView edges={['top']}>
        <View style={headerStyles.row}>
          <Text style={[headerStyles.title, { color: colors.text.primary }]}>Imprimir</Text>
          <TouchableOpacity
            style={[
              headerStyles.btBtn,
              { backgroundColor: isDark ? colors.glass.fill12 : colors.fill.input,
                borderColor: isDark ? colors.glass.stroke18 : colors.fill.separator },
            ]}
            onPress={handleBtPress}
            activeOpacity={0.7}
          >
            <Ionicons
              name="bluetooth"
              size={20}
              color={isConnected ? colors.accent.blue : colors.text.secondary}
            />
          </TouchableOpacity>
        </View>
      </SafeAreaView>

      {/* Contenido desplazable */}
      <ScrollView
        contentContainerStyle={[contentStyles.scroll, { paddingBottom: bottomPad }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Tarjeta impresora */}
        <PrinterCard status={status} colors={colors} isDark={isDark} />

        {/* Banner pendiente */}
        {pendingInfo && (
          <PendingBanner
            label={pendingInfo.label}
            uri={pendingInfo.uri}
            isBusy={isBusy}
            isConnected={isConnected}
            colors={colors}
            isDark={isDark}
            onPrint={() => showPreview(pendingInfo.uri, pendingInfo.label)}
            onDelete={() => deletePending()}
          />
        )}

        {/* CTA principal */}
        <View style={contentStyles.ctaWrapper}>
          <TouchableOpacity
            onPress={handleMainCta}
            disabled={isBusy}
            activeOpacity={0.85}
            style={{ opacity: isBusy ? 0.7 : 1 }}
          >
            <LinearGradient
              colors={[colors.accent.blue, colors.accent.indigo]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={[ctaStyles.btn, {
                borderColor: isDark ? colors.glass.stroke25 : 'rgba(0,0,0,0.08)',
                shadowColor: colors.accent.blue,
              }]}
            >
              {isBusy ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Feather name="printer" size={20} color="#fff" />
                  <Text style={ctaStyles.label}>
                    {isConnected ? 'Imprimir PDF' : 'Conectar impresora'}
                  </Text>
                </>
              )}
            </LinearGradient>
          </TouchableOpacity>
          {!isBusy && (
            <Text style={[ctaStyles.hint, { color: colors.text.secondary }]}>
              {isConnected ? 'Elige un archivo y revisa la vista previa' : 'Busca tu MP210 cercana'}
            </Text>
          )}
        </View>

        {/* Calidad */}
        <QualityPicker
          value={settings.defaultQuality}
          colors={colors}
          isDark={isDark}
          onChange={toggleQuality}
        />

        {/* Acciones rápidas */}
        <View style={actionsStyles.row}>
          {[
            { label: 'Reimprimir', icon: 'refresh-ccw' as const, bg: colors.alpha.accentPink20, color: colors.accent.pink,  onPress: handleReprint,            disabled: !isConnected || isBusy },
            { label: 'Prueba',     icon: 'check-square' as const, bg: colors.alpha.accentGreen20, color: colors.accent.green, onPress: printTestPage,             disabled: !isConnected || isBusy },
            { label: 'Compositor', icon: 'edit-3' as const,       bg: colors.alpha.accentBlue20,  color: colors.accent.blue,  onPress: () => setShowComposer(true), disabled: false },
          ].map(({ label, icon, bg, color, onPress, disabled }) => (
            <TouchableOpacity
              key={label}
              style={[actionsStyles.card, { backgroundColor: glassBg, borderColor: glassBorder, opacity: disabled ? 0.45 : 1 }]}
              onPress={onPress}
              disabled={disabled}
              activeOpacity={0.75}
            >
              <View style={[actionsStyles.iconCircle, { backgroundColor: bg }]}>
                <Feather name={icon} size={20} color={color} />
              </View>
              <Text style={[actionsStyles.label, { color: colors.text.primary }]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Recientes */}
        <View style={recentStyles.section}>
          <View style={recentStyles.header}>
            <Text style={[recentStyles.title, { color: colors.text.primary }]}>Recientes</Text>
            {history.length > 0 && (
              <TouchableOpacity onPress={() => navigation.navigate('Historial')}>
                <Text style={[recentStyles.link, { color: colors.accent.blue }]}>Ver todo</Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={[recentStyles.list, { backgroundColor: glassBg, borderColor: glassBorder }]}>
            {recentHistory.length === 0 ? (
              <View style={recentStyles.empty}>
                <Feather name="inbox" size={26} color={colors.text.tertiary} />
                <Text style={[recentStyles.emptyText, { color: colors.text.tertiary }]}>
                  Aún no hay impresiones
                </Text>
              </View>
            ) : (
              recentHistory.map((entry, idx) => (
                <HistoryRow
                  key={entry.id}
                  filename={entry.filename}
                  pages={entry.pages}
                  date={entry.date}
                  success={entry.success}
                  isLast={idx === recentHistory.length - 1}
                  colors={colors}
                  isDark={isDark}
                />
              ))
            )}
          </View>
        </View>
      </ScrollView>

      {/* Hoja de opciones de impresora */}
      <PrinterOptionsSheet
        visible={showSheet}
        printerName={settings.printerName}
        statusLine={statusLine}
        onClose={() => setShowSheet(false)}
        onPrintTest={handlePrintTest}
        onSettings={handleSettingsFromSheet}
        onDisconnect={handleDisconnect}
      />
    </View>
  );
}

// ── Estilos locales ───────────────────────────────────────────────────────────

const headerStyles = StyleSheet.create({
  row:   { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 6, paddingBottom: 4 },
  title: { fontSize: 34, fontWeight: '700', letterSpacing: 0.4 },
  btBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
});

const contentStyles = StyleSheet.create({
  scroll:      { paddingHorizontal: 16, paddingTop: 16, gap: 20 },
  ctaWrapper:  { gap: 8, alignItems: 'center' },
});

const ctaStyles = StyleSheet.create({
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 60,
    borderRadius: 30,
    borderWidth: 1,
    paddingHorizontal: 24,
    alignSelf: 'stretch',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.45,
    shadowRadius: 28,
    elevation: 10,
  },
  label: { fontSize: 17, fontWeight: '600', color: '#fff' },
  hint:  { fontSize: 13, textAlign: 'center' },
});

const actionsStyles = StyleSheet.create({
  row:        { flexDirection: 'row', gap: 12 },
  card:       { flex: 1, alignItems: 'center', paddingTop: 16, paddingBottom: 14, gap: 8, borderRadius: 24, borderWidth: 1 },
  iconCircle: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  label:      { fontSize: 13, fontWeight: '600' },
});

const recentStyles = StyleSheet.create({
  section: { gap: 10 },
  header:  { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  title:   { fontSize: 20, fontWeight: '700' },
  link:    { fontSize: 15 },
  list:    { borderRadius: 24, borderWidth: 1, overflow: 'hidden' },
  empty:   { alignItems: 'center', paddingVertical: 24, gap: 8 },
  emptyText: { fontSize: 14 },
});
