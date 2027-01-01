import type { CSSProperties } from 'react';

/**
 * Turns a school's identity (official RGB colours, font, emblem) into CSS variables, so every
 * screen after registration uses the school's CI. TutorMina Schools stays the product brand.
 */
export interface BrandInput {
  primary_color_rgb?: string | null;
  secondary_color_rgb?: string | null;
  font_family?: string | null;
  logo_url?: string | null;
}

const RGB_PATTERN = /^\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*$/;

export function parseRgb(value?: string | null): [number, number, number] | null {
  if (!value || !RGB_PATTERN.test(value)) return null;
  const parts = value.split(',').map(n => Math.max(0, Math.min(255, parseInt(n.trim(), 10))));
  return [parts[0], parts[1], parts[2]];
}

function mix(rgb: [number, number, number], target: number, amount: number): string {
  const [r, g, b] = rgb.map(c => Math.round(c + (target - c) * amount));
  return `rgb(${r}, ${g}, ${b})`;
}

export function brandStyle(brand: BrandInput | null | undefined): CSSProperties {
  const style: Record<string, string> = {};
  const primary = parseRgb(brand?.primary_color_rgb);
  const secondary = parseRgb(brand?.secondary_color_rgb);
  if (primary) {
    style['--sch-accent'] = `rgb(${primary.join(', ')})`;
    style['--sch-primary'] = `rgb(${primary.join(', ')})`;
    style['--sch-primary-dark'] = mix(primary, 0, 0.25);
    style['--sch-primary-soft'] = mix(primary, 255, 0.88);
    style['--sch-accent-soft'] = mix(primary, 255, 0.88);
  }
  if (secondary) {
    style['--sch-highlight'] = `rgb(${secondary.join(', ')})`;
    style['--sch-highlight-soft'] = mix(secondary, 255, 0.82);
  }
  if (brand?.font_family) {
    style.fontFamily = `'${brand.font_family}', system-ui, -apple-system, sans-serif`;
  }
  return style as CSSProperties;
}
