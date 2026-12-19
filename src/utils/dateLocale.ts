/** Locale of the dates shown, from the language chosen: day first and 24-hour clock in both. */
import i18n from '../i18n';

export const dateLocale = (): string => (i18n.language?.startsWith('en') ? 'en-GB' : 'fr-FR');
