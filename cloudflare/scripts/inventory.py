"""Rebuild the route and implementation inventory from a clean checkout."""
import argparse
from collections import Counter
from functools import lru_cache
from pathlib import Path
import csv
import io
import json
import re
import subprocess
import sys
from fixtures import LOCALES, reference, samples, uid
from isolated import ROOT, laravel, route_list

OUT = ROOT / 'docs/delivery/cloudflare'


def scope(route):
    mw = set(m.rsplit('\\', 1)[-1] for m in route['middleware'])
    if 'RequireModeratorAdmin' in mw:
        return 'admin'
    if 'RequireModeratorAccount' in mw:
        return 'staff'
    name = route['name'] or route['uri']
    if name in ('admin.preview', 'admin.placeholder') or name.startswith('storage.'):
        return 'framework/guarded'
    if name in ('confessions.revise', 'confessions.withdraw', 'confessions.republish',
                'confessions.status', 'confessions.reviews', 'confessions.comment.response',
                'confessions.continuations.store','participation.comment.withdraw','participation.comment.status'):
        return 'owner'
    if name.startswith('appeals.'):
        return 'owner'
    return 'guest'


# Explicit selector IDs are stable labels, not positions in the source file.
# A deleted or renamed test must break inventory generation even without a run.
TESTS = {
    'appeal.0': "all languages render localized, private owner forms and issue secure CSRF cookies",
    'appeal.1': "parallel retries from the same author receive one pending encrypted record",
    'consent.0': "first visit grants nothing, saved preferences are independent, lab adapters remain unavailable",
    'detail.0': "approved prose, localized dates, canonical and share metadata, safe links and diverse recommendations survive a withdrawal",
    'detail.3': "guest submission remains private, with idempotency, rotating recovery and owner-only withdrawal",
    'detail.4': "same-story roots only, closed discussions and idempotent reactions on approved replies",
    'detail.5': "only the current owner can submit a continuation, and approval is separate",
    'detail.6': "pending author replies are editable only with the current revision, never exposed to readers, and hidden comments are ineligible",
    'detail.form': "standalone comment and recovery forms enforce visibility, existence and private headers",
    'device-privacy.0': "forgetting a browser revokes private records, pending corrections and participation even when the entire old jar is replayed",
    'discovery.0': "synthetic PHP HTTP contract for root files and legacy links, including impossible pages",
    'legal.1': "publisher pages and footer are localized without tracking in every language",
    'legal.0': "seven informational pages in every language have local sections and no invented operator data",
    'ownership.0': "Laravel cookie recognition, device boundaries, recovery rotation, revocation and withdrawal",
    'reader.0': "root negotiates supported tags, aliases, quality, fallback and cookie precedence without redirecting deep links",
    'reader.1': "language switch retains only valid navigation parameters and rejects tampered tokens",
    'reader.2': "concurrent support, old command replay, private multi-locale pagination and immediate hiding",
    'reader.3': "private records across languages, re-review only, idempotency, forgetting and proof rotation",
    'reader.7': "a hidden comment can be appealed only on a live thread, deleted rows and accounts awaiting transfer cannot be claimed",
    'reader.8': "withdrawing a discussion clears its text, blocks orphaned replies and cannot replay under another owner",
    'reader.9': "successful recovery rotates just the claimant's session and preserves their other grants, reactions and replay receipts",
    'report.0': "parallel reports deduplicate, conflicting re-use fails, a new fact reopens only its group",
    'report.1': "moderation and legal reports use separate queues, private details are sealed and comments point back to the story",
    'scheduler.0': "readiness checks actual columns; private health and guarded local demo never open storage",
    'sitemap.2': "advertises only canonical parts, with reciprocal localized alternates and the approved lastmod",
    'staff-auth.0': "all locales provide a private password form without staff navigation or MFA data",
    'staff-auth.1': "denied password attempts cannot establish a session or redirect to the manifest",
    'staff-auth.2': "enrollment is browser-bound, survives refresh and has a single winner",
    'staff-auth.3': "a spent TOTP and one-time fallback code cannot be replayed across sessions",
    'staff-auth.5': "copied staff cookie alone, expired sessions, logged-out sessions and disabled users cannot reach a challenge",
    'staff-automation.1': "localized private staff controls, exact role split, signed plan, stale edits, MFA and emergency stop",
    'staff-automation.2': "job slots, ciphertext, manual publication, one-use consent and withdrawal",
    'staff-automation.4': "only measured pilot may approve. Human sample check is role scoped, single-use and audited. A hidden result pauses its own scope",
    'staff-bulk.0': "all localized default prompts and examples match the browser planner without a network call",
    'staff-bulk.10': "D1 rolls back all rows and effects on failure, preserving an authenticated retry",
    'staff-bulk.4': "UTF-8 BOM upload, multiline escaped values, canonical locale, permission checks, CSRF and encrypted previews",
    'staff-bulk.6': "the full limit publishes exactly once under replay with one revision, unique alias and audit per row",
    'staff-cases.0': "report visibility, encrypted payload binding, queue priorities and private assignment links follow current language grants",
    'staff-cases.1': "a report hides the public projection exactly once and the original reviewer steps aside for a qualified appeal reviewer",
    'staff-grants.0': "setup is private across all locales, consumes one replacement invitation and never creates a grant",
    'staff-grants.3': "staff candidate lookup is POST-only with independent, private paging and a small result set",
    'staff-grants.4': "only current admins may grant and revoke, with an eligible independent target and a fresh challenge",
    'staff-grants.7': "admin promotion and removal re-evaluate existing sessions and last grant loss also cancels pending reset",
    'staff-growth.0': "accepts an exact public canonical, encrypts preview, rechecks attestation and grants, and writes a single audit per claim",
    'staff-growth.8': "replacing AdSense keeps search counts, resets stale denominators and does not turn traffic into indexing proof",
    'staff-growth.2': "monthly imports, observations, detail and export require administration and fresh MFA for mutations",
    'staff-growth.5': "visibility ranks within window, never misattributes delivery, and distinguishes unknown Google inspections from zero",
    'staff-participation.0': "workspace filters and pagination are scoped to active language grants, and reject malformed queries",
    'staff-participation.1': "an approval is granted once under contention and retries cannot change the decision",
    'staff-participation.3': "continuation publication, masking and restoration update public time and issue one discoverability event each",
    'staff-profile.0': "only active admins see localized profile controls and fresh MFA is required before any change",
    'staff-profile.1': "two tabs cannot overwrite each other, audit is redacted and grants are rechecked",
    'staff-profile.2': "password policy, current credential and confirmation are mandatory, then all sessions and pending codes expire",
    'staff-profile.3': "email verification is bound to delivery, session and current password, and cannot be replayed",
    'staff-queue.0': "the queue separates pending revisions, published copies, closed decisions and withdrawal across grants",
    'staff-queue.2': "private search keeps literal title, numeric ID and public ID matching, bound to this login through MFA renewal",
    'staff-queue.4': "a claim is atomic, is replay-safe, and may only be released by its owner or an administrator",
    'staff-settings.0': "admin-only localized settings require CSRF, recent MFA and a current admin grant",
    'staff-settings.2': "concurrent settings saves report conflicts, preserve the winner, and roll back on failed audit",
    'staff-settings.6': "story rechecks reject revoked consent, changed settings, moderation, open forms and owners",
    'staff-settings.7': "signed feed selects the actual order and page, rejects tampering and revalidates the whole page",
    'staff-settings.feed': "feed signature checks precede ad consent and eligibility on every locale",
    'staff-stories.10': "terminal erasure needs a fresh confirmed administrator and clears ownership, published and private text once",
    'staff-stories.2': "pending content stays private and an approval is atomic across parallel submissions and languages",
    'staff-stories.7': "editorial subtopic decisions preserve immutable author choice and do not imply advertising consent",
    'staff-stories.8': "ad approval is independent, scoped to visible content and invalidated by a new edition",
    'staff-workspace.1': "private audit pages have one heading, localized navigation and bounded rows",
    'staff-write.0': "moderator publishes directly only in assigned languages with explicit 18+ declaration and a unique alias per item",
    'staff-write.1': "calendar encrypts until due and concurrent scheduler invocations publish once",
    'staff-write.2': "calendar rejects invalid dates, cancellation and grant revocation clear all unpublished data",
    'transfer.0': "no previous accounts means no transfer link or public registration",
    'transfer.1': "a PHP bcrypt proof rotates only current guest access and a confirmed code moves only its selected item",
    'transfer.2': "two browsers confirming concurrently cannot transfer or rotate a credential twice",
    'write.0': "localized composer, category inference, rules, and opt-in draft hooks for every interface",
    'write.1': "one private pending revision with a separate language, alias, recovery secret and owner",
    'write.6': "owner-only edits are immutable, versioned and pending, even when two tabs post at once",
}

