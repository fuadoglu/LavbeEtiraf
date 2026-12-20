<?php

namespace App\Support\Moderation;

use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\Subtopics;
use App\Support\Search\EvidenceReport;
use Illuminate\Routing\Route;

final class StaffDestination
{
    public const SESSION_KEY = 'moderator.mfa_return';

    public const SEARCH_SCOPE = 'moderator.search_scope';

    public const AUDIT_TYPES = [
        'confession', 'comment', 'continuation', 'response', 'report_group', 'appeal',
        'moderator_grant', 'site_setting', 'staff_bulk_import', 'staff_profile', 'production_rule', 'production_task', 'calendar',
    ];

    public const AUDIT_TARGET = '/^(?:[1-9][0-9]{0,18}|[0-9a-f-]{36}|integrations|automation|growth_ads|growth_search)$/Di';

    private const GET_ROUTES = [
        'moderation.queue', 'moderation.participation', 'moderation.reports', 'moderation.reports.show',
        'moderation.appeals', 'moderation.appeals.show', 'moderation.grants', 'moderation.audit',
        'moderation.show', 'moderation.profile', 'moderation.settings', 'moderation.growth',
        'moderation.confessions.create', 'moderation.calendar', 'moderation.bulk.create', 'moderation.automation',
    ];

    private const ACTION_DESTINATIONS = [
        'moderation.automation.rule' => 'moderation.automation',
        'moderation.automation.settings' => 'moderation.automation',
        'moderation.automation.draft' => 'moderation.automation',
        'moderation.automation.sample' => 'moderation.automation',
        'moderation.queue.search' => 'moderation.queue',
        'moderation.calendar.store' => 'moderation.calendar',
        'moderation.calendar.cancel' => 'moderation.calendar',
        'moderation.confessions.store' => 'moderation.confessions.create',
        'moderation.bulk.preview' => 'moderation.bulk.create',
        'moderation.bulk.publish' => 'moderation.bulk.create',
        'moderation.subtopic' => 'moderation.show',
        'moderation.decide' => 'moderation.show',
        'moderation.confessions.ads' => 'moderation.show',
        'moderation.reports.decide' => 'moderation.reports.show',
        'moderation.appeals.decide' => 'moderation.appeals.show',
        'moderation.participation.decide' => 'moderation.participation',
        'moderation.grants.search' => 'moderation.grants',
        'moderation.grants.store' => 'moderation.grants',
        'moderation.grants.revoke' => 'moderation.grants',
        'moderation.growth.import' => 'moderation.growth',
        'moderation.growth.evidence.preview' => 'moderation.growth',
        'moderation.growth.evidence.confirm' => 'moderation.growth',
        'moderation.growth.evidence.export' => 'moderation.growth',
        'moderation.settings.update' => 'moderation.settings',
        'moderation.profile.name' => 'moderation.profile',
        'moderation.profile.password' => 'moderation.profile',
        'moderation.profile.email' => 'moderation.profile',
        'moderation.profile.email.confirm' => 'moderation.profile',
    ];

    public static function url(Route $source, string $locale, array $query, bool $action = false): ?string
    {
        $name = $source->getName();
        if ($action) {
            if ($name === 'moderation.automation.settings') {
                $query['section'] = 'settings';
            }
            $name = self::ACTION_DESTINATIONS[$name] ?? 'moderation.queue';
        } elseif (! in_array($name, self::GET_ROUTES, true)) {
            return null;
        }

        $parameter = match ($name) {
            'moderation.show' => 'confessionId',
            'moderation.reports.show' => 'groupId',
            'moderation.appeals.show' => 'appealId',
            default => null,
        };
        $parameters = ['locale' => $locale];
        if ($parameter !== null) {
            $parameters[$parameter] = $source->parameter($parameter);
        }

        return route($name, $parameters + self::safeQuery($name, $query), false);
    }

