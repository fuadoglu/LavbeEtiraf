@props(['body'])

<div class="confession-body">
    @foreach(preg_split('/\n(?:\h*\n)+/u', trim(str_replace(["\r\n", "\r"], "\n", $body)), -1, PREG_SPLIT_NO_EMPTY) as $paragraph)
        <p>{!! nl2br(e($paragraph)) !!}</p>
    @endforeach
</div>