# Name(s), acceptance ID, Worker registration, scenario IDs, expected business effect.
# Laravel observations below stay anonymous. Sessions, CSRF and throttle writes
# are deliberately outside the expected business-effect column.
CONTRACTS = [
    ('ready', 'OPS-07', 'probes.tsx', 'scheduler.0', 'read/no domain mutation expected'),
    ('scheduler-health', 'OPS-01', 'probes.tsx', 'scheduler.0', 'read/no domain mutation expected'),
    ('up', 'OPS-01', 'probes.tsx', 'scheduler.0', 'read/no domain mutation expected'),
    ('admin.preview admin.placeholder', 'UI-01', 'probes.tsx', 'scheduler.0', 'read/no domain mutation expected'),
    ('storage.local storage.local.upload', 'BAS-01', 'probes.tsx', 'scheduler.0', 'read/no domain mutation expected'),
    ('ads.txt', 'ADV-04', 'discovery.ts', 'discovery.0', 'read/no domain mutation expected'),
    ('robots', 'SEO-09', 'discovery.ts', 'discovery.0', 'read/no domain mutation expected'),
    ('indexnow.key', 'SEO-12', 'discovery.ts', 'discovery.0', 'read/no domain mutation expected'),
    ('topic.legacy', 'SEO-08', 'discovery.ts', 'discovery.0', 'read/no domain mutation expected'),
    ('root', 'LOC-01', 'locale.ts', 'reader.0', 'read/no domain mutation expected'),
    ('locale.select', 'LOC-01', 'locale.ts', 'reader.1', 'locale cookie'),
    ('sitemap.index sitemap.part sitemap.locale sitemap.locale.page', 'SEO-06', 'sitemap.ts', 'sitemap.2', 'read/no domain mutation expected'),
    ('home', 'UI-02', 'index.tsx', '-', 'read/no domain mutation expected'),
    ('topic.show', 'SEO-16', 'index.tsx', '-', 'read/no domain mutation expected'),
    ('subtopic.show', 'DISC-04', 'index.tsx', '-', 'read/no domain mutation expected'),
    ('confessions.public', 'SEO-01', 'detail.tsx', 'detail.0', 'read counter only after consent'),
    ('fiction', 'SEO-18', 'locale.ts', '-', 'read/no domain mutation expected'),
    ('my.index confessions.device', 'OWN-06', 'device.tsx', 'reader.3', 'read/no domain mutation expected'),
    ('confessions.device.forget', 'OWN-07', 'device.tsx', 'device-privacy.0', 'revoke browser ownership and staff session'),
    ('confessions.status', 'OWN-06', 'device.tsx', 'reader.3', 'read/no domain mutation expected'),
    ('confessions.create', 'OWN-01', 'write.tsx', 'write.0', 'read/no domain mutation expected'),
    ('confessions.store', 'OWN-01', 'write.tsx', 'write.1', 'pending revision and ownership'),
    ('confessions.recovery.lookup', 'OWN-03', 'device.tsx', 'reader.9', 'rotate owner proof on success'),
    ('confessions.recovery.form', 'OWN-01', 'device.tsx', 'ownership.0', 'read/no domain mutation expected'),
    ('confessions.recovery', 'OWN-03', 'device.tsx', 'ownership.0', 'rotate owner proof on success'),
    ('confessions.revise', 'MOD-01', 'write.tsx', 'write.6', 'immutable pending revision'),
    ('confessions.withdraw', 'OWN-09', 'device.tsx', 'reader.3', 'withdraw public projection'),
    ('confessions.republish', 'OWN-09', 'device.tsx', 'reader.3', 'pending review only'),
    ('confessions.reviews', 'MOD-03', 'device.tsx', 'reader.3', 'update discussion status'),
    ('legacy.start', 'OWN-02', 'transfer.tsx', 'transfer.0', 'read/no domain mutation expected'),
    ('legacy.verify', 'OWN-02', 'transfer.tsx', 'transfer.1', 'temporary transfer authorization'),
    ('legacy.select', 'OWN-02', 'transfer.tsx', 'transfer.1', 'issue one-time selection'),
    ('legacy.confirm', 'OWN-02', 'transfer.tsx', 'transfer.2', 'transfer single ownership and rotate proof'),
    ('legacy.exit', 'OWN-02', 'transfer.tsx', 'transfer.2', 'end temporary authorization'),
    ('appeals.create', 'MOD-02', 'appeal.tsx', 'appeal.0', 'read/no domain mutation expected'),
    ('appeals.store', 'MOD-02', 'appeal.tsx', 'appeal.1', 'one encrypted pending appeal'),
    ('reports.create', 'MOD-02', 'report.tsx', 'report.0', 'read/no domain mutation expected'),
    ('reports.legal.create', 'MOD-02', 'report.tsx', 'report.1', 'read/no domain mutation expected'),
    ('reports.store', 'MOD-02', 'report.tsx', 'report.0', 'deduplicated report group and submission'),
    ('publisher.page', 'UI-44', 'legal.tsx', 'legal.1', 'read/no domain mutation expected'),
    ('legal.page', 'UI-05', 'legal.tsx', 'legal.0', 'read/no domain mutation expected'),
    ('confessions.ad-check', 'ADV-07', 'ads-check.tsx', 'staff-settings.6', 'read/no domain mutation expected'),
    ('feed.ad-check', 'ADV-08', 'ads-check.tsx', 'staff-settings.7,staff-settings.feed', 'read/no domain mutation expected'),
    ('external-consent.update', 'ADV-10', 'consent.tsx', 'consent.0', 'external consent preferences'),
    ('external-consent.check', 'ADV-10', 'consent.tsx', 'consent.0', 'read/no domain mutation expected'),
    ('reader-consent.update', 'READ-04', 'consent.tsx', 'consent.0', 'read consent preference'),
    ('pwa.manifest', 'PWA-02', 'index.tsx', '-', 'read/no domain mutation expected'),
    ('search', 'SEARCH-01', 'search-page.tsx', '-', 'read/no domain mutation expected'),
    ('confessions.support', 'DISC-01', 'support.tsx', 'reader.2', 'deduplicated support state'),
    ('confessions.supported', 'DISC-01', 'support.tsx', 'reader.2', 'read/no domain mutation expected'),
    ('confessions.comments.create', 'UI-10', 'comment.tsx', 'detail.form', 'read/no domain mutation expected'),
    ('confessions.comments.store', 'OWN-10', 'comment.tsx', 'detail.3', 'pending comment and rotating recovery proof'),
    ('confessions.comments.reaction', 'OWN-05', 'comment.tsx', 'detail.4', 'idempotent reaction'),
    ('confessions.comment.response', 'OWN-10', 'comment.tsx', 'detail.6', 'pending author reply'),
    ('confessions.continuations.store', 'MOD-03', 'comment.tsx', 'detail.5', 'pending continuation'),
    ('participation.comment.status', 'OWN-10', 'comment.tsx', 'reader.7', 'read/no domain mutation expected'),
    ('participation.comment.recovery.form', 'OWN-10', 'comment.tsx', 'detail.form', 'read/no domain mutation expected'),
    ('participation.comment.recovery', 'OWN-10', 'comment.tsx', 'detail.3', 'rotate comment proof'),
    ('participation.comment.withdraw', 'OWN-10', 'comment.tsx', 'reader.8', 'withdraw and mask replies'),
    ('moderation.login', 'MOD-19', 'staff-auth.tsx', 'staff-auth.0', 'read/no domain mutation expected'),
    ('moderation.login.submit', 'MOD-19', 'staff-auth.tsx', 'staff-auth.1,staff-auth.2', 'password challenge or denial'),
    ('moderation.logout', 'ACC-06', 'staff-auth.tsx', 'staff-auth.5', 'revoke staff session'),
    ('moderation.mfa.enroll', 'UI-31', 'staff-auth.tsx', 'staff-auth.2', 'initiate enrollment'),
    ('moderation.mfa.confirm', 'UI-31', 'staff-auth.tsx', 'staff-auth.2', 'confirm single MFA enrollment'),
    ('moderation.mfa.challenge', 'MOD-17', 'staff-auth.tsx', 'staff-auth.2', 'read/no domain mutation expected'),
    ('moderation.mfa.verify', 'MOD-17', 'staff-auth.tsx', 'staff-auth.3', 'rotate staff session and consume proof'),
    ('moderation.setup', 'OPS-04', 'staff-grants.tsx', 'staff-grants.0', 'read/no domain mutation expected'),
    ('moderation.setup.store', 'OPS-04', 'staff-grants.tsx', 'staff-grants.0', 'consume invite and set credentials without grant'),
    ('moderation.grants', 'MOD-07', 'staff-grants.tsx', 'staff-grants.7', 'read/no domain mutation expected'),
    ('moderation.grants.search', 'MOD-07', 'staff-grants.tsx', 'staff-grants.3', 'read/no domain mutation expected'),
    ('moderation.grants.store', 'MOD-07', 'staff-grants.tsx', 'staff-grants.4', 'grant active role in scope'),
    ('moderation.grants.revoke', 'MOD-07', 'staff-grants.tsx', 'staff-grants.4', 'revoke active grant and audit'),
    ('moderation.profile', 'MOD-12', 'staff-profile.tsx', 'staff-profile.0', 'read/no domain mutation expected'),
    ('moderation.profile.name', 'MOD-12', 'staff-profile.tsx', 'staff-profile.1', 'versioned display name'),
    ('moderation.profile.password', 'MOD-12', 'staff-profile.tsx', 'staff-profile.2', 'replace hash and revoke sessions'),
    ('moderation.profile.email', 'MOD-12', 'staff-profile.tsx', 'staff-profile.3', 'email challenge and synthetic delivery'),
    ('moderation.profile.email.confirm', 'MOD-12', 'staff-profile.tsx', 'staff-profile.3', 'consume challenge and revoke sessions'),
    ('moderation.queue', 'MOD-10', 'staff-queue.tsx', 'staff-queue.0', 'read/no domain mutation expected'),
    ('moderation.queue.search', 'MOD-10', 'staff-queue.tsx', 'staff-queue.2', 'read/no domain mutation expected'),
    ('moderation.assignment', 'MOD-11', 'staff-queue.tsx', 'staff-queue.4', 'guarded claim or release'),
    ('moderation.show', 'MOD-14', 'staff-stories.tsx', 'staff-stories.2', 'read/no domain mutation expected'),
    ('moderation.decide', 'MOD-14', 'staff-stories.tsx', 'staff-stories.2,staff-stories.10', 'set decision and visible revision with audit'),
    ('moderation.subtopic', 'DISC-04', 'staff-stories.tsx', 'staff-stories.7', 'editorial subtopic without overwriting author choice'),
    ('moderation.confessions.ads', 'ADV-05', 'staff-stories.tsx', 'staff-stories.8', 'independent ad decision'),
    ('moderation.participation', 'MOD-03', 'staff-participation.tsx', 'staff-participation.0', 'read/no domain mutation expected'),
    ('moderation.participation.decide', 'MOD-03', 'staff-participation.tsx', 'staff-participation.1,staff-participation.3', 'versioned visibility and decision'),
    ('moderation.reports moderation.reports.show', 'MOD-02', 'staff-cases.tsx', 'staff-cases.0', 'read/no domain mutation expected'),
    ('moderation.reports.decide', 'MOD-02', 'staff-cases.tsx', 'staff-cases.1', 'resolve report and apply guarded visibility'),
    ('moderation.appeals moderation.appeals.show', 'MOD-02', 'staff-cases.tsx', 'staff-cases.1', 'read/no domain mutation expected'),
    ('moderation.appeals.decide', 'MOD-02', 'staff-cases.tsx', 'staff-cases.1', 'independent review and restore or closure'),
    ('moderation.confessions.create', 'MOD-07', 'staff-write.tsx', 'staff-write.0', 'read/no domain mutation expected'),
    ('moderation.confessions.store', 'MOD-07', 'staff-write.tsx', 'staff-write.0', 'directly publish authenticated revision'),
    ('moderation.calendar', 'MOD-16', 'staff-write.tsx', 'staff-write.1', 'read/no domain mutation expected'),
    ('moderation.calendar.store', 'MOD-16', 'staff-write.tsx', 'staff-write.1', 'encrypted calendar item'),
    ('moderation.calendar.cancel', 'MOD-16', 'staff-write.tsx', 'staff-write.2', 'cancel pending entry and clear payload'),
    ('moderation.bulk.create', 'MOD-09', 'staff-bulk.tsx', 'staff-bulk.0', 'read/no domain mutation expected'),
    ('moderation.bulk.preview', 'MOD-09', 'staff-bulk.tsx', 'staff-bulk.4', 'encrypted browser-bound preview'),
    ('moderation.bulk.publish', 'MOD-09', 'staff-bulk.tsx', 'staff-bulk.6,staff-bulk.10', 'atomic batch or rollback'),
    ('moderation.settings', 'ADV-04', 'staff-settings.tsx', 'staff-settings.0', 'read/no domain mutation expected'),
    ('moderation.settings.update', 'ADV-06', 'staff-settings.tsx', 'staff-settings.2', 'versioned settings and audit'),
    ('moderation.automation', 'AI-01', 'staff-automation.tsx', 'staff-automation.1', 'read/no domain mutation expected'),
    ('moderation.automation.rule', 'AI-01', 'staff-automation.tsx', 'staff-automation.1', 'versioned generation target'),
    ('moderation.automation.settings', 'AI-09', 'staff-automation.tsx', 'staff-automation.1', 'gated simulation settings only'),
    ('moderation.automation.draft', 'AI-02', 'staff-automation.tsx', 'staff-automation.2', 'editorial draft decision'),
    ('moderation.automation.sample', 'AI-03', 'staff-automation.tsx', 'staff-automation.4', 'one-use quality review'),
    ('moderation.growth', 'SEO-10', 'staff-growth.tsx', 'staff-growth.5', 'read/no domain mutation expected'),
    ('moderation.growth.import', 'ADV-05', 'staff-growth.tsx', 'staff-growth.8', 'monthly observations by source'),
    ('moderation.growth.evidence.export', 'SEO-21', 'staff-growth.tsx', 'staff-growth.0,staff-growth.2', 'read/no domain mutation expected'),
    ('moderation.growth.evidence.preview', 'SEO-21', 'staff-growth.tsx', 'staff-growth.0', 'encrypted evidence preview'),
    ('moderation.growth.evidence.confirm', 'SEO-21', 'staff-growth.tsx', 'staff-growth.0', 'guarded evidence import'),
    ('moderation.audit', 'OPS-08', 'staff.tsx', 'staff-workspace.1', 'read/no domain mutation expected'),
]

