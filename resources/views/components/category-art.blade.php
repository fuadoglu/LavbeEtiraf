@props(['category'])

@foreach(['left', 'right'] as $side)
    <img class="category-sketch category-sketch--{{ $side }}"
         src="{{ Vite::asset('resources/images/category-art/'.$category.'-'.$side.'.webp') }}"
         width="272" height="272" alt="" decoding="async">
@endforeach
