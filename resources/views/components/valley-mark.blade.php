@props(['identity'])
{{-- Only the public story UUID determines the scenery. Never correlate a writer across stories. --}}
<span class="valley-mark" data-scene="{{ hexdec(substr(hash('sha256', $identity), 0, 6)) % 9 }}" aria-hidden="true"></span>