# Pick reproducible checks that run in both the short and extended oracle.
# The complete crawl includes further invalid pages and every subtopic.
ORACLE = {
    'home': '/{l}', 'topic.show': '/{l}/topics/family',
    'subtopic.show': '/{l}/topics/family/mother',
    'confessions.public': '/{l}/confession/{story}', 'search': '/{l}/search',
    'pwa.manifest': '/{l}/manifest.webmanifest', 'sitemap.index': '/sitemap.xml',
    'sitemap.part': '/sitemap-{l}-1.xml', 'sitemap.locale': '/{l}/sitemap.xml',
    'sitemap.locale.page': '/{l}/sitemap-1.xml', 'fiction': '/{l}/fiction',
    'my.index': '/{l}/my', 'confessions.device': '/{l}/my/device',
    'confessions.create': '/{l}/write', 'confessions.supported': '/{l}/supported',
    'legal.page': '/{l}/legal/{page}',
    'publisher.page': '/{l}/{page}',
}
LEGAL = ('terms', 'community', 'privacy', 'cookies', 'illegal_content', 'data_request', 'operator')


@lru_cache(None)
def source(relative):
    path = ROOT / 'cloudflare' / relative
    if not path.is_file():
        raise ValueError('Missing Worker source: '+relative)
    return path.read_text()


