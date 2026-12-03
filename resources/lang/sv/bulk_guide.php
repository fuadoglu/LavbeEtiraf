<?php

return [
    'guide' => 'CSV-exempel och skrivinstruktioner',
    'example' => 'Färdigt CSV-exempel',
    'format' => 'Använd UTF-8 och skilj fälten åt med kommatecken. Om ett fält innehåller kommatecken, citattecken eller radbrytning ska du omsluta det med raka dubbla citattecken. Dubblera sådana citattecken inuti fältet.',
    'sample_title' => 'Jag trodde pappa när han sa att det var bra',
    'sample_body' => 'I söndags tog pappa vattenkokaren som vanligt. Hans hand skakade och jag sa: "Jag häller upp." I flera månader hade jag frågat hur han mådde. Först då insåg jag att jag aldrig erbjudit hjälp, för jag var rädd för svaret.',
    'prompt_title' => 'Skrivinstruktioner att kopiera',
    'prompt_steps' => 'Välj språk och kategori och kopiera skrivinstruktionerna. Klistra in den färdiga CSV-texten i formuläret nedan och kontrollera förhandsvisningen.',
    'copy' => 'Kopiera instruktionerna',
    'copied' => 'Instruktionerna kopierades.',
    'copy_manually' => 'Texten är markerad. Använd webbläsarens kopieringsfunktion.',
    'fields' => [
        'locale' => 'Skriv en språkkod som finns i ditt konto exakt som den visas. För brasiliansk portugisiska är koden pt-br.',
        'category' => 'Välj koden för en kategori. Beskrivningen visas under listan.',
        'title' => 'Obligatoriskt. Skriv en naturlig rubrik på berättelsens språk. Högst :title_limit tecken.',
        'body' => 'Obligatoriskt. Skriv berättelsen på samma språk som rubriken. Högst :body_limit tecken.',
        'author' => 'Frivilligt offentligt namn. Använd :author_header och behåll det femte fältet på varje rad. Lämna det tomt för anonymitet. Högst :author_limit tecken.',
    ],
    'prompt' => <<<'PROMPT'
Skriv exakt :count påhittade bekännelser för Lavbe på {language}. Använd språkkoden {locale} och kategorikoden {category} ({topic}) i varje rad. Kategorins innehåll — {description}

Skriv i jagform med en ny vuxen berättare varje gång. Utgå från en vardaglig scen, en konkret detalj och en anledning för personen att berätta just nu. Relationer, vanor och repliker ska låta naturliga på det valda språket. Använd lokala detaljer där de passar personen, utan att generalisera om alla som talar språket.

Variera röster, livssituationer, känslor, inledningar och slut. Låt även lågmälda, varma eller pinsamma ögonblick få plats. Hämta rubriken ur själva berättelsen. Undvik klickbete, schabloner, ordagranna översättningar och påklistrade sensmoraler. Hitta på historierna och utelämna verkliga personer och identifierande uppgifter. Följ communityreglerna för 18+.

Returnera enbart rå UTF-8-CSV. Första raden ska vara `:header`, följd av exakt :count datarader. Upprepa {locale} och {category} i varje rad. Rubriken får ha högst :title_limit tecken, texten högst :body_limit. Sätt rubrik och text inom raka dubbla citattecken och dubblera dem inuti fältet. En fysisk rad per berättelse. Utelämna Markdown, kommentarer, författarfält, tomma rader och numrering. Kontrollera antal, kolumner, gränser och upprepningar.
PROMPT,
];
