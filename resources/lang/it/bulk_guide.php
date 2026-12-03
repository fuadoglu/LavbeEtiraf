<?php

return [
    'guide' => 'Esempio CSV e istruzioni di scrittura',
    'example' => 'Esempio di CSV pronto da usare',
    'format' => 'Usa UTF-8 e separa i campi con virgole. Racchiudi tra virgolette doppie dritte i campi con virgole, virgolette o ritorni a capo. Raddoppia le virgolette doppie dritte all’interno del campo.',
    'sample_title' => 'Ho creduto a papà quando mi ha detto che stava bene',
    'sample_body' => 'Domenica papà ha ripreso in mano il bollitore. Gli tremava la mano e gli ho detto: "Verso io". Da mesi gli chiedevo come stava. Solo allora mi sono accorto che non gli avevo mai offerto aiuto perché temevo la sua risposta.',
    'prompt_title' => 'Istruzioni pronte da copiare',
    'prompt_steps' => 'Scegli la lingua e la categoria, poi copia le istruzioni. Incolla il CSV ottenuto nel modulo e controlla l’anteprima.',
    'copy' => 'Copia le istruzioni',
    'copied' => 'Istruzioni copiate.',
    'copy_manually' => 'Il testo è selezionato. Usa il comando di copia del browser.',
    'fields' => [
        'locale' => 'Usa esattamente uno dei codici consentiti dal tuo account. Per il portoghese brasiliano il codice è pt-br.',
        'category' => 'Scegli il codice di una categoria. Sotto il selettore trovi il suo ambito.',
        'title' => 'Obbligatorio. Scrivi un titolo naturale nella lingua del racconto. Massimo :title_limit caratteri.',
        'body' => 'Obbligatorio. Scrivi il racconto nella stessa lingua del titolo. Massimo :body_limit caratteri.',
        'author' => 'Nome pubblico facoltativo. Usa :author_header e mantieni il quinto campo in ogni riga. Lascialo vuoto per l’anonimato. Massimo :author_limit caratteri.',
    ],
    'prompt' => <<<'PROMPT'
Scrivi esattamente :count confessioni di fantasia per Lavbe in {language}. Usa in ogni riga i codici {locale} e {category} ({topic}). Ambito della categoria — {description}

Scrivi in prima persona, con una voce adulta diversa per ogni confessione. Parti da una scena quotidiana, un dettaglio concreto e un motivo per confidarsi proprio adesso. Fai suonare naturali le relazioni, le abitudini e i dialoghi nella lingua scelta. Inserisci dettagli locali dove si adattano alla persona, senza ridurre un’intera comunità a uno stereotipo.

Varia le situazioni, il ritmo, le emozioni, gli inizi e i finali. Dai spazio anche ai momenti quieti, teneri o imbarazzanti. Ricava il titolo dalla storia. Evita acchiappaclic, formule ripetute, traduzioni letterali e morali forzate. Usa storie inventate, senza persone reali o dati che permettano di identificarle. Rispetta le regole della comunità 18+.

Restituisci solo CSV UTF-8. Prima riga `:header`, seguita da esattamente :count righe di dati. Ripeti {locale} e {category} in ogni riga. Il titolo può avere fino a :title_limit caratteri e il testo fino a :body_limit. Racchiudi titolo e testo tra virgolette doppie dritte e raddoppia le virgolette interne. Una riga fisica per confessione. Niente Markdown, commenti, campo autore, numeri o righe vuote. Verifica conteggio, colonne, limiti e duplicati.
PROMPT,
];
