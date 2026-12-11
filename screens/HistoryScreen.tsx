import { useMemo } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';

import { useAppContext } from '../context/AppContext';
import { useTheme, type ColorTokens } from '../theme';
import { FLOAT_TAB_BOTTOM } from '../navigation/TabBar';
import WavesBackground from '../components/WavesBackground';
import type { PrintHistoryEntry } from '../services/AppStorage';

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
}

function entryDetail(entry: PrintHistoryEntry): string {
  const p = `${entry.pages} ${entry.pages !== 1 ? 'páginas' : 'página'}`;
  return entry.success ? p : `Con error · ${p}`;
}

type Section = { title: string; data: PrintHistoryEntry[] };

function groupByDate(history: PrintHistoryEntry[]): Section[] {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);

  const map = new Map<string, PrintHistoryEntry[]>();
  for (const entry of history) {
    const d = new Date(entry.date);
    let key: string;
    if (d.toDateString() === today.toDateString()) {
      key = 'Hoy';
    } else if (d.toDateString() === yesterday.toDateString()) {
      key = 'Ayer';
    } else {
      key = d.toLocaleDateString('es', { day: 'numeric', month: 'long' });
    }
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(entry);
  }
  return Array.from(map.entries()).map(([title, data]) => ({ title, data }));
}

// ── Fila de historial (v3/Fila de historial) ─────────────────────────────────

function HistoryRow({ entry, isFirst, colors, isDark, onReprint }: {
  entry: PrintHistoryEntry;
  isFirst: boolean;
  colors: ColorTokens;
  isDark: boolean;
  onReprint?: () => void;
}) {
  const sepColor = isDark ? 'rgba(84,84,88,0.6)' : colors.fill.separator;
  const circleBg = entry.success ? colors.alpha.accentGreen18 : colors.alpha.accentRed18;
  const iconColor = entry.success ? colors.accent.green : colors.accent.red;
  const icon = entry.success ? 'check' : 'alert-circle';

  return (
    <View style={[
      rowStyles.row,
      !isFirst && { borderTopWidth: 0.5, borderTopColor: sepColor },
    ]}>
      {/* Círculo de estado */}
      <View style={[rowStyles.circle, { backgroundColor: circleBg }]}>
        <Feather name={icon} size={18} color={iconColor} />
      </View>

      {/* Textos */}
      <View style={rowStyles.texts}>
        <Text style={[rowStyles.filename, { color: colors.text.primary }]} numberOfLines={1}>
          {entry.filename}
        </Text>
        <Text style={[rowStyles.detail, { color: colors.text.secondary }]}>
          {entryDetail(entry)}
        </Text>
      </View>

      {/* Hora */}
      <Text style={[rowStyles.time, { color: colors.text.secondary }]}>
        {formatTime(entry.date)}
      </Text>

      {/* Botón reimprimir */}
      {onReprint && (
        <TouchableOpacity
          onPress={onReprint}
          activeOpacity={0.7}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={[rowStyles.reprintBtn, { backgroundColor: isDark ? colors.glass.fill12 : colors.alpha.accentBlue8 }]}
        >
          <Feather name="printer" size={16} color={colors.accent.blue} />
        </TouchableOpacity>
      )}
    </View>
  );
}

