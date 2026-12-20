<form method="post" action="{{ route($retainSearch ? 'search' : 'reader-consent.update', ['locale' => $localeSegment]) }}" class="reader-consent-actions">
    @csrf
    @if($retainSearch)
        <input type="hidden" name="q" value="{{ $query }}">
        <input type="hidden" name="category" value="{{ $category }}">
        <input type="hidden" name="subtopic" value="{{ $subtopic ?? '' }}">
        <input type="hidden" name="page" value="{{ $results->currentPage() }}">
    @else
        <input type="hidden" name="return_to" value="{{ request()->routeIs('home', 'topic.show', 'subtopic.show', 'fiction') ? request()->getRequestUri() : request()->getPathInfo() }}">
    @endif
    <button class="button button-secondary" type="submit" name="choice" value="accept_all">{{ __('consent.allow_all') }}</button>
    <button class="button button-secondary" type="submit" name="choice" value="decline_all">{{ __('consent.decline_all') }}</button>
</form>
