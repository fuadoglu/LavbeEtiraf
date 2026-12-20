@props(['groups', 'current', 'locale'])

@foreach($groups as $group)
    <div class="workspace-navigation-group">
        <p>{{ $group['label'] }}</p>
        <ul>
            @foreach($group['items'] as $item)
                <li>
                    <a href="{{ route($item['route'], ['locale' => $item['locale'] ?? $locale] + ($item['query'] ?? [])) }}" @if(in_array($current, $item['active'], true)) aria-current="page" @endif>
                        <span class="workspace-nav-icon"><x-icon :name="$item['icon']" class="icon-small" /></span>
                        <span class="workspace-nav-label">{{ $item['label'] }}</span>
                    </a>
                </li>
            @endforeach
        </ul>
    </div>
@endforeach
