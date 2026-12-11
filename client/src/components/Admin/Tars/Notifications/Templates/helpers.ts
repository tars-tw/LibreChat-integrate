import type { TTarsNotificationTemplate } from 'librechat-data-provider';

/**
 * The template each event sends with: the one pwc_tars marks default (an admin's own,
 * once saved), else its system template.
 */
export function currentTemplates(
  templates: TTarsNotificationTemplate[],
): Map<string, TTarsNotificationTemplate> {
  const current = new Map<string, TTarsNotificationTemplate>();
  for (const template of templates) {
    const held = current.get(template.event_code);
    if (held == null || (!held.is_default && (template.is_default || template.is_system))) {
      current.set(template.event_code, template);
    }
  }
  return current;
}

/** An admin's own template, which upgrades leave alone, rather than pwc_tars's. */
export const isCustomized = (template: TTarsNotificationTemplate | undefined): boolean =>
  template != null && !template.is_system;
