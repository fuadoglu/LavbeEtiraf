<?php

return [
    'guide' => 'CSV-voorbeeld en schrijfopdracht',
    'example' => 'Kant-en-klaar CSV-voorbeeld',
    'format' => 'Gebruik UTF-8 en scheid velden met komma’s. Zet velden met komma’s, aanhalingstekens of regeleinden tussen rechte dubbele aanhalingstekens. Verdubbel zulke aanhalingstekens binnen een veld.',
    'sample_title' => 'Ik geloofde mijn vader toen hij zei dat het goed ging',
    'sample_body' => 'Zondag pakte mijn vader de waterkoker weer zelf. Zijn hand trilde en ik zei: "Ik schenk wel." Al maanden vroeg ik hoe het met hem ging. Pas toen besefte ik dat ik nooit hulp had aangeboden omdat ik bang was voor zijn antwoord.',
    'prompt_title' => 'Schrijfopdracht om te kopiëren',
    'prompt_steps' => 'Kies een taal en categorie en kopieer de opdracht. Plak de uitkomst in het CSV-veld hieronder en controleer het voorbeeld.',
    'copy' => 'Schrijfopdracht kopiëren',
    'copied' => 'Schrijfopdracht gekopieerd.',
    'copy_manually' => 'De tekst is geselecteerd. Gebruik de kopieerfunctie van je browser.',
    'fields' => [
        'locale' => 'Gebruik precies een taalcode die voor je account beschikbaar is. Voor Braziliaans Portugees is dat pt-br.',
        'category' => 'Kies de code van één categorie. De omschrijving staat onder de keuzelijst.',
        'title' => 'Verplicht. Schrijf een natuurlijke titel in de taal van het verhaal. Maximaal :title_limit tekens.',
        'body' => 'Verplicht. Schrijf het verhaal in dezelfde taal als de titel. Maximaal :body_limit tekens.',
        'author' => 'Optionele openbare naam. Gebruik :author_header en behoud in elke rij het vijfde veld. Laat het leeg voor anonimiteit. Maximaal :author_limit tekens.',
    ],
    'prompt' => <<<'PROMPT'
Schrijf precies :count verzonnen bekentenissen voor Lavbe in {language}. Gebruik in elke rij taalcode {locale} en categoriecode {category} ({topic}). Omschrijving — {description}

Schrijf ieder verhaal in de ik-vorm vanuit een andere volwassene. Begin bij iets concreets: een alledaagse scène, een klein detail en een reden om er juist nu over te praten. Laat omgangstaal, relaties en routines natuurlijk klinken in de gekozen taal. Gebruik lokale details waar die bij het personage passen en vermijd stereotypen over de hele taalgemeenschap.

Varieer stemmen, omstandigheden, emoties, openingszinnen en eindes. Geef ook ruimte aan stille, warme of ongemakkelijke momenten. Haal elke titel uit het verhaal zelf. Vermijd clickbait, vaste formules, letterlijke vertalingen en geforceerde levenslessen. Gebruik geen echte personen of herleidbare informatie. Volg de 18+-communityregels.

Geef uitsluitend platte UTF-8-CSV terug. Zet `:header` op de eerste regel met daarna precies :count gegevensregels. Herhaal {locale} en {category} in elke regel. De titel telt maximaal :title_limit tekens en de tekst maximaal :body_limit. Zet titel en tekst tussen rechte dubbele aanhalingstekens en verdubbel zulke tekens binnen het veld. Eén fysieke regel per bekentenis. Geen Markdown, opmerkingen, auteursveld, lege regels of nummering. Controleer telling, kolommen, grenzen en herhalingen.
PROMPT,
];
