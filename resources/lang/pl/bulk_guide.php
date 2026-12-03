<?php

return [
    'guide' => 'Przykład CSV i polecenie do pisania',
    'example' => 'Gotowy przykład CSV',
    'format' => 'Użyj UTF-8 i oddziel pola przecinkami. Pola zawierające przecinek, cudzysłów lub znak nowego wiersza ujmij w proste podwójne cudzysłowy. Wewnątrz pola zapisuj każdy taki cudzysłów podwójnie.',
    'sample_title' => 'Uwierzyłam tacie, kiedy powiedział, że wszystko w porządku',
    'sample_body' => 'W niedzielę tata znów sam sięgnął po czajnik. Drżała mu ręka, więc powiedziałam: "Ja naleję". Od miesięcy pytałam, jak się czuje. Dopiero wtedy dotarło do mnie, że nie zaproponowałam pomocy, bo bałam się odpowiedzi.',
    'prompt_title' => 'Polecenie gotowe do skopiowania',
    'prompt_steps' => 'Wybierz język i kategorię, a następnie skopiuj polecenie. Wklej gotowy CSV do poniższego formularza i sprawdź podgląd.',
    'copy' => 'Skopiuj polecenie',
    'copied' => 'Polecenie skopiowane.',
    'copy_manually' => 'Tekst jest zaznaczony. Użyj funkcji kopiowania w przeglądarce.',
    'fields' => [
        'locale' => 'Użyj dokładnie jednego z kodów dostępnych na Twoim koncie. Kod portugalskiego brazylijskiego to pt-br.',
        'category' => 'Wybierz kod jednej kategorii. Jej opis wyświetla się poniżej listy.',
        'title' => 'Pole obowiązkowe. Napisz naturalny tytuł w języku wyznania. Maksymalnie :title_limit znaków.',
        'body' => 'Pole obowiązkowe. Napisz tekst w tym samym języku co tytuł. Maksymalnie :body_limit znaków.',
        'author' => 'Opcjonalna publiczna nazwa autora. Użyj nagłówka :author_header i zachowaj piąte pole w każdym wierszu. Puste pole oznacza anonimowość. Maksymalnie :author_limit znaków.',
    ],
    'prompt' => <<<'PROMPT'
Napisz dokładnie :count fikcyjnych wyznań dla Lavbe w języku {language}. W każdym wierszu podaj kod języka {locale} i kategorii {category} ({topic}). Zakres kategorii — {description}

Każde wyznanie ma opowiadać inna dorosła osoba, w pierwszej osobie. Osadź tekst w wiarygodnej codziennej scenie. Dodaj konkretny szczegół i powód, dla którego ktoś chce o tym opowiedzieć właśnie teraz. Zadbaj o naturalny język, obyczaje i relacje. Używaj lokalnych detali wtedy, gdy pasują do bohatera, z dala od stereotypów.

Zmieniaj perspektywę, tempo, emocje, początki i zakończenia. Uwzględnij także sytuacje ciche, serdeczne albo niezręczne. Tytuł ma wynikać z opowieści. Unikaj clickbaitu, utartych formuł, dosłownych tłumaczeń i dopisanych na siłę morałów. Wymyśl historie bez prawdziwych osób i danych umożliwiających identyfikację. Przestrzegaj zasad społeczności 18+.

Zwróć jedynie surowy CSV w UTF-8. Pierwszy wiersz ma brzmieć `:header`, a po nim ma się znaleźć dokładnie :count wierszy danych. Powtórz {locale} i {category} w każdym wierszu. Tytuł może mieć do :title_limit znaków, tekst do :body_limit. Ujmij tytuł i tekst w proste podwójne cudzysłowy i podwajaj takie znaki wewnątrz. Jedno wyznanie na wiersz. Pomiń Markdown, komentarze, pole autora, numerację i puste wiersze. Sprawdź liczbę rekordów, kolumny, limity i powtórzenia.
PROMPT,
];
