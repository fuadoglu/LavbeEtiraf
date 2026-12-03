<?php

return [
    'guide' => 'Formato e colonne del CSV',
    'example' => 'Esempio di CSV pronto da usare',
    'format' => 'Usa UTF-8 e separa i campi con virgole. Racchiudi tra virgolette doppie dritte i campi con virgole, virgolette o ritorni a capo. Raddoppia le virgolette doppie dritte all’interno del campo.',
    'sample_title' => 'Ho creduto a papà quando mi ha detto che stava bene',
    'sample_body' => 'Domenica papà ha ripreso in mano il bollitore. Gli tremava la mano e gli ho detto: "Verso io". Da mesi gli chiedevo come stava. Solo allora mi sono accorto che non gli avevo mai offerto aiuto perché temevo la sua risposta.',
    'prompt_title' => 'Istruzioni pronte da copiare',
    'prompt_steps' => 'Scegli lingue, categorie e quantità. Controlla la distribuzione, copia il prompt e incolla sotto il CSV ottenuto.',
    'copy' => 'Copia le istruzioni',
    'copied' => 'Testo copiato.',
    'copy_manually' => 'Il testo è selezionato. Usa il comando di copia del browser.',
    'fields' => [
        'locale' => 'Usa esattamente uno dei codici consentiti dal tuo account. Per il portoghese brasiliano il codice è pt-br.',
        'category' => 'Scegli il codice di una categoria. Sotto il selettore trovi il suo ambito.',
        'title' => 'Obbligatorio. Scrivi un titolo naturale nella lingua del racconto. Massimo :title_limit caratteri.',
        'body' => 'Obbligatorio. Scrivi il racconto nella stessa lingua del titolo. Massimo :body_limit caratteri.',
        'author' => 'Nome pubblico facoltativo. Usa :author_header e mantieni il quinto campo in ogni riga. Lascialo vuoto per l’anonimato. Massimo :author_limit caratteri.',
    ],
    'prompt' => <<<'PROMPT'
Scrivi per Lavbe esattamente :count confessioni fittizie in prima persona. Rispetta le quantità per ogni coppia lingua-categoria, i limiti del tema e la distribuzione delle lunghezze. Crea storie diverse per ogni lingua.

{pairs}

{topics}

{lengths}

Scrivi in prima persona, con una voce adulta diversa per ogni confessione. Parti da una scena quotidiana, un dettaglio concreto e un motivo per confidarsi proprio adesso. Fai suonare naturali le relazioni, le abitudini e i dialoghi nella lingua scelta. Inserisci dettagli locali dove si adattano alla persona, senza ridurre un’intera comunità a uno stereotipo.

Dai a ogni voce una verità concreta che fatica ad ammettere. Falla emergere da un gesto, un silenzio voluto o una reazione inattesa. C’è chi va subito al punto, chi ride di sé e chi è ancora arrabbiato. Varia quello che resta irrisolto. Evita riempitivi nei testi brevi. In quelli lunghi ogni dettaglio deve chiarire un evento o una decisione. Distribuisci le lunghezze tra le categorie.

Varia le situazioni, il ritmo, le emozioni, gli inizi e i finali. Dai spazio anche ai momenti quieti, teneri o imbarazzanti. Ricava il titolo dalla storia. Evita acchiappaclic, formule ripetute, traduzioni letterali e morali forzate. Usa storie inventate, senza persone reali o dati che permettano di identificarle. Rispetta le regole della comunità 18+.

Restituisci soltanto CSV grezzo in UTF-8. La prima riga deve essere esattamente `:header`, seguita da :count righe con i codici indicati. Il titolo può avere :title_limit caratteri e il testo :body_limit. Racchiudi entrambi i campi tra virgolette doppie diritte e raddoppia quelle interne. Usa una riga fisica per racconto. Ometti Markdown, spiegazioni, numerazione, righe vuote e autore. Controlla totale, quantità per coppia, lunghezze, quattro colonne e trame ripetute.
PROMPT,
];
