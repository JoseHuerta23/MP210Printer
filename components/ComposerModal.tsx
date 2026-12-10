/**
 * ComposerModal — editor de tickets personalizados.
 * Permite crear líneas de texto con formato, imágenes, separadores y QR,
 * y enviarlos directamente a la impresora MP210.
 */

import { useCallback, useRef, useState } from 'react';
import {
  Alert, Image, KeyboardAvoidingView, Modal, Platform, ScrollView,
  StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';

// @ts-ignore — toqr no tiene tipos declarados
import { toQR } from 'toqr';

import PrinterService from '../services/PrinterService';
import { loadImageAsGrayscale } from '../services/ImageLoader';
import { grayscaleImageToEscPos } from '../services/ImagePrinting';
import { textToPrinterBytes } from '../services/TextEncoding';

// ── Tipos ─────────────────────────────────────────────────────────────────────

type Align = 'left' | 'center' | 'right';
type Size  = 'normal' | 'large' | 'huge';

export type TextLine = {
  id: string; type: 'text';
  content: string; align: Align; size: Size; bold: boolean; underline: boolean;
};
type SepLine   = { id: string; type: 'sep';   char: 'dash' | 'equal' | 'star' };
type ImageLine = { id: string; type: 'image'; uri: string };
type QRLine    = { id: string; type: 'qr';   content: string; editing: boolean };
type Line      = TextLine | SepLine | ImageLine | QRLine;

// ── Helpers ───────────────────────────────────────────────────────────────────

let _id = 0;
const uid = () => String(++_id);

function defaultText(): TextLine {
  return { id: uid(), type: 'text', content: '', align: 'left', size: 'normal', bold: false, underline: false };
}

const SEP_CHARS = { dash: '-', equal: '=', star: '*' };
const FONT_SIZE: Record<Size, number> = { normal: 14, large: 20, huge: 28 };
const ESC_SIZE:  Record<Size, number> = { normal: 0x00, large: 0x01, huge: 0x11 };

function concatUint8(arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) { out.set(a, off); off += a.length; }
  return out;
}

/** Convierte la matriz QR en píxeles de escala de grises (0=negro, 255=blanco). */
function qrToGrayscale(text: string): { pixels: Uint8Array; width: number; height: number } {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const matrix: Record<number, boolean> = toQR(text) as any;
  const side = Math.round(Math.sqrt(Object.keys(matrix).length));
  const quiet = 4;
  const total = side + quiet * 2;
  const mod   = Math.floor(384 / total); // ajusta el módulo al ancho de papel
  const px    = total * mod;

  const pixels = new Uint8Array(px * px).fill(255);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      if (matrix[y * side + x]) {
        const sy = (y + quiet) * mod;
        const sx = (x + quiet) * mod;
        for (let dy = 0; dy < mod; dy++)
          for (let dx = 0; dx < mod; dx++)
            pixels[(sy + dy) * px + (sx + dx)] = 0;
      }
    }
  }
  return { pixels, width: px, height: px };
}

// ── QR preview ───────────────────────────────────────────────────────────────

function QRPreview({ text }: { text: string }) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const matrix: Record<number, boolean> = toQR(text) as any;
    const side = Math.round(Math.sqrt(Object.keys(matrix).length));
    const mod  = 4;
    return (
      <View style={{ padding: mod * 3, backgroundColor: '#fff', alignSelf: 'center', borderRadius: 4 }}>
        {Array.from({ length: side }, (_, y) => (
          <View key={y} style={{ flexDirection: 'row' }}>
            {Array.from({ length: side }, (_, x) => (
              <View
                key={x}
                style={{ width: mod, height: mod, backgroundColor: matrix[y * side + x] ? '#000' : '#fff' }}
              />
            ))}
          </View>
        ))}
      </View>
    );
  } catch {
    return null;
  }
}

// ── Main component ────────────────────────────────────────────────────────────