def contracts():
    items = {}
    parity = source('tests/parity.test.ts')
    if not re.search(r'test\.each\(requests\)\(\s*"\$method \$path"', parity):
        raise ValueError('Missing PHP HTTP comparator')
    for group, aid, src, test_ids, effect in CONTRACTS:
        checks = []
        for test_id in test_ids.split(','):
            if test_id == '-':
                continue
            suite = 'tests/'+test_id.split('.')[0]+'.test.ts'
            title = TESTS[test_id]
            marker = r'\btest\(\s*'+re.escape(json.dumps(title, ensure_ascii=False))+r'\s*,'
            if len(re.findall(marker, source(suite))) != 1:
                raise ValueError('Missing or ambiguous Worker test: '+suite+' '+test_id)
            checks.append((test_id, suite, title))
        for name in group.split():
            if name in items or not (checks or name in ORACLE):
                raise ValueError('Duplicate or untested route: '+name)
            items[name] = (aid, src, checks, effect)
    return items


def plan(method, name, policy):
    aid, src, checks, effect = policy
    if not re.search(r'\.(?:'+method.lower()+r'|on)\(\s*(?:"|[a-zA-Z_]|\[)', source('src/'+src)):
        raise ValueError('Missing '+method+' registration marker in '+src)
    selected = list(checks)
    expected = [(suite, title) for _, suite, title in checks]
    if name in ORACLE:
        suite = 'tests/parity.test.ts'
        pattern = method+' '+ORACLE[name]
        selected.append(('oracle.'+method+'.'+name, suite, pattern))
        pages = {'legal.page': LEGAL, 'publisher.page': ('about', 'contact', 'editorial-policy')}.get(name, ('',))
        paths = {pattern.format(l=l['segment'], story=uid(i*13+1), page=page)
                 for i, l in enumerate(LOCALES) for page in pages}
        expected.extend((suite, path) for path in sorted(paths))
    scope_id = ('PHP/Worker selected HTTP cases' if name in ORACLE or src == 'discovery.ts'
                else 'Worker synthetic scenario only')
    return dict(acceptance=aid, handler=src, scope=scope_id, expected_effect=effect,
                scenario_id='|'.join(t[0] for t in selected),
                worker_test='|'.join(dict.fromkeys(t[1] for t in selected)),
                scenario=' | '.join(t[2] for t in selected), expected=expected)


