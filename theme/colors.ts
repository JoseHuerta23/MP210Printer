/**
 * Tokens de color de las colecciones Figma:
 *   "MP210 v3 · iOS Oscuro"  y  "MP210 v3 · iOS Claro"
 *
 * Estructura semántica:
 *   bg        — fondos de pantalla
 *   fill      — superficies, tarjetas, inputs, separadores (aliases usables)
 *   text      — colores de texto sólidos
 *   accent    — colores de acento del sistema iOS
 *   glass     — valores alpha para efecto Liquid Glass (Fase 2+)
 *   alpha     — versiones transparentes de acentos (badges, fondos de chips)
 *   paper     — colores del papel térmico (invariantes)
 */

export const dark = {
  bg: {
    base:       '#000000',
    elevated88: '#1c1c1ee0',
    elevated92: '#1c1c1eeb',
  },
  fill: {
    base:      '#000000',   // fondo de pantalla
    card:      '#1c1c1e',   // tarjetas, modales
    input:     '#2c2c2e',   // campos de texto, chips inactivos
    separator: '#38383a',   // bordes y divisores
  },
  text: {
    primary:   '#ffffff',
    secondary: '#8e8e93',   // accent/gray — igual en ambos temas
    tertiary:  '#636366',   // pistas, texto deshabilitado
  },
  label: {
    primary:  '#ffffff',
    onAccent: '#ffffff',
  },
  accent: {
    blue:   '#0a84ff',
    green:  '#30d158',
    red:    '#ff453a',
    orange: '#ff9f0a',
    pink:   '#ff375f',
    teal:   '#64d2ff',
    indigo: '#5e5ce6',
    gray:   '#8e8e93',
  },
  glass: {
    fill8:    '#ffffff14',
    fill10:   '#ffffff1a',
    fill12:   '#ffffff1f',
    fill14:   '#ffffff24',
    fill16:   '#ffffff29',
    fill18:   '#ffffff2e',
    stroke14: '#ffffff24',
    stroke16: '#ffffff29',
    stroke18: '#ffffff2e',
    stroke20: '#ffffff33',
    stroke25: '#ffffff40',
    stroke35: '#ffffff59',
  },
  alpha: {
    accentBlue8:    '#0a84ff14',
    accentBlue20:   '#0a84ff33',
    accentBlue25:   '#0a84ff40',
    accentGreen18:  '#30d1582e',
    accentGreen20:  '#30d15833',
    accentRed16:    '#ff453a29',
    accentRed18:    '#ff453a2e',
    accentOrange20: '#ff9f0a33',
    accentOrange40: '#ff9f0a66',
    accentPink20:   '#ff375f33',
    accentTeal20:   '#64d2ff33',
    accentIndigo20: '#5e5ce633',
  },
  paper: {
    white: '#fafaf7',
    ink:   '#1c1c1e',
  },
  pattern: {
    line: '#ffffff12',
  },
  control: {
    track: '#ffffff29',
  },
} as const;

export const light = {
  bg: {
    base:       '#f2f2f7',
    elevated88: '#ffffffeb',
    elevated92: '#ffffffeb',
  },
  fill: {
    base:      '#f2f2f7',   // fondo de pantalla (iOS grouped)
    card:      '#ffffff',   // tarjetas, modales
    input:     '#f3f4f6',   // campos de texto, chips inactivos
    separator: '#ededef',   // bordes y divisores
  },
  text: {
    primary:   '#141517',
    secondary: '#8e8e93',   // accent/gray — igual en ambos temas
    tertiary:  '#b4b6bb',   // pistas, texto deshabilitado
  },
  label: {
    primary:  '#000000',
    onAccent: '#ffffff',
  },
  accent: {
    blue:   '#007aff',
    green:  '#34c759',
    red:    '#ff3b30',
    orange: '#ff9500',
    pink:   '#ff2d55',
    teal:   '#30b0c7',
    indigo: '#5856d6',
    gray:   '#8e8e93',
  },
  glass: {
    fill8:    '#ffffffa0',
    fill10:   '#ffffffa8',
    fill12:   '#ffffffb0',
    fill14:   '#ffffffb9',
    fill16:   '#ffffffc1',
    fill18:   '#ffffffc9',
    stroke14: '#00000014',
    stroke16: '#00000014',
    stroke18: '#00000014',
    stroke20: '#00000014',
    stroke25: '#00000014',
    stroke35: '#00000014',
  },
  alpha: {
    accentBlue8:    '#007aff14',
    accentBlue20:   '#007aff33',
    accentBlue25:   '#007aff40',
    accentGreen18:  '#34c7592e',
    accentGreen20:  '#34c75933',
    accentRed16:    '#ff3b3029',
    accentRed18:    '#ff3b302e',
    accentOrange20: '#ff950033',
    accentOrange40: '#ff950066',
    accentPink20:   '#ff2d5533',
    accentTeal20:   '#30b0c733',
    accentIndigo20: '#5856d633',
  },
  paper: {
    white: '#ffffff',
    ink:   '#1c1c1e',
  },
  pattern: {
    line: '#0000000f',
  },
  control: {
    track: '#78788033',
  },
} as const;

export type ColorTokens = {
  bg:      { base: string; elevated88: string; elevated92: string };
  fill:    { base: string; card: string; input: string; separator: string };
  text:    { primary: string; secondary: string; tertiary: string };
  label:   { primary: string; onAccent: string };
  accent:  { blue: string; green: string; red: string; orange: string; pink: string; teal: string; indigo: string; gray: string };
  glass:   { fill8: string; fill10: string; fill12: string; fill14: string; fill16: string; fill18: string; stroke14: string; stroke16: string; stroke18: string; stroke20: string; stroke25: string; stroke35: string };
  alpha:   { accentBlue8: string; accentBlue20: string; accentBlue25: string; accentGreen18: string; accentGreen20: string; accentRed16: string; accentRed18: string; accentOrange20: string; accentOrange40: string; accentPink20: string; accentTeal20: string; accentIndigo20: string };
  paper:   { white: string; ink: string };
  pattern: { line: string };
  control: { track: string };
};
