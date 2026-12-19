<?php

namespace App\Support\Moderation;

use App\Models\User;
use Illuminate\Database\Eloquent\Builder as ModelQuery;
use Illuminate\Database\Query\Builder as Query;

final readonly class WorkspaceAssignment
{
    private function __construct(
        public string $value,
        public array $options,
        private ?int $assignee,
    ) {}

    public static function for(User $actor, bool $admin, mixed $value): self
    {
        $options = [
            'all' => __('moderation.assignment_all'),
            'mine' => __('moderation.assignment_mine'),
            'unassigned' => __('moderation.assignment_unassigned'),
        ];
        if ($admin) {
            // An open case can still belong to a colleague whose grant expired.
            $members = User::query()->has('moderatorGrants')->whereKeyNot($actor->id)
                ->orderBy('name')->orderBy('id')->pluck('name', 'id');
            foreach ($members as $id => $name) {
                $options['staff-'.$id] = $name.' #'.$id;
            }
        }
        $value ??= 'all';
        abort_unless(is_string($value) && isset($options[$value]), 404);

        return new self($value, $options, match ($value) {
            'all', 'unassigned' => null,
            'mine' => $actor->id,
            default => (int) substr($value, strlen('staff-')),
        });
    }

    public function apply(Query|ModelQuery $query, string $column = 'staff_assignee_id'): void
    {
        if ($this->value !== 'all') {
            $query->where($column, $this->assignee);
        }
    }
}
