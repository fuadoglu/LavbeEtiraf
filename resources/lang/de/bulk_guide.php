<?php

return [
    'guide' => 'CSV-Format und Spalten',
    'example' => 'Kopierbares CSV-Beispiel',
    'format' => 'Verwende UTF‑8 und Kommas als Trennzeichen. Setze Felder mit Kommas, Anführungszeichen oder Zeilenumbrüchen in gerade doppelte Anführungszeichen. Verdopple solche Anführungszeichen innerhalb eines Felds.',
    'sample_title' => 'Ich glaubte Papa, als er sagte, es gehe ihm gut',
    'sample_body' => 'Am Sonntag griff Papa wieder nach dem Wasserkocher. Seine Hand zitterte, und ich sagte: "Lass mich einschenken." Seit Monaten fragte ich ihn, wie es ihm ging. Erst da fiel mir auf, dass ich ihm nie Hilfe angeboten hatte, weil ich Angst vor seiner Antwort hatte.',
    'prompt_title' => 'Fertiger Schreibprompt',
    'prompt_steps' => 'Wähle Sprachen, Kategorien und Anzahl der Geschichten. Bei Bedarf kannst du Unterthemen hinzufügen. Prüfe die Verteilung, kopiere den Prompt und füge die erzeugte CSV unten ein.',
    'copy' => 'Prompt kopieren',
    'copied' => 'Text kopiert.',
    'copy_manually' => 'Der Text ist markiert. Kopiere ihn mit der Kopierfunktion deines Browsers.',
    'fields' => [
        'locale' => 'Verwende einen der Sprachcodes, für die dein Konto berechtigt ist. Für brasilianisches Portugiesisch lautet der Code pt-br.',
        'category' => 'Gib in jeder Zeile den Code der Hauptkategorie der Geschichte an.',
        'subtopic' => 'Diese Spalte folgt auf category. Übernimm genau einen Unterthemencode aus der jeweiligen Kategorie oder lass das Feld für die automatische Auswahl leer. Wenn du für das gesamte Paket keine Unterthemen gewählt hast, kannst du die Spalte weglassen.',
        'title' => 'Pflichtfeld. Schreibe einen natürlichen Titel in der Sprache des Textes. Höchstens :title_limit Zeichen.',
        'body' => 'Pflichtfeld. Schreibe den Text in derselben Sprache wie den Titel. Höchstens :body_limit Zeichen.',
        'author' => 'Beim Direktimport kannst du für den öffentlichen Namen die letzte Spalte author hinzufügen. Beispiel für die Kopfzeile — :author_header. Maximal :author_limit Zeichen. Bei anonymen Beiträgen bleibt das letzte Feld leer.',
    ],
    'prompt' => <<<'PROMPT'
Schreibe für Lavbe genau :count fiktive Geständnisse in der Ich-Form. Halte die Zahl je Gruppe, den Themenrahmen und die Längenverteilung ein. Schreibe für jede Sprache eigene Geschichten.

{pairs}

{topics}

{lengths}

Schreibe aus der Ich-Perspektive unterschiedlicher erwachsener Personen. Zeige eine konkrete Alltagsszene, ein glaubwürdiges Detail und einen Konflikt oder ein Gefühl, über das die Person gerade jetzt sprechen möchte. Lass Alltag, Beziehungen und Umgangssprache für die gewählte Sprache natürlich klingen. Regionale Details sollen zur Figur passen und keine ganze Sprachgemeinschaft verallgemeinern.

Jeder Figur soll es schwerfallen, eine konkrete Wahrheit auszusprechen. Mach sie an einer Handlung, bewusstem Schweigen oder einer unerwarteten Reaktion erkennbar. Lass manche Figuren schnell zum Punkt kommen, andere über sich lachen oder noch wütend sein. Variiere, was offenbleibt. Kurze Texte brauchen keine zusätzliche Vorgeschichte. Bei längeren Texten soll jedes Detail etwas erklären. Verteile die Längen möglichst auf verschiedene Kategorien.

Variiere Lebenslagen, Erzählstimmen, Einstiege und Enden. Auch leise, warme und peinliche Momente haben Platz. Leite den Titel aus der Geschichte ab. Vermeide Klickköder, Floskeln, wörtliche Übersetzungen und künstliche Lebenslektionen. Verwende keine echten Namen oder identifizierenden Angaben. Beachte die 18+-Communityregeln.

Gib nur rohen UTF-8-CSV-Text aus. Die erste Zeile muss genau `:header` lauten. Danach folgen genau :count Datenzeilen mit den angegebenen Codes. Der Titel darf :title_limit und der Text :body_limit Zeichen enthalten. Setze beide Felder in gerade doppelte Anführungszeichen und verdopple solche Zeichen im Feld. Verwende pro Geschichte eine physische Zeile. Lass Markdown, Erklärungen, Nummern, Leerzeilen und Autorenspalten weg. Prüfe Gesamtzahl, Anzahl je Gruppe und Textlängen. Vergleiche die Spaltenfolge mit der Kopfzeile und achte auf wiederkehrende Handlungen.
PROMPT,
];
