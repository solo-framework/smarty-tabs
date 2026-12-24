/**
 * Vitest setup file for mocking browser extension APIs
 */
import { vi } from "vitest"

const createEventMock = () => ({
	addListener: vi.fn(),
	removeListener: vi.fn(),
	hasListener: vi.fn()
})

// Mock the browser API globally
const mockBrowser = {
	tabs: {
		query: vi.fn().mockResolvedValue([]),
		get: vi.fn().mockResolvedValue({}),
		create: vi.fn().mockResolvedValue({}),
		group: vi.fn().mockResolvedValue(1),
		ungroup: vi.fn().mockResolvedValue(undefined),
		remove: vi.fn().mockResolvedValue(undefined),
		update: vi.fn().mockResolvedValue({}),
		move: vi.fn().mockResolvedValue({}),
		onCreated: createEventMock(),
		onUpdated: createEventMock(),
		onRemoved: createEventMock(),
		onMoved: createEventMock(),
		onActivated: createEventMock(),
		onAttached: createEventMock(),
		onDetached: createEventMock()
	},
	tabGroups: {
		query: vi.fn().mockResolvedValue([]),
		update: vi.fn().mockResolvedValue({}),
		get: vi.fn().mockResolvedValue({}),
		move: vi.fn().mockResolvedValue(undefined),
		onCreated: createEventMock(),
		onUpdated: createEventMock(),
		onRemoved: createEventMock(),
		onMoved: createEventMock()
	},
	contextMenus: {
		onClicked: createEventMock(),
		create: vi.fn().mockResolvedValue(undefined),
		remove: vi.fn().mockResolvedValue(undefined),
		removeAll: vi.fn().mockResolvedValue(undefined)
	},
	commands: {
		onCommand: createEventMock()
	},
	action: {
		openPopup: vi.fn().mockResolvedValue(undefined)
	},
	browserAction: {
		openPopup: vi.fn().mockResolvedValue(undefined)
	},
	windows: {
		WINDOW_ID_CURRENT: -2,
		getCurrent: vi.fn().mockResolvedValue({ id: 1 }),
		getLastFocused: vi.fn().mockResolvedValue({ id: 1 }),
		getAll: vi.fn().mockResolvedValue([{ id: 1 }]),
		onCreated: createEventMock(),
		onRemoved: createEventMock()
	},
	runtime: {
		id: "test-extension-id",
		getURL: vi.fn((path: string) => `chrome-extension://test-id/${path}`),
		sendMessage: vi.fn().mockResolvedValue({}),
		onMessage: {
			addListener: vi.fn(),
			removeListener: vi.fn()
		}
	},
	storage: {
		local: {
			get: vi.fn().mockResolvedValue({}),
			set: vi.fn().mockResolvedValue(undefined)
		},
		session: {
			get: vi.fn().mockResolvedValue({}),
			set: vi.fn().mockResolvedValue(undefined),
			remove: vi.fn().mockResolvedValue(undefined)
		}
	}
}

// Assign to global
;(globalThis as unknown as { browser: typeof mockBrowser }).browser = mockBrowser

export { mockBrowser }
