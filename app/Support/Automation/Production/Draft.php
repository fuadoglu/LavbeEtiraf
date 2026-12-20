<?php

namespace App\Support\Automation\Production;

use App\Support\Automation\Review\LocalRisk;
use App\Support\Moderation\BulkImportHistory;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Normalizer;

final class Draft
{
    private function __construct(
        public readonly ?string $title,
        public readonly string $body,
        private readonly ?string $premiseHash,
        private readonly array $signatures,
    ) {}

    public static function validate(object $task, ?array $output): ?self
    {
        if (! is_string($output['body'] ?? null)) {
            return null;
        }
        $story = $task->kind === 'confession';
        $body = trim($output['body']);
        $title = $story && is_string($output['title'] ?? null) ? trim($output['title']) : null;
        if ($body === '' || ($story && (! $title || mb_strlen($title) > config('lavbe.limits.confession_title')))
            || mb_strlen($body) > config('lavbe.limits.'.$task->kind.'_body')
            || (! $story && ! preg_match('/^[^?？]+[?？]$/uD', $body))) {
            return null;
        }

        // Script check is an early rejection, not proof of language or topic.
        $script = match ($task->locale) {
            'ru' => '/\p{Cyrillic}/u', 'ko' => '/\p{Hangul}/u',
            'ja' => '/[\p{Han}\p{Hiragana}\p{Katakana}]/u',
            default => '/\p{Latin}/u',
        };
        foreach (array_filter([$title, $body]) as $text) {
            if (! preg_match($script, $text) || strip_tags($text) !== $text || LocalRisk::reason($text) !== null) {
                return null;
            }
        }
        if (preg_match_all($script, $body) * 2 <= preg_match_all('/\p{L}/u', $body)
            || ($task->locale === 'ja' && ! preg_match('/[\p{Hiragana}\p{Katakana}]/u', $body))) {
            return null;
        }

        // A premise is supplied only on generation. Already encrypted drafts
        // (including old rows) can be reopened without keeping those terms.
        $premise = null;
        $signatures = [];
        if ($story && is_string($output['premise'] ?? null)) {
            $terms = explode(' ', $output['premise']);
            sort($terms, SORT_STRING);
            $premise = self::signature('premise', implode(' ', $terms));
            $signatures = array_map(fn (string $term) => self::signature('premise-term', $term), $terms);
            sort($signatures, SORT_STRING);
        }

        return new self($title, $body, $premise, $signatures);
    }

    public static function read(object $task): ?self
    {
        if ($task->ciphertext === null) {
            return null;
        }
        try {
            $values = json_decode(Crypt::decryptString($task->ciphertext), true, flags: JSON_THROW_ON_ERROR);

            return $values['task'] === $task->id ? self::validate($task, $values) : null;
        } catch (DecryptException|\JsonException) {
            return null;
        }
    }

    private static function normalized(string $text): string
    {
        return preg_replace('/[^\p{L}\p{N}]+/u', '', mb_strtolower(Normalizer::normalize($text, Normalizer::FORM_KC)));
    }

    private static function signature(string $scope, string $text): string
    {
        return hash_hmac('sha256', $scope.'|'.$text, config('app.key'));
    }

    /** Compare across languages without retaining the provider's list of English words. */
    private function repeatedPremise(): bool
    {
        if (! $this->signatures) {
            return false;
        }
        // Keep the short global window even on quiet sites. Also cover a full year of
        // cross-language plots without loading drafts or retaining any plain-text terms.
        $start = now(config('automation.production.timezone'))->subDays(config('production.premise_days') - 1)->toDateString();
        $history = DB::table('ai_production_tasks')->where('kind', 'confession')->whereNotNull('premise_signatures');
        $recent = (clone $history)->orderByDesc('id')->limit(config('production.recent_comparisons'))->pluck('id');
        $candidates = $history->where(fn ($q) => $q->where('day', '>=', $start)->orWhereIn('id', $recent))
            ->select('id', 'premise_signatures')->lazyByIdDesc(500);

        // Map both new and old fingerprints in memory. No premise words or embeddings leave the application.
        $aliases = [];
        foreach (config('premise.concepts') as $group) {
            $concept = self::signature('premise-concept', $group[0]);
            foreach ($group as $term) {
                $aliases[self::signature('premise-term', $term)] = $concept;
            }
        }
        $concepts = static fn (array $signatures) => array_unique(array_map(
            static fn (string $signature) => $aliases[$signature] ?? $signature, $signatures
        ));
        $candidate = $concepts($this->signatures);
        $minimum = (int) config('premise.minimum_shared');
        $threshold = (int) config('premise.dice_percent');
        foreach ($candidates as $entry) {
            $previous = json_decode($entry->premise_signatures, true, flags: JSON_THROW_ON_ERROR);
            // At most one inserted, removed or replaced keyword.
            $common = count(array_intersect($this->signatures, $previous));
            if ($common >= max(count($previous), count($this->signatures)) - 1) {
                return true;
            }

            // Sørensen–Dice similarity over distinct concepts. A repeated alias adds no weight.
            $prior = $concepts($previous);
            $shared = count(array_intersect($candidate, $prior));
            if ($shared >= $minimum && 200 * $shared >= $threshold * (count($candidate) + count($prior))) {
                return true;
            }
        }

        return false;
    }

