import { useMemo, useState } from 'react';
import {
  ActionSheetIOS, Alert, ScrollView, StyleSheet,
  Switch, Text, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather, Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

import { useAppContext } from '../context/AppContext';
import { useTheme, type ColorTokens } from '../theme';
import { FLOAT_TAB_BOTTOM } from '../navigation/TabBar';
import WavesBackground from '../components/WavesBackground';
import AdvancedSettingsScreen from './AdvancedSettingsScreen';
import PrinterService from '../services/PrinterService';
import type { AppSettings } from '../services/AppStorage';

// ── Fila de ajustes (v3/Fila de ajustes) ─────────────────────────────────────

type Accessory = 'chevron' | 'selector' | 'none';

function SettingsRow({
  iconBg, iconName, iconLib = 'feather',
  label, value,
  accessory = 'chevron',
  onPress, isFirst = true, renderRight,
  colors, isDark,
}: {
  iconBg: string;
  iconName: string;
  iconLib?: 'feather' | 'ionicons';
  label: string;
  value?: string;
  accessory?: Accessory;
  onPress?: () => void;
  isFirst?: boolean;
  renderRight?: () => React.ReactNode;
  colors: ColorTokens;
  isDark: boolean;
}) {
  const sepColor = isDark ? 'rgba(84,84,88,0.6)' : colors.fill.separator;

  return (
    <TouchableOpacity
      style={[rowSt.row, !isFirst && { borderTopWidth: 0.5, borderTopColor: sepColor }]}
      onPress={onPress}
      activeOpacity={onPress ? 0.7 : 1}
      disabled={!onPress}
    >
      <View style={[rowSt.iconBox, { backgroundColor: iconBg }]}>
        {iconLib === 'ionicons'
          ? <Ionicons name={iconName as any} size={17} color="#fff" />
          : <Feather name={iconName as any} size={17} color="#fff" />}
      </View>
      <Text style={[rowSt.label, { color: colors.text.primary }]}>{label}</Text>
      {value !== undefined && (
        <Text style={[rowSt.value, { color: colors.text.secondary }]} numberOfLines={1}>{value}</Text>
      )}
      {renderRight?.()}
      {accessory === 'chevron' && (
        <Feather name="chevron-right" size={16} color={colors.text.secondary} />
      )}
      {accessory === 'selector' && (
        <Feather name="chevron-right" size={16} color={colors.text.secondary} />
      )}
    </TouchableOpacity>
  );
}

const rowSt = StyleSheet.create({
  row:     { flexDirection: 'row', alignItems: 'center', height: 52, paddingLeft: 16, paddingRight: 14, gap: 12 },
  iconBox: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  label:   { flex: 1, fontSize: 17 },
  value:   { fontSize: 17, maxWidth: 140, textAlign: 'right' },
});

// ── SettingsScreen ────────────────────────────────────────────────────────────

export default function SettingsScreen() {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors, isDark), [colors, isDark]);
  const insets = useSafeAreaInsets();

  const { settings, applySettings, clearCache, isConnected } = useAppContext();
  const update = (partial: Partial<AppSettings>) => applySettings({ ...settings, ...partial });
  const [showAdvanced, setShowAdvanced] = useState(false);
  const bottomPad = FLOAT_TAB_BOTTOM + insets.bottom + 8;

  const glassBg     = isDark ? colors.glass.fill8  : colors.fill.card;
  const glassBorder = isDark ? colors.glass.stroke14 : colors.fill.separator;

  // Valor legible de calidad
  const qualityLabel: Record<AppSettings['defaultQuality'], string> = {
    ask: 'Preguntar', fast: 'Rápido', quality: 'Calidad',
  };

  // ── Acciones de edición ──────────────────────────────────────────────────
  const editPrinterName = () => {
    Alert.prompt('Nombre de impresora', '', text => {
      if (text !== undefined) update({ printerName: text || 'MP210' });
    }, 'plain-text', settings.printerName);
  };

  const pickPaperFeed = () => {
    ActionSheetIOS.showActionSheetWithOptions(
      { title: 'Avance de papel', options: ['Cancelar', '2 líneas', '4 líneas', '6 líneas', '8 líneas'], cancelButtonIndex: 0 },
      i => { if (i > 0) update({ paperFeed: [2, 4, 6, 8][i - 1] as 2 | 4 | 6 | 8 }); }
    );
  };

  const editHeader = () => {
    Alert.prompt('Encabezado', 'Texto al inicio de cada PDF impreso', text => {
      if (text !== undefined) update({ headerText: text });
    }, 'plain-text', settings.headerText);
  };

  const editFooter = () => {
    Alert.prompt('Pie de página', 'Texto al final de cada PDF impreso', text => {
      if (text !== undefined) update({ footerText: text });
    }, 'plain-text', settings.footerText);
  };

  const pickQuality = () => {
    ActionSheetIOS.showActionSheetWithOptions(
      { title: 'Calidad por defecto', options: ['Cancelar', 'Preguntar', 'Rápido', 'Calidad'], cancelButtonIndex: 0 },
      i => {
        const q: AppSettings['defaultQuality'][] = ['ask', 'fast', 'quality'];
        if (i > 0) update({ defaultQuality: q[i - 1] });
      }
    );
  };

  const pickHistoryLimit = () => {
    ActionSheetIOS.showActionSheetWithOptions(
      { title: 'Guardar últimas', options: ['Cancelar', '25 impresiones', '50 impresiones', '100 impresiones'], cancelButtonIndex: 0 },
      i => { if (i > 0) update({ historyLimit: [25, 50, 100][i - 1] as 25 | 50 | 100 }); }
    );
  };

  const themeLabel: Record<NonNullable<typeof settings.theme>, string> = {
    system: 'Sistema', light: 'Claro', dark: 'Oscuro',
  };

  const pickTheme = () => {
    ActionSheetIOS.showActionSheetWithOptions(
      { title: 'Apariencia', options: ['Cancelar', 'Sistema', 'Claro', 'Oscuro'], cancelButtonIndex: 0 },
      i => {
        const opts: AppSettings['theme'][] = ['system', 'light', 'dark'];
        if (i > 0) update({ theme: opts[i - 1] });
      }
    );
  };

  const deviceStatus = isConnected
    ? `Conectada · 58 mm · 384 px`
    : `Sin conectar · 58 mm · 384 px`;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg.base }}>
      <WavesBackground isDark={isDark} />

      {/* Header */}
      <SafeAreaView edges={['top']}>
        <View style={styles.header}>
          <Text style={styles.title}>Ajustes</Text>
        </View>
      </SafeAreaView>

      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: bottomPad }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >

        {/* Tarjeta del dispositivo */}
        <View style={[styles.deviceCard, { backgroundColor: glassBg, borderColor: glassBorder }]}>
          <LinearGradient
            colors={[colors.accent.blue, colors.accent.indigo]}
            start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
            style={styles.deviceIconBox}
          >
            <Feather name="printer" size={28} color="#fff" />
          </LinearGradient>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.deviceName, { color: colors.text.primary }]}>
              {settings.printerName}
            </Text>
            <Text style={[styles.deviceStatus, { color: colors.text.secondary }]}>
              {deviceStatus}
            </Text>
          </View>
        </View>

        {/* IMPRESORA */}
        <Text style={styles.sectionLabel}>IMPRESORA</Text>
        <View style={[styles.group, { backgroundColor: glassBg, borderColor: glassBorder }]}>
          <SettingsRow
            iconBg={colors.accent.blue} iconName="printer"
            label="Nombre" value={settings.printerName}
            onPress={editPrinterName} isFirst
            colors={colors} isDark={isDark}
          />
          <SettingsRow
            iconBg={colors.accent.indigo} iconName="sliders"
            label="Avance de papel" value={`${settings.paperFeed} líneas`}
            accessory="selector" onPress={pickPaperFeed}
            colors={colors} isDark={isDark}
          />
        </View>
        <Text style={styles.note}>Líneas en blanco al final para facilitar el corte.</Text>

        {/* TICKET */}
        <Text style={styles.sectionLabel}>TICKET</Text>
        <View style={[styles.group, { backgroundColor: glassBg, borderColor: glassBorder }]}>
          <SettingsRow
            iconBg={colors.accent.orange} iconName="file-text"
            label="Encabezado" value={settings.headerText || 'Sin definir'}
            onPress={editHeader} isFirst
            colors={colors} isDark={isDark}
          />
          <SettingsRow
            iconBg={colors.accent.orange} iconName="file-text"
            label="Pie de página" value={settings.footerText || 'Sin definir'}
            onPress={editFooter}
            colors={colors} isDark={isDark}
          />
        </View>
        <Text style={styles.note}>Se añade al inicio y al final de cada PDF impreso.</Text>

        {/* IMPRESIÓN */}
        <Text style={styles.sectionLabel}>IMPRESIÓN</Text>
        <View style={[styles.group, { backgroundColor: glassBg, borderColor: glassBorder }]}>
          <SettingsRow
            iconBg={colors.accent.teal} iconName="sparkles" iconLib="ionicons"
            label="Calidad por defecto" value={qualityLabel[settings.defaultQuality]}
            accessory="selector" onPress={pickQuality} isFirst
            colors={colors} isDark={isDark}
          />
          <SettingsRow
            iconBg={colors.accent.green} iconName="bluetooth"
            label="Conectar al abrir" accessory="none"
            renderRight={() => (
              <Switch
                value={settings.autoConnect}
                onValueChange={v => update({ autoConnect: v })}
                trackColor={{ false: colors.fill.separator, true: colors.accent.blue }}
                thumbColor="#fff"
              />
            )}
            colors={colors} isDark={isDark}
          />
        </View>

        {/* APARIENCIA */}
        <Text style={styles.sectionLabel}>APARIENCIA</Text>
        <View style={[styles.group, { backgroundColor: glassBg, borderColor: glassBorder }]}>
          <SettingsRow
            iconBg={colors.accent.indigo} iconName="moon" iconLib="ionicons"
            label="Tema" value={themeLabel[settings.theme ?? 'system']}
            accessory="selector" onPress={pickTheme} isFirst
            colors={colors} isDark={isDark}
          />
        </View>

        {/* HISTORIAL */}
        <Text style={styles.sectionLabel}>HISTORIAL</Text>
        <View style={[styles.group, { backgroundColor: glassBg, borderColor: glassBorder }]}>
          <SettingsRow
            iconBg={colors.accent.gray} iconName="clock"
            label="Guardar últimas" value={`${settings.historyLimit}`}
            accessory="selector" onPress={pickHistoryLimit} isFirst
            colors={colors} isDark={isDark}
          />
        </View>

        {/* Avanzado */}
        <View style={[styles.group, { backgroundColor: glassBg, borderColor: glassBorder }]}>
          <SettingsRow
            iconBg={colors.accent.gray} iconName="sliders"
            label="Avanzado" value="Delay BLE, MTU"
            onPress={() => setShowAdvanced(true)} isFirst
            colors={colors} isDark={isDark}
          />
        </View>

        {/* Limpiar caché */}
        <View style={[styles.group, { backgroundColor: glassBg, borderColor: glassBorder }]}>
          <TouchableOpacity style={styles.cacheRow} onPress={clearCache} activeOpacity={0.7}>
            <Feather name="trash-2" size={17} color={colors.accent.red} />
            <Text style={[styles.cacheLabel, { color: colors.accent.red }]}>Limpiar caché</Text>
          </TouchableOpacity>
        </View>

        {/* Acerca de */}
        <View style={styles.aboutBlock}>
          <Text style={[styles.aboutLine, { color: colors.text.secondary }]}>
            MP210 Printer · Versión 1.0.0
          </Text>
          <Text style={[styles.aboutLine, styles.aboutBold, { color: colors.text.secondary }]}>
            Desarrollado por SIPTLAX
          </Text>
        </View>

      </ScrollView>

      {/* Pantalla Avanzado (modal) */}
      <AdvancedSettingsScreen
        visible={showAdvanced}
        onClose={() => setShowAdvanced(false)}
      />
    </View>
  );
}

