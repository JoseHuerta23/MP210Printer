import { Image, StyleSheet, View } from 'react-native';

export default function WavesBackground({ isDark }: { isDark: boolean }) {
  if (!isDark) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Image
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source={require('../assets/bg-waves.png')}
        style={StyleSheet.absoluteFill}
        resizeMode="stretch"
      />
    </View>
  );
}
