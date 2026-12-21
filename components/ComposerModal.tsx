/**
 * ComposerModal — editor de tickets personalizados.
 * Fase 7: presentación full-screen, canvas de ticket con borde dentado,
 * barra de formato flotante siempre visible en la parte inferior.
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import {
  Alert, Dimensions, Image, KeyboardAvoidingView, Modal, Platform,
  ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';

// @ts-ignore — toqr no tiene tipos declarados
import { toQR } from 'toqr';

import PrinterService from '../services/PrinterService';
import { loadImageAsGrayscale } from '../services/ImageLoader';
import { grayscaleImageToEscPos } from '../services/ImagePrinting';
import { textToPrinterBytes } from '../services/TextEncoding';
import { useTheme, type ColorTokens } from '../theme';
import TornEdge from './TornEdge';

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

const TICKET_MARGIN = 20;

function concatUint8(arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) { out.set(a, off); off += a.length; }
  return out;
}

function qrToGrayscale(text: string): { pixels: Uint8Array; width: number; height: number } {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const matrix: Record<number, boolean> = toQR(text) as any;
  const side = Math.round(Math.sqrt(Object.keys(matrix).length));
  const quiet = 4;
  const total = side + quiet * 2;
  const mod   = Math.floor(384 / total);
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
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const s = useMemo(() => makeStyles(colors), [colors]);

  const [lines, setLines]       = useState<Line[]>([defaultText()]);
  const [focusedId, setFocused] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const inputRefs = useRef<Record<string, TextInput | null>>({});

  const focused = lines.find(l => l.id === focusedId) as TextLine | undefined;
  const ticketWidth = Dimensions.get('window').width - TICKET_MARGIN * 2;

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

  // ── Acciones de formato ──────────────────────────────────────────────────
  const toggleBold      = () => focused && updateLine(focused.id, { bold:      !focused.bold });
  const toggleUnderline = () => focused && updateLine(focused.id, { underline: !focused.underline });
  const setAlign = (a: Align) => focused && updateLine(focused.id, { align: a });
  const setSize  = (sz: Size) => focused && updateLine(focused.id, { size: sz });

  // ── Insertar elementos ───────────────────────────────────────────────────
  const insertText = () => { addLineAfter(focusedId, defaultText()); };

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
      const parts: Uint8Array[] = [new Uint8Array([0x1b, 0x40])];

      for (const line of lines) {

        if (line.type === 'text' && line.content.trim()) {
          const alignCode = line.align === 'left' ? 0 : line.align === 'center' ? 1 : 2;
          parts.push(
            new Uint8Array([0x1b, 0x61, alignCode]),
            new Uint8Array([0x1b, 0x45, line.bold ? 1 : 0]),
            new Uint8Array([0x1b, 0x2d, line.underline ? 1 : 0]),
            new Uint8Array([0x1d, 0x21, ESC_SIZE[line.size]]),
            new Uint8Array(textToPrinterBytes(line.content + '\n')),
            new Uint8Array([0x1b, 0x61, 0, 0x1b, 0x45, 0, 0x1b, 0x2d, 0, 0x1d, 0x21, 0]),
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
              new Uint8Array([0x1b, 0x61, 1]),
              imgBytes,
              new Uint8Array([0x0a, 0x1b, 0x61, 0]),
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

      parts.push(new Uint8Array([0x0a, 0x0a, 0x0a, 0x0a]));
      await PrinterService.sendRaw(concatUint8(parts));
      Alert.alert('Impresión enviada', '', [{ text: 'OK' }]);
    } catch (e: any) {
      Alert.alert('Error al imprimir', e.message);
    } finally {
      setPrinting(false);
    }
  }, [lines]);

  const canPrint = isConnected && !isBusy && !printing;

  // ── Renderizar líneas en el canvas del ticket ─────────────────────────────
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
            placeholderTextColor="#c4c4c6"
          />
          {isFoc && (
            <TouchableOpacity style={s.deleteLineBtn} onPress={() => removeLine(line.id)}>
              <Feather name="x" size={14} color="#8e8e93" />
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
            <Feather name="x" size={14} color="#8e8e93" />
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
            <Feather name="x" size={14} color="#8e8e93" />
          </TouchableOpacity>
        </View>
      );
    }

    if (line.type === 'qr') {
      return (
        <View key={line.id} style={[s.lineRow, { flexDirection: 'column', gap: 8 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Feather name="grid" size={16} color={colors.accent.blue} />
            <TextInput
              style={s.qrInput}
              value={line.content}
              onChangeText={v => updateLine(line.id, { content: v })}
              placeholder="Texto o URL para el QR…"
              placeholderTextColor="#c4c4c6"
              returnKeyType="done"
              autoCapitalize="none"
            />
            <TouchableOpacity onPress={() => removeLine(line.id)}>
              <Feather name="x" size={14} color="#8e8e93" />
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
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: colors.bg.base }}>

        {/* Header — paddingTop incluye el safe area del status bar / Dynamic Island */}
        <View style={[s.header, { paddingTop: insets.top + 12 }]}>
          <TouchableOpacity onPress={onClose} style={s.closeBtn}>
            <Feather name="x" size={22} color={colors.text.primary} />
          </TouchableOpacity>
          <Text style={s.headerTitle}>Nuevo ticket</Text>
          <TouchableOpacity
            style={[s.printBtn, !canPrint && s.printBtnDisabled]}
            onPress={print}
            disabled={!canPrint}
          >
            <Feather name="printer" size={16} color="#fff" />
            <Text style={s.printBtnText}>{printing ? 'Enviando…' : 'Imprimir'}</Text>
          </TouchableOpacity>
        </View>

        {/* Canvas + barra flotante inferior */}
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={0}
        >

          {/* Canvas del ticket */}
          <ScrollView
            style={s.canvas}
            contentContainerStyle={s.canvasContent}
            keyboardShouldPersistTaps="handled"
          >
            <View style={s.ticketPaper}>
              {lines.map((line, idx) => renderLine(line, idx))}
            </View>
            <TornEdge
              paperColor={colors.paper.white}
              bgColor={colors.bg.base}
              width={ticketWidth}
            />
            <View style={{ height: 24 }} />
          </ScrollView>

          {/* Barra flotante inferior: formato + inserción */}
          <View style={s.bottomBar}>

            {/* Barra de formato — siempre visible, dimmed sin foco */}
            <View style={[s.formatBar, !focused && s.formatBarDimmed]}>
              <TouchableOpacity
                style={[s.tbBtn, focused?.bold && s.tbBtnActive]}
                onPress={toggleBold}
                disabled={!focused}
              >
                <Text style={[s.tbBtnLabel, focused?.bold && s.tbBtnLabelActive, { fontWeight: '800' }]}>B</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[s.tbBtn, focused?.underline && s.tbBtnActive]}
                onPress={toggleUnderline}
                disabled={!focused}
              >
                <Text style={[s.tbBtnLabel, focused?.underline && s.tbBtnLabelActive, { textDecorationLine: 'underline' }]}>U</Text>
              </TouchableOpacity>

              <View style={s.tbSep} />

              {(['left', 'center', 'right'] as Align[]).map(a => (
                <TouchableOpacity
                  key={a}
                  style={[s.tbBtn, focused?.align === a && s.tbBtnActive]}
                  onPress={() => setAlign(a)}
                  disabled={!focused}
                >
                  <Feather
                    name={a === 'left' ? 'align-left' : a === 'center' ? 'align-center' : 'align-right'}
                    size={15}
                    color={focused?.align === a ? colors.accent.blue : colors.text.secondary}
                  />
                </TouchableOpacity>
              ))}

              <View style={s.tbSep} />

              {([['normal', 'N'], ['large', 'L'], ['huge', 'XL']] as [Size, string][]).map(([sz, label]) => (
                <TouchableOpacity
                  key={sz}
                  style={[s.tbBtn, focused?.size === sz && s.tbBtnActive]}
                  onPress={() => setSize(sz)}
                  disabled={!focused}
                >
                  <Text style={[s.tbBtnLabel, focused?.size === sz && s.tbBtnLabelActive]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Dock de inserción — paddingBottom incluye el safe area del home indicator */}
            <View style={[s.insertBar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
              <TouchableOpacity style={s.insertBtn} onPress={insertText}>
                <Feather name="type" size={16} color={colors.text.secondary} />
                <Text style={s.insertBtnLabel}>Texto</Text>
              </TouchableOpacity>

              <TouchableOpacity style={s.insertBtn} onPress={insertFromCamera}>
                <Feather name="camera" size={16} color={colors.text.secondary} />
                <Text style={s.insertBtnLabel}>Cámara</Text>
              </TouchableOpacity>

              <TouchableOpacity style={s.insertBtn} onPress={insertFromGallery}>
                <Feather name="image" size={16} color={colors.text.secondary} />
                <Text style={s.insertBtnLabel}>Galería</Text>
              </TouchableOpacity>

              <TouchableOpacity style={s.insertBtn} onPress={() => insertSeparator('dash')}>
                <Feather name="minus" size={16} color={colors.text.secondary} />
                <Text style={s.insertBtnLabel}>Separador</Text>
              </TouchableOpacity>

              <TouchableOpacity style={s.insertBtn} onPress={insertQR}>
                <Feather name="grid" size={16} color={colors.text.secondary} />
                <Text style={s.insertBtnLabel}>QR</Text>
              </TouchableOpacity>
            </View>

          </View>
        </KeyboardAvoidingView>

      </View>
    </Modal>
  );
}

// ── Style factory ─────────────────────────────────────────────────────────────

function makeStyles(c: ColorTokens) {
  return StyleSheet.create({
    // Header
    header: {
      flexDirection: 'row', alignItems: 'center',
      paddingHorizontal: 16, paddingVertical: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.fill.separator,
      gap: 12,
    },
    closeBtn:    { padding: 4 },
    headerTitle: { flex: 1, fontSize: 17, fontWeight: '700', color: c.text.primary },
    printBtn: {
      flexDirection: 'row', alignItems: 'center', gap: 6,
      backgroundColor: c.accent.blue, borderRadius: 10,
      paddingHorizontal: 14, paddingVertical: 8,
    },
    printBtnDisabled: { opacity: 0.4 },
    printBtnText:     { color: '#fff', fontSize: 14, fontWeight: '700' },

    // Canvas del ticket
    canvas: { flex: 1, backgroundColor: c.bg.base },
    canvasContent: {
      paddingHorizontal: TICKET_MARGIN,
      paddingTop: 24,
      paddingBottom: 8,
    },
    ticketPaper: {
      backgroundColor: c.paper.white,
      borderTopLeftRadius: 12,
      borderTopRightRadius: 12,
      paddingHorizontal: 16,
      paddingTop: 20,
      paddingBottom: 12,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.2,
      shadowRadius: 12,
      elevation: 6,
    },

    // Líneas del ticket (texto sobre papel blanco)
    lineRow: { flexDirection: 'row', alignItems: 'flex-start', minHeight: 40 },
    textInput: {
      flex: 1,
      color: c.paper.ink,
      paddingVertical: 6, paddingHorizontal: 4,
      lineHeight: 22, minHeight: 36,
    },
    textInputFocused: { borderLeftWidth: 2, borderLeftColor: c.accent.blue, paddingLeft: 8 },
    deleteLineBtn:    { padding: 8, marginTop: 2 },

    sepContainer: { flex: 1, paddingVertical: 10 },
    sepText: {
      fontFamily: Platform.OS === 'ios' ? 'Courier New' : 'monospace',
      fontSize: 13, color: c.paper.ink, letterSpacing: 0,
    },

    mediaRow: {
      alignItems: 'center', gap: 12,
      paddingVertical: 8, paddingHorizontal: 12, marginVertical: 2,
      backgroundColor: '#f0f0f0', borderRadius: 10,
    },
    imgThumb:   { width: 56, height: 56, borderRadius: 8 },
    mediaLabel: { flex: 1, fontSize: 13, color: c.paper.ink, fontWeight: '500' },
    qrInput: {
      flex: 1, fontSize: 14, color: c.paper.ink,
      paddingVertical: 6, paddingHorizontal: 8,
      backgroundColor: '#f0f0f0', borderRadius: 8,
    },

    // Barra flotante inferior
    bottomBar: {
      backgroundColor: c.fill.card,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: c.fill.separator,
    },

    formatBar: {
      flexDirection: 'row', alignItems: 'center',
      paddingHorizontal: 12, paddingVertical: 8,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.fill.separator,
      gap: 2,
    },
    formatBarDimmed: { opacity: 0.35 },

    tbBtn:            { width: 34, height: 34, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
    tbBtnActive:      { backgroundColor: c.alpha.accentBlue20 },
    tbBtnLabel:       { fontSize: 14, fontWeight: '600', color: c.text.secondary },
    tbBtnLabelActive: { color: c.accent.blue },
    tbSep:            { width: 1, height: 22, backgroundColor: c.fill.separator, marginHorizontal: 4 },

    insertBar: {
      flexDirection: 'row',
      paddingVertical: 10, paddingHorizontal: 8,
      gap: 4,
    },
    insertBtn: {
      flex: 1, alignItems: 'center', gap: 4,
      paddingVertical: 6, borderRadius: 10,
      backgroundColor: c.fill.input,
    },
    insertBtnLabel: { fontSize: 10, fontWeight: '600', color: c.text.secondary },
  });
}