function makeStyles(c: ColorTokens, isDark: boolean) {
  return StyleSheet.create({
    header:  { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 10 },
    title:   { fontSize: 34, fontWeight: '700', color: c.text.primary, letterSpacing: 0.4 },
    scroll:  { paddingHorizontal: 16, paddingTop: 6, gap: 8 },

    // Tarjeta del dispositivo
    deviceCard: {
      flexDirection: 'row', alignItems: 'center', gap: 14,
      borderRadius: 26, borderWidth: 1,
      paddingHorizontal: 16, paddingVertical: 14,
    },
    deviceIconBox: { width: 56, height: 56, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
    deviceName:   { fontSize: 20, fontWeight: '700' },
    deviceStatus: { fontSize: 13 },

    // Secciones
    sectionLabel: { fontSize: 13, color: c.text.secondary, paddingLeft: 16, paddingTop: 14, paddingBottom: 2 },
    note:         { fontSize: 13, color: c.text.secondary, paddingHorizontal: 16, paddingTop: 2 },

    // Grupo (glass card)
    group: { borderRadius: 26, borderWidth: 1, overflow: 'hidden' },

    // Limpiar caché
    cacheRow:  { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 52, gap: 8 },
    cacheLabel: { fontSize: 17 },

    // Acerca de
    aboutBlock: { alignItems: 'center', paddingTop: 22, gap: 4 },
    aboutLine:  { fontSize: 13 },
    aboutBold:  { fontWeight: '600' },
  });
}
