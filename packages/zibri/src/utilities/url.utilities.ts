/**
 * The hosts of the loopback interface, which a request to never leaves the machine.
 */
const LOOPBACK_HOSTS: Set<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Answers questions about urls.
 */
export abstract class UrlUtilities {
    /**
     * Whether a url is reached on the loopback interface, where nobody can listen in.
     * @param url - The url.
     * @returns True for localhost, 127.0.0.1 and ::1.
     */
    static isLoopback(url: URL): boolean {
        return LOOPBACK_HOSTS.has(url.hostname);
    }

    /**
     * Whether a url is reached without anybody able to listen in: over https, or on the loopback
     * interface.
     * @param url - The url.
     * @returns True for an https url, or one on the loopback interface.
     */
    static isPrivate(url: URL): boolean {
        return url.protocol === 'https:' || UrlUtilities.isLoopback(url);
    }

    /**
     * The url without its query string.
     * @param url - The url, absolute or a path.
     * @returns Everything before the first `?`.
     */
    static withoutQuery(url: string): string {
        const queryStart: number = url.indexOf('?');
        return queryStart === -1 ? url : url.slice(0, queryStart);
    }

    /**
     * The url without the slashes it ends in.
     * @param url - The url, absolute or a path.
     * @returns The url up to its last character that is no `/`.
     */
    static withoutTrailingSlashes(url: string): string {
        // a loop rather than /\/+$/, which a backtracking engine tries from every slash of a long run of them
        let end: number = url.length;
        while (end > 0 && url[end - 1] === '/') {
            end--;
        }
        return url.slice(0, end);
    }

    /**
     * The path without the slashes it starts and ends in.
     * @param path - The path.
     * @returns The path from its first to its last character that is no `/`.
     */
    static withoutSurroundingSlashes(path: string): string {
        let start: number = 0;
        while (start < path.length && path[start] === '/') {
            start++;
        }
        return UrlUtilities.withoutTrailingSlashes(path.slice(start));
    }
}