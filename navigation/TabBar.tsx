import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
// BlurView requiere rebuild nativo (expo prebuild --clean + expo run:ios --device)
// Después del rebuild: import { BlurView } from 'expo-blur';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useTheme } from '../theme';

export const FLOAT_TAB_BOTTOM = 62 + 8;

const TAB_ICONS: Record<string, keyof typeof Feather.glyphMap> = {
  Inicio:    'home',
  Historial: 'clock',
  Ajustes:   'settings',
};

export default function TabBar({ state, navigation }: BottomTabBarProps) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();

  const inactiveLabel = isDark ? 'rgba(255,255,255,0.85)' : 'rgba(0,0,0,0.85)';
  const pillBg        = isDark ? 'rgba(28,28,30,0.95)' : 'rgba(255,255,255,0.95)';

  return (
    <View
      style={[styles.wrapper, { bottom: insets.bottom + 8 }]}
      pointerEvents="box-none"
    >
      <View style={[styles.pill, { borderColor: colors.glass.stroke18 }]}>
        {/* Fondo: restaurar BlurView después del rebuild nativo
            <BlurView tint={isDark ? 'systemMaterialDark' : 'systemMaterial'} intensity={80} style={StyleSheet.absoluteFill} /> */}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: pillBg }]} />

        {state.routes.map((route, index) => {
          const isFocused = state.index === index;
          const iconColor = isFocused ? colors.accent.blue : inactiveLabel;
          const labelColor = isFocused ? colors.accent.blue : inactiveLabel;
          const icon = TAB_ICONS[route.name] ?? 'circle';

          const onPress = () => {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              navigation.navigate(route.name);
            }
          };

          return (
            <TouchableOpacity
              key={route.key}
              style={[
                styles.tabItem,
                isFocused && { backgroundColor: colors.glass.fill14, borderRadius: 27 },
              ]}
              onPress={onPress}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={isFocused ? { selected: true } : {}}
              accessibilityLabel={route.name}
            >
              <Feather name={icon} size={22} color={iconColor} />
              <Text style={[styles.label, { color: labelColor }]}>{route.name}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  pill: {
    width: 240,
    height: 62,
    borderRadius: 31,
    overflow: 'hidden',
    flexDirection: 'row',
    borderWidth: 1,
    padding: 4,
    gap: 2,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  label: {
    fontSize: 10,
    fontWeight: '600',
  },
});