const rowStyles = StyleSheet.create({
  row:        { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, gap: 12 },
  circle:     { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  texts:      { flex: 1, gap: 2 },
  filename:   { fontSize: 16, fontWeight: '600' },
  detail:     { fontSize: 13 },
  time:       { fontSize: 13, flexShrink: 0 },
  reprintBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
});

// ── HistoryScreen ─────────────────────────────────────────────────────────────

export default function HistoryScreen() {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors, isDark), [colors, isDark]);
  const insets = useSafeAreaInsets();

  const { history, clearPrintHistory, reprintEntry } = useAppContext();

  const sections   = useMemo(() => groupByDate(history), [history]);
  const todayCount = useMemo(() => history.filter(e =>
    e.success && new Date(e.date).toDateString() === new Date().toDateString()
  ).length, [history]);
  const errorCount = useMemo(() => history.filter(e => !e.success).length, [history]);

  const bottomPad = FLOAT_TAB_BOTTOM + insets.bottom + 8;

  const handleClear = () => {
    Alert.alert(
      'Limpiar historial',
      '¿Eliminar todas las impresiones del registro? No afecta los archivos originales.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Limpiar', style: 'destructive', onPress: clearPrintHistory },
      ]
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg.base }}>
      <WavesBackground isDark={isDark} />

      {/* Header */}
      <SafeAreaView edges={['top']}>
        <View style={styles.header}>
          <Text style={styles.title}>Historial</Text>
          {history.length > 0 && (
            <TouchableOpacity style={styles.clearBtn} onPress={handleClear} activeOpacity={0.7}>
              <Feather name="trash-2" size={16} color={colors.accent.red} />
              <Text style={styles.clearBtnText}>Limpiar</Text>
            </TouchableOpacity>
          )}
        </View>
      </SafeAreaView>

      {history.length === 0 ? (
        /* Estado vacío */
        <View style={styles.empty}>
          <Feather name="clock" size={52} color={isDark ? colors.glass.fill16 : colors.fill.separator} />
          <Text style={styles.emptyTitle}>Sin impresiones registradas</Text>
          <Text style={styles.emptyHint}>Las impresiones aparecerán aquí</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[styles.scroll, { paddingBottom: bottomPad }]}
          showsVerticalScrollIndicator={false}
        >
          {/* Resumen */}
          <View style={styles.statsRow}>
            <View style={styles.statCard}>
              <Text style={[styles.statNum, { color: colors.accent.green }]}>{todayCount}</Text>
              <Text style={[styles.statLabel, { color: colors.text.secondary }]}>Impresas hoy</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={[styles.statNum, { color: colors.accent.red }]}>{errorCount}</Text>
              <Text style={[styles.statLabel, { color: colors.text.secondary }]}>Con error</Text>
            </View>
          </View>

          {/* Secciones agrupadas por fecha */}
          {sections.map(section => (
            <View key={section.title} style={styles.section}>
              {/* Encabezado de sección */}
              <Text style={styles.sectionTitle}>{section.title}</Text>

              {/* Lista de filas en tarjeta de vidrio */}
              <View style={styles.listCard}>
                {section.data.map((entry, idx) => (
                  <HistoryRow
                    key={entry.id}
                    entry={entry}
                    isFirst={idx === 0}
                    colors={colors}
                    isDark={isDark}
                    onReprint={entry.success && entry.uri ? () => reprintEntry(entry) : undefined}
                  />
                ))}
              </View>
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

// ── Estilos ───────────────────────────────────────────────────────────────────

function makeStyles(c: ColorTokens, isDark: boolean) {
  const glassBg     = isDark ? c.glass.fill8  : c.fill.card;
  const glassBorder = isDark ? c.glass.stroke14 : c.fill.separator;
  const btnBg       = isDark ? c.glass.fill12  : c.alpha.accentRed16;
  const btnBorder   = isDark ? c.glass.stroke18 : 'transparent';

  return StyleSheet.create({
    // Header
    header:       { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 6, paddingBottom: 4, paddingLeft: 20 },
    title:        { fontSize: 34, fontWeight: '700', color: c.text.primary, letterSpacing: 0.4 },
    clearBtn:     { flexDirection: 'row', alignItems: 'center', gap: 6, height: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: btnBg, borderWidth: 1, borderColor: btnBorder },
    clearBtnText: { fontSize: 15, fontWeight: '600', color: c.accent.red },

    // Estado vacío
    empty:      { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
    emptyTitle: { fontSize: 16, fontWeight: '600', color: c.text.secondary },
    emptyHint:  { fontSize: 13, color: c.text.tertiary },

    // Scroll
    scroll: { paddingHorizontal: 16, paddingTop: 10, gap: 10 },

    // Tarjetas de resumen
    statsRow: { flexDirection: 'row', gap: 10 },
    statCard: {
      flex: 1,
      backgroundColor: glassBg,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: glassBorder,
      paddingHorizontal: 16,
      paddingVertical: 12,
      gap: 2,
    },
    statNum:   { fontSize: 28, fontWeight: '700' },
    statLabel: { fontSize: 13, fontWeight: '500' },

    // Sección
    section:      { gap: 6 },
    sectionTitle: { fontSize: 15, fontWeight: '600', color: c.text.secondary, paddingLeft: 6, paddingTop: 10 },

    // Lista de filas
    listCard: {
      backgroundColor: glassBg,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: glassBorder,
      overflow: 'hidden',
    },
  });
}
