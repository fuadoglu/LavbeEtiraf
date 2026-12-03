<?php

return [
    'guide' => 'CSV-eksempel og skriveinstruks',
    'example' => 'Færdigt CSV-eksempel',
    'format' => 'Brug UTF-8, og adskil felterne med komma. Sæt felter med komma, anførselstegn eller linjeskift i lige dobbelte anførselstegn. Fordobl de lige dobbelte anførselstegn inde i feltet.',
    'sample_title' => 'Jeg troede på far, da han sagde, at han havde det fint',
    'sample_body' => 'I søndags rakte far igen ud efter elkedlen. Hans hånd rystede, så jeg sagde: "Jeg hælder op." I flere måneder havde jeg spurgt, hvordan han havde det. Først dér gik det op for mig, at jeg aldrig havde tilbudt hjælp, fordi jeg var bange for svaret.',
    'prompt_title' => 'Skriveinstruks til at kopiere',
    'prompt_steps' => 'Vælg sprog og kategori, og kopiér instruksen. Indsæt den færdige CSV-tekst i formularen nedenfor, og tjek forhåndsvisningen.',
    'copy' => 'Kopiér instruksen',
    'copied' => 'Instruksen er kopieret.',
    'copy_manually' => 'Teksten er markeret. Brug browserens kopieringsfunktion.',
    'fields' => [
        'locale' => 'Skriv nøjagtigt en af de sprogkoder, din konto har adgang til. Koden for brasiliansk portugisisk er pt-br.',
        'category' => 'Vælg koden for én kategori. Beskrivelsen vises under vælgeren.',
        'title' => 'Påkrævet. Skriv en naturlig titel på fortællingens sprog. Højst :title_limit tegn.',
        'body' => 'Påkrævet. Skriv fortællingen på samme sprog som titlen. Højst :body_limit tegn.',
        'author' => 'Valgfrit offentligt navn. Brug :author_header, og behold det femte felt i hver række. Lad feltet stå tomt for anonymitet. Højst :author_limit tegn.',
    ],
    'prompt' => <<<'PROMPT'
Skriv præcis :count fiktive betroelser til Lavbe på {language}. Brug sprogkoden {locale} og kategorikoden {category} ({topic}) i hver række. Kategoriens område — {description}

Skriv i jegform med en ny voksen fortæller hver gang. Tag udgangspunkt i en hverdagsscene, en konkret detalje og en grund til at sige det højt lige nu. Lad relationer, rutiner og replikker lyde naturlige på det valgte sprog. Brug lokale detaljer, hvor de passer til personen, uden at generalisere om hele sprogfællesskabet.

Variér stemmer, livsvilkår, følelser, begyndelser og slutninger. Giv også plads til stille, varme eller pinlige øjeblikke. Find titlen i selve historien. Undgå kliklokkemad, standardsætninger, ordrette oversættelser og påtvungne moraler. Opdigt historierne uden virkelige personer eller oplysninger, der kan identificere nogen. Følg fællesskabsreglerne for 18+.

Returnér kun rå UTF-8-CSV. Første linje er `:header`, efterfulgt af præcis :count datarækker. Gentag {locale} og {category} i hver række. Titlen må have højst :title_limit tegn, teksten højst :body_limit. Sæt titel og tekst i lige dobbelte anførselstegn og fordobl dem inde i feltet. Én fysisk linje pr. fortælling. Ingen Markdown, kommentarer, forfatterfelter, tomme linjer eller numre. Kontrollér rækker, kolonner, grænser og gentagelser.
PROMPT,
];
