<?php

return [
    'guide' => 'CSV-format og kolonner',
    'example' => 'Færdigt CSV-eksempel',
    'format' => 'Brug UTF-8, og adskil felterne med komma. Sæt felter med komma, anførselstegn eller linjeskift i lige dobbelte anførselstegn. Fordobl de lige dobbelte anførselstegn inde i feltet.',
    'sample_title' => 'Jeg troede på far, da han sagde, at han havde det fint',
    'sample_body' => 'I søndags rakte far igen ud efter elkedlen. Hans hånd rystede, så jeg sagde: "Jeg hælder op." I flere måneder havde jeg spurgt, hvordan han havde det. Først dér gik det op for mig, at jeg aldrig havde tilbudt hjælp, fordi jeg var bange for svaret.',
    'prompt_title' => 'Skriveinstruks til at kopiere',
    'prompt_steps' => 'Vælg sprog, kategorier og antal. Kontrollér fordelingen, kopiér prompten, og indsæt den færdige CSV-tekst nedenfor.',
    'copy' => 'Kopiér instruksen',
    'copied' => 'Teksten er kopieret.',
    'copy_manually' => 'Teksten er markeret. Brug browserens kopieringsfunktion.',
    'fields' => [
        'locale' => 'Skriv nøjagtigt en af de sprogkoder, din konto har adgang til. Koden for brasiliansk portugisisk er pt-br.',
        'category' => 'Vælg koden for én kategori. Beskrivelsen vises under vælgeren.',
        'title' => 'Påkrævet. Skriv en naturlig titel på fortællingens sprog. Højst :title_limit tegn.',
        'body' => 'Påkrævet. Skriv fortællingen på samme sprog som titlen. Højst :body_limit tegn.',
        'author' => 'Valgfrit offentligt navn. Brug :author_header, og behold det femte felt i hver række. Lad feltet stå tomt for anonymitet. Højst :author_limit tegn.',
    ],
    'prompt' => <<<'PROMPT'
Skriv præcis :count fiktive bekendelser i jeg-form til Lavbe. Følg antallet for hver kombination af sprog og kategori samt emnegrænserne og længdefordelingen nedenfor. Skriv forskellige historier til hvert sprog.

{pairs}

{topics}

{lengths}

Skriv i jegform med en ny voksen fortæller hver gang. Tag udgangspunkt i en hverdagsscene, en konkret detalje og en grund til at sige det højt lige nu. Lad relationer, rutiner og replikker lyde naturlige på det valgte sprog. Brug lokale detaljer, hvor de passer til personen, uden at generalisere om hele sprogfællesskabet.

Giv hver fortæller en konkret sandhed, der er svær at sige højt. Lad den vise sig i en handling, bevidst tavshed eller en overraskende reaktion. En går lige til sagen, en griner af sig selv, og en er stadig vred. Variér, hvad der forbliver uafklaret. Undgå fyld i korte tekster. I lange tekster skal hver detalje belyse hændelsen eller beslutningen. Fordel længderne mellem kategorierne.

Variér stemmer, livsvilkår, følelser, begyndelser og slutninger. Giv også plads til stille, varme eller pinlige øjeblikke. Find titlen i selve historien. Undgå kliklokkemad, standardsætninger, ordrette oversættelser og påtvungne moraler. Opdigt historierne uden virkelige personer eller oplysninger, der kan identificere nogen. Følg fællesskabsreglerne for 18+.

Returnér kun rå CSV i UTF-8. Første linje skal være præcis `:header`, efterfulgt af præcis :count datarækker med de angivne koder. Titlen må fylde :title_limit tegn og teksten :body_limit. Sæt rette dobbelte anførselstegn om begge felter, og fordobl sådanne tegn i felterne. Brug én fysisk linje pr. fortælling. Udelad Markdown, forklaringer, numre, tomme linjer og forfatterfelter. Kontrollér total, antal pr. kombination, længder, fire kolonner og gentagne handlinger.
PROMPT,
];
