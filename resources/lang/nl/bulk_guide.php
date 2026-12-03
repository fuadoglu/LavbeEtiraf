<?php

return [
    'guide' => 'CSV-indeling en kolommen',
    'example' => 'Kant-en-klaar CSV-voorbeeld',
    'format' => 'Gebruik UTF-8 en scheid velden met komma’s. Zet velden met komma’s, aanhalingstekens of regeleinden tussen rechte dubbele aanhalingstekens. Verdubbel zulke aanhalingstekens binnen een veld.',
    'sample_title' => 'Ik geloofde mijn vader toen hij zei dat het goed ging',
    'sample_body' => 'Zondag pakte mijn vader de waterkoker weer zelf. Zijn hand trilde en ik zei: "Ik schenk wel." Al maanden vroeg ik hoe het met hem ging. Pas toen besefte ik dat ik nooit hulp had aangeboden omdat ik bang was voor zijn antwoord.',
    'prompt_title' => 'Schrijfopdracht om te kopiëren',
    'prompt_steps' => 'Kies talen, categorieën en aantal. Controleer de verdeling, kopieer de prompt en plak de gemaakte CSV hieronder.',
    'copy' => 'Schrijfopdracht kopiëren',
    'copied' => 'Tekst gekopieerd.',
    'copy_manually' => 'De tekst is geselecteerd. Gebruik de kopieerfunctie van je browser.',
    'fields' => [
        'locale' => 'Gebruik precies een taalcode die voor je account beschikbaar is. Voor Braziliaans Portugees is dat pt-br.',
        'category' => 'Kies de code van één categorie. De omschrijving staat onder de keuzelijst.',
        'title' => 'Verplicht. Schrijf een natuurlijke titel in de taal van het verhaal. Maximaal :title_limit tekens.',
        'body' => 'Verplicht. Schrijf het verhaal in dezelfde taal als de titel. Maximaal :body_limit tekens.',
        'author' => 'Optionele openbare naam. Gebruik :author_header en behoud in elke rij het vijfde veld. Laat het leeg voor anonimiteit. Maximaal :author_limit tekens.',
    ],
    'prompt' => <<<'PROMPT'
Schrijf precies :count fictieve bekentenissen in de ik-vorm voor Lavbe. Volg per taal en categorie de vereiste aantallen, onderwerpen en lengteverdeling hieronder. Schrijf voor elke taal andere verhalen.

{pairs}

{topics}

{lengths}

Schrijf ieder verhaal in de ik-vorm vanuit een andere volwassene. Begin bij iets concreets: een alledaagse scène, een klein detail en een reden om er juist nu over te praten. Laat omgangstaal, relaties en routines natuurlijk klinken in de gekozen taal. Gebruik lokale details waar die bij het personage passen en vermijd stereotypen over de hele taalgemeenschap.

Laat elke verteller met een concrete waarheid worstelen. Toon die in een handeling, bewust stilzwijgen of een onverwachte reactie. De een kan met twee zinnen ter zake komen, de ander lacht om zichzelf of is nog boos. Varieer wat onopgelost blijft en spreid lengtes over categorieën. Rek korte verhalen niet uit. In een lang verhaal moet elk detail het voorval of besluit verduidelijken.

Varieer stemmen, omstandigheden, emoties, openingszinnen en eindes. Geef ook ruimte aan stille, warme of ongemakkelijke momenten. Haal elke titel uit het verhaal zelf. Vermijd clickbait, vaste formules, letterlijke vertalingen en geforceerde levenslessen. Gebruik geen echte personen of herleidbare informatie. Volg de 18+-communityregels.

Geef uitsluitend ruwe UTF-8-CSV terug. De eerste regel is exact `:header`, gevolgd door precies :count gegevensrijen met de opgegeven codes. De titel mag :title_limit tekens tellen en de tekst :body_limit. Zet beide velden tussen rechte dubbele aanhalingstekens en verdubbel die tekens in het veld. Houd elk verhaal op één fysieke regel. Laat Markdown, uitleg, nummers, lege regels en auteursvelden weg. Controleer totaal, aantal per combinatie, lengtes, vier kolommen en herhaalde verhaallijnen.
PROMPT,
];
