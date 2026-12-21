import { useRef, useEffect, useCallback, useState } from 'react';
import {
  AccessibilityInfo, ActivityIndicator, Animated, Image, Modal,
  StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Feather, Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { NavigationContainer } from '@react-navigation/native';

import { AppProvider, useAppContext, type PreviewData } from './context/AppContext';
import RootNavigator from './navigation/RootNavigator';
import ComposerModal from './components/ComposerModal';
import DevicePickerSheet from './components/DevicePickerSheet';
import PrinterLogo from './components/PrinterLogo';
import { useTheme, ThemeProvider } from './theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

// ── Pantalla de carga v3 (Fase 8) ─────────────────────────────────────────────

function SplashView({ appReady, onDone }: { appReady: boolean; onDone: () => void }) {
  const screenOpacity = useRef(new Animated.Value(1)).current;
  const dot1 = useRef(new Animated.Value(0.25)).current;
  const dot2 = useRef(new Animated.Value(0.25)).current;
  const dot3 = useRef(new Animated.Value(0.25)).current;

  const animDone    = useRef(false);
  const appReadyRef = useRef(appReady);

  const tryFinish = useCallback(() => {
    if (!animDone.current || !appReadyRef.current) return;
    Animated.timing(screenOpacity, { toValue: 0, duration: 200, useNativeDriver: true })
      .start(({ finished }) => { if (finished) onDone(); });
  }, [onDone, screenOpacity]);

  useEffect(() => {
    appReadyRef.current = appReady;
    if (appReady) tryFinish();
  }, [appReady, tryFinish]);

  const handleLayout = useCallback(() => { SplashScreen.hideAsync().catch(() => {}); }, []);

  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
  }, []);

  // Puntos de carga pulsantes
  useEffect(() => {
    if (reduceMotion) return;
    const pulse = (val: Animated.Value) =>
      Animated.loop(Animated.sequence([
        Animated.timing(val, { toValue: 1,    duration: 480, useNativeDriver: true }),
        Animated.timing(val, { toValue: 0.25, duration: 480, useNativeDriver: true }),
      ]));
    const t1 = setTimeout(() => pulse(dot1).start(), 0);
    const t2 = setTimeout(() => pulse(dot2).start(), 200);
    const t3 = setTimeout(() => pulse(dot3).start(), 400);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [reduceMotion]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleLogoAnimationComplete = useCallback(() => {
    animDone.current = true;
    tryFinish();
  }, [tryFinish]);

  return (
    <Animated.View
      style={[sStyles.root, { opacity: screenOpacity }]}
      onLayout={handleLayout}
    >
      <StatusBar style="light" />

      <View style={sStyles.center}>
        {/* Aura azul — da profundidad y contraste al logo oscuro */}
        <View style={sStyles.auraOuter} pointerEvents="none" />
        <View style={sStyles.auraInner} pointerEvents="none" />

        {/* Sombra azul alrededor del logo */}
        <View style={sStyles.logoGlow}>
          <PrinterLogo
            size={124}
            animated={!reduceMotion}
            onAnimationComplete={handleLogoAnimationComplete}
          />
        </View>

        {/* Nombre de la app — siempre visible desde el primer frame */}
        <View style={sStyles.textBlock}>
          <Text style={sStyles.appTitle}>MP210 Printer</Text>
          <Text style={sStyles.appSub}>Impresión térmica vía Bluetooth</Text>
        </View>
      </View>

      {/* Puntos de carga en la parte inferior */}
      <View style={sStyles.dotsRow}>
        {([dot1, dot2, dot3] as Animated.Value[]).map((d, i) => (
          <Animated.View key={i} style={[sStyles.dot, { opacity: d }]} />
        ))}
      </View>
    </Animated.View>
  );
}

const sStyles = StyleSheet.create({
  root:      { flex: 1, backgroundColor: '#0B0B10' },
  center:    { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 28 },

  // Aura concéntrica detrás del logo
  auraOuter: {
    position: 'absolute',
    width: 300, height: 300, borderRadius: 150,
    backgroundColor: 'rgba(10, 132, 255, 0.04)',
  },
  auraInner: {
    position: 'absolute',
    width: 196, height: 196, borderRadius: 98,
    backgroundColor: 'rgba(10, 132, 255, 0.08)',
  },

  // Sombra del logo — la casta el layer con backgroundColor
  logoGlow: {
    shadowColor: '#0A84FF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.55,
    shadowRadius: 28,
    elevation: 20,
    backgroundColor: '#17171F', // necesario para que iOS proyecte la sombra
    borderRadius: 28,            // igual que el radio del logo a 124 pt (40 × 124/180 ≈ 28)
  },

  textBlock: { alignItems: 'center', gap: 6 },
  appTitle:  { fontSize: 22, fontWeight: '700', letterSpacing: -0.4, color: '#ffffff' },
  appSub:    { fontSize: 14, fontWeight: '400', color: '#636366' },

  dotsRow: { paddingBottom: 52, flexDirection: 'row', justifyContent: 'center', gap: 10 },
  dot:     { width: 6, height: 6, borderRadius: 3, backgroundColor: '#0A84FF' },
});

// ── Borde dentado del ticket ──────────────────────────────────────────────────

function TornEdge({ paperColor, bgColor }: { paperColor: string; bgColor: string }) {
  const TOOTH = 7;
  const COUNT = Math.ceil(300 / TOOTH);
  return (
    <View style={{ width: 300, height: TOOTH, backgroundColor: paperColor, flexDirection: 'row' }}>
      {Array.from({ length: COUNT }).map((_, i) => (
        <View key={i} style={{ width: TOOTH }}>
          <View style={{
            position: 'absolute',
            bottom: 0,
            width: TOOTH,
            height: TOOTH,
            borderTopLeftRadius: TOOTH / 2,
            borderTopRightRadius: TOOTH / 2,
            backgroundColor: bgColor,
          }} />
        </View>
      ))}
    </View>
  );
}

// ── Preview Modal ─────────────────────────────────────────────────────────────

function PreviewModal({ visible, data, defaultQuality, onClose, onPrint }: {
  visible: boolean;
  data: PreviewData | null;
  defaultQuality: 'ask' | 'fast' | 'quality';
  onClose: () => void;
  onPrint: (fast: boolean) => void;
}) {
  const { colors, isDark } = useTheme();

  if (!data) return null;
  const { dataUri, filename, pageCount, aspectRatio } = data;

  const sheetBg      = isDark ? colors.bg.elevated92 : colors.bg.elevated88;
  const paperColor   = colors.paper.white;
  const grabberColor = isDark ? 'rgba(235,235,245,0.3)' : 'rgba(0,0,0,0.18)';
  const btnBg        = isDark ? colors.glass.fill12 : colors.fill.input;
  const btnBorder    = isDark ? colors.glass.stroke18 : colors.fill.separator;
  const optionBg     = isDark ? colors.glass.fill10 : colors.fill.input;
  const optionBorder = isDark ? colors.glass.stroke18 : colors.fill.separator;
  const inactiveDot  = isDark ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.25)';

  const fastSelected    = defaultQuality === 'fast';
  const qualitySelected = defaultQuality === 'quality';

  const ticketH = Math.min(300 / (aspectRatio || 1), 380);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[pStyles.sheet, { backgroundColor: sheetBg }]}>

        {/* Grabber */}
        <View style={pStyles.grabberArea}>
          <View style={[pStyles.grabber, { backgroundColor: grabberColor }]} />
        </View>

        {/* Header */}
        <View style={pStyles.header}>
          <TouchableOpacity
            style={[pStyles.headerBtn, { backgroundColor: btnBg, borderColor: btnBorder }]}
            onPress={onClose} activeOpacity={0.7}
          >
            <Feather name="x" size={18} color={colors.text.primary} />
          </TouchableOpacity>

          <View style={pStyles.headerCenter}>
            <Text style={[pStyles.headerTitle, { color: colors.text.primary }]}>Vista previa</Text>
            <Text style={[pStyles.headerSub, { color: colors.text.secondary }]} numberOfLines={1}>{filename}</Text>
          </View>

          <View style={[pStyles.headerBtn, pStyles.pageChip, { backgroundColor: btnBg, borderColor: btnBorder }]}>
            <Text style={[pStyles.pageChipText, { color: colors.text.primary }]}>
              {pageCount > 1 ? `1 de ${pageCount}` : '1 pág.'}
            </Text>
          </View>
        </View>

        {/* Área del ticket */}
        <View style={pStyles.ticketArea}>
          <View style={pStyles.shadow}>
            <View style={[pStyles.ticketPaper, { backgroundColor: paperColor }]}>
              {dataUri ? (
                <Image
                  source={{ uri: dataUri }}
                  style={{ width: 300, height: ticketH }}
                  resizeMode="contain"
                />
              ) : (
                <View style={{ width: 300, height: 240, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
                  <ActivityIndicator size="large" color={colors.paper.ink} />
                  <Text style={{ fontSize: 13, color: colors.paper.ink }}>Generando vista previa…</Text>
                </View>
              )}
            </View>
            <TornEdge paperColor={paperColor} bgColor={colors.bg.base} />
          </View>

          {pageCount > 1 && (
            <View style={pStyles.dots}>
              {Array.from({ length: Math.min(pageCount, 6) }).map((_, i) => (
                <View key={i} style={[
                  pStyles.dot,
                  { backgroundColor: i === 0 ? colors.text.primary : inactiveDot,
                    width: i === 0 ? 18 : 6 },
                ]} />
              ))}
            </View>
          )}
        </View>

        {/* Opciones de impresión */}
        <View style={pStyles.printSection}>
          <Text style={[pStyles.printLabel, { color: colors.text.secondary }]}>
            ¿Cómo quieres imprimirlo?
          </Text>
          <View style={pStyles.printRow}>

            {/* Rápido */}
            <TouchableOpacity
              style={[pStyles.printOption, {
                backgroundColor: fastSelected ? colors.accent.orange : optionBg,
                borderColor: fastSelected ? colors.accent.orange : optionBorder,
              }]}
              onPress={() => onPrint(true)} activeOpacity={0.8}
            >
              <View style={[pStyles.optionIcon, {
                backgroundColor: fastSelected ? 'rgba(255,255,255,0.25)' : colors.alpha.accentOrange20,
              }]}>
                <Feather name="zap" size={18} color={fastSelected ? '#fff' : colors.accent.orange} />
              </View>
              <View style={pStyles.optionTexts}>
                <Text style={[pStyles.optionTitle, { color: fastSelected ? '#fff' : colors.text.primary }]}>Rápido</Text>
                <Text style={[pStyles.optionSub, { color: fastSelected ? 'rgba(255,255,255,0.7)' : colors.text.secondary }]}>Más veloz</Text>
              </View>
            </TouchableOpacity>

            {/* Calidad */}
            <TouchableOpacity
              style={[pStyles.printOption, {
                backgroundColor: qualitySelected ? colors.accent.teal : optionBg,
                borderColor: qualitySelected ? colors.accent.teal : optionBorder,
              }]}
              onPress={() => onPrint(false)} activeOpacity={0.8}
            >
              <View style={[pStyles.optionIcon, {
                backgroundColor: qualitySelected ? 'rgba(255,255,255,0.25)' : colors.alpha.accentTeal20,
              }]}>
                <Ionicons name="sparkles" size={18} color={qualitySelected ? '#fff' : colors.accent.teal} />
              </View>
              <View style={pStyles.optionTexts}>
                <Text style={[pStyles.optionTitle, { color: qualitySelected ? '#fff' : colors.text.primary }]}>Calidad</Text>
                <Text style={[pStyles.optionSub, { color: qualitySelected ? 'rgba(255,255,255,0.7)' : colors.text.secondary }]}>Imagen completa</Text>
              </View>
            </TouchableOpacity>

          </View>
        </View>
      </View>
    </Modal>
  );
}

