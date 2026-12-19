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

        return new self($title, $body);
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

    /** Reserve exact normalized wording globally and reject similar recent AI texts in this language. */
    public function store(object $task): ?array
    {
        $text = preg_replace('/[^\p{L}\p{N}]+/u', '', mb_strtolower(Normalizer::normalize($this->body, Normalizer::FORM_KC)));
        $fingerprint = hash_hmac('sha256', 'production|'.$text, config('app.key'));
        if (DB::table('ai_production_tasks')->where('fingerprint', $fingerprint)->exists()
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
        $recent = DB::table('ai_production_tasks')->where('locale', $task->locale)->where('kind', $task->kind)
            ->whereNotNull('similarity')->orderByDesc('id')->limit(config('production.recent_comparisons'))->pluck('similarity');
        foreach ($recent as $previous) {
            $distance = 0;
            foreach (unpack('C*', hex2bin($previous) ^ hex2bin($similarity)) as $byte) {
                $distance += substr_count(decbin($byte), '1');
            }
            if ($distance <= 5) {
                return null;
            }
        }

        return compact('fingerprint', 'similarity') + [
            'ciphertext' => Crypt::encryptString(json_encode(['task' => $task->id, 'title' => $this->title, 'body' => $this->body], JSON_THROW_ON_ERROR)),
        ];
    }
}
