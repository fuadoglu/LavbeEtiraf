function planSlots(topics, subtopics) {
    return topics.flatMap(topic => (subtopics[topic]?.length ? subtopics[topic] : ['']).map(key => [topic, key]));
}

export function distributePairs(languages, topics, count, subtopics = {}) {
    const slots = planSlots(topics, subtopics);
    const hasSubtopics = slots.some(([, key]) => key);
    const combinations = languages.length * slots.length;
    if (!combinations || count < combinations) return [];

    const share = Math.floor(count / combinations);
    const remaining = count % combinations;
    return languages.flatMap((language, index) => slots.map(([topic, key], offset) => [
        language, topic, share + Number(index * slots.length + offset < remaining), ...(hasSubtopics ? [key] : []),
    ]));
}

export function distributeLengths(count, bands) {
    const small = [[0, 0, 0, 0], [0, 1, 0, 0], [1, 0, 1, 0], [1, 1, 1, 0]];
    if (count < small.length) return small[count];

    const remaining = count - bands.length;
    const totalWeight = bands.reduce((sum, [, , weight]) => sum + weight, 0);
    const weights = bands.map(([, , weight]) => remaining * weight);
    const counts = weights.map((weight) => 1 + Math.floor(weight / totalWeight));
    const priority = weights.map((_, index) => index).sort((a, b) =>
        (weights[b] % totalWeight) - (weights[a] % totalWeight) || a - b,
    );
    const missing = count - counts.reduce((sum, amount) => sum + amount, 0);
    for (const index of priority.slice(0, missing)) counts[index]++;
    return counts;
}

function csvField(value) {
    return '"' + value.replaceAll('"', '""') + '"';
}

export function planCopy(config, topics, pairs, count, lengths, bandLabels) {
    const extended = pairs.some(pair => pair[3]);
    const header = extended ? config.subtopicHeader : config.header;
    const distribution = pairs.map(([language, topic, amount, key]) => {
        const name = config.languages[language].name + ' (' + language + ') · ' + config.topics[topic].name + ' (' + topic + ')';
        const child = key ? config.topics[topic].localized[language][key] + ' (' + key + ')' : config.messages.automatic;
        return name + (extended ? ' · ' + child : '') + ' — ' + amount;
    });
    if (extended) distribution.push(config.messages.instruction);
    const placeholders = {
        header, total: count,
        pairs: [config.distributionTitle, ...distribution].join('\n'),
        topics: topics.map((topic) => config.topics[topic].name + ' (' + topic + ') — ' + config.topics[topic].description).join('\n'),
        lengths: [config.lengthTitle, ...lengths.map((amount, index) => bandLabels[index] + ' — ' + amount)].join('\n'),
    };
    const prompt = config.template.replace(/\{(header|total|pairs|topics|lengths)\}/g, (_, key) => placeholders[key]);
    const example = [header, ...pairs.flatMap(([language, topic, amount, key]) => {
        const sample = config.languages[language];
        const familySample = topic === config.family && !key;
        const title = key ? config.topics[topic].localized[language][key] :
            familySample ? sample.title : config.topics[topic].labels[language];
        const body = familySample ? sample.body : sample.sample;
        return Array.from({ length: amount }, (_, index) => {
            const suffix = familySample && index === 0 ? '' : ' · ' + title + ' #' + (index + 1);
            return [language, topic, ...(extended ? [key] : []), csvField(title), csvField(body + suffix)].join(',');
        });
    })].join('\n');
    return { prompt, example };
}

function formRow(cells, firstIsHeading = false) {
    const row = document.createElement('tr');
    cells.forEach(([label, code, child, key], index) => {
        const cell = document.createElement(index === 0 && firstIsHeading ? 'th' : 'td');
        if (cell.tagName === 'TH') cell.scope = 'row';
        cell.textContent = label;
        if (code) {
            const detail = document.createElement('small');
            detail.textContent = code;
            cell.append(' ', detail);
        }
        if (child) {
            const detail = document.createElement('span');
            detail.className = 'workspace-bulk-child';
            detail.textContent = child;
            if (key) {
                const token = document.createElement('small');
                token.textContent = key;
                detail.append(' ', token);
            }
            cell.append(detail);
        }
        row.append(cell);
    });
    return row;
}