// ── Shell ─────────────────────────────────────────────────────────────────────

function AppShell() {
  const {
    appReady,
    previewVisible, previewData, settings, handlePrintFromPreview,
    setPreviewVisible, setPreviewData,
    showComposer, setShowComposer,
    isBusy, isConnected,
    discoveredDevices, showDevicePicker, selectDevice, cancelDevicePicker,
  } = useAppContext();

  const [splashDone, setSplashDone] = useState(false);

  if (!splashDone) {
    return <SplashView appReady={appReady} onDone={() => setSplashDone(true)} />;
  }

  return (
    <ThemeProvider override={settings.theme}>
      <StatusBar style="light" />
      <NavigationContainer>
        <RootNavigator />
      </NavigationContainer>
      <PreviewModal
        visible={previewVisible}
        data={previewData}
        defaultQuality={settings.defaultQuality}
        onClose={() => { setPreviewVisible(false); setPreviewData(null); }}
        onPrint={handlePrintFromPreview}
      />
      <ComposerModal
        visible={showComposer}
        onClose={() => setShowComposer(false)}
        isConnected={isConnected}
        isBusy={isBusy}
      />
      <DevicePickerSheet
        visible={showDevicePicker}
        devices={discoveredDevices}
        savedDeviceId={settings.savedDeviceId}
        onSelect={selectDevice}
        onCancel={cancelDevicePicker}
      />
    </ThemeProvider>
  );
}

