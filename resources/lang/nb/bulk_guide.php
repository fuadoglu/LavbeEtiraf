<?php

return [
    'guide' => 'CSV-format og kolonner',
    'example' => 'Ferdig CSV-eksempel',
    'format' => 'Bruk UTF-8 og skill feltene med komma. Sett felt med komma, anførselstegn eller linjeskift i rette doble anførselstegn. Doble slike anførselstegn inne i feltet.',
    'sample_title' => 'Jeg trodde pappa da han sa at det gikk bra',
    'sample_body' => 'På søndag tok pappa vannkokeren selv igjen. Hånda hans skalv, så jeg sa: "Jeg kan helle." Jeg hadde spurt hvordan han hadde det i flere måneder. Da skjønte jeg at jeg aldri hadde tilbudt hjelp, fordi jeg var redd for svaret.',
    'prompt_title' => 'Skriveinstruks som kan kopieres',
    'prompt_steps' => 'Velg språk, kategorier, eventuelle undertemaer og antall fortellinger. Sjekk fordelingen, kopier prompten og lim inn den ferdige CSV-teksten under.',
    'copy' => 'Kopier instruksen',
    'copied' => 'Teksten er kopiert.',
    'copy_manually' => 'Teksten er merket. Bruk kopieringsfunksjonen i nettleseren.',
    'fields' => [
        'locale' => 'Bruk nøyaktig én av språkkodene kontoen din har tilgang til. Brasiliansk portugisisk har koden pt-br.',
        'category' => 'Skriv koden for fortellingens hovedkategori i hver rad.',
        'subtopic' => 'Sett denne kolonnen etter category. Kopier koden for ett undertema i kategorien nøyaktig slik den står, eller la feltet stå tomt for automatisk valg. Du kan utelate kolonnen hvis du ikke har valgt noen undertemaer i pakken.',
        'title' => 'Obligatorisk. Skriv en naturlig tittel på fortellingens språk. Maks :title_limit tegn.',
        'body' => 'Obligatorisk. Skriv fortellingen på samme språk som tittelen. Maks :body_limit tegn.',
        'author' => 'Ved direkte import kan du legge til author som siste kolonne for å vise et offentlig navn. Eksempel på overskriftsrad — :author_header. Bruk maks :author_limit tegn. La det siste feltet stå tomt for å være anonym.',
    ],
    'prompt' => <<<'PROMPT'
Skriv nøyaktig :count oppdiktede betroelser i jeg-form for Lavbe. Følg antallet for hver gruppe, emnegrensene og lengdefordelingen nedenfor. Skriv forskjellige fortellinger for hvert språk.

{pairs}

{topics}

{lengths}

Skriv i jeg-form med en ny voksen forteller hver gang. Ta utgangspunkt i en hverdagsscene, en konkret detalj og en grunn til at fortelleren vil si det akkurat nå. La forhold, vaner og ordvalg høres naturlige ut på språket. Bruk lokale detaljer der de passer personen, uten å sette hele språkfellesskapet i bås.

Gi hver forteller en konkret sannhet som er vanskelig å uttale. La den komme fram i en handling, bevisst taushet eller en overraskende reaksjon. Én kan gå rett på sak, en annen le av seg selv, en tredje fortsatt være sint. Varier hva som forblir uløst. Hold korte tekster stramme. La alle detaljene i en lang tekst belyse hendelsen eller beslutningen, og spre lengdene mellom kategoriene.

Varier stemmer, livssituasjoner, tone, åpninger og avslutninger. Gi rom for stille, varme eller pinlige øyeblikk. La tittelen komme fra historien. Unngå klikkagn, gjentatte vendinger, ordrette oversettelser og påtvungne moraler. Finn på historiene uten ekte personer eller identifiserende opplysninger. Følg fellesskapsreglene for 18+.

Returner bare rå CSV i UTF-8. Første linje skal være nøyaktig `:header`, fulgt av nøyaktig :count datarader med kodene som er oppgitt. Bruk høyst :title_limit tegn i tittelen og :body_limit i teksten. Sett begge feltene i rette doble anførselstegn og doble slike tegn inni feltene. Bruk én fysisk linje per fortelling. Utelat Markdown, forklaringer, nummer, tomme linjer og forfatterfelt. Kontroller totalantall, antall per gruppe og tekstlengder. Sjekk at kolonnene samsvarer med overskriftsraden, og at fortellingene ikke gjentar seg.
PROMPT,
];
