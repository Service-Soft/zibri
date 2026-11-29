import { describe, expect, it } from '@jest/globals';

import { UrlUtilities } from './url.utilities';

describe('UrlUtilities', () => {
    describe('withoutTrailingSlashes', () => {
        it('removes every slash the url ends in, and only those', () => {
            expect(UrlUtilities.withoutTrailingSlashes('https://example.com/api///')).toBe('https://example.com/api');
            expect(UrlUtilities.withoutTrailingSlashes('/a/b')).toBe('/a/b');
            expect(UrlUtilities.withoutTrailingSlashes('///')).toBe('');
            expect(UrlUtilities.withoutTrailingSlashes('')).toBe('');
        });

        it('takes time linear to a long run of slashes', () => {
            const start: number = performance.now();
            expect(UrlUtilities.withoutTrailingSlashes(`${'/'.repeat(100_000)}a`)).toHaveLength(100_001);
            expect(performance.now() - start).toBeLessThan(100);
        });
    });

    describe('withoutSurroundingSlashes', () => {
        it('removes the slashes the path starts and ends in, and keeps those inside', () => {
            expect(UrlUtilities.withoutSurroundingSlashes('//calendars/ada/work//')).toBe('calendars/ada/work');
            expect(UrlUtilities.withoutSurroundingSlashes('calendars')).toBe('calendars');
            expect(UrlUtilities.withoutSurroundingSlashes('///')).toBe('');
            expect(UrlUtilities.withoutSurroundingSlashes('')).toBe('');
        });

        it('takes time linear to a long run of slashes', () => {
            const start: number = performance.now();
            expect(UrlUtilities.withoutSurroundingSlashes(`a${'/'.repeat(100_000)}a`)).toHaveLength(100_002);
            expect(performance.now() - start).toBeLessThan(100);
        });
    });
});