    /** Reserve normalized wording and plot globally. Compare recent phrasing in this language. */
    public function store(object $task): ?array
    {
        $text = self::normalized($this->body);
        if (preg_match('/(.)\1{9}/u', $text)) {
            return null;
        }
        // Reject filling the requested length by repeating whole sentences.
        $seen = [];
        foreach (preg_split('/[.!?。！？\r\n]+/u', $this->body) as $sentence) {
            $phrase = self::normalized($sentence);
            if (mb_strlen($phrase) >= 16 && isset($seen[$phrase])) {
                return null;
            }
            $seen[$phrase] = true;
        }
        $fingerprint = self::signature('production', $text);
        $title = $this->title === null ? null : self::signature('title', self::normalized($this->title));
        if (DB::table('ai_production_tasks')->where('fingerprint', $fingerprint)
            ->when($title, fn ($query) => $query->orWhere('title_hash', $title))
            ->when($this->premiseHash, fn ($query) => $query->orWhere('premise_hash', $this->premiseHash))->exists()
            || $this->repeatedPremise()
            || ($task->kind === 'confession' && DB::table('bulk_import_rows')
                ->where('fingerprint', BulkImportHistory::fingerprint($task->locale, $this->body))->exists())) {
            return null;
        }
        // A fixed-size SimHash of character shingles also works without word spaces.
        $letters = mb_str_split($text);
        $weights = array_fill(0, 64, 0);
        for ($i = 0; $i < count($letters); $i++) {
            $bits = unpack('C*', hash('xxh3', implode('', array_slice($letters, $i, 4)), true));
            foreach ($weights as $bit => $value) {
                $weights[$bit] += ($bits[1 + intdiv($bit, 8)] & (1 << ($bit % 8))) ? 1 : -1;
            }
        }
        $signature = implode('', array_map(fn ($n) => $n > 0 ? '1' : '0', $weights));
        $similarity = implode('', array_map(fn ($chunk) => dechex(bindec($chunk)), str_split($signature, 4)));
        $span = match ($task->locale) {
            'ja' => 12, 'ko' => 16, default => 24,
        };
        $opening = self::signature('opening', mb_substr($text, 0, $span));
        $ending = self::signature('ending', mb_substr($text, -$span));
        $recent = DB::table('ai_production_tasks')->where('locale', $task->locale)->where('kind', $task->kind)
            ->whereNotNull('similarity')->orderByDesc('id')->limit(config('production.recent_comparisons'))
            ->get(['similarity', 'opening_hash', 'ending_hash']);
        foreach ($recent as $previous) {
            if ($previous->opening_hash === $opening || $previous->ending_hash === $ending) {
                return null;
            }
            $distance = 0;
            foreach (unpack('C*', hex2bin($previous->similarity) ^ hex2bin($similarity)) as $byte) {
                $distance += substr_count(decbin($byte), '1');
            }
            if ($distance <= 5) {
                return null;
            }
        }

        return compact('fingerprint', 'similarity') + [
            'title_hash' => $title, 'premise_hash' => $this->premiseHash,
            'premise_signatures' => $this->signatures ? json_encode($this->signatures, JSON_THROW_ON_ERROR) : null,
            'opening_hash' => $opening, 'ending_hash' => $ending,
            'ciphertext' => Crypt::encryptString(json_encode(['task' => $task->id, 'title' => $this->title, 'body' => $this->body], JSON_THROW_ON_ERROR)),
        ];
    }
}
