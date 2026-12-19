# Lavbe üçün axtarış avtomatlaşdırması

[LAV-115](https://github.com/fuadoglu/LavbeEtiraf/issues/240) · [Qəbul matrisi](acceptance.md) · [Yayım və SEO](../seo-ads-analytics.md)

## Hansı məlumat haraya gedir?

- Təsdiqlənmiş yazı öz dilində açıq HTML, daxili keçid, canonical və [sayt xəritəsi](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap) qeydi alır. Yayımdan əvvəl mətn axtarış səthlərinə çıxmır. Redaktə baxışda olarkən təsdiqli versiya qalır.
- [Dil alternativləri](https://developers.google.com/search/docs/specialty/international/localized-versions) yalnız ən azı bir açıq, təsdiqli insan yazısı olan dil lentləri, həddi keçmiş uyğun kateqoriyalar və alt mövzular üçündür. İngilis variantı uyğundursa `x-default` da verilir. Boş lent açılır, amma `noindex,follow` alır və HTML/XML alternativlərinə düşmür. Yalnız AI hekayəsi olan dilin xəritəsində fərdi URL-lər qalır. Son açıq yazı çıxarılanda dilin hissəsi indeksdən çıxır, kökdəki hissə 404 verir. Köhnə dil ünvanındakı ilk xəritə belə halda boş XML verir. Hər etiraf orijinal ünvanında qalır. Axtarış motorunun gördüyü [səhifə yolu](https://developers.google.com/search/docs/appearance/structured-data/breadcrumb) insanın gördüyü məzmunu izləyir.
- [IndexNow](https://www.indexnow.org/documentation) yalnız dəyişən açıq URL-ləri və daha əvvəl açıq olmuş səhifələrin çıxarılmasını bildirir. Moderasiya növbəsi, axtarış sözləri, məxfi kod və yazı mətni ötürülmür. 200 və 202 göndərişin qəbuludur. Bunlar indeks nəticəsi sayılmır.
- [Google-un indeksləmə API-si](https://developers.google.com/search/apis/indexing-api/v3/using-api) adi etiraflara tətbiq edilmir. Sitemap, daxili keçid və texniki uyğunluq səhifənin tapılmasına kömək edir. [Tarama və indekslənmə qərarı](https://developers.google.com/search/docs/crawling-indexing/ask-google-to-recrawl) axtarış motoruna aiddir.

### Alt mövzular və keçidlər

[17 dildə araşdırılmış ifadələr](keyword-research.md) əsasında əsas kateqoriya başlığı və menyu adı ayrılıb. Alt mövzunun `/{locale}/topics/{category}/{subtopic}` ünvanı ilk uyğun yazı ilə açılır. İlk dörd fərqli mətn üçün `noindex,follow` qaytarılır. `seo.subtopic_min_public_items` yalnız indeksləmə həddidir. Yazısız mövzular kateqoriyada yazı ideyası kimi göstərilir. İdeya keçidi yazı formasında uyğun əsas və alt mövzunu seçir. Axtarış süzgəcləri kəşf ünvanı yaratmır. Yazı formasının bələdçisində bütün 72 mövzu öz kateqoriyasının altında görünür. Hesablamada cari təsdiqlənmiş versiya, kateqoriya, yayım tarixi, görünmə vəziyyəti və normallaşdırılmış mətnin izi yoxlanır. Eyni mətn bir dəfə sayılır. AI mənşəli yazı daxil edilmir. Yazı sayı həddən aşağı düşəndə indeksləmə, sitemap və dil alternativləri növbəti hesablamada bağlanır. Son uyğun yazı gizlədildikdə oxuma keçidi də silinir və ünvan 404 qaytarır. Sıralama variantları indeksə təklif edilmir.

Başqa dildə uyğun alt mövzu yoxdursa dil seçimi həmin dilin dolu əsas kateqoriyasına, o da boşdursa dil lentinə aparır. Bu ehtiyat keçidləri hreflang siyahısına düşmür. Adminin mövzu planında seçilmiş dildə redaksiya nümunəsi və açıq alt mövzular görünür. Ölkə süzgəci yalnız faktiki bazar hesabatına aiddir.

## Səlahiyyətli operatorun birdəfəlik hazırlığı

1. Buraxılış təsdiqindən sonra ictimai HTTPS domenini, `APP_ENV=production`, `APP_DEBUG=false` və yalnız həmin saytın kökünü göstərən `APP_URL` dəyərini yoxla. Gözləyən miqrasiyaları tətbiq et. Staging mühitini girişlə qoru. Bu işin lokal sınağına canlı xidmət tələb edilmir.
2. `/robots.txt`, `/sitemap.xml`, dolu dillərin xəritələri və təsdiqli yazılar anonim HTTP sorğusu ilə oxunmalıdır. `python3 scripts/check_seo_release.py https://<host>` tam 17 dili yoxlayır. Mərhələli buraxılışda `--allow-empty` əlavə et. Bu seçim boş dillərin indeksdən çıxarılmasını da yoxlayır və neçə dildə oxucu yazısı olduğunu ayrıca göstərir. `php artisan lavbe:seo-audit --locale=az` açıq siyahının hamısını həmin dildə yoxlayır. Tam audit böyük saytda trafiki nəzərə alaraq ayrıca başladılır.
3. Google Search Console və Bing Webmaster Tools-da mülkiyyəti təsdiqlə. `SEARCH_CONSOLE_PROPERTY` üçün dəqiq HTTPS prefiksini son / ilə və ya həmin host üçün `sc-domain:<host>` yaz. Yeni hostda köhnə mülkiyyət təkrar işlədilmir. Canlı konfiqurasiya və sirlər repoya, jurnala və komanda sətrinə yazılmır.
4. Google Search Console API-ni səlahiyyətli layihədə aç. [OAuth qaydası](https://developers.google.com/identity/protocols/oauth2/web-server#offline) ilə alınmış `SEARCH_CONSOLE_CLIENT_ID`, `SEARCH_CONSOLE_CLIENT_SECRET` və `SEARCH_CONSOLE_REFRESH_TOKEN` dəyərlərini məxfi saxlayıcıdan ötür. Yeniləmə tokeni olduqda qısamüddətli giriş tokeni sorğu işi üçün alınır və tətbiq onu daimi yaddaşa yazmır. Yeniləmə tokeni yoxdursa `SEARCH_CONSOLE_ACCESS_TOKEN` yalnız qüvvədə olduğu müddətdə işləyir.
5. Oxu üçün `https://www.googleapis.com/auth/webmasters.readonly` kifayətdir. `SEARCH_CONSOLE_AUTOMATION=true` günlük hesabat və müsbət limit olduqda URL yoxlamasını işə salır. Xəritə əl ilə təqdim edilibsə `SEARCH_CONSOLE_SUBMIT_SITEMAP=false` saxla. [Avtomatik təqdimat](https://developers.google.com/webmaster-tools/v1/sitemaps/submit) tələb olunarsa ayrıca `https://www.googleapis.com/auth/webmasters` icazəsi və `SEARCH_CONSOLE_SUBMIT_SITEMAP=true` lazımdır. Uğurlu təqdimatdan sonra oxu icazəsinə qayıtmaq və təqdimatı söndürmək mümkündür.
6. IndexNow ayrıca qurulur. `INDEXNOW_KEY` üçün 8–128 ASCII hərf, rəqəm və defisdən ibarət dəyər seç. Eyni hostda `/{key}.txt` HTTP 200 ilə yoxlama mətnini qaytarmalıdır. [İştirakçı xidmətlər](https://www.indexnow.org/faq) üçün standart ünvan `https://api.indexnow.org/indexnow` olur. Konfiqurasiyada yalnız `config/delivery.php` daxilindəki təsdiqlənmiş ünvanlara icazə verilir. Yönləndirmələr izlənmir. Bing alətlərində də sitemap-i yoxla.
7. Konfiqurasiya keşini yenilə. Hostinq cron-u hər dəqiqə `php /path/to/app/artisan schedule:run` çağırır. `php artisan schedule:list` vaxtları göstərir. Daimi worker tələb olunmur.

## Cədvəl və nəzarət

| İş | Vaxt | Davranış |
|---|---|---|
| `lavbe:indexnow` | Hər dəqiqə | Dərc, redaktə, davam, gizlətmə, geri çəkmə, bərpa və daimi silinmə hadisələrini növbədən oxuyur. Bir paketdə URL təkrarlanmır. Eyni ünvanın yeni məzmun bildirişi üçün beş dəqiqəlik fasilə var. Çıxarılma buna görə gecikdirilmir. |
| `lavbe:search-automation sitemap` | Hər saatın 2-ci dəqiqəsi | İcazə olduqda kök indeksi təqdim edir. Uğurlu nəticə domen və mülkiyyət üçün saxlanır. Sonrakı çağırışda həmin qeyd varsa təkrar PUT sorğusu getmir. |
| `lavbe:search-automation reports` | Beş dəqiqədən bir | Hər çağırış bir dil və ayı işləyir. Cari ayın yekunlaşmış məlumatları hər gün yenilənir. İlk yeddi gündə əvvəlki ay da yenilənir. Xəta alan dil bir saat sonra yenidən sınanır. Digər dillər davam edir. |
| `lavbe:search-automation inspect` | Beş dəqiqədən bir, 3-cü dəqiqədən başlayaraq | Hazırda açıq yazıların [Google URL Inspection](https://developers.google.com/webmaster-tools/v1/urlInspection.index/inspect) nəticəsini növbə ilə yoxlayır. Yeddi gün ərzində yoxlanmış dəyişməz versiya təkrarlanmır. Uğursuz API cəhdi də limitdən çıxılır. Xəta alan URL-in yoxlaması bir saat təxirə salınır ki, başqa yazıların növbəsi çatmasın. |

`SEARCH_CONSOLE_INSPECTION_LIMIT` avtomatik gündəlik həddir. Standart 100, maksimum 2 000, 0 olduqda yoxlama bağlıdır. Gün sərhədi Sakit okean vaxtıdır. Manual `--inspect` bir icranın tam dəstini ayrıca yoxlayır. Digər alətlər də [Google kvotasından](https://developers.google.com/webmaster-tools/limits) istifadə etdiyinə görə ehtiyat saxla. Saytda limitdən çox ünvan olduqda seçmə bütün saytı əhatə etməyə bilər. İndeksin təkrar yoxlanması səhifəni indeksləmə əmri göndərmir.

`/{locale}/moderation/growth` bölməsində son icra, uğursuzluq, gecikmə, son yeddi günlük yoxlanmış cari versiyaların nəticələri, aylıq ölkə və dil statistikası ayrıdır. Son yeddi günlük nisbətin surəti PASS, məxrəci yoxlanmış açıq versiya sayıdır. Nəticəsi olmayan seçmə naməlum göstərilir. Aylıq tam indeks sayını seçmə ilə əvəz etmə.

### İndekslənmənin izlənməsi

Google URL Inspection bölməsində seçilən dil üzrə son 7 və 28 gündə yayımlanmış və indi açıq olan yazılar görünür. Bölmə aylıq hesabatdan asılı olmadan bu gündən geriyə hesablayır. Hər qrup üçün yoxlanmış cari versiyaların sayı və onlardan neçəsinin son yoxlamada PASS aldığı göstərilir. Yoxlanmamış səhifələr nəticə nisbətinə daxil edilmir. Səhifə dəyişəndə əvvəlki versiyanın nəticəsi etibarsız olur. Gizli, geri çəkilmiş və başqa mülkiyyətə aid nəticələr göstərilmir.

Orta müddət cari versiyanın ictimai yenilənmə vaxtından ilk müşahidə edilmiş PASS nəticəsinə qədər olan saatları göstərir. Nümunənin ölçüsü ayrıca verilir. Google-un faktiki indeksləmə anı məlum deyil. Ölçməyə yoxlamalar arasındakı müddət də təsir edir. Yenidən yoxlama ilk müşahidəni silmir. Köhnə sətirlərdə bu məlumat yoxdursa tətbiq növbəti ölçmədə məlum olan ən erkən müsbət yoxlamanı istifadə edir.

Səbəblər son 28 gündə yoxlanmış bütün cari açıq yazıların son nəticələrinə aiddir. [Google-un standart statusları](https://developers.google.com/webmaster-tools/v1/urlInspection.index/UrlInspectionResult) əsasında robots.txt, noindex, 404, digər əldəetmə xətası, indeksdən kənarda qalma və ümumi xəta ayrılır. Sərbəst izahlar, Google-un seçdiyi URL və sorğunun xam cavabı saxlanılmır. Əl ilə `--inspect` yoxlamasında sorğu zamanı hər hansı versiya dəyişərsə həmin hesabat yazılmır.

[Search Analytics](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) veb axtarışını dilin URL prefiksi ilə süzür. Ölkə ziyarətçinin axtarış bazarını göstərir. Müəllifin yaşadığı ölkə bu məlumatdan müəyyən edilmir. Ölkə sətirləri natamam ola bilər. Dil üzrə yekun müstəqil sorğudan alınır. Ay, dil, üçhərfli ölkə kodu, klik, göstərim və alınma vaxtı saxlanır. CTR kliklərin göstərimlərə faiz nisbətidir. Manual təkrar yoxlama üçün `php artisan lavbe:search-console 2026-11 --locale=pt-BR --countries` əmrində ayı dəyiş.

### Mövzular üzrə məzmun planı

Admin aylıq hesabatda 17 dildən birini seçərək 12 mövzunun hazırkı məzmun çatışmazlığını görə bilir. Bu rəqəm kateqoriyanın sayt xəritəsinə daxil olması üçün lazım olan açıq oxucu yazılarının sayıdır. Ölkə və hesabat ayı bu sayın hesablandığı cari dil lentini dəyişmir. Çatışmazlıq olduqda tövsiyə könüllü paylaşım üçün dəvətdir. Həddə çatmış mövzular üçün oxşar təcrübə axtarışı, müzakirə sualı və ya klik almayan yazıların başlıq və xülasəsinin yoxlanması təklif edilə bilər. Bu yekun redaksiya qərarı deyil. Plan avtomatik mətn yaratmır və dərc etmir.

Mövzu üzrə Google seçməsi standartda sönülüdür. Mülkiyyət təsdiqləndikdən və kvota yoxlandıqdan sonra `SEARCH_CONSOLE_TOPICS=true` konfiqurasiyası gündəlik dil hesabatına ölkə və mövzu üzrə ölçmə əlavə edir. Əl ilə `php artisan lavbe:search-console 2026-11 --locale=az --topics` əmri bir ay və bir dil üçündür. Yekun hesabat boşdursa əlavə sorğu göndərilmir. Aktiv olduqda hər dil və ay üçün ölkə hesabatından əlavə ən çox üç [Search Analytics](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) sorğusu gedir. Hər biri ən çox 500 səhifə və ölkə cütünü alır. Səhifəyə görə filtrdə `aggregationType=auto`, seçmənin cavabında `byPage` gözlənilir.

1. Ümumi seçmə mövzu səhifələrini, uyğun açıq alt mövzuları və etirafları əhatə edir. Alt mövzu göstəriciləri əsas kateqoriyaya əlavə edilir. Əlavə API sorğusu yoxdur. Yalnız cari dilin təsdiqli açıq oxucu yazıları və kataloqdakı mövzular sayılır. AI mətnləri və tanınmayan ünvanlar çıxarılır.
2. Digər iki seçmədə Google sorğunu məsləhət və oxşar təcrübə ilə bağlı ifadələrə görə süzür. Hər dil üçün ifadələr `config/search_intents.php` faylındadır. İfadələrin uyğunluğu niyyət barədə ipucudur. Bir axtarış hər iki seçməyə düşə bilər.
3. Hər seçmədə Google klikə görə üstün sətirləri ayrıca verir. Göstərimləri toplamaq, həmin qrupların faizlərini bir-biri ilə tutuşdurmaq və ya bütün bazara şamil etmək düzgün deyil. Ölkə seçimi yalnız axtarış göstəricilərinə təsir edir. Yekun dil hesabatı ayrıca alınır.

Sorğu mətnləri cavab ölçülərinə daxil edilmir. URL yalnız yaddaşda cari mövzu ilə əlaqələndirilir. Saxlanılan nəticədə saytın texniki açarı, ay, dil, ölkə, mövzu, qrup, cəmi klik, göstərim və yenilənmə vaxtı var. Beşdən az göstərimi olan qrup saxlanılmır. Boş seçmə əvvəlki seçməni yeniləmir. Xəta zamanı həmin dil və ay üçün heç bir dəyişiklik yazılmır. Tarixə və əhatəyə baxmadan çatışmayan məlumatı sıfır sayma.

## Xəta və dayandırma

Əl ilə başladılan Search Console əmri də yalnız sazlama söndürülmüş istehsal mühitində işləyir. SEO auditinin HTTP yoxlaması lokal və test mühitində yalnız `localhost` və `127.0.0.1` ünvanlarına gedir. Staging və bərpa mühitindən bu əmrlər heç bir sorğu göndərmir.

- IndexNow açar faylı və göndərişlər yalnız `APP_ENV=production`, `APP_DEBUG=false` və düzgün HTTPS konfiqurasiyasında işləyir. Staging və bərpa mühitində robots bütün yolları bağlayır. Giriş qoruması ayrıca qalır. Əl ilə icrada etibarsız konfiqurasiya 2, yekun çatdırılma xətası 1 qaytarır. IndexNow üçün 408, 429, 5xx və əlaqə xətaları məhdud təkrar cəhdə düşür. 429 və 503 üçün Retry-After nəzərə alınır. `INDEXNOW_MAX_ATTEMPTS` standart 8-dir. Xəta qaldıqda növbənin yaşını, domeni və açarın təqdimatını yoxla.
- Google icazəsi bitdikdə, düzgün mülkiyyət tapılmadıqda və ya cavab etibarsız olduqda əvvəlki statistika saxlanır. Oxu icazəsini, kvotanı, vaxtı və xidmət vəziyyətini yoxla. Hesabatda axtarış sözlərini, API cavabını və tokenləri paylaşma.
- Google işlərini dayandırmaq üçün `SEARCH_CONSOLE_AUTOMATION=false` seç, IndexNow-u saxlamaq üçün açarı konfiqurasiyadan çıxar. Konfiqurasiya keşini yenilə. İctimai HTML və XML işləməyə davam edir. İstifadəsi dayandırılmış icazələri xarici hesabdan ayrıca ləğv et.
