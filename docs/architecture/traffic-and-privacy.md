# Səthlər, razılıq, reklam və keş müqaviləsi

**İctimai Cloudflare Worker üçün [LAV-169 qaydası](../delivery/cloudflare/measurement-search.md) aşağıdakı ilkin rejimdən üstündür.** Server uğurlu ictimai səhifə cavablarını ayrıca, identifikatorsuz saya bilər. Oxucu bu sayğacı ayrıca söndürə və yenidən aça bilər. Könüllü oxu statistikası ayrıca qalır. Təsdiqlənmiş Advanced rejimində seçimədək Google kukisiz ümumi səhifə siqnalı ala bilər. İmtina bunu dayandırır. Operator server sayğacını, məhdud GA4 rejimini və reklamı ölkə üzrə ayrıca məhdudlaşdıra bilər. Razılıqsız analitika yaddaşı, oxu hadisələri və reklam bağlıdır.

[SEO və monetizasiya qərarları](../seo-ads-analytics.md) ayrıca izah olunur. Bu cədvəl HTTP səviyyəsində tətbiqin istinadıdır. Analitika və reklam üçün ayrı razılıq tələb olunur. Hər xidmətin istehsal ayarları ayrıca yoxlanır.

| Səth | AdSense | GA4 | HTML / keş |
|---|---|---|---|
| Açıq dil lenti, mövzu | 6 və daha çox kart varsa və hər biri uyğundursa, beşinci kartdan sonra ən çox bir blok | Razılıqdan sonra ümumi oxu hadisələri | Məzmun ilkin HTML-dədir. Reklam və ya GA4 olan cavab `private, no-store` |
| Açıq etiraf detalı | Yalnız inline rəy və müəllif forması olmayan, ayrıca təsdiqlənmiş uyğun detalda bir blok | Worker-də razılıqla yalnız ayrıca təcrid edilmiş ictimai oxu hadisəsi. Laravel-də inline forma varsa bağlıdır | Yalnız cari approved public revision; iştirakçı və razılıq vəziyyəti dəyişdiyindən `private, no-store`. İndekslənən məzmun ilkin HTML-də qalır. |
| Rəy və müəllif cavabı yazma | Xeyr | Xeyr | Rəy forması etirafın altında inline görünür; ayrıca `/{locale}/participate/...` fallback-u da var. Bu formaları daşıyan cavab `private, no-store` olur, ayrıca fallback noindex-dir. |
| Etiraf yaz, redaktə, önizləmə, şikayət | Xeyr | Xeyr | `private, no-store`, noindex. URL və referrer-də mətn və sirr yoxdur. |
| Mənim, köhnə yazıların köçürülməsi, bərpa və heyət paneli | Xeyr | Xeyr | İcazə yoxlaması, `private, no-store`, noindex |
| Axtarış, 404/410, oflayn, hüquqi səhifələr | Xeyr | Xeyr | Səthə uyğun keş. Axtarış mətnini və şəxsi məlumatı saxlamır. Sitemap, robots və manifest HTML analitika etiketləri daşımır. |

Rəylər açıqdırsa etiraf detalının altında rəy forması ilkin HTML-də görünür; JavaScript işləməyəndə də göndəriş mümkündür. Ayrı form URL-si fallback kimi qalır. Inline forma olan sənədə AdSense və GA4 skriptləri daxil edilmir. Cloudflare Worker-də yalnız icazəli ictimai oxu üçün ayrıca sandbox çərçivəsi mümkündür. Çərçivə forma sahələrini, valideyn sənədin URL-ni və mətnini oxuya bilməməlidir. Detal səhifəsində reklam yalnız rəy forması bağlı, müəllif cavab forması olmayan və qalan uyğunluq şərtlərini keçən detalda başlaya bilər. Formadan sonra təmiz oxu URL-sinə və ya şəxsi status səthinə keçilir. İstifadəçinin yazdığı mətn query parametrinə çevrilmir. Təkcə CSS ilə reklamı gizlətmək məxfilik meyarını keçmir.

