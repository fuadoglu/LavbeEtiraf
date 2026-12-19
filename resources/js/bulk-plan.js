export function distributePairs(languages, topics, count) {
    const combinations = languages.length * topics.length;
    if (!combinations || count < combinations) return [];

    const share = Math.floor(count / combinations);
    const remaining = count % combinations;
    return languages.flatMap((language, index) => topics.map((topic, offset) => [
        language, topic, share + Number(index * topics.length + offset < remaining),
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

function formRow(cells, firstIsHeading = false) {
    const row = document.createElement('tr');
    cells.forEach(([label, code], index) => {
        const cell = document.createElement(index === 0 && firstIsHeading ? 'th' : 'td');
        if (cell.tagName === 'TH') cell.scope = 'row';
        cell.textContent = label;
        if (code) {
            const detail = document.createElement('small');
            detail.textContent = code;
            cell.append(' ', detail);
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
    const selectionLabels = [...guide.querySelectorAll('[data-bulk-selected]')];
    const shortcuts = [...quick.querySelectorAll('[data-bulk-count]')];
    const bandLabels = config.bands.map(([low, high], index) => config.bandNames[index] + ' (' + low + '–' + high + ')');

    function update() {
        const planned = form.elements.import_mode.value === 'planned';
        guide.hidden = !planned;
        totalInput.disabled = !planned;
        for (const choice of [...languageChoices, ...topicChoices]) choice.disabled = !planned;
        if (!planned) {
            preview.disabled = false;
            return;
        }

        const languages = languageChoices.filter((choice) => choice.checked).map((choice) => choice.value);
        const topics = topicChoices.filter((choice) => choice.checked).map((choice) => choice.value);
        const count = totalInput.valueAsNumber;
        const minimum = languages.length * topics.length;
        const withinLimit = Number.isInteger(count) && count >= 1 && count <= config.limit;
        const pairs = withinLimit ? distributePairs(languages, topics, count) : [];
        output.hidden = pairs.length === 0;
        preview.disabled = output.hidden;
        notice.textContent = !minimum ? config.messages.empty : !withinLimit
            ? config.messages.limit : count < minimum ? config.messages.min.replace('{min}', minimum) : '';
        selectionLabels[0].textContent = languages.join(', ');
        selectionLabels[1].textContent = topics.join(', ');
        shortcuts.forEach((button) => button.setAttribute('aria-pressed', String(count === Number(button.dataset.bulkCount))));
        status.textContent = '';
        if (output.hidden) return;

        const lengths = distributeLengths(count, config.bands);
        pairTable.replaceChildren(...pairs.map(([language, topic, amount]) => formRow([
            [config.languages[language].name, language], [config.topics[topic].name, topic], [amount],
        ])));
        lengthTable.replaceChildren(...lengths.map((amount, index) => formRow([[bandLabels[index]], [amount]], true)));

        const placeholders = {
            total: count,
            pairs: [config.distributionTitle, ...pairs.map(([language, topic, amount]) =>
                config.languages[language].name + ' (' + language + ') · ' + config.topics[topic].name + ' (' + topic + ') — ' + amount)].join('\n'),
            topics: topics.map((topic) => config.topics[topic].name + ' (' + topic + ') — ' + config.topics[topic].description).join('\n'),
            lengths: [config.lengthTitle, ...lengths.map((amount, index) => bandLabels[index] + ' — ' + amount)].join('\n'),
        };
        prompt.value = config.template.replace(/\{(total|pairs|topics|lengths)\}/g, (_, key) => placeholders[key]);
        note.textContent = config.messages.sample.replace('{total}', count);
        example.textContent = [config.header, ...pairs.flatMap(([language, topic, amount]) => {
            const sample = config.languages[language];
            const title = topic === config.family ? sample.title : config.topics[topic].labels[language];
            const body = topic === config.family ? sample.body : sample.sample;
            return Array.from({ length: amount }, (_, index) => {
                const suffix = topic === config.family && index === 0 ? '' : ' · ' + title + ' #' + (index + 1);
                return [language, topic, csvField(title), csvField(body + suffix)].join(',');
            });
        })].join('\n');
    }

    form.addEventListener('change', (event) => {
        if (['import_mode', 'languages[]', 'topics[]'].includes(event.target.name)) update();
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
