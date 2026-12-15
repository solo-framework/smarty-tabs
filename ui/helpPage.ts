/**
 * Which help page a language gets.
 *
 * Every shipped language has its own complete file so that the entry point lands
 * the reader in the language they picked in the extension. A language outside
 * the four falls back to English, which is the manifest's `default_locale`.
 */

const HELP_PAGE_FILES = {
	ru: "help.html",
	en: "help-en.html",
	de: "help-de.html",
	es: "help-es.html"
} as const

export type HelpPageFile = (typeof HELP_PAGE_FILES)[keyof typeof HELP_PAGE_FILES]

/**
 * Maps an effective locale (already resolved from the `auto` setting) to a help
 * file.
 */
export function helpPageFile(locale: string): HelpPageFile {
	switch (locale) {
		case "ru":
			return HELP_PAGE_FILES.ru
		case "de":
			return HELP_PAGE_FILES.de
		case "es":
			return HELP_PAGE_FILES.es
		default:
			return HELP_PAGE_FILES.en
	}
}
