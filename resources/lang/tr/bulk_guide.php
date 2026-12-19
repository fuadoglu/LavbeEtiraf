<?php

return [
    'guide' => 'CSV biçimi ve sütunlar',
    'example' => 'Kullanıma hazır CSV örneği',
    'format' => 'UTF-8 kullan ve alanları virgülle ayır. Virgül, çift tırnak veya satır sonu içeren alanları düz çift tırnakla çevrele. Alan içindeki düz çift tırnakları ikile.',
    'sample_title' => 'Babam iyi olduğunu söyleyince inanmıştım',
    'sample_body' => 'Pazar günü babam yine çaydanlığa uzandı. Eli titriyordu. "Ben koyarım" dedim. Aylarca nasıl olduğunu sormuştum ama cevabından korktuğum için yardım önerisinde bulunmadığımı o an fark ettim.',
    'prompt_title' => 'Kopyalamaya hazır istem',
    'prompt_steps' => 'Dilleri, kategorileri ve itiraf sayısını seç. İstersen alt konu da ekle. Dağılımı kontrol et, istemi kopyala ve çıkan CSV’yi aşağıdaki alana yapıştır.',
    'copy' => 'İstemi kopyala',
    'copied' => 'Metin kopyalandı.',
    'copy_manually' => 'Metin seçildi. Tarayıcının kopyalama komutunu kullan.',
    'fields' => [
        'locale' => 'Hesabına açık olan dil kodlarından birini aynen yaz. Örneğin Brezilya Portekizcesi için pt-br kullanılır.',
        'category' => 'Her satıra itirafın ana kategori kodunu yaz.',
        'subtopic' => 'Bu sütunu category sütunundan sonra ekle. Kategorinin alt konularından birinin kodunu aynen yaz veya otomatik seçim için alanı boş bırak. Pakette hiç alt konu seçmediysen bu sütunu eklemeyebilirsin.',
        'title' => 'Zorunlu. İtirafın dilinde doğal bir başlık yaz. En fazla :title_limit karakter.',
        'body' => 'Zorunlu. Metin başlıkla aynı dilde olmalı. En fazla :body_limit karakter.',
        'author' => 'Doğrudan içe aktarırken yazarın adını göstermek için son sütuna author ekle. Örnek başlık satırı — :author_header. Ad en fazla :author_limit karakter olabilir. Anonim itiraflar için son alanı boş bırak.',
    ],
    'prompt' => <<<'PROMPT'
Lavbe için birinci tekil şahısla tam :count kurmaca itiraf yaz. Aşağıdaki her grup için belirtilen sayıya, konu sınırlarına ve uzunluk dağılımına uy. Her dil için farklı hikâyeler kur.

{pairs}

{topics}

{lengths}

Her itirafı farklı bir yetişkinin ağzından yaz. Somut bir sahne, gündelik bir ayrıntı ve anlatıcının tam şimdi konuşmak istemesinin bir nedeni olsun. İlişkiler, rutinler ve konuşma biçimleri seçilen dilde doğal duyulsun. Yerel ayrıntıları kişiye ve duruma uyduğu yerde kullan. Bir dili konuşan herkesi aynı yaşam biçimine indirgeme.

Her anlatıcının dile getirmekte zorlandığı somut bir gerçek olsun. Bunu bir hareketten, bilerek sustuğu bir andan veya beklemediği bir tepkiden göster. Kimi hemen konuya girsin, kimi kendine gülsün, kiminin öfkesi hâlâ dinmemiş olsun. Sonuçların bir kısmı açıkta kalabilir. Kısa itiraflara dolgu ekleme. Uzun metinlerde ayrıntılar olayı veya kararı açıklasın. Farklı uzunlukları kategorilere yay.

Karakterlerin hayat koşullarını, sesini, duygularını, başlangıçları ve sonları çeşitlendir. Sakin, sıcak ya da mahcup edici anlara da yer ver. Başlığı hikâyenin içinden çıkar. Tık tuzağından, hazır kalıplardan, kelimesi kelimesine çeviriden ve zorlama derslerden kaçın. Gerçek kişi, tanıtıcı bilgi veya başka metin kullanma. 18+ topluluk kurallarına uy.

Yalnızca ham UTF-8 CSV döndür. İlk satır tam olarak `:header` olsun. Ardından belirtilen kodlarla tam :count veri satırı yaz. Başlık en fazla :title_limit, gövde :body_limit karakter olsun. İki alanı düz çift tırnakla çevrele ve içlerindeki düz çift tırnakları iki kez yaz. Her itiraf tek fiziksel satırda kalsın. Markdown, açıklama, numara, boş satır ve yazar alanı ekleme. Toplamı, grup başına sayıyı, metin uzunluklarını, sütunların başlıkla uyumunu ve tekrarlanan olay örgülerini kontrol et.
PROMPT,
];