// ── Entry point ───────────────────────────────────────────────────────────────

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <AppProvider>
          <AppShell />
        </AppProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

// ── Estilos PreviewModal ──────────────────────────────────────────────────────

const pStyles = StyleSheet.create({
  sheet:       { flex: 1, borderTopLeftRadius: 38, borderTopRightRadius: 38, overflow: 'hidden' },
  grabberArea: { alignItems: 'center', paddingTop: 6, paddingBottom: 4 },
  grabber:     { width: 36, height: 5, borderRadius: 3 },
  header:      { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 10, paddingTop: 6, gap: 8 },
  headerBtn:   { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  pageChip:    { width: 'auto', paddingHorizontal: 12 },
  headerCenter: { flex: 1, alignItems: 'center', gap: 1 },
  headerTitle: { fontSize: 17, fontWeight: '600' },
  headerSub:   { fontSize: 13 },
  pageChipText: { fontSize: 14, fontWeight: '600' },
  ticketArea:  { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, paddingVertical: 18, paddingHorizontal: 10 },
  shadow: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 22 },
    shadowOpacity: 0.5,
    shadowRadius: 22,
    elevation: 20,
  },
  ticketPaper: { width: 300, borderTopLeftRadius: 7, borderTopRightRadius: 7, overflow: 'hidden' },
  dots:        { flexDirection: 'row', gap: 6, alignItems: 'center' },
  dot:         { height: 6, borderRadius: 3 },
  printSection: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 42, gap: 12 },
  printLabel:  { fontSize: 15, fontWeight: '600', textAlign: 'center' },
  printRow:    { flexDirection: 'row', gap: 12 },
  printOption: { flex: 1, flexDirection: 'row', alignItems: 'center', height: 60, borderRadius: 30, borderWidth: 1, paddingHorizontal: 14, gap: 10 },
  optionIcon:  { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  optionTexts: { gap: 1 },
  optionTitle: { fontSize: 16, fontWeight: '600' },
  optionSub:   { fontSize: 12 },
});
