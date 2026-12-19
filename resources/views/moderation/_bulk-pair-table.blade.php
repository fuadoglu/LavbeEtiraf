<table class="workspace-bulk-table">
    <caption>{{ __('bulk_plan.distribution') }}</caption>
    <thead><tr>
        <th scope="col">{{ __('moderation.target_language') }}</th>
        <th scope="col">{{ __('moderation.topic') }}</th>
        <th scope="col">{{ __($verified ? 'bulk_plan.plans_expected' : 'bulk_plan.row_count') }}</th>
        @if($verified)<th scope="col">{{ __('bulk_plan.actual') }}</th>@endif
    </tr></thead>
    <tbody data-bulk-pairs>
        @foreach($pairRows as $pair)
            @php([$language, $topic, $amount] = $pair)
            <tr>
                <td>{{ $languageOptions[$language]['name'] }} <small>{{ $language }}</small></td>
                <td>
                    {{ $topicOptions[$topic]['name'] }} <small>{{ $topic }}</small>
                    @if(isset($pair[3]))
                        <span class="workspace-bulk-child">{{ $topicOptions[$topic]['children'][$pair[3]] ?? __('topics.automatic') }}
                            @if($pair[3] !== '')<small>{{ $pair[3] }}</small>@endif
                        </span>
                    @endif
                </td>
                <td>{{ $amount }}</td>
                @if($verified)<td>{{ $amount }}</td>@endif
            </tr>
        @endforeach
    </tbody>
</table>
