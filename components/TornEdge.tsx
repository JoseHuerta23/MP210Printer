import { View } from 'react-native';

export default function TornEdge({
  paperColor,
  bgColor,
  width = 300,
}: {
  paperColor: string;
  bgColor: string;
  width?: number;
}) {
  const TOOTH = 7;
  const COUNT = Math.ceil(width / TOOTH);
  return (
    <View style={{ width, height: TOOTH, backgroundColor: paperColor, flexDirection: 'row' }}>
      {Array.from({ length: COUNT }).map((_, i) => (
        <View key={i} style={{ width: TOOTH }}>
          <View
            style={{
              position: 'absolute',
              bottom: 0,
              width: TOOTH,
              height: TOOTH,
              borderTopLeftRadius: TOOTH / 2,
              borderTopRightRadius: TOOTH / 2,
              backgroundColor: bgColor,
            }}
          />
        </View>
      ))}
    </View>
  );
}
