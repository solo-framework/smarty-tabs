/**
 * The handful of icons the settings screen needs.
 *
 * Inline SVG with `currentColor` so an icon follows its row's text colour and
 * the dark theme without a second asset. Emoji are deliberately gone: they
 * render differently per platform and cannot be themed.
 */

const stroke =
	'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"'

const svg = (path: string): string =>
	`<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false" ${stroke}>${path}</svg>`

export const chevronDown = svg('<path d="M4 6.25 8 10.25 12 6.25"/>')

/**
 * Collapse/expand-all: two arrows squeezing toward a centre line, and the same
 * arrows stretched away from it. The centre line is what separates them at
 * 18px — without it both glyphs read as the same double arrow.
 */
export const compress = `<svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true" focusable="false" ${stroke}><path d="M2.5 8h11"/><path d="M8 2.5v2.75"/><path d="M6.1 4.2 8 6.1l1.9-1.9"/><path d="M8 13.5v-2.75"/><path d="M6.1 11.8 8 9.9l1.9 1.9"/></svg>`

export const expand = `<svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true" focusable="false" ${stroke}><path d="M2.5 8h11"/><path d="M8 6.1V3.35"/><path d="M6.1 5.2 8 3.3l1.9 1.9"/><path d="M8 9.9v2.75"/><path d="M6.1 10.8 8 12.7l1.9-1.9"/></svg>`

export const palette = svg(
	'<path d="M8 2.5a5.5 5.5 0 1 0 0 11c.72 0 1.25-.58 1.25-1.25 0-.34-.14-.64-.34-.9-.2-.25-.3-.5-.3-.8 0-.63.5-1.13 1.13-1.13h.51A2.25 2.25 0 0 0 12.5 7.2C12.5 4.6 10.5 2.5 8 2.5Z"/><circle cx="5.6" cy="6.1" r=".7" fill="currentColor" stroke="none"/><circle cx="8" cy="4.9" r=".7" fill="currentColor" stroke="none"/><circle cx="10.4" cy="6.1" r=".7" fill="currentColor" stroke="none"/>'
)

export const info = svg(
	'<circle cx="8" cy="8" r="5.5"/><path d="M8 7.2v3.2"/><circle cx="8" cy="5.2" r=".7" fill="currentColor" stroke="none"/>'
)

/**
 * Same circle as `info`, with a question mark instead of an exclamation mark:
 * two glyphs in one family, so a row that offers an explanation reads alike
 * whether it explains itself or links to the page that does.
 */
export const help = svg(
	'<circle cx="8" cy="8" r="5.5"/><path d="M6.6 6.5a1.6 1.6 0 0 1 2.8 1c0 1.1-1.4 1.2-1.4 2.2v.2"/><circle cx="8" cy="11.5" r=".7" fill="currentColor" stroke="none"/>'
)