export default function ComposerModal({ visible, onClose, isConnected, isBusy }: {
  visible: boolean;
  onClose: () => void;
  isConnected: boolean;
  isBusy: boolean;
}) {
  const [lines, setLines]       = useState<Line[]>([defaultText()]);
  const [focusedId, setFocused] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const inputRefs = useRef<Record<string, TextInput | null>>({});

  const focused = lines.find(l => l.id === focusedId) as TextLine | undefined;

  // ── Mutaciones de líneas ─────────────────────────────────────────────────
  const updateLine = useCallback((id: string, patch: Partial<Line>) => {
    setLines(prev => prev.map(l => l.id === id ? { ...l, ...patch } as Line : l));
  }, []);

  const addLineAfter = useCallback((afterId: string | null, newLine: Line) => {
    setLines(prev => {
      if (!afterId) return [...prev, newLine];
      const idx = prev.findIndex(l => l.id === afterId);
      const next = [...prev];
      next.splice(idx + 1, 0, newLine);
      return next;
    });
    setTimeout(() => {
      if (newLine.type === 'text') inputRefs.current[newLine.id]?.focus();
      else if (newLine.type === 'qr') setFocused(newLine.id);
    }, 80);
  }, []);

  const removeLine = useCallback((id: string) => {
    setLines(prev => {
      if (prev.length === 1) return [defaultText()];
      return prev.filter(l => l.id !== id);
    });
    setFocused(null);
  }, []);

  // ── Acciones toolbar ─────────────────────────────────────────────────────
  const toggleBold      = () => focused && updateLine(focused.id, { bold:      !focused.bold });
  const toggleUnderline = () => focused && updateLine(focused.id, { underline: !focused.underline });
  const setAlign = (a: Align) => focused && updateLine(focused.id, { align: a });
  const setSize  = (s: Size)  => focused && updateLine(focused.id, { size: s });

  // ── Insertar elementos ───────────────────────────────────────────────────
  const insertText = () => {
    const line = defaultText();
    addLineAfter(focusedId, line);
  };

  const insertSeparator = (char: SepLine['char']) => {
    addLineAfter(focusedId, { id: uid(), type: 'sep', char });
    setTimeout(() => {
      setLines(prev => {
        const last = prev[prev.length - 1];
        if (last?.type !== 'text') return [...prev, defaultText()];
        return prev;
      });
    }, 50);
  };

  const insertImageFromUri = (uri: string) => {
    addLineAfter(focusedId, { id: uid(), type: 'image', uri });
  };

  const insertFromCamera = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Sin permiso', 'Activa el acceso a la cámara en Ajustes → MP210 Printer.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.85,
        allowsEditing: false,
      });
      if (result.canceled) return;
      insertImageFromUri(result.assets[0].uri);
    } catch (e: any) {
      Alert.alert('Error de cámara', e.message);
    }
  };

  const insertFromGallery = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Sin permiso', 'Activa el acceso a las fotos en Ajustes → MP210 Printer.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.85,
        allowsEditing: false,
      });
      if (result.canceled) return;
      insertImageFromUri(result.assets[0].uri);
    } catch (e: any) {
      Alert.alert('Error de galería', e.message);
    }
  };

  const insertImage = () => {
    Alert.alert('Añadir imagen', '¿Desde dónde quieres obtener la imagen?', [
      { text: 'Cámara',  onPress: insertFromCamera },
      { text: 'Galería', onPress: insertFromGallery },
      { text: 'Cancelar', style: 'cancel' },
    ]);
  };

  const insertQR = () => {
    addLineAfter(focusedId, { id: uid(), type: 'qr', content: '', editing: true });
  };

  // ── Imprimir ─────────────────────────────────────────────────────────────
  const print = useCallback(async () => {
    const hasContent = lines.some(l =>
      (l.type === 'text' && l.content.trim()) ||
      l.type === 'sep' ||
      l.type === 'image' ||
      (l.type === 'qr' && l.content.trim())
    );
    if (!hasContent) {
      Alert.alert('Sin contenido', 'Escribe algo antes de imprimir.');
      return;
    }

    setPrinting(true);
    try {
      const parts: Uint8Array[] = [new Uint8Array([0x1b, 0x40])]; // ESC @

      for (const line of lines) {

        if (line.type === 'text' && line.content.trim()) {
          const alignCode = line.align === 'left' ? 0 : line.align === 'center' ? 1 : 2;
          parts.push(
            new Uint8Array([0x1b, 0x61, alignCode]),        // alineación
            new Uint8Array([0x1b, 0x45, line.bold ? 1 : 0]), // negrita
            new Uint8Array([0x1b, 0x2d, line.underline ? 1 : 0]), // subrayado
            new Uint8Array([0x1d, 0x21, ESC_SIZE[line.size]]), // tamaño
            new Uint8Array(textToPrinterBytes(line.content + '\n')),
            new Uint8Array([0x1b, 0x61, 0, 0x1b, 0x45, 0, 0x1b, 0x2d, 0, 0x1d, 0x21, 0]), // reset
          );
        }

        if (line.type === 'sep') {
          const ch = SEP_CHARS[line.char];
          parts.push(new Uint8Array(textToPrinterBytes(ch.repeat(32) + '\n')));
        }

        if (line.type === 'image') {
          try {
            const { pixels, width, height } = await loadImageAsGrayscale(line.uri);
            const imgBytes = grayscaleImageToEscPos(pixels, width, height);
            parts.push(
              new Uint8Array([0x1b, 0x61, 1]), // centrar
              imgBytes,
              new Uint8Array([0x0a, 0x1b, 0x61, 0]), // LF + reset alineación
            );
          } catch { /* skip si la imagen falla */ }
        }

        if (line.type === 'qr' && line.content.trim()) {
          try {
            const { pixels, width, height } = qrToGrayscale(line.content.trim());
            const qrBytes = grayscaleImageToEscPos(pixels, width, height);
            parts.push(
              new Uint8Array([0x1b, 0x61, 1]),
              qrBytes,
              new Uint8Array([0x0a, 0x1b, 0x61, 0]),
            );
          } catch { /* skip si el QR falla */ }
        }
      }

      parts.push(new Uint8Array([0x0a, 0x0a, 0x0a, 0x0a])); // avance de papel
      await PrinterService.sendRaw(concatUint8(parts));
      Alert.alert('Impresión enviada', '', [{ text: 'OK' }]);
    } catch (e: any) {
      Alert.alert('Error al imprimir', e.message);
    } finally {
      setPrinting(false);
    }
  }, [lines]);

  const canPrint = isConnected && !isBusy && !printing;

  // ── Renderizar cada línea ────────────────────────────────────────────────
  const renderLine = (line: Line, idx: number) => {
    if (line.type === 'text') {
      const isFoc = line.id === focusedId;
      return (
        <View key={line.id} style={s.lineRow}>
          <TextInput
            ref={ref => { inputRefs.current[line.id] = ref; }}
            style={[
              s.textInput,
              { fontSize: FONT_SIZE[line.size], textAlign: line.align },
              line.bold && { fontWeight: '700' },
              line.underline && { textDecorationLine: 'underline' },
              isFoc && s.textInputFocused,
            ]}
            value={line.content}
            onChangeText={v => updateLine(line.id, { content: v })}
            onFocus={() => setFocused(line.id)}
            multiline
            placeholder={idx === 0 ? 'Escribe aquí…' : 'Texto…'}
            placeholderTextColor="#C0C2C7"
          />
          {isFoc && (
            <TouchableOpacity style={s.deleteLineBtn} onPress={() => removeLine(line.id)}>
              <Feather name="x" size={14} color="#8E9199" />
            </TouchableOpacity>
          )}
        </View>
      );
    }

    if (line.type === 'sep') {
      const ch = SEP_CHARS[line.char];
      return (
        <View key={line.id} style={s.lineRow}>
          <View style={s.sepContainer}>
            <Text style={s.sepText}>{ch.repeat(32)}</Text>
          </View>
          <TouchableOpacity style={s.deleteLineBtn} onPress={() => removeLine(line.id)}>
            <Feather name="x" size={14} color="#8E9199" />
          </TouchableOpacity>
        </View>
      );
    }

    if (line.type === 'image') {
      return (
        <View key={line.id} style={[s.lineRow, s.mediaRow]}>
          <Image source={{ uri: line.uri }} style={s.imgThumb} resizeMode="cover" />
          <Text style={s.mediaLabel} numberOfLines={1}>Imagen</Text>
          <TouchableOpacity style={s.deleteLineBtn} onPress={() => removeLine(line.id)}>
            <Feather name="x" size={14} color="#8E9199" />
          </TouchableOpacity>
        </View>
      );
    }

    if (line.type === 'qr') {
      return (
        <View key={line.id} style={[s.lineRow, { flexDirection: 'column', gap: 8 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Feather name="grid" size={16} color="#2E6BEA" />
            <TextInput
              style={s.qrInput}
              value={line.content}
              onChangeText={v => updateLine(line.id, { content: v })}
              placeholder="Texto o URL para el QR…"
              placeholderTextColor="#C0C2C7"
              returnKeyType="done"
              autoCapitalize="none"
            />
            <TouchableOpacity onPress={() => removeLine(line.id)}>
              <Feather name="x" size={14} color="#8E9199" />
            </TouchableOpacity>
          </View>
          {line.content.trim() ? (
            <QRPreview text={line.content.trim()} />
          ) : null}
        </View>
      );
    }

    return null;
  };

  // ── UI ────────────────────────────────────────────────────────────────────
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: '#fff' }}>

        {/* Header */}
        <View style={s.header}>
          <TouchableOpacity onPress={onClose} style={s.closeBtn}>
            <Feather name="x" size={22} color="#141517" />
          </TouchableOpacity>
          <Text style={s.headerTitle}>Compositor</Text>
          <TouchableOpacity
            style={[s.printBtn, !canPrint && s.printBtnDisabled]}
            onPress={print}
            disabled={!canPrint}
          >
            <Feather name="printer" size={16} color="#fff" />
            <Text style={s.printBtnText}>{printing ? 'Enviando…' : 'Imprimir'}</Text>
          </TouchableOpacity>
        </View>

        {/* Toolbar de formato (visible cuando hay texto seleccionado) */}
        {focused && (
          <View style={s.toolbar}>
            {/* Negrita */}
            <TouchableOpacity
              style={[s.tbBtn, focused.bold && s.tbBtnActive]}
              onPress={toggleBold}
            >
              <Text style={[s.tbBtnLabel, focused.bold && s.tbBtnLabelActive, { fontWeight: '800' }]}>B</Text>
            </TouchableOpacity>

            {/* Subrayado */}
            <TouchableOpacity
              style={[s.tbBtn, focused.underline && s.tbBtnActive]}
              onPress={toggleUnderline}
            >
              <Text style={[s.tbBtnLabel, focused.underline && s.tbBtnLabelActive, { textDecorationLine: 'underline' }]}>U</Text>
            </TouchableOpacity>

            <View style={s.tbSep} />

            {/* Alineación */}
            {(['left', 'center', 'right'] as Align[]).map(a => (
              <TouchableOpacity
                key={a}
                style={[s.tbBtn, focused.align === a && s.tbBtnActive]}
                onPress={() => setAlign(a)}
              >
                <Feather
                  name={a === 'left' ? 'align-left' : a === 'center' ? 'align-center' : 'align-right'}
                  size={15}
                  color={focused.align === a ? '#2E6BEA' : '#5A5D63'}
                />
              </TouchableOpacity>
            ))}

            <View style={s.tbSep} />

            {/* Tamaño */}
            {([['normal','N'],['large','L'],['huge','XL']] as [Size, string][]).map(([sz, label]) => (
              <TouchableOpacity
                key={sz}
                style={[s.tbBtn, focused.size === sz && s.tbBtnActive]}
                onPress={() => setSize(sz)}
              >
                <Text style={[s.tbBtnLabel, focused.size === sz && s.tbBtnLabelActive]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* Área de edición */}
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={120}
        >
          <ScrollView
            style={s.editor}
            contentContainerStyle={s.editorContent}
            keyboardShouldPersistTaps="handled"
          >
            {lines.map((line, idx) => renderLine(line, idx))}
          </ScrollView>

          {/* Barra de insertar */}
          <View style={s.insertBar}>
            <TouchableOpacity style={s.insertBtn} onPress={insertText}>
              <Feather name="type" size={16} color="#5A5D63" />
              <Text style={s.insertBtnLabel}>Texto</Text>
            </TouchableOpacity>

            <TouchableOpacity style={s.insertBtn} onPress={insertFromCamera}>
              <Feather name="camera" size={16} color="#5A5D63" />
              <Text style={s.insertBtnLabel}>Cámara</Text>
            </TouchableOpacity>

            <TouchableOpacity style={s.insertBtn} onPress={insertFromGallery}>
              <Feather name="image" size={16} color="#5A5D63" />
              <Text style={s.insertBtnLabel}>Galería</Text>
            </TouchableOpacity>

            <TouchableOpacity style={s.insertBtn} onPress={() => insertSeparator('dash')}>
              <Feather name="minus" size={16} color="#5A5D63" />
              <Text style={s.insertBtnLabel}>Separador</Text>
            </TouchableOpacity>

            <TouchableOpacity style={s.insertBtn} onPress={insertQR}>
              <Feather name="grid" size={16} color="#5A5D63" />
              <Text style={s.insertBtnLabel}>QR</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>

      </SafeAreaView>
    </Modal>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#EDEDEF',
    gap: 12,
  },
  closeBtn:     { padding: 4 },
  headerTitle:  { flex: 1, fontSize: 17, fontWeight: '700', color: '#141517' },
  printBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#2E6BEA',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  printBtnDisabled: { opacity: 0.4 },
  printBtnText:     { color: '#fff', fontSize: 14, fontWeight: '700' },

  // Toolbar
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#F8F9FA',
    borderBottomWidth: 1,
    borderBottomColor: '#EDEDEF',
    gap: 2,
  },
  tbBtn:          { width: 34, height: 34, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  tbBtnActive:    { backgroundColor: '#EBF1FE' },
  tbBtnLabel:     { fontSize: 14, fontWeight: '600', color: '#5A5D63' },
  tbBtnLabelActive: { color: '#2E6BEA' },
  tbSep:          { width: 1, height: 22, backgroundColor: '#EDEDEF', marginHorizontal: 4 },

  // Editor
  editor:        { flex: 1, backgroundColor: '#fff' },
  editorContent: { padding: 16, gap: 2, paddingBottom: 32 },

  lineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    minHeight: 40,
  },
  textInput: {
    flex: 1,
    color: '#141517',
    paddingVertical: 6,
    paddingHorizontal: 4,
    lineHeight: 22,
    minHeight: 36,
  },
  textInputFocused: {
    borderLeftWidth: 2,
    borderLeftColor: '#2E6BEA',
    paddingLeft: 8,
  },
  deleteLineBtn: {
    padding: 8,
    marginTop: 2,
  },

  // Separator
  sepContainer: { flex: 1, paddingVertical: 10 },
  sepText:      { fontFamily: Platform.OS === 'ios' ? 'Courier New' : 'monospace', fontSize: 13, color: '#8E9199', letterSpacing: 0 },

  // Media (image / QR)
  mediaRow:    { alignItems: 'center', gap: 12, paddingVertical: 8, backgroundColor: '#FAFAFB', borderRadius: 10, paddingHorizontal: 12, marginVertical: 2 },
  imgThumb:    { width: 56, height: 56, borderRadius: 8 },
  mediaLabel:  { flex: 1, fontSize: 13, color: '#5A5D63', fontWeight: '500' },
  qrInput: {
    flex: 1,
    fontSize: 14,
    color: '#141517',
    paddingVertical: 6,
    paddingHorizontal: 8,
    backgroundColor: '#F3F4F6',
    borderRadius: 8,
  },

  // Insert bar
  insertBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: '#EDEDEF',
    backgroundColor: '#fff',
    paddingVertical: 10,
    paddingHorizontal: 8,
    gap: 4,
  },
  insertBtn: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#F3F4F6',
  },
  insertBtnLabel: { fontSize: 10, fontWeight: '600', color: '#5A5D63' },
});
