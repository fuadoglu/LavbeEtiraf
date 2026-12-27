# Lavbe üçün axtarış avtomatlaşdırması

[LAV-115](https://github.com/fuadoglu/LavbeEtiraf/issues/240) · [Qəbul matrisi](acceptance.md) · [Yayım və SEO](../seo-ads-analytics.md)

## Hansı məlumat haraya gedir?

- Təsdiqlənmiş yazı öz dilində açıq HTML, daxili keçid, canonical və [sayt xəritəsi](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap) qeydi alır. Yayımdan əvvəl mətn axtarış səthlərinə çıxmır. Redaktə baxışda olarkən təsdiqli versiya qalır.
- [Dil alternativləri](https://developers.google.com/search/docs/specialty/international/localized-versions) yalnız ən azı bir açıq, təsdiqli etirafı olan dil lentləri, həddi keçmiş uyğun kateqoriyalar və alt mövzular üçündür. İngilis variantı uyğundursa `x-default` da verilir. Boş lent açılır, amma `noindex,follow` alır və HTML/XML alternativlərinə düşmür. Dilin ilk açıq etirafı ilə dil lenti də xəritəyə daxil olur. Son açıq yazı çıxarılanda dilin hissəsi indeksdən çıxır, kökdəki hissə 404 verir. Köhnə dil ünvanındakı ilk xəritə belə halda boş XML verir. Hər etiraf orijinal ünvanında qalır. Axtarış motorunun gördüyü [səhifə yolu](https://developers.google.com/search/docs/appearance/structured-data/breadcrumb) insanın gördüyü məzmunu izləyir.
- [IndexNow](https://www.indexnow.org/documentation) yalnız dəyişən açıq URL-ləri və daha əvvəl açıq olmuş səhifələrin çıxarılmasını bildirir. Moderasiya növbəsi, axtarış sözləri, məxfi kod və yazı mətni ötürülmür. 200 və 202 göndərişin qəbuludur. Bunlar indeks nəticəsi sayılmır.
- [Google-un indeksləmə API-si](https://developers.google.com/search/apis/indexing-api/v3/using-api) adi etiraflara tətbiq edilmir. Sitemap, daxili keçid və texniki uyğunluq səhifənin tapılmasına kömək edir. [Tarama və indekslənmə qərarı](https://developers.google.com/search/docs/crawling-indexing/ask-google-to-recrawl) axtarış motoruna aiddir.

### Alt mövzular və keçidlər

[17 dildə araşdırılmış ifadələr](keyword-research.md) əsasında əsas kateqoriya başlığı və menyu adı ayrılıb. Alt mövzunun `/{locale}/topics/{category}/{subtopic}` ünvanı ilk uyğun yazı ilə açılır. İlk dörd fərqli mətn üçün `noindex,follow` qaytarılır. `seo.subtopic_min_public_items` yalnız indeksləmə həddidir. Yazısız mövzular kateqoriyada yazı ideyası kimi göstərilir. İdeya keçidi yazı formasında uyğun əsas və alt mövzunu seçir. Axtarış süzgəcləri kəşf ünvanı yaratmır. Yazı formasının bələdçisində bütün 72 mövzu öz kateqoriyasının altında görünür. Hesablamada cari təsdiqlənmiş versiya, kateqoriya, yayım tarixi, görünmə vəziyyəti və normallaşdırılmış mətnin izi yoxlanır. Eyni mətn bir dəfə sayılır. Etirafın mənbəyi hesablamaya təsir etmir. Yazı sayı həddən aşağı düşəndə indeksləmə, sitemap və dil alternativləri növbəti hesablamada bağlanır. Son uyğun yazı gizlədildikdə oxuma keçidi də silinir və ünvan 404 qaytarır. Sıralama variantları indeksə təklif edilmir.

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
| `lavbe:search-automation inspect` | Beş dəqiqədən bir, 3-cü dəqiqədən başlayaraq | Hazırda açıq yazıların [Google URL Inspection](https://developers.google.com/webmaster-tools/v1/urlInspection.index/inspect) nəticəsini növbə ilə yoxlayır. Cari statusun yenilənməsi standart olaraq yeddi gündən sonra aparılır. Müddət üzrə seçmə ayrıca işləyir. Uğursuz API cəhdi də limitdən çıxılır. Xəta alan URL-in yoxlaması bir saat təxirə salınır ki, başqa yazıların növbəsi çatmasın. |

`SEARCH_CONSOLE_INSPECTION_LIMIT` eyni sayt üçün ümumi gündəlik həddir. Standart 100, maksimum 2 000, 0 olduqda yoxlama bağlıdır. Gün sərhədi Sakit okean vaxtıdır. Əl ilə `--inspect` və cron eyni sayğacı paylaşır. Hər iki girişdə sorğudan əvvəl atomik rezerv aparılır. Uğursuz cəhd sərf olunur. 429 nəticəsindən sonra həmin provayder günündə əlavə sorğu göndərilmir. Digər alətlər də [Google kvotasından](https://developers.google.com/webmaster-tools/limits) istifadə etdiyinə görə ehtiyat saxla. Saytda limitdən çox ünvan olduqda seçmə bütün saytı əhatə etməyə bilər. İndeksin təkrar yoxlanması səhifəni indeksləmə əmri göndərmir.

`/{locale}/moderation/growth` bölməsində son icra, uğursuzluq, gecikmə, son yeddi günlük yoxlanmış cari versiyaların nəticələri, aylıq ölkə və dil statistikası ayrıdır. Son yeddi günlük nisbətin surəti PASS, məxrəci yoxlanmış açıq versiya sayıdır. Nəticəsi olmayan seçmə naməlum göstərilir. Aylıq tam indeks sayını seçmə ilə əvəz etmə.

### İndekslənmənin izlənməsi

Google URL Inspection bölməsində seçilən dil üzrə son 7 və 28 gündə yayımlanmış və indi açıq olan yazılar görünür. Bölmə aylıq hesabatdan asılı olmadan bu gündən geriyə hesablayır. Hər qrup üçün yoxlanmış cari versiyaların sayı və onlardan neçəsinin son yoxlamada PASS aldığı göstərilir. Yoxlanmamış səhifələr nəticə nisbətinə daxil edilmir. Səhifə dəyişəndə əvvəlki versiyanın nəticəsi etibarsız olur. Gizli, geri çəkilmiş və başqa mülkiyyətə aid nəticələr göstərilmir.

Orta müddət cari versiyanın ictimai yenilənmə vaxtından ilk müşahidə edilmiş PASS nəticəsinə qədər olan saatları göstərir. Nümunənin ölçüsü ayrıca verilir. Google-un faktiki indeksləmə anı məlum deyil. Ölçməyə yoxlamalar arasındakı müddət də təsir edir. Yenidən yoxlama ilk müşahidəni silmir. Köhnə sətirlərdə bu məlumat yoxdursa tətbiq növbəti ölçmədə məlum olan ən erkən müsbət yoxlamanı istifadə edir.

Səbəblər son 28 gündə yoxlanmış bütün cari açıq yazıların son nəticələrinə aiddir. [Google-un standart statusları](https://developers.google.com/webmaster-tools/v1/urlInspection.index/UrlInspectionResult) əsasında robots.txt, noindex, 404, digər əldəetmə xətası, indeksdən kənarda qalma və ümumi xəta ayrılır. Sərbəst izahlar, Google-un seçdiyi URL və sorğunun xam cavabı saxlanılmır. Əl ilə `--inspect` yoxlamasında sorğu zamanı hər hansı versiya dəyişərsə həmin hesabat yazılmır.

[Search Analytics](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) veb axtarışını dilin URL prefiksi ilə süzür. Ölkə ziyarətçinin axtarış bazarını göstərir. Müəllifin yaşadığı ölkə bu məlumatdan müəyyən edilmir. Ölkə sətirləri natamam ola bilər. Dil üzrə yekun müstəqil sorğudan alınır. Ay, dil, üçhərfli ölkə kodu, klik, göstərim və alınma vaxtı saxlanır. CTR kliklərin göstərimlərə faiz nisbətidir. Manual təkrar yoxlama üçün `php artisan lavbe:search-console 2026-11 --locale=pt-BR --countries` əmrində ayı dəyiş.

### Mövzular üzrə məzmun planı

Admin aylıq hesabatda 17 dildən birini seçərək 12 mövzunun hazırkı məzmun çatışmazlığını görə bilir. Bu rəqəm kateqoriyanın sayt xəritəsinə daxil olması üçün lazım olan açıq oxucu yazılarının sayıdır. Ölkə və hesabat ayı bu sayın hesablandığı cari dil lentini dəyişmir. Çatışmazlıq olduqda tövsiyə könüllü paylaşım üçün dəvətdir. Həddə çatmış mövzular üçün oxşar təcrübə axtarışı, müzakirə sualı və ya klik almayan yazıların başlıq və xülasəsinin yoxlanması təklif edilə bilər. Bu yekun redaksiya qərarı deyil. Plan avtomatik mətn yaratmır və dərc etmir.

Mövzu üzrə Google seçməsi standartda sönülüdür. Mülkiyyət təsdiqləndikdən və kvota yoxlandıqdan sonra `SEARCH_CONSOLE_TOPICS=true` konfiqurasiyası gündəlik dil hesabatına ölkə və mövzu üzrə ölçmə əlavə edir. Əl ilə `php artisan lavbe:search-console 2026-11 --locale=az --topics` əmri bir ay və bir dil üçündür. Yekun hesabat boşdursa əlavə sorğu göndərilmir. Aktiv olduqda hər dil və ay üçün ölkə hesabatından əlavə ən çox üç [Search Analytics](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) sorğusu gedir. Hər biri ən çox 500 səhifə və ölkə cütünü alır. Səhifəyə görə filtrdə `aggregationType=auto`, seçmənin cavabında `byPage` gözlənilir.

1. Ümumi seçmə mövzu səhifələrini, uyğun açıq alt mövzuları və etirafları əhatə edir. Alt mövzu göstəriciləri əsas kateqoriyaya əlavə edilir. Əlavə API sorğusu yoxdur. Yalnız cari dilin təsdiqli açıq yazıları və kataloqdakı mövzular sayılır. Tanınmayan ünvanlar çıxarılır.
2. Digər iki seçmədə Google sorğunu məsləhət və oxşar təcrübə ilə bağlı ifadələrə görə süzür. Hər dil üçün ifadələr `config/search_intents.php` faylındadır. İfadələrin uyğunluğu niyyət barədə ipucudur. Bir axtarış hər iki seçməyə düşə bilər.
3. Hər seçmədə Google klikə görə üstün sətirləri ayrıca verir. Göstərimləri toplamaq, həmin qrupların faizlərini bir-biri ilə tutuşdurmaq və ya bütün bazara şamil etmək düzgün deyil. Ölkə seçimi yalnız axtarış göstəricilərinə təsir edir. Yekun dil hesabatı ayrıca alınır.

Sorğu mətnləri cavab ölçülərinə daxil edilmir. URL yalnız yaddaşda cari mövzu ilə əlaqələndirilir. Saxlanılan nəticədə saytın texniki açarı, ay, dil, ölkə, mövzu, qrup, cəmi klik, göstərim və yenilənmə vaxtı var. Beşdən az göstərimi olan qrup saxlanılmır. Boş seçmə əvvəlki seçməni yeniləmir. Xəta zamanı həmin dil və ay üçün heç bir dəyişiklik yazılmır. Tarixə və əhatəyə baxmadan çatışmayan məlumatı sıfır sayma.

## Xəta və dayandırma

Əl ilə başladılan Search Console əmri də yalnız sazlama söndürülmüş istehsal mühitində işləyir. SEO auditinin HTTP yoxlaması lokal və test mühitində yalnız `localhost` və `127.0.0.1` ünvanlarına gedir. Staging və bərpa mühitindən bu əmrlər heç bir sorğu göndərmir.

- IndexNow açar faylı və göndərişlər yalnız `APP_ENV=production`, `APP_DEBUG=false` və düzgün HTTPS konfiqurasiyasında işləyir. Staging və bərpa mühitində robots bütün yolları bağlayır. Giriş qoruması ayrıca qalır. Əl ilə icrada etibarsız konfiqurasiya 2, yekun çatdırılma xətası 1 qaytarır. IndexNow üçün 408, 429, 5xx və əlaqə xətaları məhdud təkrar cəhdə düşür. 429 və 503 üçün Retry-After nəzərə alınır. `INDEXNOW_MAX_ATTEMPTS` standart 8-dir. Xəta qaldıqda növbənin yaşını, domeni və açarın təqdimatını yoxla.
- Google icazəsi bitdikdə, düzgün mülkiyyət tapılmadıqda və ya cavab etibarsız olduqda əvvəlki statistika saxlanır. Oxu icazəsini, kvotanı, vaxtı və xidmət vəziyyətini yoxla. Hesabatda axtarış sözlərini, API cavabını və tokenləri paylaşma.
- Google işlərini dayandırmaq üçün `SEARCH_CONSOLE_AUTOMATION=false` seç, IndexNow-u saxlamaq üçün açarı konfiqurasiyadan çıxar. Konfiqurasiya keşini yenilə. İctimai HTML və XML işləməyə davam edir. İstifadəsi dayandırılmış icazələri xarici hesabdan ayrıca ləğv et.

### Cari versiya üçün ölçmə qaydası

[URL Inspection cavabında](https://developers.google.com/webmaster-tools/v1/urlInspection.index/UrlInspectionResult) PASS URL üzrə müsbət müşahidədir. Son skan vaxtı ictimai versiyadan əvvəl olduqda və ya məlum olmadıqda yenilənmiş mətn barədə nəticə çıxarma. Sonrakı skanla müşayiət olunan PASS ayrıca sayılır. Skan faktı konkret mətnin indeksə düşdüyünü sübut etmir.

- `SEARCH_OBSERVATION_HOURS=24,72,168` və `SEARCH_OBSERVATION_GRACE_HOURS=6` standartdır. Hər müddət üçün yaşı çatmış açıq versiyalar N, vaxtında yoxlanmışlar M, həmin vaxta qədər ilk PASS alınanlar P-dir. M-ə daha əvvəl PASS alınanlar və son altı saatda mənfi nəticəsi qeydə alınanlar daxildir. Vaxtından gec nəticə keçmişə yazılmır. Transport xətası mənfi ölçü yaratmır. N−M naməlumdur. Əhatə M/N, müşahidə payı P/M-dir. Məxrəc sıfır olduqda nəticə məlum deyil.
- Müddət versiyanın son açıq yenilənməsindən hesablanır. Google property, tətbiq ünvanı, sabit etiraf ID-si və ictimai versiya ayrılır. p50 cüt sayda orta iki qiymətin ortasıdır. p90 üçün yuxarı yuvarlaqlaşdırılmış 0,9 × n sıra nömrəsi işlənir. Nəticə ilk uğurlu yoxlamayadək müddətdir. Əvvəlki mənfi nümunələr geriyə yaradılmır.
- Gündə 100 limitdə avtomatik seçmə üçün hər pəncərəyə 30, adi növbəyə 10 yer ayrılır. Gün və istifadə sayına görə ilk yoxlanacaq dil dəyişir. Hər pəncərədə ən yaxın son müddət öndədir. Əl ilə tam yoxlama ümumi qalıqdan istifadə edir. 100 yeni URL üçün ən pis halda 300 sorğu lazım ola bilər. Ölçülməyən sayı səbəbə görə ayrıca təsdiqlənməyən bütün boşluqları əhatə edir.
- İlk PASS-dan sonra eyni versiyanın müddət yoxlamaları dayanır. `SEARCH_INSPECTION_REFRESH_DAYS=7` cari statusun dövri yenilənməsini idarə edir. `php artisan lavbe:seo-audit --locale=az --observations` yalnız bazadakı ümumi nəticələri oxuyur. URL, mətn, provider cavabı və token çap olunmur.
- IndexNow 200 və 202 çatdırılma nəticəsidir. 400 sorğu formatı, 403 açar, 422 URL uyğunluğu üzrə ayrılır. Geri çəkilən, gizlənən və silinən ünvanlar növbədə üstünlük alır. Sonrakı çıxarılma hadisəsi olan əvvəlki dərc göndərilmir. Mövcud monitor gecikən və uğursuz çatdırılmaları izləyir.
- Miqrasiyanı tətbiq kodu dəyişməzdən əvvəl icra et. Geriyə döndükdə əvvəl PHP versiyasını qaytar. Yeni müşahidə sütunlarını silmək onların tarixçəsini itirir. Bərpa nüsxəsi olmadan həmin əməliyyatı aparma.

## Digər axtarış sistemləri və gündəlik nəticələr

[Provayderlərin yoxlanması və təhlükəsiz CSV](search-providers.md) sənədində mənbələr, məhdudiyyətlər, quraşdırma və geri dönüş addımları var. Əlavə gündəlik Search Console ölçməsi üçün `SEARCH_CONSOLE_DAILY` standart halda bağlıdır. Mövcud hesabat əmri ilə işləyir. İkinci cron və ya ayrıca Google tokeni tələb olunmur.

### Google Discover

[Google Discover hesabatı](https://support.google.com/webmasters/answer/9216516?hl=en) adi axtarışdan ayrıdır. [Search Analytics API](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) üçün `type=discover`, `dimensions=["date"]` və `dataState=final` seçilir. Aralıq Sakit okean vaxtı ilə dünən bitən 28 təqvim günüdür. Səhifə, ölkə, dil, cihaz və axtarış sözü istənilmir. Resurs bütünlüklə seçilir. Discover-də Google nəticələri səhifə əsasında hesablayır. `byProperty` aqreqasiyası və mövqe istifadə edilmir.

Yalnız son uğurlu yoxlamanın qaytardığı günlər toplanır. CTR kliklərin göstərimlərə nisbətidir. Göstərim yoxdursa CTR məlum deyil. Google-un göstərim həddi və məlumatın gecikməsi səbəbindən gündəlik nəticələrin cəmi provayderin dövr üzrə ümumi rəqəmindən fərqlənə bilər. Bildirilməmiş günü sıfır saymayın. Xəta zamanı eyni resurs üzrə əvvəlki nəticə köhnə kimi göstərilə bilər. Boş uğurlu cavab saxlanmış günləri silmir və paneldə trafik haqqında iddia yaratmır. Əvvəlki resursun göstəriciləri yeni resurs üçün sübut deyil. Bu məlumat GA4, URL Inspection, reklam və ya məzmun tələbi hesabına qatılmır.

Laravel-də mövcud `SEARCH_CONSOLE_AUTOMATION` və `SEARCH_CONSOLE_DAILY` açıqdırsa, `lavbe:search-automation discover` hər saatın 17-ci dəqiqəsində gündəlik icazəni yoxlayır. Sakit okean günü üzrə eyni resurs üçün bir cəhd ayrılır. Laravel miqrasiyasını tətbiq etdikdən sonra səlahiyyətli admin `/{locale}/moderation/growth` səhifəsində nəticəyə baxır. [Worker işi](cloudflare/production.md#google-discover) ayrıca hazırkı Search Console planında işləyir. İkinci hesab, ikinci icra mühiti və yeni yazma icazəsi lazım deyil.
