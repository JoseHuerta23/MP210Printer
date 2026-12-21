import { useRef, useEffect } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

interface PrinterLogoProps {
  size?: number;
  animated?: boolean;
  onAnimationComplete?: () => void;
  bgColor?: string;
}

export default function PrinterLogo({
  size = 124,
  animated: shouldAnimate = true,
  onAnimationComplete,
  bgColor = '#0B0B10',
}: PrinterLogoProps) {
  const s = size / 180;

  const ledOpacity       = useRef(new Animated.Value(1)).current;
  const ticketTranslateY = useRef(new Animated.Value(shouldAnimate ? -60 * s : 0)).current;
  const line1Opacity     = useRef(new Animated.Value(shouldAnimate ? 0 : 1)).current;
  const line2Opacity     = useRef(new Animated.Value(shouldAnimate ? 0 : 1)).current;

  useEffect(() => {
    if (!shouldAnimate) {
      onAnimationComplete?.();
      return;
    }

    const animation = Animated.sequence([
      // LED parpadea ×2
      Animated.sequence([
        Animated.timing(ledOpacity, { toValue: 0.3, duration: 150, useNativeDriver: true }),
        Animated.timing(ledOpacity, { toValue: 1,   duration: 150, useNativeDriver: true }),
        Animated.timing(ledOpacity, { toValue: 0.3, duration: 150, useNativeDriver: true }),
        Animated.timing(ledOpacity, { toValue: 1,   duration: 150, useNativeDriver: true }),
      ]),
      // Ticket sale con rebote + líneas aparecen
      Animated.parallel([
        Animated.spring(ticketTranslateY, {
          toValue: 0, friction: 7, tension: 60, useNativeDriver: true,
        }),
        Animated.sequence([
          Animated.delay(300),
          Animated.timing(line1Opacity, { toValue: 1, duration: 180, useNativeDriver: true }),
          Animated.timing(line2Opacity, { toValue: 1, duration: 180, useNativeDriver: true }),
        ]),
      ]),
      Animated.delay(300),
    ]);

    animation.start(({ finished }) => {
      if (finished) onAnimationComplete?.();
    });
    return () => animation.stop();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Ticket clip: empieza en y=92 (fondo de la ranura), contenido recortado
  const clipLeft = 58 * s;
  const clipTop  = 92 * s;
  const clipW    = 64 * s;
  const clipH    = (180 - 92) * s;

  // El ticket empieza 3 unidades sobre el contenedor (y=89 vs y=92)
  const ticketMarginTop = (89 - 92) * s;

  // Círculos del borde dentado (6 dientes a 7 ux centrados)
  const teethCx = [14.5, 21.5, 28.5, 35.5, 42.5, 49.5];

  return (
    <View style={{ width: size, height: size }}>

      {/* Fondo degradado diagonal — extremo ligeramente más claro que #0B0B10 para no fundirse con el splash */}
      <LinearGradient
        colors={['#44444E', '#17171F']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[StyleSheet.absoluteFill, { borderRadius: 40 * s }]}
      />

      {/* Hoja de papel trasera */}
      <View style={[styles.abs, {
        left: 54 * s, top: 38 * s,
        width: 72 * s, height: 40 * s,
        borderRadius: 5 * s,
        backgroundColor: '#FFFFFF',
      }]} />
      {/* Línea en la hoja trasera */}
      <View style={[styles.abs, {
        left: 66 * s, top: 50 * s,
        width: 32 * s, height: 5 * s,
        borderRadius: 2 * s,
        backgroundColor: '#C7C7CC',
      }]} />

      {/* Cuerpo de la impresora (degradado vertical) */}
      <LinearGradient
        colors={['#F2F2F7', '#AEAEB2']}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={[styles.abs, {
          left: 26 * s, top: 68 * s,
          width: 128 * s, height: 58 * s,
          borderRadius: 20 * s,
        }]}
      />

      {/* Ranura de papel */}
      <View style={[styles.abs, {
        left: 48 * s, top: 86 * s,
        width: 84 * s, height: 6 * s,
        borderRadius: 3 * s,
        backgroundColor: '#1C1C22',
      }]} />

      {/* LED (parpadea) */}
      <Animated.View style={[styles.abs, {
        left: (138 - 5) * s,
        top:  (110 - 5) * s,
        width: 10 * s, height: 10 * s,
        borderRadius: 5 * s,
        backgroundColor: '#30D158',
        opacity: ledOpacity,
      }]} />

      {/* Ticket: sale deslizando desde la ranura */}
      <View style={[styles.abs, {
        left: clipLeft, top: clipTop,
        width: clipW, height: clipH,
        overflow: 'hidden',
      }]}>
        <Animated.View style={{ transform: [{ translateY: ticketTranslateY }] }}>
          <View style={{ marginTop: ticketMarginTop }}>

            {/* Cuerpo blanco del ticket */}
            <View style={{ width: 64 * s, height: 50 * s, backgroundColor: '#FFFFFF' }} />

            {/* Borde dentado inferior (6 dientes) */}
            <View style={{ width: 64 * s, height: 7 * s, backgroundColor: '#FFFFFF' }}>
              {teethCx.map((cx, i) => (
                <View key={i} style={{
                  position: 'absolute',
                  left: (cx - 3.5) * s,
                  bottom: 0,
                  width: 7 * s, height: 7 * s,
                  borderRadius: 3.5 * s,
                  backgroundColor: bgColor,
                }} />
              ))}
            </View>

            {/* Línea 1 — azul al 35% */}
            <Animated.View style={[styles.abs, {
              left: (70 - 58) * s,
              top:  (104 - 89) * s,
              width: 34 * s, height: 6 * s,
              borderRadius: 3 * s,
              backgroundColor: 'rgba(10, 132, 255, 0.35)',
              opacity: line1Opacity,
            }]} />

            {/* Línea 2 — azul sólido */}
            <Animated.View style={[styles.abs, {
              left: (70 - 58) * s,
              top:  (118 - 89) * s,
              width: 24 * s, height: 6 * s,
              borderRadius: 3 * s,
              backgroundColor: '#0A84FF',
              opacity: line2Opacity,
            }]} />

          </View>
        </Animated.View>
      </View>

    </View>
  );
}

const styles = StyleSheet.create({
  abs: { position: 'absolute' },
});
