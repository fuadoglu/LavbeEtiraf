<?php

return [
    'guide' => 'CSV nümunəsi və yazı promptu',
    'example' => 'Bir etiraf üçün hazır CSV nümunəsi',
    'format' => 'UTF-8 istifadə et. Ayırıcı vergüldür. Vergül, dırnaq və ya sətirsonu olan sahəni düz qoşa dırnaqla bağla. Mətnin içindəki hər düz qoşa dırnağı iki dəfə yaz.',
    'sample_title' => 'Atamın «yaxşıyam» deməyinə inanmışdım',
    'sample_body' => 'Bazar günü atamgilə gedəndə çaydanı yenə özü götürdü. Əli əsdiyini görüb "mən süzərəm" dedim. Elə oradaca başa düşdüm ki, aylarla halını soruşsam da, cavabını eşitməkdən qorxduğum üçün ona kömək təklif etməmişəm.',
    'prompt_title' => 'Köçürməyə hazır prompt',
    'prompt_steps' => 'Dili və kateqoriyanı seçib promptu köçür. Hazır CSV-ni aşağıdakı formaya yapışdır və önbaxışı yoxla.',
    'copy' => 'Promptu köçür',
    'copied' => 'Prompt köçürüldü.',
    'copy_manually' => 'Mətn seçildi. Brauzerin köçürmə əməliyyatından istifadə et.',
    'fields' => [
        'locale' => 'Aşağıdakı siyahıdan hesabına icazə verilən dil kodunu olduğu kimi yaz. Məsələn, Braziliya portuqalcası üçün pt-br yazılır.',
        'category' => 'Etirafın aid olduğu bir mövzunun kodunu seç. Seçəndə mövzunun əhatəsi aşağıda görünür.',
        'title' => 'Məcburidir. Etirafın dilində təbii başlıq yaz. Ən çox :title_limit simvol.',
        'body' => 'Məcburidir. Başlıqla eyni dildə etiraf mətni yaz. Ən çox :body_limit simvol.',
        'author' => 'İstəyə bağlıdır. Açıq müəllif adı üçün başlığı :author_header kimi yaz və hər sətirdə beşinci sahəni saxla. Boş sahə anonim qalır. Ad ən çox :author_limit simvol ola bilər.',
    ],
    'prompt' => <<<'PROMPT'
Lavbe üçün seçilən bir mövzuda dəqiq :count uydurma etiraf yaz. Yazı dili {language}, CSV dil kodu {locale}. Mövzu {topic}, CSV mövzu kodu {category}. Bu mövzunun sərhədi belədir — {description}

Hər etirafı hadisəni yaşayan ayrı bir yetkin insanın dilindən yaz. Danışanın həqiqətən nə etdiyini, nəyi gizlətdiyini və niyə indi danışdığını oxucu konkret səhnədən duysun. Gündəlik həyat, münasibətlər və danışıq tərzi seçilən dildə təbii səslənsin. Yerli çalarları söhbətə uyğun yerdə işlət. Bir dili danışan hamını eyni həyat tərzinə, təbəqəyə və ya fikrə aid etmə.

Bütün müəlliflər eyni cür danışırmış kimi səslənməsin. Fərqli yaş, həyat şəraiti, baxış, cümlə ritmi və emosional dərəcə seç. Adi, sevindirici və yöndəmsiz anlara da yer ver. Başlığı əsas hadisədən çıxar. Süni sarsıntı, klik tələsi, şablon girişlər, sözbəsöz tərcümə və məcburi həyat dərslərindən qaç. Həqiqi adamlardan, tanıda biləcək məlumatlardan və hazır mətnlərdən istifadə etmə. Məzmunu 18+ icma qaydalarına uyğun saxla.

Çıxış yalnız xam UTF-8 CSV olsun. İlk sətir dəyişmədən `:header` olsun. Ardınca dəqiq :count məlumat sətri yaz. Hər sətirdə eyni {locale} və {category} kodlarını işlət. Başlıq :title_limit, mətn :body_limit simvoldan uzun olmasın. Başlıqla mətni düz qoşa dırnaqla bağla, içəridəki hər düz qoşa dırnağı ikiqat yaz. Hər etirafı bir fiziki sətirdə saxla. Markdown, izah, müəllif sütunu, boş sətir və sıra nömrəsi əlavə etmə. Sonda təkrarları, kodları, sütun sayını və mətn hədlərini yoxla.
PROMPT,
];
