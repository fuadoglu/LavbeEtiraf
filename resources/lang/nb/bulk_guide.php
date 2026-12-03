<?php

return [
    'guide' => 'CSV-eksempel og skriveinstruks',
    'example' => 'Ferdig CSV-eksempel',
    'format' => 'Bruk UTF-8 og skill feltene med komma. Sett felt med komma, anførselstegn eller linjeskift i rette doble anførselstegn. Doble slike anførselstegn inne i feltet.',
    'sample_title' => 'Jeg trodde pappa da han sa at det gikk bra',
    'sample_body' => 'På søndag tok pappa vannkokeren selv igjen. Hånda hans skalv, så jeg sa: "Jeg kan helle." Jeg hadde spurt hvordan han hadde det i flere måneder. Da skjønte jeg at jeg aldri hadde tilbudt hjelp, fordi jeg var redd for svaret.',
    'prompt_title' => 'Skriveinstruks som kan kopieres',
    'prompt_steps' => 'Velg språk og kategori og kopier instruksen. Lim resultatet inn i CSV-feltet nedenfor og sjekk forhåndsvisningen.',
    'copy' => 'Kopier instruksen',
    'copied' => 'Instruksen er kopiert.',
    'copy_manually' => 'Teksten er merket. Bruk kopieringsfunksjonen i nettleseren.',
    'fields' => [
        'locale' => 'Bruk nøyaktig én av språkkodene kontoen din har tilgang til. Brasiliansk portugisisk har koden pt-br.',
        'category' => 'Velg koden for én kategori. Beskrivelsen vises under listen.',
        'title' => 'Obligatorisk. Skriv en naturlig tittel på fortellingens språk. Maks :title_limit tegn.',
        'body' => 'Obligatorisk. Skriv fortellingen på samme språk som tittelen. Maks :body_limit tegn.',
        'author' => 'Valgfritt offentlig navn. Bruk :author_header og behold det femte feltet i hver rad. La det stå tomt for anonymitet. Maks :author_limit tegn.',
    ],
    'prompt' => <<<'PROMPT'
Skriv nøyaktig :count oppdiktede betroelser for Lavbe på {language}. Bruk språkkoden {locale} og kategorikoden {category} ({topic}) på hver rad. Kategoriens innhold — {description}

Skriv i jeg-form med en ny voksen forteller hver gang. Ta utgangspunkt i en hverdagsscene, en konkret detalj og en grunn til at fortelleren vil si det akkurat nå. La forhold, vaner og ordvalg høres naturlige ut på språket. Bruk lokale detaljer der de passer personen, uten å sette hele språkfellesskapet i bås.

Varier stemmer, livssituasjoner, tone, åpninger og avslutninger. Gi rom for stille, varme eller pinlige øyeblikk. La tittelen komme fra historien. Unngå klikkagn, gjentatte vendinger, ordrette oversettelser og påtvungne moraler. Finn på historiene uten ekte personer eller identifiserende opplysninger. Følg fellesskapsreglene for 18+.

Returner bare rå UTF-8-CSV. Første linje er `:header`, fulgt av nøyaktig :count datarader. Gjenta {locale} og {category}. Tittelen kan ha opptil :title_limit tegn og teksten opptil :body_limit. Sett tittel og tekst i rette doble anførselstegn og doble dem inne i feltet. Én fysisk linje per historie. Ingen Markdown, kommentarer, forfatterfelt, blanke linjer eller nummerering. Sjekk antall, kolonner, grenser og duplikater.
PROMPT,
];
