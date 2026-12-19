<?php

return [
    'guide' => 'CSV formatı və sütunlar',
    'example' => 'CSV format nümunəsi',
    'format' => 'UTF-8 istifadə et. Ayırıcı vergüldür. Vergül, dırnaq və ya sətirsonu olan sahəni düz qoşa dırnaqla bağla. Mətnin içindəki hər düz qoşa dırnağı iki dəfə yaz.',
    'sample_title' => 'Atamın «yaxşıyam» deməyinə inanmışdım',
    'sample_body' => 'Bazar günü atamgilə gedəndə çaydanı yenə özü götürdü. Əli əsdiyini görüb "mən süzərəm" dedim. Elə oradaca başa düşdüm ki, aylarla halını soruşsam da, cavabını eşitməkdən qorxduğum üçün ona kömək təklif etməmişəm.',
    'prompt_title' => 'Köçürməyə hazır prompt',
    'prompt_steps' => 'Dilləri, kateqoriyaları və etiraf sayını seç. İstəsən, alt mövzuları da qeyd et. Bölgünü yoxla, promptu köçür və hazır CSV-ni aşağıdakı formaya yapışdır.',
    'copy' => 'Promptu köçür',
    'copied' => 'Mətn köçürüldü.',
    'copy_manually' => 'Mətn seçildi. Brauzerin köçürmə əməliyyatından istifadə et.',
    'fields' => [
        'locale' => 'Aşağıdakı siyahıdan hesabına icazə verilən dil kodunu olduğu kimi yaz. Məsələn, Braziliya portuqalcası üçün pt-br yazılır.',
        'category' => 'Hər sətirdə etirafın əsas kateqoriyasının kodunu yaz.',
        'subtopic' => 'category sütunundan sonra həmin kateqoriyaya aid bir alt mövzunun kodunu olduğu kimi yaz. Avtomatik seçim üçün sahəni boş saxla. Paketdə alt mövzu seçilməyibsə, bu sütunu əlavə etməyə bilərsən.',
        'title' => 'Məcburidir. Etirafın dilində təbii başlıq yaz. Ən çox :title_limit simvol.',
        'body' => 'Məcburidir. Başlıqla eyni dildə etiraf mətni yaz. Ən çox :body_limit simvol.',
        'author' => 'Birbaşa idxalda müəllifin adını göstərmək üçün son sütun kimi author əlavə et. Başlıq nümunəsi — :author_header. Ad ən çox :author_limit simvol ola bilər. Anonim yazılar üçün son sahəni boş saxla.',
    ],
    'prompt' => <<<'PROMPT'
Lavbe üçün dəqiq :count uydurma etiraf yaz. Aşağıdakı hər qrup üçün ayrılmış saya, mövzunun sərhədinə və mətn uzunluğu bölgüsünə əməl et. Hər dil üçün fərqli hekayələr yaz.

{pairs}

{topics}

{lengths}

Hər etirafı hadisəni yaşayan ayrı bir yetkin insanın dilindən yaz. Danışanın həqiqətən nə etdiyini, nəyi gizlətdiyini və niyə indi danışdığını oxucu konkret səhnədən duysun. Gündəlik həyat, münasibətlər və danışıq tərzi seçilən dildə təbii səslənsin. Yerli çalarları söhbətə uyğun yerdə işlət. Bir dili danışan hamını eyni həyat tərzinə, təbəqəyə və ya fikrə aid etmə.

Hər hekayədə danışanın dilə gətirməkdə çətinlik çəkdiyi bir həqiqət olsun. Bunu etdiyi hərəkətdən, bilərəkdən demədiyi bir sözdən və ya özündən gözləmədiyi reaksiyadan göstər. Biri mətləbə iki cümlədə gəlsin, o biri özünə gülsün, üçüncünün hirsi hələ soyumasın. Eyni sirr, üzəçıxma və barışıq ardıcıllığını təkrarlama. Bəzən nəticə cavabsız qalsın. Qısa mətni süni arxa planla uzatma. Uzun mətndə hər detal hadisəni və ya qərarı daha aydın etsin. Fərqli uzunluqları mümkün qədər müxtəlif kateqoriyalara yay.

Bütün müəlliflər eyni cür danışırmış kimi səslənməsin. Fərqli yaş, həyat şəraiti, baxış, cümlə ritmi və emosional dərəcə seç. Adi, sevindirici və yöndəmsiz anlara da yer ver. Başlığı əsas hadisədən çıxar. Süni sarsıntı, klik tələsi, şablon girişlər, sözbəsöz tərcümə və məcburi həyat dərslərindən qaç. Həqiqi adamlardan, tanıda biləcək məlumatlardan və hazır mətnlərdən istifadə etmə. Məzmunu 18+ icma qaydalarına uyğun saxla.

Yalnız xam UTF-8 CSV qaytar. Birinci sətir dəqiq `:header` olsun. Ardınca dəqiq :count məlumat sətri yaz və hər sətirdə bölgüdə göstərilən kodlardan istifadə et. Başlıq ən çox :title_limit, mətn ən çox :body_limit simvol olsun. Başlığı və mətni düz qoşa dırnaqla bağla, içindəki hər düz qoşa dırnağı ikiqat yaz və hər etirafı bir fiziki sətirdə saxla. Markdown, izah, sıra nömrəsi, boş sətir və müəllif sütunu əlavə etmə. Sonda ümumi sayı, hər qrup üzrə bölgünü, mətnlərin uzunluğunu, sütunların başlığa uyğunluğunu və süjet təkrarlarını yoxla.
PROMPT,
];