## İlk seçim və təkrar giriş

İlk uyğun oxucu səhifəsində Lavbe oxumağa mane olmayan qısa məlumat göstərir. İlkin HTML-də bağlı olan “Kuki seçimləri” bölməsi açıldıqda üç məqsəd üçün izah, eyni ölçüdə qəbul və imtina düymələri görünür. Fərdi ayarlara keçid həmişə açıqdır. Bunlar etirafın unikal oxunuşu, Google Analytics və Google reklamlarıdır. Əvvəlki seçimlərdən ən azı biri qüvvədədirsə, bildiriş yenidən açılmır. Oxucu `/{locale}/legal/cookies#cookie-choices` səhifəsində hər icazəni ayrıca verə və geri ala bilər.

- Yalnız açıq seçimlə göndərilən POST sorğusu icazə verir. `accept_all` və `decline_all` hər üç qərarı ayrı HttpOnly kukilərində saxlayır. Ayrı seçimdə `accept` və `decline` yalnız həmin məqsədə aiddir. Oxu statistikasından imtina edildikdə oxucu identifikatoru brauzerdən silinir. Ümumi aylıq trafik ölçməsinin öz seçimi var.
- JavaScript işləyəndə bildiriş ilk dəfə görünən tabda açılır. `localStorage` daxilində `lavbe-cookie-notice-until` yalnız bildirişin növbəti dəfə göstərilə biləcəyi günü saxlayır. Müddəti seçim kukiləri ilə eyni `analytics.reader_consent_days` parametri müəyyən edir. Standart müddət 365 gündür. Bu qeyddə oxucu, etiraf və seçim məlumatı yoxdur. Bildirişi bağlamaq və ya seçim etmədən keçmək icazə vermir.
- JavaScript və ya yerli yaddaş bağlıdırsa, cavab verilməyən bildiriş təkrar görünə bilər. Brauzer məlumatlarını təmizləmək də bildirişi qaytara bilər. Kuki seçiminin yadda saxlanması üçün brauzerdə kukilərə icazə olmalıdır.
- Toplu seçim də fərdi seçimlərlə eyni xidmət, səhifə və CMP yoxlamalarından keçir. Tətbiqin seçimi tələb olunan hallarda provayderin ayrıca razılıq sorğusunu əvəz etmir.

## AdSense qərarı

Server yalnız reklam icazəsi və aktiv ayarlarla, uyğun dil və regionda, kifayət qədər məzmunu olan açıq səhifədə yer ayırır. Cari etiraf, davam, rəylər və cavablar baxış qərarına uyğun olmalıdır. Brauzerdə yerin ayrılması ilə reklamın işə salınması ayrı mərhələlərdir. CMP-dən uyğun cavab gələnədək Lavbe reklam blokunu işə salmır.

Rəy və davam üçün reklam qərarı məzmunun təsdiqlənən versiyasına bağlanır. Yeni görünən versiya yoxlanılmadan reklamın aktiv qalması mümkün deyil. Keş müştərilər arasında razılıq daşımır. Etiraf detalının həssas hissəsi cari versiya və uyğunluqla serverdə yoxlanır, reklam başlatma yalnız həmin cavabda sahib olduğu siqnal və CMP nəticəsi ilə mümkün olur. Rəy uyğunluğu dəyişəndə tarixi reklamlı cache variantı xidmət edilmir. Qlobal söndürmə yeni HTML və canlı reklam başlatma yolunda yoxlanır. Artıq istifadəçinin cihazına gəlmiş reklamı geriyə çağırmaq vəd edilmir.

Detalda yerləşim etirafın tam mətnindən sonra, davam və oxu hərəkətlərindən vizual ayrılmış responsive sahədir. Domen və ads.txt hazır olmalıdır. Auto Ads, ekranı örtən yerlər, avtomatik refresh və istifadəçiyə klik çağırışı aktiv deyil. AdSense-in faktiki işləməsi region və operator tərəfindən ayrıca doğrulanır.

