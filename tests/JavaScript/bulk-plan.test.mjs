import assert from 'node:assert/strict';
import test from 'node:test';
import { distributeLengths, distributePairs } from '../../resources/js/bulk-plan.js';

const bands = [[80, 250, 20], [251, 650, 36], [651, 1400, 28], [1401, 3200, 16]];

test('planning divides a single total across each language and category pair', () => {
    const languages = ['pt-br', 'az'];
    const topics = ['family', 'work', 'everyday'];
    assert.deepEqual(distributePairs(languages, topics, 25), [
        ['pt-br', 'family', 5], ['pt-br', 'work', 4], ['pt-br', 'everyday', 4],
        ['az', 'family', 4], ['az', 'work', 4], ['az', 'everyday', 4],
    ]);
    assert.deepEqual(distributePairs(languages, topics, 5), []);
    assert.deepEqual(distributePairs([], topics, 25), []);
    assert.deepEqual(distributePairs(['az'], ['family'], 25), [['az', 'family', 25]]);
});

test('the length plan has defined small-batch behavior and adds up to the selected total', () => {
    assert.deepEqual(distributeLengths(1, bands), [0, 1, 0, 0]);
    assert.deepEqual(distributeLengths(2, bands), [1, 0, 1, 0]);
    assert.deepEqual(distributeLengths(3, bands), [1, 1, 1, 0]);
    assert.deepEqual(distributeLengths(25, bands), [5, 9, 7, 4]);
    for (let count = 4; count <= 25; count++) {
        const split = distributeLengths(count, bands);
        assert.equal(split.reduce((sum, value) => sum + value, 0), count);
        assert.ok(split.every((value) => value > 0));
    }
});
