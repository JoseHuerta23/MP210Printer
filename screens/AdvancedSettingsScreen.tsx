import { useMemo } from 'react';
import {
  ActionSheetIOS, Modal, ScrollView, StyleSheet,
  Text, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';

import { useAppContext } from '../context/AppContext';
import { useTheme, type ColorTokens } from '../theme';
import PrinterService from '../services/PrinterService';
import type { AppSettings } from '../services/AppStorage';

export default function AdvancedSettingsScreen({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors, isDark), [colors, isDark]);
  const insets = useSafeAreaInsets();

  const { settings, applySettings, isConnected } = useAppContext();
  const update = (partial: Partial<AppSettings>) => applySettings({ ...settings, ...partial });

  const glassBg     = isDark ? colors.glass.fill8  : colors.fill.card;
  const glassBorder = isDark ? colors.glass.stroke14 : colors.fill.separator;
  const sheetBg     = isDark ? colors.bg.elevated92 : colors.bg.elevated88;
  const sepColor    = isDark ? 'rgba(84,84,88,0.6)' : colors.fill.separator;
  const grabberColor = isDark ? 'rgba(235,235,245,0.3)' : 'rgba(0,0,0,0.18)';

  const chunkSize = PrinterService.getChunkSize();

  const delayLabel = settings.bleDelayMs === null ? 'Auto' : `${settings.bleDelayMs} ms`;

  const pickDelay = () => {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: 'Delay entre paquetes BLE',
        message: 'Aumenta si la impresión sale con líneas corruptas',
        options: ['Cancelar', 'Auto (recomendado)', '10 ms', '20 ms', '30 ms', '50 ms'],
        cancelButtonIndex: 0,
      },
      i => {
        if (i === 0) return;
        const vals: Array<number | null> = [null, 10, 20, 30, 50];
        update({ bleDelayMs: vals[i - 1] });
      }
    );
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={[styles.sheet, { backgroundColor: sheetBg }]}>

        {/* Grabber */}
        <View style={styles.grabberArea}>
          <View style={[styles.grabber, { backgroundColor: grabberColor }]} />
        </View>

        {/* Header */}
        <SafeAreaView edges={[]} style={styles.header}>
          <TouchableOpacity style={styles.closeBtn} onPress={onClose} activeOpacity={0.7}>
            <Feather name="x" size={18} color={colors.text.primary} />
          </TouchableOpacity>
          <Text style={[styles.title, { color: colors.text.primary }]}>Avanzado</Text>
          <View style={styles.closeBtnPlaceholder} />
        </SafeAreaView>

        <ScrollView
          contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 40 }]}
          showsVerticalScrollIndicator={false}
        >

          {/* BLE */}
          <Text style={[styles.sectionLabel, { color: colors.text.secondary }]}>BLUETOOTH</Text>
          <View style={[styles.group, { backgroundColor: glassBg, borderColor: glassBorder }]}>
            <TouchableOpacity style={styles.row} onPress={pickDelay} activeOpacity={0.7}>
              <View style={[styles.iconBox, { backgroundColor: colors.accent.indigo }]}>
                <Feather name="zap" size={17} color="#fff" />
              </View>
              <Text style={[styles.rowLabel, { color: colors.text.primary }]}>Delay entre paquetes</Text>
              <Text style={[styles.rowValue, { color: colors.text.secondary }]}>{delayLabel}</Text>
              <Feather name="chevron-right" size={16} color={colors.text.secondary} />
            </TouchableOpacity>
          </View>
          <Text style={[styles.note, { color: colors.text.secondary }]}>
            Pausa entre paquetes. Aumenta si la impresión sale con líneas corruptas. Auto adapta el delay dinámicamente.
          </Text>

          {/* MTU (solo si está conectado) */}
          {isConnected && (
            <>
              <Text style={[styles.sectionLabel, { color: colors.text.secondary }]}>INFORMACIÓN MTU</Text>
              <View style={[styles.group, { backgroundColor: glassBg, borderColor: glassBorder }]}>
                <View style={styles.row}>
                  <View style={[styles.iconBox, { backgroundColor: colors.accent.gray }]}>
                    <Feather name="activity" size={17} color="#fff" />
                  </View>
                  <Text style={[styles.rowLabel, { color: colors.text.primary }]}>MTU negociado</Text>
                  <Text style={[styles.rowValue, { color: colors.text.secondary }]}>{chunkSize + 3} bytes</Text>
                </View>
                <View style={[styles.row, { borderTopWidth: 0.5, borderTopColor: sepColor }]}>
                  <View style={[styles.iconBox, { backgroundColor: colors.accent.gray }]}>
                    <Feather name="package" size={17} color="#fff" />
                  </View>
                  <Text style={[styles.rowLabel, { color: colors.text.primary }]}>Payload por paquete</Text>
                  <Text style={[styles.rowValue, { color: colors.text.secondary }]}>{chunkSize} bytes</Text>
                </View>
              </View>
              <Text style={[styles.note, { color: colors.text.secondary }]}>
                En iPhones modernos el MTU queda en ~185 bytes. Más alto = impresión más rápida.
              </Text>
            </>
          )}

        </ScrollView>
      </View>
    </Modal>
  );
}

function makeStyles(c: ColorTokens, _isDark: boolean) {
  return StyleSheet.create({
    sheet:       { flex: 1, borderTopLeftRadius: 38, borderTopRightRadius: 38, overflow: 'hidden' },
    grabberArea: { alignItems: 'center', paddingTop: 6, paddingBottom: 4 },
    grabber:     { width: 36, height: 5, borderRadius: 3 },
    header:      { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 10, paddingTop: 6 },
    closeBtn:    { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
    closeBtnPlaceholder: { width: 44 },
    title:       { flex: 1, fontSize: 17, fontWeight: '600', textAlign: 'center' },
    scroll:      { paddingHorizontal: 16, paddingTop: 10, gap: 8 },
    sectionLabel: { fontSize: 13, color: c.text.secondary, paddingLeft: 16, paddingTop: 14, paddingBottom: 2 },
    note:        { fontSize: 13, paddingHorizontal: 16, paddingTop: 2, lineHeight: 18 },
    group:       { borderRadius: 26, borderWidth: 1, overflow: 'hidden' },
    row:         { flexDirection: 'row', alignItems: 'center', height: 52, paddingLeft: 16, paddingRight: 14, gap: 12 },
    iconBox:     { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
    rowLabel:    { flex: 1, fontSize: 17 },
    rowValue:    { fontSize: 17 },
  });
}