Ana lent və mövzu üçün açarlar, əsas və mobil reklam yerlərinin ID-ləri müstəqildir. Səhifədə bircə təsdiqsiz, süni intellekt mənşəli, bu cihazdan idarə edilən və ya dil məhdudiyyətli kart varsa, həmin lentə reklam qoyulmur. Yazının rəy forması detalda açıq olsa belə, forması olmayan lent üçün ayrıca reklam baxışı mümkündür. `GET /{locale}/feed/ad-check` eyni sıralama, kateqoriya və səhifəni 30 dəqiqəlik imza ilə təkrar açır. Parametrlərin, ayar versiyasının, sıralamanın və ya yazı versiyalarının dəyişməsi sorğunu dayandırır. Siyahıda 5 və ya daha az kart varsa yer ayrılmır.

### Razılığın geri götürülməsi

`GET /{locale}/external-consent/check` ayrıca HttpOnly seçimlərini yoxlayır. Gizli tab, bağlantının itməsi və səhifədən çıxış tətbiqin yeni göndərişlərini dayandırır. Geri qayıdışda, brauzerin yaddaşından açılışda və internet bərpa olunanda keşsiz cavab yenidən alınır. Digər tablara imtina siqnalı `BroadcastChannel` və imkan olduqda müvəqqəti `storage` hadisəsi ilə çatdırılır. Bu kanallar icazə verə bilməz. Razılıq geri götürüləndə tətbiq GA4 göndərişlərini söndürür və reklamı çıxarır. Əvvəlki ötürmələri bu üsulla silmək olmur.

### ADV-09 · Razılıq rejimləri

