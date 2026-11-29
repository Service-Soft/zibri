/**
 * The longest the event loop stood still while some work ran, measured by a timer that should fire every few
 * milliseconds.
 * @param work - The work.
 * @returns How long, at most, the timer fired late.
 */
export async function resolveLongestBlockInMs(work: () => Promise<void>): Promise<number> {
    let longest: number = 0;
    let last: number = performance.now();
    const interval: NodeJS.Timeout = setInterval(() => {
        const now: number = performance.now();
        longest = Math.max(longest, now - last);
        last = now;
    }, 10);
    try {
        await work();
    }
    finally {
        clearInterval(interval);
    }
    // with the time since the last beat, which is a block still going on as the work ended
    return Math.max(longest, performance.now() - last);
}