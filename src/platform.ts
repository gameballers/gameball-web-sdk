import type { GameballAdapter, Platform } from './adapter';

export type { Platform };

/** The backend's numeric platform enum. 3 = Web is proposed; unknown values return 200 with no messages. */
export function platformCode(platform: Platform): 1 | 2 | 3 {
  return platform === 'ios' ? 1 : platform === 'android' ? 2 : 3;
}

export function osTypeFor(platform: Platform): 'iOS' | 'Android' | 'Web' {
  return platform === 'ios' ? 'iOS' : platform === 'android' ? 'Android' : 'Web';
}

const REGIONAL = /^([a-z]{2})[-_][a-z0-9]{2,8}$/i;

/**
 * The page's language (`init({ lang })`) if it is a valid code (`pt-BR` counts as `pt`), else the customer's
 * preferred language if it is a 2-letter code, else English. The page wins because it is what the shopper is
 * reading: a preference saved on their account must not put an Arabic widget on an English page. The old widget
 * snippet and the Shopify integration also follow the page.
 */
export function resolveLanguage(globalLang: string | undefined, preferred: string | null | undefined): string {
  const page = pageLanguage(globalLang);
  if (page) return page;
  if (preferred && preferred.length === 2) return preferred;
  return 'en';
}

/** The widget has texts for `pt-BR` or `zh-TW`, so it gets the region that messages leave out. */
export function resolveWidgetLanguage(globalLang: string | undefined, preferred: string | null | undefined): string {
  return globalLang && REGIONAL.test(globalLang) ? globalLang : resolveLanguage(globalLang, preferred);
}

function pageLanguage(globalLang: string | undefined): string | null {
  if (globalLang && globalLang.length === 2) return globalLang;
  return REGIONAL.exec(globalLang ?? '')?.[1]?.toLowerCase() ?? null;
}

export function detectPlatform(adapter?: GameballAdapter): Platform {
  try {
    return adapter?.platform?.() ?? 'web';
  } catch {
    return 'web';
  }
}