| Rejim | Analitika icazəsi serverdə təsdiqlənəndən sonra | Reklam icazəsi və yerin uyğunluğu təsdiqlənəndən sonra |
|---|---|---|
| `cookiebot` | [Cookiebot](https://www.cookiebot.com/en/developer/) açıq statistika seçimini də təsdiqləməlidir. | Açıq marketinq seçimi və Cookiebot CMP 134 üzrə uyğun TCF cavabı tələb olunur. |
| `google` | GA4 başlaya bilər. Təkcə analitika icazəsi AdSense və reklam razılığı mesajını yükləmir. | [Google mesajını](https://developers.google.com/funding-choices/fc-api-docs) gətirmək üçün AdSense skripti yüklənir. Yalnız Google CMP 300 üzrə uyğun TCF cavabından sonra Lavbe bloku `adsbygoogle.push` ilə işə sala bilər. |

Naməlum rejimdə hər iki xidmət dayanır. Hər iki rejimdə CMP xətası, natamam cavab, yanlış CMP nömrəsi və gözləmə vəziyyəti reklamı dayandırır. Region və məqsəd siqnalları [inteqrasiya sənədində](../seo-ads-analytics.md) göstərilir.

### ADV-06 · Gec yükləmə və məxfilik

- Səhifədə xarici teq olduqda şikayət növü seçilir və mətn forması ayrıca teqsiz səhifədə açılır. Başqa hallarda pəncərə içindəki formalar saxlanır. Tanınmış bot, prefetch, prerender və HEAD cavablarında teqlər verilmir.
- Detal səhifəsində tək reklam mətn və davamların ardınca gəlir. 100 piksel hündürlük, etiket və idarəetmə düymələrinə qədər ayrıca boşluq ayrılır. 250 pikseldən dar sahədə sorğu başlamır. Mobil reklam yeri 48 rem-dən dar ekranlar üçün ilk sorğuda seçilir. Ekranın çevrilməsi və geri sürüşdürmə əlavə sorğu yaratmır. [Boş reklam](https://support.google.com/adsense/answer/10762946) yalnız ekranın aşağı sərhədindən kənardadırsa yığışdırılır. Görünən düymələrin mövqeyi dəyişmir.
- Blok görünüş sahəsinə 300 piksel qalmış və sənəd görünən halda eyni domenə `GET /{locale}/confession/{publicId}/ad-check` göndərilir. Görünürlük və ayar versiyaları, hazırkı ictimai məzmun, sahibliyə məhdudiyyət, reklam seçimi və cari qərar yenidən yoxlanır. Yalnız 204 cavabı bir reklam sorğusuna yol açır. Digər cavablar, yönləndirmə və şəbəkə xətası sorğunu dayandırır. Yoxlama şəxsiyyət, sirr və mətn qaytarmır, oxu və aylıq HTML sayğacını artırmır. Cavab keşlənmir.
- Bu əməliyyatlar inteqrasiya üçün daxili yoxlamalardır. Xarici təminatçının öz şəbəkə parametrlərini və CMP nəticəsini istehsal qapısında ayrıca təsdiqləyin.

## GA4 hadisə müqaviləsi

| Hadisə | Göndərilən parametr |
|---|---|
| `page_view` | `content_locale`, `page_type`, `page_location` yalnız təmiz səth ünvanı, `page_title` yalnız Lavbe, `page_referrer` yalnız təsdiqlənmiş axtarış xidmətinin təmiz kök ünvanı və ya boş |
| `story_end_visible` | `content_locale`, `page_type` · əsas mətnin altındakı statistika sətrinin ən azı yarısı görünən tabda ardıcıl iki saniyə göründükdə səhifədə bir dəfə |
| `next_confession` | `content_locale`, `page_type` |
| `locale_change` | Worker yalnız `content_locale` və `page_type` ötürür. Keçid uğurlu baxışın sübutu deyil. |

Görünmə siqnalı oxucunun mətni sona qədər oxuduğuna zəmanət vermir. Reklam kliklərinə hadisə bağlanmır. GA4 skripti yüklənməzdən əvvəl standart razılıqlar rədd edilir və yalnız əvvəlcədən icazəli analitika yaddaşı açılır. GA4 reklam fərdiləşdirməsi və reklam məlumatları bağlı qalır.

Əlavə `user_id`, etiraf/rəy ID-si, müəllif aliası, kateqoriya marağı, mətn, açar, e-poçt, sətir referrer-i və sərbəst parametr qəbul edilmir. Varsayılan page view və Enhanced Measurement avtomatik göndərişləri söndürülür. Razılıqdan sonra da tag daxilində təmiz location, title və referrer hər başlanğıcda təyin olunur. Hadisə gövdəsini yoxlamaqla kifayətlənmə. DevTools və sınaq izləyicisi bütün şəbəkə yolunu, implicit parametrləri, URL və referrer-i yoxlasın. İcazəsiz və ya qeyri-müəyyən vəziyyətdə GA4 yüklənmir.

Sintetik qəbul nümunələri:

- Razılıqdan əvvəl analitika endpointlərinə **0** sorğu. Razılıqdan imtina, sonra qəbul və sonra geri alma ayrı sınaqlardır. Geri alma yeni göndərişləri dayandırır.
- Açıq rus etirafında qəbul edilmiş analitika üçün nümunə `content_locale=ru`, `page_type=confession`, `page_location=https://lavbe.com/ru/confession`, `page_title=Confession`. Canlı etirafın slug və ID-si, axtarış query-si, mətni və aliası yoxdur. Təmiz ünvan analitika etiketi üçündür, canonical HTML ünvanı dəyişmir.
- Oxu səhifəsində GA4 razılığı var, reklam razılığı seçilməyib. GA4 müvafiq konfiqurasiya ilə işləyə bilər, AdSense CMP-nin icazə verdiyi və təsdiqlənmiş qaydaya tabe qalır.
- Reklam uyğun detalda rəy forması açıldıqda, əsas sənəddə AdSense və GA4 skripti olmadığını yoxla. Təcrid edilmiş çərçivədə yalnız icazəli hadisələr görünməlidir. Sonra uyğun olmayan rəyin təsdiqini sına və yeni oxu cavabının reklamsız olduğunu yoxla.
- Azərbaycanca etiraf sitemap və oxu axınında var, AdSense kodu yoxdur. Təsdiqlənməmiş və ya geri çəkilmiş mətnin reklam və analitika tələb edən açıq cavabı yoxdur.

İstinadlar: [GA4 və şəxsi məlumat](https://support.google.com/analytics/answer/6366371) · [Basic Consent Mode](https://developers.google.com/tag-platform/security/concepts/consent-mode) · [AdSense UGC](https://support.google.com/adsense/answer/1355699)

[Sınaqlar: ADV-01, ADV-02 və ADV-03](../delivery/acceptance.md)

Sessiya sürücüsü database olduqda validasiya zamanı flash edilən etiraf/rəy mətni sessiya payload-unda şifrəli saxlanır (`SESSION_ENCRYPT=true`). İstehsal APP_KEY və backup ayrılığı, sessiya saxlama müddəti və backup retention operator tərəfindən ayrıca təsdiqlənməlidir; şifrələmə bu əməliyyat qərarlarını əvəz etmir.

## Reklam baxışı və ölçmə

Adminin mövcud versiyaya qərarı üç vəziyyətdən birini alır — gözləyir, uyğundur, rədd edilib. Rədd edilən yazı eyni görünürlük versiyası üçün növbəyə qayıtmır. Məzmun dəyişəndə yeni baxış tələb olunur. Dil məhdudiyyəti həmişə qüvvədədir. Rəy forması açıq olan etirafın müsbət qərarı yalnız uyğun lent üçün istifadə oluna bilər. Panel dil istisnasını, növbəti mərhələdə açıq formanı, qalan hallarda isə versiyanın qərarını sayır. Müəllif öz yazısında reklam görmür. Qlobal hazırlıq, ID, reklam və konkret yerin açarları, habelə oxucunun razılığı ayrıca tələb olunur.

`LAVBE_AGGREGATE_TRAFFIC=true` və ayrıca `lavbe_traffic_consent` icazəsi olduqda xarici xidmətlərdən asılı olmadan ana lent, mövzu və etiraf detalı üzrə GET cavabları sayılır. `public_traffic_months` yalnız ay, dil, səth, HTML cavablarının və reklam yeri ayrılmış cavabların sayını saxlayır. IP, URL, sessiya, etiraf və oxucu identifikatorları yoxdur. Ölkə bölgüsünü bu cədvəldən çıxarmaq mümkün deyil. Reklam yeri brauzerdəki CMP yoxlamasından əvvəl ayrıldığı üçün həqiqi göstərim sayını yalnız təminatçı təsdiqləyir.

Əvvəlki ayrıca aylıq detal sayğacları yalnız həm analitika, həm reklam razılığı olan, GA4 və reklam ayarları tam aktiv olan müəllifdən başqa oxucunun rəy forması bağlı səhifəyə adi GET sorğusunu əhatə edir. Prefetch, prerender və tanınan bot sorğuları sayılmır. Dil və ay üzrə ölçülmüş HTML cavabları və onlardan reklam kodu olanların sayı saxlanır. Yeni kuki yaradılmır. Yazı, ziyarətçi, şəbəkə və sessiya identifikatorları bu cədvəldə saxlanmır. Göstərim və gəlir yalnız provayderin ayrıca nəticələrindən götürülür. Təsdiq, reklam kodu, faktiki göstərim və gəlir ayrı ölçülərdir.

İcazəli GA4 səthində tövsiyə keçidinin açılması və dil seçimi ümumi, təmizlənmiş kontekstlə izlənir. Dil yalnız tətbiq kataloqundan seçilir. Bu hadisələr yalnız seçimi ölçür. Növbəti səhifənin açılması və real provayder çatdırılması üçün ayrıca sübut lazımdır.
