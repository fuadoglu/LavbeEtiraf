<?php

return [
    'guide' => 'CSV-muoto ja sarakkeet',
    'example' => 'Valmis CSV-esimerkki',
    'format' => 'Käytä UTF-8-koodausta ja pilkkua erottimena. Ympäröi pilkun, lainausmerkin tai rivinvaihdon sisältävä kenttä suorilla lainausmerkeillä. Kahdenna kentän sisällä olevat suorat lainausmerkit.',
    'sample_title' => 'Uskoin isää, kun hän sanoi pärjäävänsä',
    'sample_body' => 'Sunnuntaina isä tarttui taas vedenkeittimeen. Hänen kätensä vapisi, joten sanoin: "Minä voin kaataa." Olin kysellyt kuukausia, miten hän pärjäsi. Vasta silloin tajusin, etten ollut tarjoutunut auttamaan, koska pelkäsin vastausta.',
    'prompt_title' => 'Kopioitava kirjoitusohje',
    'prompt_steps' => 'Valitse kielet, kategoriat, mahdolliset ala-aiheet ja tarinoiden määrä. Tarkista jakauma, kopioi kehote ja liitä valmis CSV alle.',
    'copy' => 'Kopioi ohje',
    'copied' => 'Teksti kopioitu.',
    'copy_manually' => 'Teksti on valittu. Kopioi se selaimen kopiointitoiminnolla.',
    'fields' => [
        'locale' => 'Käytä sellaisenaan jotakin tilillesi sallittua kielikoodia. Brasilianportugalin koodi on pt-br.',
        'category' => 'Kirjoita jokaiselle riville tarinan pääkategorian koodi.',
        'subtopic' => 'Lisää tämä sarake heti category-sarakkeen jälkeen. Kopioi yhden kyseiseen kategoriaan kuuluvan ala-aiheen koodi sellaisenaan. Tyhjä kenttä tarkoittaa automaattista valintaa. Voit jättää sarakkeen pois, jos et ole valinnut erään yhtään ala-aihetta.',
        'title' => 'Pakollinen. Kirjoita luonteva otsikko kertomuksen kielellä. Enintään :title_limit merkkiä.',
        'body' => 'Pakollinen. Kirjoita kertomus samalla kielellä kuin otsikko. Enintään :body_limit merkkiä.',
        'author' => 'Jos haluat näyttää julkisen nimen suorassa tuonnissa, lisää viimeiseksi sarakkeeksi author. Esimerkki otsikkorivistä — :author_header. Nimessä voi olla enintään :author_limit merkkiä. Jätä viimeinen kenttä tyhjäksi nimettömiä julkaisuja varten.',
    ],
    'prompt' => <<<'PROMPT'
Kirjoita Lavbeen täsmälleen :count kuvitteellista tunnustusta minämuodossa. Noudata kullekin ryhmälle annettua määrää, aiheiden rajoja ja pituusjakaumaa. Kirjoita kullekin kielelle omat tarinat.

{pairs}

{topics}

{lengths}

Anna jokaiselle kertomukselle oma aikuinen minäkertoja. Rakenna teksti arkisen tilanteen, konkreettisen yksityiskohdan ja sen varaan, miksi kertoja haluaa puhua juuri nyt. Käytä valitulle kielelle luontevaa puhetta, arkea ja ihmissuhteita. Valitse paikallisia yksityiskohtia, jotka sopivat henkilölle, älä yleistä koko kieliyhteisöä.

Anna kullekin kertojalle konkreettinen totuus, jota on vaikea sanoa ääneen. Se voi selvitä teosta, tietoisesta vaikenemisesta tai yllättävästä reaktiosta. Yksi menee heti asiaan, toinen nauraa itselleen ja kolmas on vielä vihainen. Jätä osa käänteistä ratkaisematta. Pidä lyhyt teksti tiiviinä ja käytä pitkässä tekstissä vain tapahtumaa tai päätöstä valaisevia yksityiskohtia. Jaa eri pituuksia kategorioiden kesken.

Vaihtele kertojia, elämäntilanteita, tunteita, alkuja ja loppuja. Mukaan mahtuu myös hiljaisia, lämpimiä ja kiusallisia hetkiä. Anna tarinan itsensä synnyttää otsikko. Vältä klikkiotsikoita, valmiita kaavoja, sanatarkkoja käännöksiä ja päälle liimattuja opetuksia. Älä käytä oikeita henkilöitä tai tunnistettavia tietoja. Noudata 18+ yhteisösääntöjä.

Palauta vain raakaa UTF-8-CSV-tekstiä. Ensimmäisen rivin on oltava täsmälleen `:header`. Lisää sen jälkeen :count datariviä annetuilla koodeilla. Otsikon enimmäispituus on :title_limit ja tekstin :body_limit merkkiä. Sulje molemmat kentät suoriin lainausmerkkeihin ja kahdenna sellaiset lainausmerkit kentän sisällä. Pidä kukin tarina yhdellä fyysisellä rivillä. Jätä pois Markdown, selitykset, numerointi, tyhjät rivit ja tekijäkentät. Tarkista kokonaismäärä, ryhmäkohtaiset määrät ja tekstien pituudet. Varmista, että sarakkeet vastaavat otsikkoriviä eivätkä juonet toistu.
PROMPT,
];
