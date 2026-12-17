/**
 * One queue per browser window for operations that change its tab strip.
 *
 * Grouping a tab, rebuilding groups, ungrouping and sorting read the browser
 * state and then write it back. Serializing them per window keeps another
 * event from observing a half-finished pass, while different windows still
 * proceed independently.
 */
export class WindowQueue {
	private readonly tails = new Map<number, Promise<void>>()

	/** Runs `work` after every job already queued for the window. */
	run<T>(windowId: number, work: () => Promise<T>): Promise<T> {
		const previous = this.tails.get(windowId) ?? Promise.resolve()
		const run = previous.then(work, work)
		this.tails.set(
			windowId,
			run.then(
				() => undefined,
				() => undefined
			)
		)
		return run
	}
}

export const windowQueue = new WindowQueue()

/**
 * Runs `work` while holding the queues of all listed windows, acquired in
 * ascending id order so two multi-window operations cannot deadlock.
 */
export function runInWindowQueues<T>(
	windowIds: readonly number[],
	work: () => Promise<T>
): Promise<T> {
	const unique = [...new Set(windowIds)].sort((a, b) => a - b)
	const acquire = (index: number): Promise<T> => {
		if (index >= unique.length) return work()
		return windowQueue.run(unique[index], () => acquire(index + 1))
	}
	return acquire(0)
}
