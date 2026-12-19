<?php

return [
    'guide' => 'Format i kolumny CSV',
    'example' => 'Gotowy przykład CSV',
    'format' => 'Użyj UTF-8 i oddziel pola przecinkami. Pola zawierające przecinek, cudzysłów lub znak nowego wiersza ujmij w proste podwójne cudzysłowy. Wewnątrz pola zapisuj każdy taki cudzysłów podwójnie.',
    'sample_title' => 'Uwierzyłam tacie, kiedy powiedział, że wszystko w porządku',
    'sample_body' => 'W niedzielę tata znów sam sięgnął po czajnik. Drżała mu ręka, więc powiedziałam: "Ja naleję". Od miesięcy pytałam, jak się czuje. Dopiero wtedy dotarło do mnie, że nie zaproponowałam pomocy, bo bałam się odpowiedzi.',
    'prompt_title' => 'Polecenie gotowe do skopiowania',
    'prompt_steps' => 'Wybierz języki, kategorie i liczbę tekstów. Jeśli chcesz, dodaj podtematy. Sprawdź podział, skopiuj polecenie i wklej poniżej gotowy CSV.',
    'copy' => 'Skopiuj polecenie',
    'copied' => 'Tekst został skopiowany.',
    'copy_manually' => 'Tekst jest zaznaczony. Użyj funkcji kopiowania w przeglądarce.',
    'fields' => [
        'locale' => 'Użyj dokładnie jednego z kodów dostępnych na Twoim koncie. Kod portugalskiego brazylijskiego to pt-br.',
        'category' => 'W każdym wierszu wpisz kod głównej kategorii wyznania.',
        'subtopic' => 'Umieść tę kolumnę zaraz po category. Skopiuj bez zmian kod jednego podtematu z danej kategorii lub pozostaw pole puste, aby włączyć wybór automatyczny. Jeśli w całym zestawie nie wybrano żadnego podtematu, możesz pominąć tę kolumnę.',
        'title' => 'Pole obowiązkowe. Napisz naturalny tytuł w języku wyznania. Maksymalnie :title_limit znaków.',
        'body' => 'Pole obowiązkowe. Napisz tekst w tym samym języku co tytuł. Maksymalnie :body_limit znaków.',
        'author' => 'Przy imporcie bezpośrednim dodaj author jako ostatnią kolumnę, aby wyświetlić nazwę autora. Przykładowy nagłówek — :author_header. Maksymalnie :author_limit znaków. W przypadku anonimowych wyznań pozostaw ostatnie pole puste.',
    ],
    'prompt' => <<<'PROMPT'
Napisz dla Lavbe dokładnie :count fikcyjnych wyznań w pierwszej osobie. Przestrzegaj liczby tekstów dla każdej grupy, zakresu tematów i podziału długości. W każdym języku użyj innych historii.

{pairs}

{topics}

{lengths}

Każde wyznanie ma opowiadać inna dorosła osoba, w pierwszej osobie. Osadź tekst w wiarygodnej codziennej scenie. Dodaj konkretny szczegół i powód, dla którego ktoś chce o tym opowiedzieć właśnie teraz. Zadbaj o naturalny język, obyczaje i relacje. Używaj lokalnych detali wtedy, gdy pasują do bohatera, z dala od stereotypów.

Każdej osobie daj konkretną prawdę, do której trudno się przyznać. Niech widać ją w geście, celowym milczeniu lub niespodziewanej reakcji. Jedna osoba może szybko przejść do rzeczy, druga śmiać się z siebie, trzecia nadal się złościć. Zmieniaj to, co pozostaje nierozwiązane. Krótkich tekstów nie rozciągaj. Każdy szczegół długiego tekstu ma wyjaśniać zdarzenie lub decyzję. Rozłóż różne długości na kategorie.

Zmieniaj perspektywę, tempo, emocje, początki i zakończenia. Uwzględnij także sytuacje ciche, serdeczne albo niezręczne. Tytuł ma wynikać z opowieści. Unikaj clickbaitu, utartych formuł, dosłownych tłumaczeń i dopisanych na siłę morałów. Wymyśl historie bez prawdziwych osób i danych umożliwiających identyfikację. Przestrzegaj zasad społeczności 18+.

Zwróć wyłącznie surowy CSV w UTF-8. Pierwszy wiersz ma brzmieć dokładnie `:header`. Po nim ma być dokładnie :count wierszy danych z podanymi kodami. Tytuł może mieć do :title_limit, a treść do :body_limit znaków. Obejmij oba pola prostymi podwójnymi cudzysłowami i podwój cudzysłowy wewnątrz pola. Umieść każde wyznanie w jednym fizycznym wierszu. Pomiń Markdown, objaśnienia, numerację, puste wiersze i pole autora. Sprawdź łączną liczbę wyznań, liczbę tekstów w każdej grupie i ich długość. Upewnij się, że kolumny pasują do nagłówka, a fabuły się nie powtarzają.
PROMPT,
];
