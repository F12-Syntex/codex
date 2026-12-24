/** Languages to translate into, by BCP-47 tag, named in their own language. */

const LANGUAGES: { value: string; label: string }[] = [
  ["en", "English"], ["es", "Español"], ["fr", "Français"], ["de", "Deutsch"], ["it", "Italiano"], ["pt", "Português"],
  ["pt-BR", "Português (Brasil)"], ["nl", "Nederlands"], ["sv", "Svenska"], ["da", "Dansk"], ["nb", "Norsk"], ["fi", "Suomi"],
  ["pl", "Polski"], ["cs", "Čeština"], ["el", "Ελληνικά"], ["tr", "Türkçe"], ["ru", "Русский"], ["uk", "Українська"],
  ["ar", "العربية"], ["he", "עברית"], ["hi", "हिन्दी"], ["id", "Bahasa Indonesia"], ["vi", "Tiếng Việt"], ["th", "ไทย"],
  ["ja", "日本語"], ["ko", "한국어"], ["zh-Hans", "简体中文"], ["zh-Hant", "繁體中文"],
].map(([value, label]) => ({ value, label }));

/**
 * The options for a stored tag, and the one it selects: an exact match, else its base language
 * ("en-US" is English), else the tag itself as an extra option, so a hand-set value isn't lost.
 */
export function languageOptions(tag: string): { selected: string; options: { value: string; label: string }[] } {
  const base = tag.split(/[-_]/)[0].toLowerCase();
  const match = LANGUAGES.find((l) => l.value.toLowerCase() === tag.toLowerCase()) ?? LANGUAGES.find((l) => l.value === base);
  return match ? { selected: match.value, options: LANGUAGES } : { selected: tag, options: [{ value: tag, label: tag }, ...LANGUAGES] };
}