function initPlanner(guide) {
    const config = JSON.parse(guide.querySelector('[data-bulk-config]').textContent);
    const form = guide.closest('form');
    const totalInput = guide.querySelector('#bulk-total');
    const notice = guide.querySelector('[data-bulk-error]');
    const output = guide.querySelector('[data-bulk-output]');
    const prompt = guide.querySelector('[data-bulk-prompt]');
    const example = guide.querySelector('[data-csv-example] code');
    const note = guide.querySelector('[data-bulk-sample-note]');
    const pairTable = guide.querySelector('[data-bulk-pairs]');
    const lengthTable = guide.querySelector('[data-bulk-lengths]');
    const quick = guide.querySelector('[data-bulk-quick]');
    const copyTools = guide.querySelector('[data-bulk-copy-tools]');
    const status = guide.querySelector('[data-bulk-copy-status]');
    const preview = form.querySelector('[data-bulk-preview]');
    const languageChoices = [...guide.querySelectorAll('[name="languages[]"]')];
    const topicChoices = [...guide.querySelectorAll('[name="topics[]"]')];
    const groups = [...guide.querySelectorAll('[data-bulk-parent]')];
    const noParent = guide.querySelector('[data-bulk-no-parent]');
    const selectionLabels = [...guide.querySelectorAll('[data-bulk-selected]')];
    const shortcuts = [...quick.querySelectorAll('[data-bulk-count]')];
    const bandLabels = config.bands.map(([low, high], index) => config.bandNames[index] + ' (' + low + '–' + high + ')');

    function update() {
        const planned = form.elements.import_mode.value === 'planned';
        guide.hidden = !planned;
        totalInput.disabled = !planned;
        for (const choice of [...languageChoices, ...topicChoices]) choice.disabled = !planned;
        const topics = topicChoices.filter((choice) => choice.checked).map((choice) => choice.value);
        const subtopics = {};
        for (const group of groups) {
            const topic = group.dataset.bulkParent;
            group.hidden = !topics.includes(topic);
            group.disabled = !planned || group.hidden;
            const selected = [...group.querySelectorAll('input:checked')];
            if (group.hidden) selected.forEach(choice => { choice.checked = false; });
            else if (selected.length) subtopics[topic] = selected.map(choice => choice.value);
        }
        noParent.hidden = topics.length > 0;
        if (!planned) {
            preview.disabled = false;
            return;
        }

        const languages = languageChoices.filter((choice) => choice.checked).map((choice) => choice.value);
        const count = totalInput.valueAsNumber;
        const minimum = languages.length * planSlots(topics, subtopics).length;
        const withinLimit = Number.isInteger(count) && count >= 1 && count <= config.limit;
        const pairs = withinLimit ? distributePairs(languages, topics, count, subtopics) : [];
        output.hidden = pairs.length === 0;
        preview.disabled = output.hidden;
        notice.textContent = !minimum ? config.messages.empty : !withinLimit
            ? config.messages.limit : count < minimum ? config.messages.min.replace('{min}', minimum) : '';
        selectionLabels[0].textContent = languages.join(', ');
        selectionLabels[1].textContent = topics.map(topic => config.topics[topic].name).join(', ');
        shortcuts.forEach((button) => button.setAttribute('aria-pressed', String(count === Number(button.dataset.bulkCount))));
        status.textContent = '';
        if (output.hidden) return;

        const lengths = distributeLengths(count, config.bands);
        pairTable.replaceChildren(...pairs.map(([language, topic, amount, key]) => formRow([
            [config.languages[language].name, language],
            [config.topics[topic].name, topic, key === '' ? config.messages.automatic : config.topics[topic].children[key], key],
            [amount],
        ])));
        lengthTable.replaceChildren(...lengths.map((amount, index) => formRow([[bandLabels[index]], [amount]], true)));

        const copy = planCopy(config, topics, pairs, count, lengths, bandLabels);
        prompt.value = copy.prompt;
        note.textContent = config.messages.sample.replace('{total}', count);
        example.textContent = copy.example;
    }

    form.addEventListener('change', (event) => {
        if (['import_mode', 'languages[]', 'topics[]'].includes(event.target.name) || event.target.closest('[data-bulk-parent]')) update();
    });
    totalInput.addEventListener('input', update);
    quick.addEventListener('click', (event) => {
        const button = event.target.closest('[data-bulk-count]');
        if (!button) return;
        totalInput.value = button.dataset.bulkCount;
        update();
    });
    copyTools.addEventListener('click', async (event) => {
        const button = event.target.closest('[data-bulk-copy]');
        if (!button) return;
        const isPrompt = button.dataset.bulkCopy === 'prompt';
        try {
            await navigator.clipboard.writeText(isPrompt ? prompt.value : example.textContent);
            status.textContent = status.dataset.copied;
        } catch {
            if (isPrompt) {
                prompt.closest('details').open = true;
                prompt.focus();
                prompt.select();
            } else {
                example.closest('details').open = true;
                example.closest('pre').focus();
                const range = document.createRange();
                range.selectNodeContents(example);
                const selection = window.getSelection();
                selection.removeAllRanges();
                selection.addRange(range);
            }
            status.textContent = status.dataset.manual;
        }
    });

    update();
    guide.querySelector('[data-bulk-refresh]').hidden = true;
    quick.hidden = false;
    copyTools.hidden = false;
}

if (typeof document !== 'undefined') {
    const guide = document.querySelector('[data-bulk-guide]');
    if (guide) initPlanner(guide);
}
