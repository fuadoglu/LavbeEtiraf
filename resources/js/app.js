(() => {
    const workspaceFilters = document.querySelector('[data-workspace-filters]');
    if (workspaceFilters && window.matchMedia) {
        const compact = window.matchMedia('(max-width: 700px)');
        const syncFilterDisclosure = () => {
            workspaceFilters.open = !compact.matches || workspaceFilters.hasAttribute('data-filters-applied');
        };
        syncFilterDisclosure();
        compact.addEventListener?.('change', syncFilterDisclosure);
    }

    const moderationMenu = document.querySelector('[data-moderation-menu]');
    if (moderationMenu && window.matchMedia) {
        const compact = window.matchMedia(moderationMenu.dataset.moderationMenu);
        const summary = moderationMenu.querySelector('summary');
        const currentLink = moderationMenu.querySelector('[aria-current="page"]');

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

        document.addEventListener('click', (event) => {
            if (compact.matches && moderationMenu.open && !moderationMenu.contains(event.target)) {
                moderationMenu.open = false;
            }
        });
    }

    const root = document.documentElement;
    const siteHeader = document.querySelector('.site-header');
    if (siteHeader && window.requestAnimationFrame) {
        const bottomBars = [
            document.querySelector('.primary-nav'),
            document.querySelector('.reader-consent-banner'),
        ].filter(Boolean);
        const focusClearance = 8;

        function readingViewport() {
            let bottom = root.clientHeight;
            for (const bar of bottomBars) {
                if (window.getComputedStyle(bar).position === 'fixed') {
                    bottom = Math.min(bottom, bar.getBoundingClientRect().top);
                }
            }
            return {
                top: Math.max(0, siteHeader.getBoundingClientRect().bottom) + focusClearance,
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

        document.addEventListener('focusin', ({ target }) => {
            if (!target.parentElement?.closest('main, .site-footer') || target.closest('dialog')) return;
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
        });
    }

    if (window.isSecureContext && 'serviceWorker' in navigator) {
        window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {}));
    }

    const bulkGuide = document.querySelector('[data-bulk-guide]');
    const bulkOptions = bulkGuide?.querySelector('[data-bulk-options]');
    if (bulkOptions) {
        const locale = bulkOptions.querySelector('[data-bulk-locale]');
        const category = bulkOptions.querySelector('[data-bulk-category]');
        const description = bulkOptions.querySelector('[data-bulk-topic-description]');
        const prompt = bulkGuide.querySelector('[data-bulk-prompt]');
        const template = bulkGuide.querySelector('[data-bulk-prompt-template]').content.textContent;
        const copy = bulkGuide.querySelector('[data-bulk-copy]');
        const status = bulkGuide.querySelector('[data-bulk-copy-status]');

        function updatePrompt() {
            const language = locale.selectedOptions[0];
            const topic = category.selectedOptions[0];
            const values = {
                locale: language.value, language: language.dataset.language,
                category: topic.value, topic: topic.dataset.label, description: topic.dataset.description,
            };
            description.textContent = values.description;
            prompt.value = template.replace(/\{(locale|language|category|topic|description)\}/g, (_, key) => values[key]);
            status.textContent = '';
        }

        locale.addEventListener('change', updatePrompt);
        category.addEventListener('change', updatePrompt);
        copy.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(prompt.value);
                status.textContent = copy.dataset.copied;
            } catch {
                prompt.focus();
                prompt.select();
                status.textContent = copy.dataset.manual;
            }
        });
        updatePrompt();
        bulkOptions.hidden = false;
        copy.hidden = false;
    }

    const characterInput = document.querySelector('[data-character-count-input]');
    const characterCount = document.querySelector('[data-character-count]');
    const draftForm = characterInput?.closest?.('[data-confession-draft]');
    const completedDraft = document.querySelector('[data-clear-confession-draft]');
    const draftScope = draftForm?.dataset.confessionDraft || completedDraft?.dataset.clearConfessionDraft;
    const draftKey = `lavbe-confession-draft:${draftScope}`;
    const pendingDraftKey = `lavbe-pending-confession-draft:${draftScope}`;
    try {
        // Older keys mixed guest, account and staff drafts, so their owner cannot be verified.
        localStorage.removeItem('lavbe-confession-draft');
        sessionStorage.removeItem('lavbe-tab-draft');
        sessionStorage.removeItem('lavbe-pending-confession-draft');
        if (draftScope && completedDraft) {
            const pending = sessionStorage.getItem(pendingDraftKey);
            const saved = JSON.parse(localStorage.getItem(draftKey));
            if (pending && saved?.submission === pending) localStorage.removeItem(draftKey);
            sessionStorage.removeItem(pendingDraftKey);
        } else if (draftScope && draftForm) {
            const title = draftForm.elements.namedItem('title');
            const contentLanguage = draftForm.elements.namedItem('content_locale');
            const defaultLanguage = draftForm.dataset.defaultContentLanguage;
            let followsPageLanguage = contentLanguage?.value === defaultLanguage;
            const controls = draftForm.querySelector('[data-draft-controls]');
            const optIn = controls.querySelector('[data-draft-opt-in]');
            const clear = controls.querySelector('[data-draft-clear]');
            const conflict = controls.querySelector('[data-draft-conflict]');
            const retention = Number(controls.dataset.draftRetentionMs);
            const tabId = Math.random().toString(36).slice(2);
            let saved = JSON.parse(localStorage.getItem(draftKey));
            let knownRevision = saved?.revision ?? null;
            let blocked = false;
            if (saved?.expiresAt && saved.expiresAt <= Date.now()) {
                localStorage.removeItem(draftKey);
                saved = null;
                knownRevision = null;
            }
            const emptyForm = !characterInput.value && !title.value;
            if (saved?.version === 2 && saved.expiresAt > Date.now()) {
                optIn.checked = true;
                if (emptyForm) {
                    characterInput.value = saved.body;
                    title.value = saved.title;
                    if (contentLanguage && saved.followsPageLanguage !== true && Array.from(contentLanguage.options).some((option) => option.value === saved.contentLanguage)) {
                        contentLanguage.value = saved.contentLanguage;
                    }
                }
                followsPageLanguage = contentLanguage?.value === defaultLanguage
                    && !(saved.followsPageLanguage === false && saved.contentLanguage === defaultLanguage);
            }
            const saveDraft = (submission = null) => {
                try {
                    if (!optIn.checked || blocked) return;
                    const current = JSON.parse(localStorage.getItem(draftKey));
                    if (current?.version === 2 && current.revision !== knownRevision && current.sourceTab !== tabId) {
                        blocked = true;
                        conflict.hidden = false;
                        return;
                    }
                    const body = characterInput.value;
                    if (body.trim() || title.value.trim()) {
                        const revision = Math.random().toString(36).slice(2);
                        localStorage.setItem(draftKey, JSON.stringify({
                            version: 2, body, title: title.value, contentLanguage: contentLanguage?.value, followsPageLanguage, submission,
                            expiresAt: Date.now() + retention, sourceTab: tabId, revision,
                        }));
                        knownRevision = revision;
                    } else {
                        localStorage.removeItem(draftKey);
                        knownRevision = null;
                    }
                } catch {
                    // Browser storage may be unavailable or full.
                }
            };
            contentLanguage?.addEventListener('change', () => {
                followsPageLanguage = contentLanguage.value === defaultLanguage;
                saveDraft();
            });
            document.querySelector('.language-picker')?.addEventListener('submit', () => {
                // Older drafts had no record of whether the language was chosen separately.
                if (saved && typeof saved.followsPageLanguage !== 'boolean' && followsPageLanguage) saveDraft();
            });
            optIn.addEventListener('change', () => {
                if (optIn.checked) saveDraft();
                else {
                    if (!blocked) localStorage.removeItem(draftKey);
                    knownRevision = null;
                }
            });
            clear.addEventListener('click', () => {
                localStorage.removeItem(draftKey);
                sessionStorage.removeItem(pendingDraftKey);
                characterInput.value = '';
                title.value = '';
                if (contentLanguage) contentLanguage.value = defaultLanguage;
                followsPageLanguage = true;
                optIn.checked = false;
                blocked = false;
                conflict.hidden = true;
                knownRevision = null;
                characterInput.dispatchEvent(new Event('input'));
            });
            window.addEventListener?.('storage', (event) => {
                if (event.key === draftKey && optIn.checked && event.newValue !== event.oldValue) {
                    blocked = true;
                    conflict.hidden = false;
                }
            });
            for (const field of [characterInput, title]) {
                field.addEventListener('input', (event) => {
                    if (!event.isComposing) saveDraft();
                });
                field.addEventListener('compositionend', () => saveDraft());
            }
            draftForm.addEventListener('submit', () => {
                if (!optIn.checked || blocked) return;
                const submission = draftForm.elements.namedItem('idempotency_key').value;
                saveDraft(submission);
                try {
                    sessionStorage.setItem(pendingDraftKey, submission);
                } catch {
                    // Keep the draft if the submission cannot be matched.
                }
            });
        }
    } catch {
        // The form remains usable if browser storage cannot be read.
    }
    if (characterInput && characterCount) {
        const maximum = Number(characterCount.dataset.max);
        const updateRemaining = (event) => {
            if (event?.isComposing) return;
            const characters = [...characterInput.value];
            if (characters.length > maximum) {
                characterInput.value = characters.slice(0, maximum).join('');
            }
            characterCount.value = String(Math.max(0, maximum - [...characterInput.value].length));
        };
        updateRemaining();
        characterInput.addEventListener('input', updateRemaining);
        characterInput.addEventListener('compositionend', () => updateRemaining());
        window.addEventListener?.('pageshow', () => updateRemaining());
    }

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
        function filterLanguages() {
            const query = languageSearch.value.trim().toLocaleLowerCase();
            options.forEach((option) => {
                option.hidden = query !== '' && !option.dataset.search.toLocaleLowerCase().includes(query);
            });
            noMatches.hidden = !options.every((option) => option.hidden);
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

    const searchPage = document.querySelector('[data-search-page]');
    if (searchPage) {
        let pendingSearch;
        searchPage.addEventListener('submit', async (event) => {
            const form = event.target;
            if (!(form instanceof HTMLFormElement) || form.method !== 'post') return;
            if (new URL(form.action).origin !== location.origin) return;

            event.preventDefault();
            pendingSearch?.abort();
            const request = new AbortController();
            pendingSearch = request;
            searchPage.setAttribute('aria-busy', 'true');

            try {
                const response = await fetch(form.action, {
                    method: 'POST',
                    body: new FormData(form),
                    cache: 'no-store',
                    signal: request.signal,
                });
                if (!response.ok || response.redirected) throw new Error('Search response unavailable');
                const nextPage = new DOMParser().parseFromString(await response.text(), 'text/html')
                    .querySelector('[data-search-page]');
                if (request.signal.aborted) return;
                if (!nextPage) throw new Error('Search content unavailable');

                searchPage.replaceChildren(...nextPage.childNodes);
                searchPage.removeAttribute('aria-busy');
                const result = searchPage.querySelector('#search-results-summary, #search-empty-title')
                    ?? searchPage.querySelector('#feed-search');
                result?.focus();
            } catch {
                if (!request.signal.aborted) HTMLFormElement.prototype.submit.call(form);
            } finally {
                if (pendingSearch === request) {
                    pendingSearch = undefined;
                    searchPage.removeAttribute('aria-busy');
                }
            }
        });
    }
})();
