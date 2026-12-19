<?php

return [
    'guide' => 'CSV-format och kolumner',
    'example' => 'Färdigt CSV-exempel',
    'format' => 'Använd UTF-8 och skilj fälten åt med kommatecken. Om ett fält innehåller kommatecken, citattecken eller radbrytning ska du omsluta det med raka dubbla citattecken. Dubblera sådana citattecken inuti fältet.',
    'sample_title' => 'Jag trodde pappa när han sa att det var bra',
    'sample_body' => 'I söndags tog pappa vattenkokaren som vanligt. Hans hand skakade och jag sa: "Jag häller upp." I flera månader hade jag frågat hur han mådde. Först då insåg jag att jag aldrig erbjudit hjälp, för jag var rädd för svaret.',
    'prompt_title' => 'Skrivinstruktioner att kopiera',
    'prompt_steps' => 'Välj språk, kategorier, eventuella underämnen och antal berättelser. Kontrollera fördelningen, kopiera prompten och klistra in den färdiga CSV-texten nedan.',
    'copy' => 'Kopiera instruktionerna',
    'copied' => 'Texten kopierades.',
    'copy_manually' => 'Texten är markerad. Använd webbläsarens kopieringsfunktion.',
    'fields' => [
        'locale' => 'Skriv en språkkod som finns i ditt konto exakt som den visas. För brasiliansk portugisiska är koden pt-br.',
        'category' => 'Ange koden för berättelsens huvudkategori på varje rad.',
        'subtopic' => 'Placera den här kolumnen efter category. Kopiera koden för ett underämne i kategorin exakt som den står eller lämna fältet tomt för automatiskt val. Du kan utelämna kolumnen om du inte har valt några underämnen i hela paketet.',
        'title' => 'Obligatoriskt. Skriv en naturlig rubrik på berättelsens språk. Högst :title_limit tecken.',
        'body' => 'Obligatoriskt. Skriv berättelsen på samma språk som rubriken. Högst :body_limit tecken.',
        'author' => 'Vid direktimport kan du lägga till author som sista kolumn för att visa ett offentligt namn. Exempel på rubrikrad — :author_header. Använd högst :author_limit tecken. Lämna det sista fältet tomt för anonymitet.',
    ],
    'prompt' => <<<'PROMPT'
Skriv exakt :count fiktiva bekännelser i jagform för Lavbe. Följ antalet för varje grupp, ämnesgränserna och längdfördelningen nedan. Hitta på olika berättelser för varje språk.

{pairs}

{topics}

{lengths}

Skriv i jagform med en ny vuxen berättare varje gång. Utgå från en vardaglig scen, en konkret detalj och en anledning för personen att berätta just nu. Relationer, vanor och repliker ska låta naturliga på det valda språket. Använd lokala detaljer där de passar personen, utan att generalisera om alla som talar språket.

Ge varje berättare en konkret sanning som är svår att säga. Låt den märkas i en handling, avsiktlig tystnad eller oväntad reaktion. Någon kan gå rakt på sak, någon skratta åt sig själv och någon fortfarande vara arg. Variera vad som blir ouppklarat. Fyll inte ut korta texter. Varje detalj i en lång text ska förklara något. Sprid längderna mellan kategorierna när det går.

Variera röster, livssituationer, känslor, inledningar och slut. Låt även lågmälda, varma eller pinsamma ögonblick få plats. Hämta rubriken ur själva berättelsen. Undvik klickbete, schabloner, ordagranna översättningar och påklistrade sensmoraler. Hitta på historierna och utelämna verkliga personer och identifierande uppgifter. Följ communityreglerna för 18+.

Returnera bara rå UTF-8-CSV. Första raden ska vara exakt `:header`, följd av exakt :count datarader med angivna koder. Titeln får ha högst :title_limit tecken och texten :body_limit. Sätt raka dubbla citattecken runt båda fälten och dubbla sådana citattecken inuti dem. Använd en fysisk rad per berättelse. Utelämna Markdown, förklaringar, nummer, tomrader och författarfält. Kontrollera totalantal, antal per grupp och textlängder. Kontrollera att kolumnerna stämmer överens med rubrikraden och att berättelserna inte upprepar sig.
PROMPT,
];
