import { Image, Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, type ColorTokens } from '../theme';

type Props = {
  visible: boolean;
  printerName: string;
  statusLine: string;
  onClose: () => void;
  onPrintTest: () => void;
  onSettings: () => void;
  onDisconnect: () => void;
};

export default function PrinterOptionsSheet({
  visible, printerName, statusLine,
  onClose, onPrintTest, onSettings, onDisconnect,
}: Props) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const s = makeStyles(colors, isDark);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      {/* Overlay */}
      <View style={s.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

        {/* Hoja */}
        <View style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}>
          {/* Grabber */}
          <View style={s.grabber} />

          {/* Ilustración */}
          <Image
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            source={require('../assets/printer-illustration-sheet.png')}
            style={s.illustration}
            resizeMode="contain"
          />

          {/* Título */}
          <View style={s.titleBlock}>
            <Text style={s.printerName}>{printerName}</Text>
            <Text style={s.printerStatus}>{statusLine}</Text>
          </View>

          {/* Acciones */}
          <TouchableOpacity style={s.option} onPress={onPrintTest} activeOpacity={0.7}>
            <Text style={s.optionText}>Imprimir página de prueba</Text>
          </TouchableOpacity>

          <TouchableOpacity style={s.option} onPress={onSettings} activeOpacity={0.7}>
            <Text style={s.optionText}>Ajustes de impresora</Text>
          </TouchableOpacity>

          <TouchableOpacity style={[s.option, s.optionDestructive]} onPress={onDisconnect} activeOpacity={0.7}>
            <Text style={s.optionTextDestructive}>Desconectar</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

function makeStyles(c: ColorTokens, isDark: boolean) {
  const sheetBg = isDark ? c.bg.elevated88 : c.bg.elevated88;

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
      paddingHorizontal: 20,
      paddingTop: 10,
      alignItems: 'center',
      gap: 12,
    },
    grabber: {
      width: 36,
      height: 5,
      borderRadius: 3,
      backgroundColor: isDark ? 'rgba(235,235,245,0.3)' : 'rgba(0,0,0,0.18)',
      marginBottom: 4,
    },
    illustration: {
      width: 119,
      height: 105,
    },
    titleBlock: {
      alignItems: 'center',
      gap: 4,
      marginBottom: 4,
    },
    printerName: {
      fontSize: 24,
      fontWeight: '700',
      color: c.text.primary,
      letterSpacing: -0.3,
    },
    printerStatus: {
      fontSize: 14,
      color: c.text.secondary,
    },
    option: {
      width: '100%',
      height: 52,
      borderRadius: 26,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: isDark ? c.glass.fill10 : c.fill.input,
    },
    optionDestructive: {
      backgroundColor: c.alpha.accentRed16,
    },
    optionText: {
      fontSize: 17,
      fontWeight: '600',
      color: c.text.primary,
    },
    optionTextDestructive: {
      fontSize: 17,
      fontWeight: '600',
      color: c.accent.red,
    },
  });
}