    public static function safeQuery(string $name, array $query): array
    {
        $states = match ($name) {
            'moderation.queue' => ['review', 'public', 'hidden', 'withdrawn', 'closed', 'ads'],
            'moderation.participation' => ['pending', 'public', 'hidden'],
            'moderation.automation' => ['reserved', 'draft', 'published', 'skipped', 'failed', 'withdrawn', 'expired', 'urgent', 'sample'],
            'moderation.reports', 'moderation.appeals' => ['pending', 'resolved'],
            default => [],
        };
        $safe = [];
        $list = match ($name) {
            'moderation.show' => 'moderation.queue',
            'moderation.reports.show' => 'moderation.reports',
            'moderation.appeals.show' => 'moderation.appeals',
            default => null,
        };
        if ($list && is_array($query['back'] ?? null)) {
            $safe['back'] = self::safeQuery($list, $query['back']);
        }
        if ($name === 'moderation.automation') {
            if (in_array($query['section'] ?? null, ['plan', 'drafts', 'review', 'settings'], true)) {
                $safe['section'] = $query['section'];
            }
            if (in_array($query['kind'] ?? null, ['confession', 'comment'], true)) {
                $safe['kind'] = $query['kind'];
            }
        }
        if ($name === 'moderation.growth' && is_string($query['month'] ?? null) && preg_match('/^[0-9]{4}-(0[1-9]|1[0-2])$/D', $query['month'])) {
            $safe['month'] = $query['month'];
        }
        if (in_array($query['state'] ?? null, $states, true)) {
            $safe['state'] = $query['state'];
        }
        if (in_array($name, ['moderation.queue', 'moderation.reports', 'moderation.appeals'], true)
            && is_string($query['assignment'] ?? null) && preg_match('/^(?:all|mine|unassigned|staff-[1-9][0-9]{0,18})$/D', $query['assignment'])) {
            $safe['assignment'] = $query['assignment'];
        }
        if (in_array($name, ['moderation.queue', 'moderation.reports', 'moderation.appeals', 'moderation.participation', 'moderation.growth', 'moderation.automation'], true) && in_array($query['language'] ?? null, array_column(app(LocaleRegistry::class)->all(), 'code'), true)) {
            $safe['language'] = $query['language'];
        }
        if ($name === 'moderation.growth' && is_string($query['country'] ?? null) && preg_match('/^[A-Z]{3}$/D', $query['country'])) {
            $safe['country'] = $query['country'];
        }
        if ($name === 'moderation.growth') {
            $safe += app(EvidenceReport::class)->sanitize($query) ?? [];
        }
        if (in_array($name, ['moderation.queue', 'moderation.automation'], true) && is_string($query['topic'] ?? null) && app(LocaleRegistry::class)->category($query['topic'])) {
            $safe['topic'] = $query['topic'];
        }
        if ($name === 'moderation.queue' && is_string($query['subtopic'] ?? null)) {
            $parent = app(Subtopics::class)->categoryFor($query['subtopic']);
            if ($parent && in_array($query['topic'] ?? null, [null, '', $parent], true)) {
                $safe['topic'] = $parent;
                $safe['subtopic'] = $query['subtopic'];
            }
        }
        if ($name === 'moderation.reports' && in_array($query['priority'] ?? null, ['urgent', 'legal', 'normal'], true)) {
            $safe['priority'] = $query['priority'];
        }
        if ($name === 'moderation.audit' && in_array($query['type'] ?? null, self::AUDIT_TYPES, true)) {
            $safe['type'] = $query['type'];
        }
        if ($name === 'moderation.audit') {
            foreach (['from' => '/^\d{4}-\d{2}-\d{2}$/D', 'until' => '/^\d{4}-\d{2}-\d{2}$/D',
                'decision' => '/^[a-z_]{1,32}$/D', 'target' => self::AUDIT_TARGET] as $key => $pattern) {
                if (is_string($query[$key] ?? null) && preg_match($pattern, $query[$key])) {
                    $safe[$key] = $query[$key];
                }
            }
        }
        if ($name === 'moderation.participation' && in_array($query['type'] ?? null, ['comment', 'response', 'continuation'], true)) {
            $safe['type'] = $query['type'];
        }
        if ($name === 'moderation.queue' && is_string($query['lookup'] ?? null) && preg_match('/^[a-f0-9]{32}$/D', $query['lookup'])) {
            $safe['lookup'] = $query['lookup'];
        }
        $numbers = match ($name) {
            'moderation.show' => ['revision_id'],
            'moderation.queue' => ['queue_page', 'position'],
            'moderation.automation', 'moderation.calendar' => ['page'],
            'moderation.reports' => ['reports_page'],
            'moderation.reports.show' => ['submissions_page'],
            'moderation.appeals' => ['appeals_page'],
            'moderation.audit' => ['page', 'actor'],
            'moderation.grants' => ['grants_page', 'users_page'],
            'moderation.growth' => ['countries_page'],
            'moderation.participation' => [
                'target', 'page', 'pending_comments_page', 'visible_comments_page', 'pending_continuations_page',
                'visible_continuations_page', 'pending_responses_page', 'visible_responses_page',
            ],
            default => [],
        };
        foreach ($numbers as $key) {
            $value = $query[$key] ?? null;
            if (is_string($value) && ctype_digit($value)
                && filter_var($value, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]) !== false) {
                $safe[$key] = $value;
            }
        }

        return $safe;
    }
}
