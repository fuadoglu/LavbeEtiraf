<?php

return [
    'guide' => 'CSV örneği ve yazım istemi',
    'example' => 'Kullanıma hazır CSV örneği',
    'format' => 'UTF-8 kullan ve alanları virgülle ayır. Virgül, çift tırnak veya satır sonu içeren alanları düz çift tırnakla çevrele. Alan içindeki düz çift tırnakları ikile.',
    'sample_title' => 'Babam iyi olduğunu söyleyince inanmıştım',
    'sample_body' => 'Pazar günü babam yine çaydanlığa uzandı. Eli titriyordu. "Ben koyarım" dedim. Aylarca nasıl olduğunu sormuştum ama cevabından korktuğum için yardım önerisinde bulunmadığımı o an fark ettim.',
    'prompt_title' => 'Kopyalamaya hazır istem',
    'prompt_steps' => 'Dili ve kategoriyi seçip istemi kopyala. Oluşan CSV’yi aşağıdaki alana yapıştır ve önizlemeyi kontrol et.',
    'copy' => 'İstemi kopyala',
    'copied' => 'İstem kopyalandı.',
    'copy_manually' => 'Metin seçildi. Tarayıcının kopyalama komutunu kullan.',
    'fields' => [
        'locale' => 'Hesabına açık olan dil kodlarından birini aynen yaz. Örneğin Brezilya Portekizcesi için pt-br kullanılır.',
        'category' => 'Bir kategori kodu seç. Kategorinin kapsamı seçicinin altında görünür.',
        'title' => 'Zorunlu. İtirafın dilinde doğal bir başlık yaz. En fazla :title_limit karakter.',
        'body' => 'Zorunlu. Metin başlıkla aynı dilde olmalı. En fazla :body_limit karakter.',
        'author' => 'Herkese açık ad isteğe bağlıdır. :author_header başlığını kullan ve her satırda beşinci alanı bırak. Boş alan anonim olur. En fazla :author_limit karakter.',
    ],
    'prompt' => <<<'PROMPT'
Lavbe için {language} dilinde tam :count kurgusal itiraf yaz. Her kayıtta dil kodu {locale}, kategori kodu {category} ({topic}) olsun. Kategorinin kapsamı — {description}

Her itirafı farklı bir yetişkinin ağzından yaz. Somut bir sahne, gündelik bir ayrıntı ve anlatıcının tam şimdi konuşmak istemesinin bir nedeni olsun. İlişkiler, rutinler ve konuşma biçimleri seçilen dilde doğal duyulsun. Yerel ayrıntıları kişiye ve duruma uyduğu yerde kullan. Bir dili konuşan herkesi aynı yaşam biçimine indirgeme.

Karakterlerin hayat koşullarını, sesini, duygularını, başlangıçları ve sonları çeşitlendir. Sakin, sıcak ya da mahcup edici anlara da yer ver. Başlığı hikâyenin içinden çıkar. Tık tuzağından, hazır kalıplardan, kelimesi kelimesine çeviriden ve zorlama derslerden kaçın. Gerçek kişi, tanıtıcı bilgi veya başka metin kullanma. 18+ topluluk kurallarına uy.

Yalnızca ham UTF-8 CSV döndür. İlk satır tam olarak `:header`, devamı tam :count veri satırı olsun. Her satırda {locale} ve {category} kodlarını tekrarla. Başlık :title_limit, metin :body_limit karakteri geçmesin. Başlık ve metni düz çift tırnak içine al. İçerideki her düz çift tırnağı ikile. Her itiraf tek fiziksel satırda olsun. Markdown, açıklama, yazar alanı, boş satır ve numara ekleme. Satır sayısını, sütunları, sınırları ve tekrarları kontrol et.
PROMPT,
];
