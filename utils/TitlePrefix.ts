/**
 * Index prefixes on group titles ("1. GitHub").
 *
 * Kept out of TabSortService so the settings module can normalise a protected
 * title without importing the sorter, which itself reads settings.
 */

const INDEX_PREFIX_PATTERN = /^\d+\. /

/**
 * Strips a leading index prefix (e.g., "1. GitHub" → "GitHub").
 * Returns the title unchanged if no prefix is present.
 */
export function stripIndexPrefix(title: string): string {
	return title.replace(INDEX_PREFIX_PATTERN, "")
}