def http_titles(cases):
    """Recover Vitest's truncated $path titles only when the entire ordered matrix matches."""
    titles = [case['title'] for case in cases if case['title'].startswith(('GET /', 'POST /'))]
    # The comparator uses shuffle:false, concurrent:false. Never match an
    # individual story by its abbreviated UUID or by a prefix alone.
    if not titles:
        return None
    for options in ([], ['--full']):
        raw = subprocess.check_output([sys.executable, '-B', 'scripts/oracle.py', *options],
                                      cwd=ROOT/'cloudflare')
        requests = json.loads(raw)['requests']
        if len(requests) != len(titles):
            continue
        exact = []
        for row, title in zip(requests, titles):
            value = row['path']
            full = row['method']+' '+value
            # Vitest's default truncation applies to each template variable.
            shortened = row['method']+' '+value[:39]+'…' if len(value) > 40 else full
            if title not in (full, shortened):
                raise ValueError('Unexpected HTTP test order or selector')
            exact.append(full)
        if len(set(exact)) != len(exact):
            raise ValueError('Duplicate HTTP probe identifiers')
        return iter(exact)
    raise ValueError('Incomplete HTTP comparator results')


def observed(path):
    """Only match names of known tests. Never emit Vitest errors, paths, titles or log output."""
    data = json.loads(path.read_text())
    outcomes = {}
    for suite in data['testResults']:
        key = Path(suite['name']).resolve()
        if key.parent != (ROOT/'cloudflare/tests').resolve():
            continue
        cases = suite['assertionResults']
        expanded = http_titles(cases) if key.name == 'parity.test.ts' else None
        for case in cases:
            title = case['title']
            if expanded and title.startswith(('GET /', 'POST /')):
                title = next(expanded)
            if key.name != 'parity.test.ts' and title not in TESTS.values():
                continue
            pair = ('tests/'+key.name, title)
            if pair in outcomes:
                raise ValueError('Duplicate test result in '+key.name)
            status = case['status']
            outcomes[pair] = ('FAIL' if status == 'failed' or suite['status'] == 'failed'
                              else 'PASS' if status == 'passed' and suite['status'] == 'passed'
                              else 'NOT RUN')
    return outcomes, data.get('success') is True


