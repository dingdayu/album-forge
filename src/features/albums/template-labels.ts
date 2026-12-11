import type { MessageKey } from '@/lib/i18n/translate';

const TEMPLATE_LABEL_KEYS: Record<string, MessageKey> = {
  'a4-portrait-4x6-grid': 'templates.builtin.a4-portrait-4x6-grid',
  'a4-portrait-nine-grid': 'templates.builtin.a4-portrait-nine-grid',
  'album-33-nine-grid': 'templates.builtin.album-33-nine-grid',
  'album-33-nine-grid-4cun': 'templates.builtin.album-33-nine-grid-4cun',
  'square-12-nine-grid': 'templates.builtin.square-12-nine-grid',
  'square-12-feature': 'templates.builtin.square-12-feature',
  'square-12-mixed': 'templates.builtin.square-12-mixed',
  'a4-landscape-feature': 'templates.builtin.a4-landscape-feature',
  'square-10-freeform': 'templates.builtin.square-10-freeform',
  'a4-portrait-blank': 'templates.builtin.a4-portrait-blank',
};

/** Localized label for a built-in template; custom templates keep their name. */
export function templateLabelKey(slug: string): MessageKey | null {
  return TEMPLATE_LABEL_KEYS[slug] ?? null;
}
