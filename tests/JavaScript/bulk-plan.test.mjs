import assert from 'node:assert/strict';
import test from 'node:test';
import { distributeLengths, distributePairs, planCopy } from '../../resources/js/bulk-plan.js';

const bands = [[80, 250, 20], [251, 650, 36], [651, 1400, 28], [1401, 3200, 16]];

test('multiple subtopics and automatic slots share a single total, ignoring removed categories', () => {
    const selected = {family: ['mother', 'father'], money: ['salary']};
    const args = [['pt-br', 'az'], ['family', 'work']];
    assert.deepEqual(distributePairs(...args, 5, selected), []);
    assert.deepEqual(distributePairs(...args, 7, selected), [
        ['pt-br', 'family', 2, 'mother'], ['pt-br', 'family', 1, 'father'], ['pt-br', 'work', 1, ''],
        ['az', 'family', 1, 'mother'], ['az', 'family', 1, 'father'], ['az', 'work', 1, ''],
    ]);
    assert.deepEqual(distributePairs(['az'], ['work'], 2, selected), [['az', 'work', 2]]);
});

test('prompt, target-language example and mixed CSV match the plan and return to legacy mode', () => {
    const config = {
        template: '{header}\n{pairs}\n{total} {topics} {lengths}', family: 'family',
        header: 'locale,category,title,body', subtopicHeader: 'locale,category,subtopic,title,body',
        languages: {az: {name: 'Azərbaycanca', title: 'Başlıq', body: 'Mətn', sample: 'Bir "nümunə"'}},
        topics: {
            family: {name: 'Family', description: 'Parents', localized: {az: {mother: 'Anamla münasibətim'}}},
            work: {name: 'Work', description: 'Jobs', labels: {az: 'İş'}},
        },
        distributionTitle: 'Plan', lengthTitle: 'Size', messages: {instruction: 'Use subtopic', automatic: 'Auto'},
    };
    const copy = planCopy(config, ['family','work'], [['az','family',1,'mother'],['az','work',1,'']], 2, [2], ['S']);
    assert.match(copy.prompt, /Anamla münasibətim \(mother\) — 1/);
    assert.match(copy.prompt, /Auto — 1\nUse subtopic/);
    assert.doesNotMatch(copy.prompt, /[{}]/);
    assert.equal(copy.example, config.subtopicHeader + '\naz,family,mother,"Anamla münasibətim","Bir ""nümunə"" · Anamla münasibətim #1"\naz,work,,"İş","Bir ""nümunə"" · İş #1"');
    const legacy = planCopy(config, ['family'], [['az','family',1]], 1, [1], ['S']);
    assert.doesNotMatch(legacy.prompt, /subtopic/);
    assert.equal(legacy.example, config.header + '\naz,family,"Başlıq","Mətn"');
});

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