def execution(plan_id, item, outcomes):
    if not item['expected']:
        raise ValueError('No scenario assigned to '+plan_id)
    counts = Counter(outcomes.get(pair, 'NOT RUN') for pair in item['expected'])
    result = ('FAIL' if counts['FAIL'] else 'NOT RUN' if counts['NOT RUN'] else 'PASS')
    return dict(id=plan_id, scenarios=item['scenario_id'].split('|'), scope=item['scope'],
                expected=len(item['expected']), passed=counts['PASS'], failed=counts['FAIL'],
                not_run=counts['NOT RUN'], result=result)


def entries(plans):
    raw = (ROOT / 'routes/web.php').read_text()
    routes = route_list()
    paths = ['bootstrap/app.php', 'routes/web.php', 'routes/console.php', 'spec/*.json',
             'database/migrations/*.php', 'app/Http/**/*.php', 'resources/views/**/*.blade.php',
             'public/**/*', 'resources/js/**/*', 'resources/lang/**/*']
    tracked = set(subprocess.check_output(['git','ls-files'],cwd=ROOT,text=True).splitlines())
    files = {pattern: sorted(p.relative_to(ROOT).as_posix() for p in ROOT.glob(pattern)
                             if p.is_file() and p.relative_to(ROOT).as_posix() in tracked)
             for pattern in paths}
    calls = []
    for directory in ['app','database','routes']:
        for p in sorted((ROOT/directory).rglob('*.php')):
            for n,line in enumerate(p.read_text().splitlines(),1):
                for method in re.findall(r'(DB::transaction|lockForUpdate|Cache::lock)\s*\(',line):
                    calls.append([p.relative_to(ROOT).as_posix(), n, method])
    cron = [re.split(r'\s+Next Due:', line)[0].rstrip(' .') for line in
            laravel('artisan','schedule:list','--no-ansi').splitlines() if 'lavbe:' in line]
    for route in routes:
        route['dynamic'] = '{' in route['uri']
        route['environment'] = 'local/testing' if route['name']=='admin.preview' else (
            'framework-config' if (route['name'] or '').startswith('storage.') else 'web')
    baseline = dict(definitions=dict(Counter(re.findall(r'Route::(get|post|match)\(',raw))),
                    runtime_routes=len(routes),routes=routes,files=files,schedule=cron,transactions=calls)
    yield 'inventory.json', json.dumps(baseline, ensure_ascii=False,indent=2)+'\n'
    stream = io.StringIO()
    writer = csv.writer(stream,lineterminator='\n')
    writer.writerow(['acceptance','method','path','name','role','probe','middleware','status','redirect','response',
                     'cookies','cache','seo','db_effect','handler','test_id','result',
                     'scope','worker_test','scenario_id','scenario','expected_effect','checks'])
    ids = (ROOT/'docs/delivery/acceptance.md').read_text()
    probes = reference(samples(routes))
    policies = contracts()
    for route in routes:
        name = route['name'] or route['uri']
        if name not in policies:
            raise ValueError('Missing Worker contract for '+name)
        for method in route['method'].split('|'):
            if method == 'HEAD':
                continue
            probe_id = method+'-'+name
            sample = probes[probe_id]
            if sample['route'] != route['name'] or probe_id in plans:
                raise ValueError('Invalid Laravel probe: '+probe_id)
            item = plan(method, name, policies[name])
            plans[probe_id] = item
            if '| '+item['acceptance']+' |' not in ids:
                raise ValueError(name+' missing acceptance ID')
            writer.writerow([item['acceptance'],method,'/'+route['uri'].lstrip('/'),name,scope(route),'guest/no fields',
                             '|'.join(m.rsplit('\\',1)[-1] for m in route['middleware']),
                             *[sample[k] for k in ('status','redirect','response','cookies','cache','seo','db_effect')],
                             item['handler'],probe_id,'PLANNED',item['scope'],item['worker_test'],item['scenario_id'],
                             item['scenario'],item['expected_effect'],len(item['expected'])])
    if set(policies) != {r['name'] or r['uri'] for r in routes}:
        raise ValueError('Removed route still in Worker contract')
    yield 'parity.csv', stream.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Verify tracked contracts without rewriting them')
    parser.add_argument('--results', type=Path, help='Local Vitest JSON input, never commit this file')
    parser.add_argument('--report', type=Path, help='Separate public aggregate scenario result JSON')
    args = parser.parse_args()
    if bool(args.results) != bool(args.report):
        parser.error('--results and --report must be used together')
    plans = {}
    for name, body in entries(plans):
        path = OUT/name
        if args.check:
            if not path.exists() or path.read_text() != body:
                raise SystemExit('Inventory drift: '+name)
        else:
            path.write_text(body)
        print(name,len(body.splitlines()))
    if args.results:
        if (args.report.suffix != '.json' or args.report.resolve() in
                {args.results.resolve(), (OUT/'inventory.json').resolve()}):
            parser.error('Use a separate JSON report path')
        outcomes, success = observed(args.results)
        rows = [execution(key, value, outcomes) for key, value in plans.items()]
        summary = dict(Counter(row['result'] for row in rows))
        report = dict(scope='Selected synthetic scenarios only, not endpoint equivalence',
                      vitest_success=success, routes=len(rows), summary=summary, checks=rows)
        args.report.write_text(json.dumps(report, indent=2, ensure_ascii=False)+'\n')
        print('Worker scenarios by route', summary)
        if not success or summary.get('PASS') != len(rows):
            raise SystemExit('Worker scenario evidence is incomplete or failed')


if __name__ == '__main__':
    main()
