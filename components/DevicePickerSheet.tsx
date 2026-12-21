import { Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather, Ionicons } from '@expo/vector-icons';
import { useTheme, type ColorTokens } from '../theme';
import type { DiscoveredDevice } from '../services/PrinterService';

type Props = {
  visible: boolean;
  devices: DiscoveredDevice[];
  savedDeviceId: string | null;
  onSelect: (device: DiscoveredDevice) => void;
  onCancel: () => void;
};

function signalBars(rssi: number | null): 0 | 1 | 2 | 3 {
  if (rssi === null) return 0;
  if (rssi >= -60) return 3;
  if (rssi >= -75) return 2;
  if (rssi >= -90) return 1;
  return 0;
}

function SignalIcon({ rssi, color }: { rssi: number | null; color: string }) {
  const bars = signalBars(rssi);
  const label = bars === 3 ? 'Excelente' : bars === 2 ? 'Buena' : bars === 1 ? 'Débil' : 'Sin señal';
  return (
    <View style={sigStyles.row}>
      <Ionicons
        name={bars >= 3 ? 'wifi' : bars === 2 ? 'wifi-outline' : 'wifi-outline'}
        size={16}
        color={bars >= 2 ? color : bars === 1 ? color : '#8e8e93'}
        style={{ opacity: bars === 0 ? 0.4 : 1 }}
      />
      {rssi !== null && (
        <Text style={[sigStyles.label, { color: '#8e8e93' }]}>{label}</Text>
      )}
    </View>
  );
}

const sigStyles = StyleSheet.create({
  row:   { flexDirection: 'row', alignItems: 'center', gap: 4 },
  label: { fontSize: 12 },
});

export default function DevicePickerSheet({
  visible, devices, savedDeviceId, onSelect, onCancel,
}: Props) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const s = makeStyles(colors, isDark);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onCancel}
      statusBarTranslucent
    >
      <View style={s.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} />

        <View style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={s.grabber} />

          <View style={s.header}>
            <Feather name="bluetooth" size={22} color={colors.accent.blue} />
            <View style={{ flex: 1 }}>
              <Text style={s.title}>Seleccionar impresora</Text>
              <Text style={s.subtitle}>
                {devices.length} {devices.length === 1 ? 'dispositivo encontrado' : 'dispositivos encontrados'}
              </Text>
            </View>
          </View>

          <ScrollView
            style={s.list}
            bounces={false}
            showsVerticalScrollIndicator={false}
          >
            {devices.map((device, idx) => {
              const isSaved = device.id === savedDeviceId;
              const isLast = idx === devices.length - 1;
              return (
                <TouchableOpacity
                  key={device.id}
                  style={[s.row, !isLast && s.rowBorder]}
                  onPress={() => onSelect(device)}
                  activeOpacity={0.7}
                >
                  <View style={[s.iconCircle, { backgroundColor: colors.alpha.accentBlue20 }]}>
                    <Ionicons name="print-outline" size={20} color={colors.accent.blue} />
                  </View>

                  <View style={s.info}>
                    <Text style={s.deviceName} numberOfLines={1}>{device.name}</Text>
                    <SignalIcon rssi={device.rssi} color={colors.accent.green} />
                  </View>

                  {isSaved && (
                    <View style={[s.savedBadge, { backgroundColor: colors.alpha.accentBlue20 }]}>
                      <Text style={[s.savedText, { color: colors.accent.blue }]}>Guardada</Text>
                    </View>
                  )}

                  <Feather name="chevron-right" size={18} color={colors.text.tertiary} />
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <TouchableOpacity style={s.cancelBtn} onPress={onCancel} activeOpacity={0.7}>
            <Text style={s.cancelText}>Cancelar</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

function makeStyles(c: ColorTokens, isDark: boolean) {
  const sheetBg = isDark ? c.bg.elevated88 : c.bg.elevated88;
  const sepColor = isDark ? 'rgba(84,84,88,0.5)' : c.fill.separator;

  return StyleSheet.create({
    overlay: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: 'rgba(0,0,0,0.5)',
    },
    sheet: {
      marginHorizontal: 8,
      marginBottom: 8,
      backgroundColor: sheetBg,
      borderRadius: 38,
      borderWidth: 1,
      borderColor: c.glass.stroke14,
      paddingHorizontal: 16,
      paddingTop: 10,
      gap: 12,
    },
    grabber: {
      alignSelf: 'center',
      width: 36,
      height: 5,
      borderRadius: 3,
      backgroundColor: isDark ? 'rgba(235,235,245,0.3)' : 'rgba(0,0,0,0.18)',
      marginBottom: 2,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 4,
    },
    title: {
      fontSize: 20,
      fontWeight: '700',
      color: c.text.primary,
      letterSpacing: -0.3,
    },
    subtitle: {
      fontSize: 13,
      color: c.text.secondary,
      marginTop: 1,
    },
    list: {
      borderRadius: 24,
      backgroundColor: isDark ? c.glass.fill10 : c.fill.input,
      maxHeight: 300,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingVertical: 14,
      gap: 12,
    },
    rowBorder: {
      borderBottomWidth: 0.5,
      borderBottomColor: sepColor,
    },
    iconCircle: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
    },
    info: {
      flex: 1,
      gap: 3,
    },
    deviceName: {
      fontSize: 16,
      fontWeight: '600',
      color: c.text.primary,
    },
    savedBadge: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 10,
    },
    savedText: {
      fontSize: 12,
      fontWeight: '600',
    },
    cancelBtn: {
      height: 52,
      borderRadius: 26,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: isDark ? c.glass.fill10 : c.fill.input,
    },
    cancelText: {
      fontSize: 17,
      fontWeight: '600',
      color: c.text.primary,
    },
  });
}
