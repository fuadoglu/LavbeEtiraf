<?php

return [
    'guide' => 'CSV-esimerkki ja kirjoitusohje',
    'example' => 'Valmis CSV-esimerkki',
    'format' => 'Käytä UTF-8-koodausta ja pilkkua erottimena. Ympäröi pilkun, lainausmerkin tai rivinvaihdon sisältävä kenttä suorilla lainausmerkeillä. Kahdenna kentän sisällä olevat suorat lainausmerkit.',
    'sample_title' => 'Uskoin isää, kun hän sanoi pärjäävänsä',
    'sample_body' => 'Sunnuntaina isä tarttui taas vedenkeittimeen. Hänen kätensä vapisi, joten sanoin: "Minä voin kaataa." Olin kysellyt kuukausia, miten hän pärjäsi. Vasta silloin tajusin, etten ollut tarjoutunut auttamaan, koska pelkäsin vastausta.',
    'prompt_title' => 'Kopioitava kirjoitusohje',
    'prompt_steps' => 'Valitse kieli ja aihe ja kopioi ohje. Liitä valmis CSV alla olevaan lomakkeeseen ja tarkista esikatselu.',
    'copy' => 'Kopioi ohje',
    'copied' => 'Ohje kopioitiin.',
    'copy_manually' => 'Teksti on valittu. Kopioi se selaimen kopiointitoiminnolla.',
    'fields' => [
        'locale' => 'Käytä sellaisenaan jotakin tilillesi sallittua kielikoodia. Brasilianportugalin koodi on pt-br.',
        'category' => 'Valitse yhden aiheen koodi. Aiheen kuvaus näkyy valinnan alla.',
        'title' => 'Pakollinen. Kirjoita luonteva otsikko kertomuksen kielellä. Enintään :title_limit merkkiä.',
        'body' => 'Pakollinen. Kirjoita kertomus samalla kielellä kuin otsikko. Enintään :body_limit merkkiä.',
        'author' => 'Vapaaehtoinen julkinen nimi. Käytä otsikkoriviä :author_header ja säilytä viides kenttä joka rivillä. Tyhjä kenttä tarkoittaa nimettömyyttä. Enintään :author_limit merkkiä.',
    ],
    'prompt' => <<<'PROMPT'
Kirjoita Lavbeen täsmälleen :count kuvitteellista tunnustusta kielellä {language}. Käytä jokaisella rivillä kielikoodia {locale} ja aihekoodia {category} ({topic}). Aiheen rajaus — {description}

Anna jokaiselle kertomukselle oma aikuinen minäkertoja. Rakenna teksti arkisen tilanteen, konkreettisen yksityiskohdan ja sen varaan, miksi kertoja haluaa puhua juuri nyt. Käytä valitulle kielelle luontevaa puhetta, arkea ja ihmissuhteita. Valitse paikallisia yksityiskohtia, jotka sopivat henkilölle, älä yleistä koko kieliyhteisöä.

Vaihtele kertojia, elämäntilanteita, tunteita, alkuja ja loppuja. Mukaan mahtuu myös hiljaisia, lämpimiä ja kiusallisia hetkiä. Anna tarinan itsensä synnyttää otsikko. Vältä klikkiotsikoita, valmiita kaavoja, sanatarkkoja käännöksiä ja päälle liimattuja opetuksia. Älä käytä oikeita henkilöitä tai tunnistettavia tietoja. Noudata 18+ yhteisösääntöjä.

Palauta pelkkä UTF-8 CSV. Ensimmäinen rivi on `:header`, ja sitä seuraa täsmälleen :count tietoriviä. Toista {locale} ja {category} joka rivillä. Otsikko on enintään :title_limit merkkiä ja teksti enintään :body_limit merkkiä. Ympäröi otsikko ja teksti suorilla lainausmerkeillä ja kahdenna kentän sisäiset lainausmerkit. Yksi fyysinen rivi kertomusta kohti. Jätä pois Markdown, selitykset, kirjoittajakenttä, tyhjät rivit ja numerointi. Tarkista rivimäärä, sarakkeet, pituudet ja toisto.
PROMPT,
];
