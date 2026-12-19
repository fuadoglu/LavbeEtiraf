@props(['reads', 'comments', 'supports', 'showZero' => false, 'commentsHref' => null])

@php
    $stats = [
        ['icon' => 'eye', 'label' => 'participation.unique_reads', 'value' => $reads],
        ['icon' => 'message-circle', 'label' => 'participation.public_comments', 'value' => $comments, 'href' => $commentsHref],
        ['icon' => 'heart', 'label' => 'participation.support_count', 'value' => $supports],
    ];
@endphp

<div {{ $attributes->class('story-stats') }}>
    @foreach($stats as $stat)
        @if($showZero || $stat['value'] > 0)
            @php($count = number_format((int) $stat['value']))
            @if($stat['href'] ?? null)
                <a class="story-stat story-stat-link" href="{{ $stat['href'] }}" aria-label="{{ __($stat['label'], ['count' => $count]) }}">
                    <x-icon :name="$stat['icon']" class="icon-small" /><span aria-hidden="true">{{ $count }}</span>
                </a>
            @else
                <span class="story-stat" role="img" aria-label="{{ __($stat['label'], ['count' => $count]) }}" @if($stat['icon'] === 'heart') data-support-stat @endif>
                    <x-icon :name="$stat['icon']" class="icon-small" /><span aria-hidden="true">{{ $count }}</span>
                </span>
            @endif
        @endif
    @endforeach
</div>
