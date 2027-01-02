(() => {
    // Accept Latin names typed on a keyboard without the native marks.
    const foldName = (value) => value.trim().toLowerCase().normalize('NFD')
        .replace(/([a-z])\p{M}+/gu, '$1').replaceAll('ə', 'e').replaceAll('ı', 'i')
        .replaceAll('ø', 'o').replaceAll('ł', 'l');

    const moderationMenu = document.querySelector('[data-moderation-menu]');
    const queueReturn = moderationMenu && document.querySelector('[data-queue-focus]');
    if (queueReturn) {
        window.requestAnimationFrame?.(() => {
            // Respect any interaction that happened before this frame.
            if (document.activeElement !== document.body && document.activeElement !== queueReturn) return;
            queueReturn.focus({ preventScroll: true });
            queueReturn.closest('.workspace-queue-row')?.scrollIntoView({ block: 'center', behavior: 'instant' });
        });
    }
    if (moderationMenu && window.matchMedia) {
        const compact = window.matchMedia(moderationMenu.dataset.moderationMenu);
        // The CSP-restricted Worker serves the same menu without an inline initializer.
        if (!moderationMenu.hasAttribute('data-moderation-enhanced')) {
            moderationMenu.dataset.moderationEnhanced = '';
            moderationMenu.open = !compact.matches;
        }
        const summary = moderationMenu.querySelector('summary');
        const currentLink = moderationMenu.querySelector('[aria-current="page"]');

        const finder = moderationMenu.querySelector('[data-staff-finder]');
        if (finder) {
            const input = finder.querySelector('input');
            const status = finder.querySelector('[role="status"]');
            const groups = [...moderationMenu.querySelectorAll('.workspace-navigation-group')].map(group => ({
                group,
                items: [...group.querySelectorAll('li')].map(item => ({
                    item,
                    name: foldName(group.querySelector('p').textContent + ' ' + item.textContent),
                })),
            }));
            let first;
            const filter = () => {
                const query = foldName(input.value);
                let count = 0;
                first = null;
                for (const { group, items } of groups) {
                    const before = count;
                    for (const { item, name } of items) {
                        item.hidden = !name.includes(query);
                        if (!item.hidden) {
                            first ??= item.querySelector('a');
                            count++;
                        }
                    }
                    group.hidden = count === before;
                }
                status.textContent = query ? status.dataset.results + ' · ' + count : '';
            };
            const reset = () => {
                input.value = '';
                filter();
            };
            input.addEventListener('input', filter);
            moderationMenu.addEventListener('toggle', () => {
                if (!moderationMenu.open && input.value) reset();
            });
            moderationMenu.addEventListener('keydown', event => {
                if (event.isComposing || !input.value) return;
                if (event.key === 'Escape') {
                    event.preventDefault();
                    reset();
                    input.focus();
                } else if (event.key === 'Enter' && event.target === input && input.value.trim()) {
                    event.preventDefault();
                    first?.click();
                }
            });
            finder.hidden = false;

            // Scroll the rail only. The queue can have its own return position.
            const revealSection = () => {
                if (!currentLink || !moderationMenu.open || input.value) return;
                const rail = compact.matches ? finder.parentElement : moderationMenu;
                const bottom = currentLink.getBoundingClientRect().bottom;
                const edge = rail.getBoundingClientRect().bottom;
                if (bottom > edge) rail.scrollTop += bottom - edge + 8;
            };
            moderationMenu.addEventListener('toggle', revealSection);
            window.requestAnimationFrame(revealSection);
        }

        compact.addEventListener?.('change', () => {
            const focused = moderationMenu.contains(document.activeElement);
            moderationMenu.open = !compact.matches;
            if (focused) (compact.matches ? summary : currentLink)?.focus();
        });

        moderationMenu.addEventListener('keydown', (event) => {
            if (!compact.matches || event.key !== 'Escape' || !moderationMenu.open || event.defaultPrevented) return;

            event.preventDefault();
            moderationMenu.open = false;
            summary.focus();
        });

        const closeOutside = event => {
            if (compact.matches && moderationMenu.open && !moderationMenu.contains(event.target)) {
                moderationMenu.open = false;
            }
        };
        document.addEventListener('click', closeOutside);
        document.addEventListener('focusin', closeOutside);
    }

    const root = document.documentElement;
    const siteHeader = document.querySelector('.site-header');
    const notice = document.querySelector('[data-cookie-notice]');
    if (notice) {
        // This display flag grants no permissions. Only explicit form submissions can do that.
        const scope = notice.dataset.noticeScope;
        const key = 'lavbe-cookie-notice-until' + (scope ? ':' + scope : '');
        const dismiss = () => notice.remove();
        const showOnce = () => {
            if (document.visibilityState !== 'visible') return;
            document.removeEventListener('visibilitychange', showOnce);
            const day = Math.floor(Date.now() / 86400000);
            try {
                if (Number(localStorage.getItem(key)) > day) return dismiss();
                localStorage.setItem(key, String(day + Number(notice.dataset.cookieNotice)));
            } catch { /* Storage blocked: keep the form available. */ }
            // Keep the SSR reading order, including after rotation and keyboard changes.
            notice.dataset.ready = '';
            const choices = notice.querySelector?.('form');
            if (choices && window.fetch && document.querySelector('main textarea')) {
                const hasEdits = () => {
                    const fields = document.querySelectorAll('main textarea, main input:not([type="hidden"]), main select');
                    return Array.from(fields).some(field => {
                        if (field.tagName === 'TEXTAREA') return field.value.length > 0;
                        if (field.tagName === 'SELECT') return field.selectedIndex > 0;
                        if (field.type === 'checkbox' || field.type === 'radio') return field.checked !== field.defaultChecked;
                        return field.value !== field.defaultValue;
                    });
                };
                choices.addEventListener('submit', async event => {
                    if (!event.submitter) return;
                    // A normal 303 lets the server render the consented page with
                    // its own CSP and exactly one measurement script. Never
                    // navigate away from an in-progress comment, report or draft.
                    if (event.submitter.value === 'accept_all' &&
                        notice.dataset.noticeDetail !== undefined &&
                        !window.location.hash && !window.location.search &&
                        !choices.hasAttribute('aria-busy') && !hasEdits()) return;
                    event.preventDefault();
                    if (choices.hasAttribute('aria-busy')) return;
                    choices.setAttribute('aria-busy', 'true');
                    try {
                        const body = new URLSearchParams(new FormData(choices));
                        body.set(event.submitter.name, event.submitter.value);
                        const response = await window.fetch(choices.action, {
                            method: 'POST', body, mode: 'same-origin', cache: 'no-store',
                        });
                        if (!response.ok) throw new Error();
                        dismiss();
                    } catch {
                        const warning = notice.querySelector('[data-consent-failed]');
                        if (warning) warning.hidden = false;
                    } finally {
                        choices.removeAttribute('aria-busy');
                    }
                });
            }
            notice.addEventListener('click', event => {
                if (event.target.closest('[data-dismiss-notice]')) dismiss();
            });
            notice.addEventListener('keydown', event => {
                if (event.key === 'Escape') dismiss();
            });
            window.addEventListener('pageshow', event => {
                if (event.persisted) dismiss();
            });
            window.addEventListener('storage', event => {
                if (event.key === key && event.newValue) dismiss();
            });
        };
        document.addEventListener('visibilitychange', showOnce);
        showOnce();
    }
    const feedTopicPicker = document.querySelector('[data-feed-topic-picker]');
    feedTopicPicker?.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || !feedTopicPicker.open) return;

        event.preventDefault();
        feedTopicPicker.open = false;
        feedTopicPicker.querySelector('summary').focus();
    });

    if (siteHeader && window.requestAnimationFrame) {
        const bottomBars = [
            document.querySelector('.primary-nav'),
            document.querySelector('.reader-consent-banner'),
        ].filter(Boolean);
        const focusClearance = 8;

        function readingViewport() {
            const viewport = window.visualViewport;
            const offset = viewport?.offsetTop || 0;
            let bottom = Math.min(root.clientHeight, offset + (viewport?.height || root.clientHeight));
            for (const bar of bottomBars) {
                if (bar.isConnected !== false && window.getComputedStyle(bar).position === 'fixed') {
                    bottom = Math.min(bottom, bar.getBoundingClientRect().top);
                }
            }
            return {
                top: Math.max(offset, siteHeader.getBoundingClientRect().bottom) + focusClearance,
                bottom: bottom - focusClearance,
            };
        }

        function updateReadingInsets() {
            const { top, bottom } = readingViewport();
            root.style.setProperty('--page-scroll-start', `${top}px`);
            root.style.setProperty('--page-scroll-end', `${root.clientHeight - bottom}px`);
        }

        updateReadingInsets();
        window.addEventListener('resize', updateReadingInsets);
        if (window.ResizeObserver) {
            const observer = new window.ResizeObserver(updateReadingInsets);
            for (const element of [siteHeader, ...bottomBars]) observer.observe(element);
        }

        function revealFocused(target) {
            if (!target?.parentElement?.closest('main, .site-footer') || target.closest('dialog')) return;
            window.requestAnimationFrame(() => {
                if (document.activeElement !== target) return;
                const { top, bottom } = readingViewport();
                const space = bottom - top;
                if (space <= 0) return;

                const rect = target.getBoundingClientRect();
                const visibleTop = Math.max(top, Math.min(rect.top, bottom - Math.min(rect.height, space)));
                const distance = rect.top - visibleTop;
                if (Math.abs(distance) >= 1) window.scrollBy({ top: distance, behavior: 'instant' });
            });
        }
        document.addEventListener('focusin', ({ target }) => revealFocused(target));
        window.visualViewport?.addEventListener('resize', () => {
            updateReadingInsets();
            const field = document.activeElement;
            if (field?.matches('textarea, input, select')) revealFocused(field);
        });
    }

    if (window.isSecureContext && 'serviceWorker' in navigator) {
        window.addEventListener('load', () => navigator.serviceWorker.register(
            `/sw.js?v=${__LAVBE_WORKER_VERSION__}`, { scope: '/', updateViaCache: 'none' },
        ).catch(() => {}));
    }

    const languagePicker = document.querySelector('.language-picker');
    if (languagePicker?.dataset?.storySwitch) {
        languagePicker.addEventListener('submit', (event) => {
            if (event.submitter?.getAttribute('aria-current') === 'true' || !window.confirm(languagePicker.dataset.storySwitch)) {
                event.preventDefault();
            }
        });
    }

    // The server renders all groups, so the form also works without JavaScript.
    const bindTopics = (root) => {
        const picker = root.querySelector('[data-topic-picker]');
        if (!picker) return;
        const parent = picker.querySelector('[data-topic-parent]');
        const child = picker.querySelector('[data-topic-child]');
        const placeholder = child.options[0];
        const defaultText = placeholder.textContent;
        const groups = new Map(Array.from(child.querySelectorAll('optgroup'), group => [group.dataset.parent, group]));
        const sync = (selected = child.value) => {
            const group = groups.get(parent.value);
            child.disabled = !group;
            placeholder.textContent = group ? defaultText : child.dataset.chooseParent;
            child.replaceChildren(placeholder, ...(group ? [group] : []));
            child.value = Array.from(child.options).some(option => option.value === selected) ? selected : '';
        };
        sync();
        parent.addEventListener('change', () => sync(''));
        return sync;
    };
    let syncTopics = bindTopics(document);
    window.addEventListener?.('pageshow', () => syncTopics?.());

    const characterInput = document.querySelector('[data-character-count-input]');
    const characterCount = document.querySelector('[data-character-count]');
    // Match PHP mb_strlen and the Worker. Never rewrite an edit, including IME or undo.
    const overLimit = new Set();
    const counters = [];
    const bindLimit = (field, maximum, output) => {
        let error;
        const update = event => {
            if (event?.isComposing) return;
            const remaining = maximum - Array.from(field.value).length;
            if (output) output.value = String(Math.max(0, remaining));
            const excess = remaining < 0;
            if (!excess && !overLimit.has(field)) return;
            const text = excess ? field.dataset?.over?.replace(':count', String(-remaining)) : '';
            if (excess) overLimit.add(field);
            else overLimit.delete(field);
            field.setCustomValidity?.(text || '');
            field.setAttribute?.('aria-invalid', String(excess));
            if (!error && text) {
                error = document.createElement('p');
                error.className = 'field-error';
                error.id = 'length-error-' + counters.indexOf(update);
                error.setAttribute('role', 'alert');
                field.after(error);
                field.setAttribute('aria-describedby', [field.getAttribute('aria-describedby'), error.id].filter(Boolean).join(' '));
            }
            if (error) {
                error.hidden = !excess;
                error.textContent = text;
                if (output) output.parentElement.hidden = excess;
            }
        };
        counters.push(update);
        field.addEventListener('input', update);
        field.addEventListener('compositionend', update);
    };
    if (characterInput && characterCount) bindLimit(characterInput, Number(characterCount.dataset.max), characterCount);
    document.querySelectorAll('[data-codepoint-limit]').forEach(field => bindLimit(field, Number(field.dataset.codepointLimit)));
    const updateRemaining = () => counters.forEach(update => update());
    window.addEventListener?.('pageshow', updateRemaining);
    const draftForm = characterInput?.closest?.('[data-confession-draft]');
    const completedDraft = document.querySelector('[data-clear-confession-draft]');
    const draftScope = draftForm?.dataset.confessionDraft || completedDraft?.dataset.clearConfessionDraft;
    const draftKey = `lavbe-confession-draft:${draftScope}`;
    const pendingDraftKey = `lavbe-pending-confession-draft:${draftScope}`;
    const draftShortcut = document.querySelector('[data-device-draft]');
    // Keep only an in-memory comparison while saving is off. A byline is never persisted.
    const protectEditor = (form, controls, changed) => {
        let leaving = false;
        let open = false;
        const warn = event => {
            if (leaving || !changed()) return;
            event.preventDefault();
            event.returnValue = true;
        };
        const refresh = () => {
            if (!leaving && changed()) window.addEventListener?.('beforeunload', warn);
            else window.removeEventListener?.('beforeunload', warn);
        };
        const release = () => {
            leaving = true;
            refresh();
        };
        const guard = (event, go) => {
            if (leaving || event.defaultPrevented || !changed()) return;
            const copy = controls.dataset;
            const dialog = document.createElement?.('dialog');
            if (!dialog?.showModal) {
                if (window.confirm(copy.leave)) release();
                else event.preventDefault();
                return;
            }
            event.preventDefault();
            if (open) return;
            open = true;
            dialog.className = 'leave-editor';
            dialog.setAttribute('aria-labelledby', 'leave-question');
            const question = document.createElement('p');
            question.id = 'leave-question';
            question.textContent = copy.leave;
            const choice = (text, primary) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = primary ? 'button button-primary' : 'button button-secondary';
                button.textContent = text;
                button.autofocus = primary;
                button.onclick = () => dialog.close(primary ? 'stay' : 'leave');
                return button;
            };
            dialog.append(question, choice(copy.keep, true), choice(copy.exit, false));
            dialog.onclose = () => {
                dialog.remove();
                open = false;
                if (dialog.returnValue === 'leave') {
                    release();
                    go();
                }
            };
            document.body.append(dialog);
            dialog.showModal();
        };
        document.addEventListener('click', event => {
            if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button) return;
            const link = event.target.closest?.('a[href]');
            if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
            if (link.getAttribute('href') === '#write-editor') {
                event.preventDefault();
                characterInput.focus({ preventScroll: true });
                characterInput.scrollIntoView({ block: 'nearest', behavior: 'instant' });
                return;
            }
            if (link.getAttribute('href').startsWith('#') || !/^https?:$/.test(link.protocol)) return;
            guard(event, () => window.location.assign(link.href));
        });
        const guardSubmit = event => {
            const target = event.currentTarget;
            guard(event, () => target.requestSubmit(event.submitter));
        };
        languagePicker?.addEventListener('submit', guardSubmit);
        form.addEventListener('input', refresh);
        form.addEventListener('change', refresh);
        const resume = () => {
            leaving = false;
            form.removeAttribute?.('aria-busy');
            refresh();
        };
        window.addEventListener?.('pageshow', resume);
        window.addEventListener?.('focus', refresh);
        refresh();
        return { release, refresh, resume };
    };
    // A device may hold separate guest, account, staff and calendar drafts.
    // Do not restore other scopes or infer ownership from arbitrary keys.
    const draftName = /^lavbe-confession-draft:(?:guest|[0-9a-f]{64})$/;
    const readCurrentDraft = key => {
        const raw = localStorage.getItem(key);
        const saved = JSON.parse(raw);
        if (saved?.version !== 2 || !Number.isSafeInteger(saved.expiresAt) || saved.expiresAt > Date.now()) return saved;
        // Another tab can replace this value before its storage event arrives.
        const latest = localStorage.getItem(key);
        if (latest !== raw) return JSON.parse(latest);
        localStorage.removeItem(key);
        return null;
    };
    const refreshShortcut = () => {
        if (!draftShortcut) return;
        try {
            const saved = readCurrentDraft('lavbe-confession-draft:' + draftShortcut.dataset.deviceDraft);
            draftShortcut.hidden = !(saved?.version === 2 && saved.expiresAt > Date.now() && (saved.body || saved.title));
        } catch { draftShortcut.hidden = true; }
    };
    const cleanExpiredDrafts = () => {
        try {
            // Snapshot names first. Removing an entry changes storage indices.
            const keys = [];
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (draftName.test(key)) keys.push(key);
            }
            for (const key of keys) {
                try { readCurrentDraft(key); } catch { /* Leave unknown formats alone. */ }
            }
        } catch { /* Storage may be unavailable on this device. */ }
        refreshShortcut();
    };
    cleanExpiredDrafts();
    window.addEventListener?.('pageshow', cleanExpiredDrafts);
    window.addEventListener?.('focus', cleanExpiredDrafts);
    document.addEventListener?.('visibilitychange', () => {
        if (!document.hidden) cleanExpiredDrafts();
    });
    if (draftShortcut) window.addEventListener?.('storage', refreshShortcut);
    try {
        // Older keys mixed guest, account and staff drafts, so their owner cannot be verified.
        localStorage.removeItem('lavbe-confession-draft');
        sessionStorage.removeItem('lavbe-tab-draft');
        sessionStorage.removeItem('lavbe-pending-confession-draft');
    } catch {
        // Storage denial must not disable the editor or the leave warning.
    }
    const finishDraft = receipt => {
        try {
            const pending = sessionStorage.getItem(pendingDraftKey);
            if (!pending || pending !== receipt.dataset.submission || receipt.dataset.clearConfessionDraft !== draftScope) return;
            const raw = localStorage.getItem(draftKey);
            if (JSON.parse(raw)?.submission === pending && localStorage.getItem(draftKey) === raw) localStorage.removeItem(draftKey);
            sessionStorage.removeItem(pendingDraftKey);
        } catch { /* Preserve a draft if the receipt cannot be matched. */ }
    };
    const bindRecoveryCopy = (receipt) => {
        const button = receipt?.querySelector?.('[data-copy-recovery]');
        if (!button) return;
        const code = receipt.querySelector('.recovery-code code');
        const status = receipt.querySelector('[data-copy-status]');
        if (!code || !status) return;
        try {
            if (typeof navigator.clipboard?.writeText !== 'function') return;
        } catch {
            return;
        }
        button.addEventListener('click', async () => {
            status.textContent = '';
            try {
                await navigator.clipboard.writeText(code.textContent.trim());
                status.textContent = button.dataset.copied;
            } catch {
                status.textContent = button.dataset.manual;
            }
        });
        button.hidden = false;
    };
    if (draftScope && completedDraft) finishDraft(completedDraft);
    bindRecoveryCopy(completedDraft);
    if (draftScope && draftForm) {
        const field = name => draftForm.elements.namedItem(name);
        const title = field('title');
        const contentLanguage = field('content_locale');
        const topic = field('category_key');
        const subtopic = field('subtopic_key');
        const expectation = field('response_expectation');
        const reviews = draftForm.querySelector('[type="checkbox"][name="reviews_open"]');
        const byline = field('author_display_name');
        const schedule = field('publish_at');
        const defaultLanguage = draftForm.dataset.defaultContentLanguage;
        const controls = draftForm.querySelector('[data-draft-controls]');
        const optIn = controls.querySelector('[data-draft-opt-in]');
        const clear = controls.querySelector('[data-draft-clear]');
        const conflict = controls.querySelector('[data-draft-conflict]');
        const status = controls.querySelector('[data-draft-status]');
        const announce = text => {
            if (!status || status.textContent === text) return;
            status.hidden = !text;
            status.textContent = text || '';
        };
        const restoreOption = (select, value) => {
            if (select && Array.from(select.options).some(option => option.value === value)) select.value = value;
        };
        const hasText = () => characterInput.value || title.value;
        const privateInput = () => byline?.value || schedule?.value;
        const fields = () => ({
            body: characterInput.value, title: title.value, topic: topic?.value, subtopic: subtopic?.value,
            contentLanguage: contentLanguage?.value, expectation: expectation?.value, reviews: reviews?.checked,
        });
        const snapshot = () => JSON.stringify(fields());
        const isOver = () => [characterInput, title, byline].some(input => overLimit.has(input));
        let clean = hasText() ? null : snapshot();
        let failed = false;
        let expires = 0;
        // Only an opted-in draft may carry an unresolved, session-bound
        // reference across reloads. Never persist the form key or a byline.
        let attempt = null;
        let saved;
        let storageReadable = false;
        const read = () => JSON.parse(localStorage.getItem(draftKey));
        try {
            saved = readCurrentDraft(draftKey);
            storageReadable = true;
        } catch { /* Leave the native form usable without draft storage. */ }
        let knownRevision = saved?.revision ?? null;
        let blocked = false;
        if (saved?.version === 2 && saved.expiresAt > Date.now()) {
            optIn.checked = true;
            if (!hasText()) {
                if (draftScope === 'guest') attempt = saved.attempt || (saved.submission ? 'unknown' : null);
                characterInput.value = saved.body;
                title.value = saved.title;
                restoreOption(topic, saved.topic);
                syncTopics?.(saved.subtopic ?? '');
                restoreOption(expectation, saved.expectation);
                if (reviews && typeof saved.reviews === 'boolean') reviews.checked = saved.reviews;
                if (attempt || !saved.followsPageLanguage) restoreOption(contentLanguage, saved.contentLanguage);
                clean = snapshot();
                expires = saved.expiresAt;
            }
        }
        let followsPageLanguage = contentLanguage?.value === defaultLanguage
            && !(saved?.followsPageLanguage === false && saved.contentLanguage === defaultLanguage);
        updateRemaining();
        const expired = () => expires > 0 && expires <= Date.now();
        const editor = protectEditor(draftForm, controls, () => !!(
            privateInput() || failed || expired() || snapshot() !== clean
        ));
        const fail = () => {
            failed = true;
            announce(controls.dataset.failed);
            editor.refresh();
            return false;
        };
        // A second tab may write before its storage event reaches this page.
        const canChangeDraft = () => {
            if (blocked) return false;
            try {
                const current = read();
                // Expiry removes the saved copy, not the text still open in this editor.
                if (!current && expired()) knownRevision = null;
                if ((current?.revision ?? null) === knownRevision) return true;
                blocked = true;
                conflict.hidden = false;
            } catch { /* Unreadable revisions cannot be replaced safely. */ }
            return fail();
        };
        const forget = () => {
            if (!canChangeDraft()) return false;
            try {
                localStorage.removeItem(draftKey);
                knownRevision = null;
                expires = 0;
                clean = hasText() ? null : snapshot();
                failed = false;
                announce('');
                editor.refresh();
                return true;
            } catch {
                return fail();
            }
        };
        const saveDraft = (submission = null) => {
            if (!optIn.checked || !canChangeDraft()) return false;
            if (isOver()) return fail();
            if (!hasText()) return forget();
            try {
                const revision = Math.random().toString(36).slice(2);
                const expiresAt = Date.now() + Number(controls.dataset.draftRetentionMs);
                localStorage.setItem(draftKey, JSON.stringify({
                    ...fields(), version: 2, followsPageLanguage, submission, expiresAt, revision,
                    ...(attempt ? { attempt } : {}),
                }));
                knownRevision = revision;
                expires = expiresAt;
                clean = snapshot();
                failed = false;
                announce(controls.dataset.saved);
                editor.refresh();
                return true;
            } catch {
                // Never imply a new draft exists when the first write failed.
                if (!knownRevision) optIn.checked = false;
                return fail();
            }
        };
        contentLanguage?.addEventListener('change', () => {
            followsPageLanguage = contentLanguage.value === defaultLanguage;
            saveDraft();
        });
        for (const input of [topic, subtopic, expectation, reviews]) {
            input?.addEventListener('change', () => saveDraft());
        }
        languagePicker?.addEventListener('submit', () => {
            if (saved && typeof saved.followsPageLanguage !== 'boolean' && followsPageLanguage) saveDraft();
        });
        optIn.addEventListener('change', () => {
            if (optIn.checked) saveDraft();
            else if (!forget()) optIn.checked = true;
            else {
                try { sessionStorage.removeItem(pendingDraftKey); } catch { /* Storage is optional. */ }
            }
        });
        clear.addEventListener('click', () => {
            if ((hasText() || privateInput() || knownRevision) && clear.title && !window.confirm(clear.title + '?')) return;
            if ((knownRevision || blocked) && !forget()) return;
            resetValidation();
            for (const input of [topic, expectation, byline, schedule, characterInput, title]) {
                if (input) input.value = '';
            }
            syncTopics?.('');
            if (reviews) reviews.checked = true;
            for (const checkbox of [field('age_confirmed'), field('remember_device'), optIn]) {
                if (checkbox) checkbox.checked = false;
            }
            if (contentLanguage) contentLanguage.value = defaultLanguage;
            followsPageLanguage = true;
            attempt = null;
            try { sessionStorage.removeItem(pendingDraftKey); } catch { /* Storage is optional. */ }
            clean = snapshot();
            expires = 0;
            failed = false;
            announce('');
            updateRemaining();
            editor.refresh();
        });
        const verify = () => {
            if (optIn.checked && canChangeDraft() && expired()) fail();
        };
        window.addEventListener?.('storage', event => {
            if (event.key === draftKey || event.key === null) verify();
        });
        document.addEventListener?.('visibilitychange', () => {
            if (!document.hidden) verify();
        });
        window.addEventListener?.('pageshow', verify);
        window.addEventListener?.('focus', verify);
        for (const input of [characterInput, title]) {
            input.addEventListener('input', event => {
                if (!event.isComposing) saveDraft();
            });
            input.addEventListener('compositionend', () => saveDraft());
        }
        // A mismatch never creates a second record by itself. Only after a
        // separate decision, request a fresh form without sending user text.
        const separateSubmission = async signal => {
            if (!window.confirm(controls.dataset.newSubmission)) return;
            const fresh = await window.fetch(draftForm.action, {
                mode: 'same-origin', credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal,
            });
            if (!fresh.ok) throw new Error();
            const page = new DOMParser().parseFromString(await fresh.text(), 'text/html');
            const next = page.querySelector('form[data-confession-draft="guest"]');
            const key = next?.elements.namedItem('idempotency_key')?.value;
            const csrf = next?.elements.namedItem('_token')?.value;
            if (!key || !csrf || !next.dataset.draftMarker || !next.dataset.draftAttempt) throw new Error();
            if (optIn.checked && !canChangeDraft()) return;
            field('idempotency_key').value = key;
            field('_token').value = csrf;
            draftForm.dataset.draftMarker = next.dataset.draftMarker;
            draftForm.dataset.draftAttempt = next.dataset.draftAttempt;
            attempt = null;
            field('age_confirmed').checked = false;
            try { sessionStorage.removeItem(pendingDraftKey); } catch { /* Storage is optional. */ }
            if (optIn.checked) saveDraft();
            else announce('');
        };
        const validation = new Map();
        const resetValidation = () => {
            for (const clearError of validation.values()) clearError();
        };
        const showValidation = result => {
            let first;
            for (const invalid of result.querySelectorAll('#write-editor [aria-invalid="true"][name]')) {
                const input = field(invalid.name);
                const description = invalid.name === 'age_confirmed'
                    ? 'age-confirmation-error' : invalid.id + '-description';
                const message = result.getElementById(description)?.textContent;
                if (!input?.id || !message || validation.has(input)) continue;

                const error = document.createElement('p');
                error.className = 'field-error';
                error.id = input.id + '-server-error';
                error.setAttribute('role', 'alert');
                error.textContent = message;
                const group = input.closest('.form-field');
                if (group) group.append(error);
                else (input.closest('.age-confirmation') || input).after(error);
                input.setAttribute('aria-invalid', 'true');
                input.setAttribute('aria-describedby', [input.getAttribute('aria-describedby'), error.id].filter(Boolean).join(' '));
                const clearError = () => {
                    error.remove();
                    validation.delete(input);
                    input.removeEventListener('input', clearError);
                    input.removeEventListener('change', clearError);
                    const remaining = input.getAttribute('aria-describedby')?.split(/\s+/).filter(id => id !== error.id);
                    if (remaining?.length) input.setAttribute('aria-describedby', remaining.join(' '));
                    else input.removeAttribute('aria-describedby');
                    input.setAttribute('aria-invalid', String(overLimit.has(input)));
                };
                validation.set(input, clearError);
                input.addEventListener('input', clearError);
                input.addEventListener('change', clearError);
                first ??= input;
            }
            return first;
        };
        let sending = false;
        draftForm.addEventListener('submit', async event => {
            if (event?.defaultPrevented) return;
            updateRemaining();
            if (sending || isOver()) {
                event?.preventDefault();
                return;
            }
            const submission = draftForm.dataset.draftMarker;
            const retry = attempt;
            if (draftScope === 'guest' && optIn.checked && !attempt) attempt = draftForm.dataset.draftAttempt;
            if (saveDraft(submission) && submission) {
                try { sessionStorage.setItem(pendingDraftKey, submission); } catch { /* Preserve unmatched drafts. */ }
            }
            if (draftScope === 'guest' && optIn.checked && blocked) {
                event?.preventDefault();
                return;
            }
            resetValidation();
            const draftStatus = failed ? controls.dataset.failed
                : status?.textContent === controls.dataset.saved ? controls.dataset.saved : '';
            sending = true;
            draftForm.setAttribute?.('aria-busy', 'true');
            announce(controls.dataset.sending);
            if (draftScope !== 'guest' || !event || !window.fetch || !submission) {
                if (event && retry && draftScope === 'guest') {
                    const hidden = field('draft_attempt') || document.createElement('input');
                    hidden.type = 'hidden';
                    hidden.name = 'draft_attempt';
                    hidden.value = retry;
                    draftForm.append(hidden);
                }
                editor.release();
                return;
            }
            // A transport failure is ambiguous. Retry only on request with the same key.
            event.preventDefault();
            const button = event.submitter || draftForm.querySelector('button[type=submit]');
            const request = new AbortController();
            const timeout = setTimeout(() => request.abort(), 30000);
            const inputs = new URLSearchParams(new FormData(draftForm));
            if (retry) inputs.set('draft_attempt', retry);
            draftForm.inert = true;
            try {
                const response = await window.fetch(draftForm.action, {
                    method: 'POST', body: inputs, signal: request.signal,
                    mode: 'same-origin', credentials: 'same-origin', cache: 'no-store',
                });
                if (!response.headers.get('content-type')?.includes('text/html')) throw new Error();
                const result = new DOMParser().parseFromString(await response.text(), 'text/html');
                if (response.status === 409 && retry) {
                    announce(controls.dataset.newSubmission);
                    await separateSubmission(request.signal);
                    return;
                }
                const receipt = result.querySelector('.submission-result[data-clear-confession-draft="guest"]');
                if (!response.ok || receipt?.dataset.submission !== submission) {
                    const focus = showValidation(result);
                    if (focus) {
                        draftForm.inert = false;
                        announce(draftStatus);
                        focus.focus();
                        return;
                    }
                    throw new Error();
                }
                editor.release();
                finishDraft(receipt);
                document.title = result.title;
                document.querySelectorAll('a[href="#write-editor"]').forEach(link => link.href = draftForm.action);
                draftForm.closest('.composer-page').replaceWith(receipt);
                bindRecoveryCopy(receipt);
                receipt.tabIndex = -1;
                receipt.focus();
            } catch {
                announce(controls.dataset.unavailable);
                draftForm.inert = false;
                button?.focus();
            } finally {
                clearTimeout(timeout);
                if (draftForm.isConnected) {
                    draftForm.inert = false;
                    sending = false;
                    editor.resume();
                }
            }
        });
        if (storageReadable) {
            const unavailable = controls.querySelector('[data-draft-unavailable]');
            const note = controls.querySelector('#draft-storage-note');
            if (unavailable) unavailable.hidden = true;
            if (note) note.hidden = false;
            optIn.setAttribute?.('aria-describedby', 'draft-storage-note');
            optIn.disabled = clear.disabled = false;
        }
        window.addEventListener?.('pageshow', () => {
            field('draft_attempt')?.remove();
            if (sending) announce('');
            sending = false;
        });
    }
    // Restore the counter only after the saved text has been applied.
    updateRemaining();

    const languageSearch = document.querySelector('[data-language-search]');
    if (languageSearch) {
        const menu = languageSearch.closest('details');
        menu.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                menu.open = false;
                menu.querySelector('summary').focus();
            }
        });
        document.addEventListener('click', (event) => {
            if (!menu.contains(event.target)) menu.open = false;
        });
        menu.addEventListener('focusout', (event) => {
            if (event.relatedTarget && !menu.contains(event.relatedTarget)) menu.open = false;
        });
        const options = [...document.querySelectorAll('[data-language-option]')];
        const noMatches = menu.querySelector('[data-language-empty]');
        const names = options.map((option) => foldName(option.dataset.search));
        function filterLanguages() {
            const query = foldName(languageSearch.value);
            options.forEach((option, index) => {
                option.hidden = query !== '' && !names[index].includes(query);
            });
            const empty = query !== '' && options.every((option) => option.hidden);
            noMatches.hidden = !empty;
            const message = empty ? noMatches.dataset?.emptyMessage || '' : '';
            if (noMatches.textContent !== message) noMatches.textContent = message;
        }
        languageSearch.addEventListener('input', filterLanguages);
        menu.addEventListener('toggle', () => {
            if (menu.open) {
                languageSearch.focus();
            } else {
                languageSearch.value = '';
                filterLanguages();
            }
        });
        window.addEventListener?.('pageshow', (event) => {
            if (event.persisted) menu.open = false;
        });
        languageSearch.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' || event.isComposing) return;
            event.preventDefault();
            const matches = options.filter((option) => !option.hidden);
            if (matches.length === 1) matches[0].click();
            else matches[0]?.focus();
        });
        // Until the Enter handler is ready, expose only explicit locale buttons.
        for (const label of languageSearch.labels ?? []) label.hidden = false;
        languageSearch.disabled = false;
        languageSearch.hidden = false;
    }

    const themeButton = document.querySelector('[data-theme-toggle]');
    const themeColor = document.querySelector('meta[name="theme-color"]');

    if (themeButton) {
        const updateThemeButton = () => {
            const night = root.dataset.theme === 'night';
            themeButton.setAttribute('aria-pressed', String(night));
            themeButton.setAttribute('aria-label', night ? themeButton.dataset.labelDay : themeButton.dataset.labelNight);
            if (themeColor) themeColor.content = night ? themeColor.dataset.night : themeColor.dataset.day;
        };

        updateThemeButton();
        const systemTheme = window.matchMedia?.('(prefers-color-scheme: dark)');
        const syncTheme = () => {
            try {
                const saved = localStorage.getItem('lavbe-theme');
                root.dataset.theme = saved === 'day' || saved === 'night' ? saved : (systemTheme?.matches ? 'night' : 'day');
                updateThemeButton();
            } catch {
                // Keep the current tab's choice when browser storage is blocked.
            }
        };
        window.addEventListener('storage', (event) => {
            if (event.key === 'lavbe-theme' || event.key === null) syncTheme();
        });
        window.addEventListener('pageshow', (event) => {
            if (event.persisted) syncTheme();
        });
        systemTheme?.addEventListener?.('change', syncTheme);
        themeButton.addEventListener('click', () => {
            const next = root.dataset.theme === 'night' ? 'day' : 'night';
            root.dataset.theme = next;
            updateThemeButton();
            try {
                localStorage.setItem('lavbe-theme', next);
            } catch {
                // Theme selection remains active for this page when storage is unavailable.
            }
        });
    }

    document.querySelectorAll('[data-dialog-open]').forEach((button) => {
        const dialog = document.getElementById(button.dataset.dialogOpen);
        if (!dialog || typeof dialog.showModal !== 'function') return;

        if (!dialog.dataset.dialogFocusReturnBound) {
            dialog.dataset.dialogFocusReturnBound = 'true';
            dialog.addEventListener('close', () => {
                if (dialog._suppressDialogFocusReturn) {
                    dialog._suppressDialogFocusReturn = false;
                    return;
                }
                dialog._dialogReturnFocus?.focus?.();
                dialog._dialogReturnFocus = null;
            });
        }

        button.addEventListener('click', (event) => {
            event.preventDefault();
            const currentDialog = button.closest('dialog[open]');
            if (currentDialog === dialog) return;
            const returnFocus = currentDialog?._dialogReturnFocus || button;
            if (currentDialog) {
                currentDialog._suppressDialogFocusReturn = true;
                currentDialog.close();
            }
            dialog._dialogReturnFocus = returnFocus;
            dialog.showModal();
        });
        dialog.querySelector('[data-dialog-close]')?.addEventListener('click', () => dialog.close());
        dialog.addEventListener('click', (event) => {
            if (event.target === dialog) dialog.close();
        });
    });

    document.querySelectorAll('[data-share-button]').forEach((button) => {
        const control = button.closest('[data-share-control]');
        const status = control?.querySelector('[data-share-status]');
        const fallback = control?.querySelector('[data-share-fallback]');
        const urlField = control?.querySelector('[data-share-url-field]');
        if (!status || !fallback || !urlField) return;

        function finishShare(message = '') {
            fallback.hidden = true;
            status.textContent = message;
        }

        button.addEventListener('click', async () => {
            const shareData = { title: button.dataset.shareTitle, url: button.dataset.shareUrl };
            try {
                if (navigator.share) {
                    await navigator.share(shareData);
                    finishShare();
                    return;
                }
                if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
                await navigator.clipboard.writeText(shareData.url);
                finishShare(button.dataset.copiedLabel);
                return;
            } catch (error) {
                if (error?.name === 'AbortError') return;
                if (navigator.share && navigator.clipboard?.writeText) {
                    try {
                        await navigator.clipboard.writeText(shareData.url);
                        finishShare(button.dataset.copiedLabel);
                        return;
                    } catch {
                        // The selectable URL remains available below.
                    }
                }
            }
            urlField.value = shareData.url;
            fallback.hidden = false;
            status.textContent = button.dataset.copyHint;
            urlField.focus();
            urlField.select();
        });
    });

    document.querySelectorAll('.topic-panel a').forEach((link) => {
        link.addEventListener('focus', () => {
            link.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'nearest' });
        });
    });

    // A reaction should not discard an unfinished reply or reset reading position.
    // The existing POST remains usable without JS. Render only the server's confirmed state.
    document.querySelectorAll('[data-reader-reaction]').forEach((form) => {
        if (!window.fetch) return;
        // A hidden field named "action" shadows the form.action property.
        const endpoint = new URL(form.getAttribute('action'), location.href);
        if (endpoint.origin !== location.origin) return;
        const button = form.querySelector('button');
        let pending = false;
        let failure;
        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            if (pending) return;
            pending = true;
            failure?.remove();
            button.setAttribute('aria-disabled', 'true');
            button.setAttribute('aria-busy', 'true');
            try {
                const response = await fetch(endpoint, {
                    method: 'POST', body: new FormData(form), cache: 'no-store', mode: 'same-origin',
                });
                const destination = new URL(response.url);
                if (!response.ok || destination.origin !== location.origin || destination.pathname !== location.pathname) {
                    throw new Error('Reaction unavailable');
                }
                // Inert markup avoids running scripts or loading images from the returned page.
                const fragment = document.createElement('template');
                fragment.innerHTML = await response.text();
                const target = form.dataset.readerReaction;
                const updated = Array.from(fragment.content.querySelectorAll('[data-reader-reaction]'))
                    .find((item) => item.dataset.readerReaction === target);
                const next = updated?.querySelector('button');
                if (!next || next.getAttribute('aria-pressed') === button.getAttribute('aria-pressed')) {
                    throw new Error('Reaction not confirmed');
                }
                for (const input of form.querySelectorAll('input[type="hidden"]')) {
                    input.value = updated.elements.namedItem(input.name).value;
                }
                button.replaceChildren(...next.childNodes);
                button.setAttribute('aria-pressed', next.getAttribute('aria-pressed'));
                if (next.hasAttribute('aria-label')) button.setAttribute('aria-label', next.getAttribute('aria-label'));
                if (next.hasAttribute('aria-describedby')) button.setAttribute('aria-describedby', next.getAttribute('aria-describedby'));
                if (target === 'support') {
                    const stat = fragment.content.querySelector('.confession-stats [data-support-stat]');
                    if (stat) document.querySelector('.confession-stats [data-support-stat]')?.replaceWith(stat);
                }
            } catch {
                // Retrying automatically could repeat a POST the server has already processed.
                failure = document.createElement('p');
                failure.setAttribute('role', 'alert');
                failure.className = 'field-description';
                failure.textContent = form.dataset.failure;
                form.parentElement.after(failure);
            } finally {
                pending = false;
                button.removeAttribute('aria-disabled');
                button.removeAttribute('aria-busy');
            }
        });
    });

    // Search trims edge whitespace. Keep the native pattern as the no-script guard.
    const bindSearchLimit = root => {
        const input = root.querySelector('[data-search-limit]');
        if (!input) return;
        const error = root.querySelector('#search-limit-error');
        const update = event => {
            if (event?.isComposing) return;
            const excess = Array.from(input.value.trim()).length - Number(input.dataset.searchLimit);
            const message = excess > 0 ? input.dataset.over.replace(':count', String(excess)) : '';
            input.setCustomValidity(message);
            input.setAttribute('aria-invalid', String(excess > 0));
            error.hidden = excess <= 0;
            error.textContent = message;
        };
        input.addEventListener('input', update);
        input.addEventListener('compositionend', update);
        update();
    };
    bindSearchLimit(document);
    const searchPage = document.querySelector('[data-search-page]');
    if (searchPage) {
        let pendingSearch;
        const cancelStaleSearch = () => {
            if (!pendingSearch) return;
            pendingSearch.abort();
            pendingSearch = undefined;
            searchPage.removeAttribute('aria-busy');
        };
        // Delegate across result replacements. A text field's deferred change
        // on blur must not cancel a search already submitted with Enter.
        searchPage.addEventListener('input', cancelStaleSearch);
        searchPage.addEventListener('change', event => {
            if (event.target.matches('select')) cancelStaleSearch();
        });
        searchPage.addEventListener('submit', async (event) => {
            const form = event.target;
            if (!(form instanceof HTMLFormElement) || form.method !== 'post') return;
            if (new URL(form.action).origin !== location.origin) return;

            event.preventDefault();
            pendingSearch?.abort();
            const request = new AbortController();
            pendingSearch = request;
            const error = searchPage.querySelector('[data-search-error]');
            if (error) error.hidden = true;
            let status;
            searchPage.setAttribute('aria-busy', 'true');

            try {
                const response = await fetch(form.action, {
                    method: 'POST',
                    body: new FormData(form),
                    cache: 'no-store',
                    signal: request.signal,
                });
                status = response.status;
                if (!response.ok || response.redirected) throw new Error('Search response unavailable');
                const nextDocument = new DOMParser().parseFromString(await response.text(), 'text/html');
                const nextPage = nextDocument.querySelector('[data-search-page]');
                if (request.signal.aborted) return;
                if (!nextPage) throw new Error('Search content unavailable');

                searchPage.replaceChildren(...nextPage.childNodes);
                syncTopics = bindTopics(searchPage);
                bindSearchLimit(searchPage);
                const currentBanner = document.querySelector('.reader-consent-banner');
                const nextBanner = nextDocument.querySelector('.reader-consent-banner');
                if (currentBanner && nextBanner) {
                    currentBanner.replaceChildren(...nextBanner.childNodes);
                } else if (currentBanner) {
                    currentBanner.remove();
                }
                searchPage.removeAttribute('aria-busy');
                const result = searchPage.querySelector('#search-results-summary, #search-empty-title')
                    ?? searchPage.querySelector('#feed-search');
                result?.focus();
            } catch {
                // A failed fetch may already count against the shared search limit.
                if (!request.signal.aborted && error) {
                    error.textContent = status === 429 ? error.dataset.limited
                        : status === 403 ? error.dataset.refresh
                        : status === 419 ? error.dataset.expired : error.dataset.failure;
                    error.hidden = false;
                    error.focus();
                }
            } finally {
                if (pendingSearch === request) {
                    pendingSearch = undefined;
                    searchPage.removeAttribute('aria-busy');
                }
            }
        });
    }
})();
