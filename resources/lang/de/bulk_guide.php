<?php

return [
    'guide' => 'CSV-Beispiel und Schreibprompt',
    'example' => 'Kopierbares CSV-Beispiel',
    'format' => 'Verwende UTF‑8 und Kommas als Trennzeichen. Setze Felder mit Kommas, Anführungszeichen oder Zeilenumbrüchen in gerade doppelte Anführungszeichen. Verdopple solche Anführungszeichen innerhalb eines Felds.',
    'sample_title' => 'Ich glaubte Papa, als er sagte, es gehe ihm gut',
    'sample_body' => 'Am Sonntag griff Papa wieder nach dem Wasserkocher. Seine Hand zitterte, und ich sagte: "Lass mich einschenken." Seit Monaten fragte ich ihn, wie es ihm ging. Erst da fiel mir auf, dass ich ihm nie Hilfe angeboten hatte, weil ich Angst vor seiner Antwort hatte.',
    'prompt_title' => 'Fertiger Schreibprompt',
    'prompt_steps' => 'Wähle Sprache und Kategorie und kopiere den Prompt. Füge die fertige CSV in das Formular darunter ein und prüfe die Vorschau.',
    'copy' => 'Prompt kopieren',
    'copied' => 'Prompt kopiert.',
    'copy_manually' => 'Der Text ist markiert. Kopiere ihn mit der Kopierfunktion deines Browsers.',
    'fields' => [
        'locale' => 'Verwende einen der Sprachcodes, für die dein Konto berechtigt ist. Für brasilianisches Portugiesisch lautet der Code pt-br.',
        'category' => 'Wähle den Code einer Kategorie. Ihre Beschreibung erscheint unter der Auswahl.',
        'title' => 'Pflichtfeld. Schreibe einen natürlichen Titel in der Sprache des Textes. Höchstens :title_limit Zeichen.',
        'body' => 'Pflichtfeld. Schreibe den Text in derselben Sprache wie den Titel. Höchstens :body_limit Zeichen.',
        'author' => 'Optionaler öffentlicher Name. Verwende :author_header und behalte in jeder Zeile das fünfte Feld bei. Ein leeres Feld steht für anonym. Höchstens :author_limit Zeichen.',
    ],
    'prompt' => <<<'PROMPT'
Schreibe genau :count erfundene Geständnisse für Lavbe in {language}. Verwende in jeder Zeile den Sprachcode {locale} und den Kategoriecode {category} ({topic}). Thema — {description}

Schreibe aus der Ich-Perspektive unterschiedlicher erwachsener Personen. Zeige eine konkrete Alltagsszene, ein glaubwürdiges Detail und einen Konflikt oder ein Gefühl, über das die Person gerade jetzt sprechen möchte. Lass Alltag, Beziehungen und Umgangssprache für die gewählte Sprache natürlich klingen. Regionale Details sollen zur Figur passen und keine ganze Sprachgemeinschaft verallgemeinern.

Variiere Lebenslagen, Erzählstimmen, Einstiege und Enden. Auch leise, warme und peinliche Momente haben Platz. Leite den Titel aus der Geschichte ab. Vermeide Klickköder, Floskeln, wörtliche Übersetzungen und künstliche Lebenslektionen. Verwende keine echten Namen oder identifizierenden Angaben. Beachte die 18+-Communityregeln.

Gib ausschließlich UTF‑8-CSV aus. Die erste Zeile lautet genau `:header`. Darauf folgen genau :count Datenzeilen. Wiederhole {locale} und {category} in jeder Zeile. Titel dürfen höchstens :title_limit Zeichen und Texte höchstens :body_limit Zeichen haben. Setze Titel und Text in gerade doppelte Anführungszeichen und verdopple solche Zeichen im Inhalt. Eine physische Zeile pro Geständnis. Kein Markdown, keine Kommentare, Autorenspalte, Leerzeilen oder Nummerierung. Prüfe Anzahl, Spalten, Grenzen und Wiederholungen.
PROMPT,
];
