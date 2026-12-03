<p>{{ $copy['body'] }}</p>
@foreach($copy['sections'] ?? [] as $section)
    <section class="legal-section">
        @if($inDialog ?? false)
            <h3>{{ $section['heading'] }}</h3>
        @else
            <h2>{{ $section['heading'] }}</h2>
        @endif
        <p>{{ $section['text'] }}</p>
    </section>
@endforeach
