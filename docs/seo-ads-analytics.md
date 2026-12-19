# SEO, AdSense və analitika

İcra səviyyəsində [lent müqaviləsi](architecture/feed-contract.md) və [səth, reklam və analitika matrisi](architecture/traffic-and-privacy.md) tətbiq olunur.

## İctimai URL və indeks müqaviləsi

| Resurs | URL nümunəsi | Qayda |
|---|---|---|
| Dil lenti | `/ru/` | Dilə məxsus HTML, daxili keçid və öz canonical ünvanı |
| Kateqoriya | `/ru/topics/family` | Eyni dil və reyestrdəki sabit kateqoriya açarı, kifayət qədər məzmun varsa indeksə açıq |
| Etiraf | `/ru/confession/7k4m2` | Orijinal dil, sabit opaque ID, 200, öz canonical ünvanı, tam HTML |
| Növbəti lent səhifəsi | `/ru/?page=2` | Standart Yeni axınında ayrıca botların izləyə bildiyi HTML və öz canonical ünvanı |
| Axtarış və sıralama kombinasiyası | `/ru/?sort=weekly` | Sitemap xaricində, indeksdən kənar saxlanır. Əsas kateqoriya və etiraf linkləri standart lentdən əlçatandır. |

URL şablonları sabitdir. Yazılan başlıq URL-ə salınmır. Dil seqmenti orijinal məzmunu saxlayır. Fərdi etiraf başqa dil seqmentində 404 qaytarır. Məzmun dilini yazıda seçmək və ilk moderasiya təsdiqində düzəltmək mümkündür. İlk yayımdan sonra həmin dil dəyişmir. Query parametrlərində şəxsi mətn daşınmır. İctimai lokal link birbaşa açılır və cihaz dili üzrə yönləndirilmir. `hreflang` yalnız qarşılıqlı uyğun səhifələr üçün tam və qarşılıqlı olur. `x-default` uyğun olduqda sabit ingilis fallback səhifəsinə işarə edir. Müstəqil etiraflar bir-birinin tərcüməsi kimi işarələnmir.

Detail endpoint-i yalnız `status=public`, `published_at` və approved `public_revision_id` birlikdə doğrulananda məzmun qaytarır. Başlıq və mətn Blade escaping ilə ilkin HTML-də çıxır. Canonical domain `APP_URL`-dən qurulur; Host header-dən götürülmür. İştirakçı vəziyyəti, inline rəy forması və razılıq fərqləri olan detail HTML-i `private, no-store` qaytarır; sitemap `public, no-cache, must-revalidate` qaytarır. Gizli/geri çəkilmiş resurs 404, əvvəl ictimai olmuş terminal silinmə 410-dur. `robots.txt` sitemap index-i göstərir və şəxsi yolları crawler üçün məhdudlaşdırır; robots qaydası təkbaşına giriş nəzarəti sayılmır.

HTML başlığı, H1 və təsvir təsdiqlənmiş versiyanı əks etdirir. Təsvir yalnız təsdiqlənmiş mətndən yaradılır və uzun mətndə mümkün olduqda bütöv cümlədə bitir. Dil lentinin lokal təsviri ayrıca tərcümə açarından, kateqoriyanın təsviri isə reyestrdən gəlir. Open Graph və paylaşım kartında Lavbe-nin statik simvolu istifadə olunur. Standart Yeni arxivi səhifə nömrəsinə görə fərqli başlıq və öz canonical URL-ni alır; sitemap-lərə yalnız əsas lent və uyğun kateqoriya URL-ləri daxil edilir. Google fraqment və başlığı seçə bilər. Kateqoriya sitemap-ə ilkin olaraq həmin dildə beş təsdiqlənmiş etirafla namizəd olur, hədd konfiqurasiya olunur və boş səhifə indeksə açılmır. Fərdi etirafın indeks uyğunluğu kateqoriyanın həddindən asılı deyil. Spam və təsdiqlənməmiş versiya açıq görünmür.

Sitemap indeksini domen kökündə təqdim et. Dil üzrə sabit hissələr yalnız 200 qaytaran canonical URL-ləri saxlayır. Əhəmiyyətli təsdiqlənmiş dəyişiklik `lastmod` dəyərini yeniləyir. Reaksiya, təsadüfi tarix və baxış sayı onu dəyişmir. Geri çəkilmiş URL dərhal siyahıdan çıxır. `robots.txt` indeksə işarə edir və silinmiş ictimai URL-nin statusunu crawler-dən gizlətmir. Google Search Console domen yoxlaması və sitemap təqdimatı bir dəfə edilir. Bing Webmaster Tools və IndexNow yalnız əlavə/dəyişən/silinən URL-lər üçün outbox ilə işləyir. Etiraf üçün Google Indexing API istifadə olunmur. Faktiki indeks və sıralama xarici nəticədir.

### Xarici axtarış bildirişləri və yoxlama qeydi

[Operator üçün addımlar](delivery/search-automation.md) təqdimat, ölçmə, xəta və geri dönüş davranışını göstərir. İndeks `/sitemap.xml` ünvanındadır. Hər hissə `/sitemap-{locale}-{page}.xml` ünvanı ilə təqdim olunur. Əvvəlki `/{locale}/sitemap-{page}.xml` ünvanları işləyir. Hər faylda ən çox 50 000 ünvan olur. İlk hissəyə dil lenti, kifayət qədər açıq yazısı olan mövzular, sonra isə orijinal etiraflar daxil olur.

İlkin HTML və XML-də dil alternativləri eyni qaydadan hesablanır. Nömrəli səhifələrdə və fərdi etiraflarda tərcümə alternativləri yaradılmır. Açıq etirafda `WebPage` və `BreadcrumbList` üçün təhlükəsiz JSON-LD, yayım və məzmunun dəyişmə tarixləri verilir. Tam mətn, istifadəçi məlumatı, şəxsi vəziyyət və təsdiqsiz redaktə bu obyektlərə daxil edilmir. Reklam, analitika və media seçimləri indeks uyğunluğuna təsir etmir.

## AdSense

Yeganə monetizasiya AdSense-dir. Yayım statusu və reklam uyğunluğu ayrı saxlanır. Uyğunluq seçilən dil, etiraf, davam və bütün açıq rəylər üzrə hesablanır. Məzmun və görünürlük versiyası dəyişəndə əvvəlki reklam uyğunluğu qüvvədən düşür. Naməlum uyğunluq, dil siyasətində dəstəksiz dil, cari razılıq konfiqurasiyası çatışmazlığı və ya qapalı qlobal açar reklamsız görünüş verir. Hazırkı tətbiq Azərbaycan və rus dilində etiraf detalına reklam çıxarmır; region üzrə faktiki xidmət və hüquqi qərar ayrıca buraxılış qapısıdır.

İlkin variant uyğun oxu detalında tam mətnin sonundan sonra bir idarə olunan responsive blokdur. Yazma, ayrıca rəy forması, hesab, kömək/hüquqi, axtarış, boş və aşağı dəyərli səth, lent və oflayn görünüş reklamsızdır. Hərəkət düymələrindən vizual məsafə, rezerv sahə, normal mətn axını. Auto Ads, örtən reklam və avtomatik refresh söndürülür. Yaş, həssas məzmun və regional razılıq siyasəti ayrıca yoxlanır. `ads.txt` yalnız operator tərəfindən təsdiqlənmiş identifikatorla çıxır. Qlobal açar və səhifə səviyyəli dayandırma görünən kodu və cache variantını birlikdə dəyişir. AdSense/CMP xarici aktivləşdirmə buraxılışın reklam qapısıdır.

Active View, AdSense Page RPM, min oxu sessiyasına gəlir, uyğun trafik payı, ikinci etirafa keçid, geri qayıtma və etibarsız trafik siqnalları dil və ölkə üzrə izlənir. Yalnız ilkin model ölçüldükdən sonra bir yerləşim sınağı təsdiqlənə bilər.

## GA4 və razılıq

Bir istehsal GA4 mülkiyyəti, ayrılmış sınaq mühiti. Basic Consent Mode. Analitika seçimi verilmədən GA skripti və sorğusu yüklənmir. Reklam razılığı ayrıca idarə olunur. Uyğun ictimai oxu səthində yalnız səhifə baxışı, mətnin son hissəsinin görünməsi, tövsiyəyə keçid və dil dəyişikliyi ölçülür. Parametrlər locale, səhifə növü və sanitizasiya olunmuş ümumi yol ilə məhdudlaşır. Xam URL, referrer və title məruz qalması şəbəkə sınağında yoxlanır. Avtomatik page view, sayt axtarışı və riskli Enhanced Measurement funksiyaları söndürülür. Qonaq kodu, etiraf ID-si və mətn parametri ötürülmür. Şəxsi, yazı, şikayət, bərpa, admin və oflayn axınlar analitikadan kənardır. Google Search Console gedən klik və indeks siqnallarını URL prefiksi ilə, GA4 oxu davranışını content_locale ilə göstərir. Canlı açarlar mühit konfiqurasiyasından gəlir.

Rəsmi mənbələr: [Google çoxdilli saytlar](https://developers.google.com/search/docs/specialty/international/managing-multi-regional-sites) · [sitemap](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap) · [Google recrawl](https://developers.google.com/search/docs/crawling-indexing/ask-google-to-recrawl) · [IndexNow protokolu](https://www.indexnow.org/documentation) · [IndexNow FAQ](https://www.indexnow.org/faq) · [Bing Webmaster API](https://learn.microsoft.com/en-us/bingwebmaster/) · [AdSense yerləşimi](https://support.google.com/adsense/answer/1346295) · [UGC](https://support.google.com/adsense/answer/1355699) · [məzmuna uyğun dillər](https://support.google.com/adsense/answer/9727) · [CMP](https://support.google.com/adsense/answer/13554116) · [GA və PII](https://support.google.com/analytics/answer/6366371) · [Consent Mode](https://developers.google.com/tag-platform/security/concepts/consent-mode)

Outbox çatdırılmasının işlək limitləri config/delivery.php faylındadır. IndexNow batch ölçüsü və maksimumu, bağlantı/sorğu timeout-u, claim müddəti və retry gecikməsi burada idarə olunur. Standart batch 100, maksimum 500-dür. lavbe:indexnow --limit parametrsiz çağırılanda config ölçüsünü istifadə edir.

## Admin idarəsi və hazır olma qapısı

`/{locale}/moderation/settings` yalnız aktiv `admin/*` qrantı və təzə MFA ilə açılır. GA4 ölçmə ID-si, AdSense nəşriyyatçı ID-si, əsas və istəyə bağlı mobil reklam yeri ID-ləri format yoxlamasından keçir. Sərbəst HTML və JavaScript qəbul edilmir. Dəyişikliklər auditli və versiya yoxlamalıdır. Üç açar (GA4, qlobal reklam, detal slot) başlanğıcda bağlıdır. Kodun xarici sorğu yaratması üçün əlavə `LAVBE_EXTERNAL_TAGS_READY=true` deployment qapısı da tələb olunur; default `false`-dur. Bu parametr yalnız faktiki domen, CMP, hesab, ads.txt və hüquqi şərtlər yoxlanandan sonra səlahiyyətli operator tərəfindən dəyişdirilir.

Kuki səhifəsində analitika və reklam üçün ayrı qəbul/rədd seçimləri var. Qəbul olunmamış və ya geri götürülmüş seçimdə həmin xidmətin skripti çıxmır. GA4 yalnız ictimai oxu HTML-də ümumi, identifikatorsuz səhifə yolu ilə işləyir; inline mətn forması olan etiraf detalında yüklənmir. AdSense yalnız rəy yazı sahəsi bağlı və müəllif cavab forması olmayan etiraf detalında, məzmundan sonra, Azərbaycan və rus dilləri xaricində, adminin cari `visibility_version` üçün ayrıca uyğun saydığı etirafda görünür. Məzmun və görünürlük nəsli dəyişəndə uyğunluq avtomatik qüvvədən düşür; sonradan ayrıca baxılmalıdır. İnteqrasiya sintetik testlə yoxlanır, real şəbəkə, CMP və reklam siyasəti təsdiqi əməliyyat qapısında qalır.

### ADV-06 · Operatorun yoxlama ardıcıllığı

1. GA4-də Enhanced Measurement və AdSense-də Auto ads seçimlərini söndürün. Hesabları və istehsal domenini yoxlayın. Paneldəki status saxlanmış ayarlar və mühit üzrə hesablanır. Google hesabına uğurlu qoşulma ayrıca təsdiq tələb edir.
2. Yalnız domenin sahibi müvafiq AdSense hesabına birbaşa nəzarət edirsə, həmin nəşriyyatçı ID-si üçün [ads.txt](https://support.google.com/adsense/answer/12171612) qeydini ayrıca aktiv edin. `/ads.txt` yalnız bir `DIRECT` sətri qaytarır. Reklam və analitika ayarları bu zaman bağlı qala bilər. İlkin vəziyyətdə, seçim dayandırıldıqda və ya ID yanlışdırsa cavab 404-dür. Hostinqin statik faylla cavabı əvəz etmədiyini və AdSense-in qeydi tanıdığını ayrıca yoxlayın.
3. [Responsive reklam bloku](https://support.google.com/adsense/answer/9183363) yaradın. İstəyə görə mobil trafik üçün ayrıca ID verin. Boş qaldıqda əsas ID işləyir. Eyni oxu səhifəsində hər iki blok birlikdə göstərilmir. Mobil və böyük ekranların nəticələrini AdSense daxilində ayrıca müqayisə edin.
4. [Google-un razılıq tələblərini](https://support.google.com/adsense/answer/13554116), lazım olan sertifikatlı CMP və region üzrə davranışı yoxlayın. Lavbe-nin kuki seçimi təkbaşına CMP təsdiqi vermir. [GA4 razılıq rejimini](https://developers.google.com/tag-platform/security/guides/consent) sınaq mühitində yoxlayın. Tətbiqin icazəli siqnallarından kənar ötürmə və ya aydın olmayan seçim varsa xarici xidmətlər bağlı qalır.

## Dil üzrə əhatə və gəlir

`/{locale}/moderation/growth` yalnız təsdiqlənmiş admin səlahiyyəti və təzə MFA ilə açılır. 17 dilin hər birində 12 mövzu üzrə açıq etiraf sayı, mövzu xəritəsi həddi və təkrar başlıq və mətn sayı göstərilir. Təkrar sayı hər eyni qrupda ilk nüsxədən artıq olan yazılardır. Müqayisə verilənlər bazasının kiçik hərfə çevirmə qaydası və kənar boşluqların təmizlənməsi ilə aparılır. Yaxın mənalı mətni aşkarlamaq ayrıca redaksiya işidir.

Səlahiyyətli operator yalnız yoxlanacaq mühitdə `APP_URL` və verilənlər bazasının eyni tətbiqə aid olduğunu təsdiqlədikdən sonra `php artisan lavbe:seo-audit --locale=az` işlədə bilər. Dil seçilməzsə bütün dillər yoxlanır. Əmr hər açıq etirafın ilkin HTML-i, 200 cavabı, canonical ünvanı, dil və meta göstəriciləri, standart lent keçidi və sayt xəritəsindəki qeydini yoxlayır. Yönləndirmələri izləmir, XML-dən oxunan ünvanlara sorğu göndərmir, özündə yalnız dil üzrə nəticə saylarını və tarixi saxlayır. Bu əl ilə başladılan yoxlama hər yazı üçün bir HTTP sorğusu yaradır. Böyük kataloqda dilləri ayrıca, yük az olan vaxtlarda yoxlayın. Yoxlama zamanı yayım dəyişərsə fərqləri təkrar yoxlayın. Tarixi göstərilməyən nəticə ölçülməyib.

Aylıq hesabat üçün paneldə ayı seçin və mənbə üzrə bir UTF-8 CSV faylı verin. Hər faylda hər dil kodu üçün bir sətir ola bilər. Ölçülməyən dili buraxın. Əməliyyat yalnız seçilən ayın verilən dilləri üçün həmin mənbənin məlumatını əvəz edir. Düzgün olmayan sətir varsa fayl bütövlükdə rədd edilir. Sütunlar bu ardıcıllıqla verilir.

- Search Console üçün `locale,indexed_pages,impressions,clicks`. Təsdiqlənmiş indeks sayı yoxdursa onun xanasını boş saxlayın. CTR kliklərin göstərimlərə faiz nisbətidir.
- AdSense üçün `locale,ad_impressions,earnings,currency`. Gəliri nöqtə ilə ən çox dörd onluq rəqəmə qədər və valyutanı üç böyük hərflə verin. Dil üzrə etibarlı bölgü yoxdursa gəliri təxminən paylamayın.

- Geniş AdSense hesabatı üçün `locale,ad_impressions,earnings,currency,ad_page_views,active_view_pct` qəbul edilir. Son iki dəyər naməlumdursa xanaları boş saxlayın. Active View faizini 0–100 aralığında ən çox iki onluq rəqəmlə, faiz işarəsiz verin. [Page RPM](https://support.google.com/adsense/answer/112030) gəlirin AdSense səhifə baxışlarının sayına nisbətinin 1000 mislini göstərir. Məxrəc boş və ya sıfırdırsa nəticə naməlumdur. Əvvəlki dörd sütunlu formatın idxalı həmin ay və dil üçün əvvəlki əlavə göstəriciləri təmizləyir.

İdxal üçün yalnız ümumi saylar qəbul olunur. Xam URL, axtarış sözü, şəxs və hesab məlumatı göndərməyin. Fayl saxlanılmır. Jurnalda mənbə, ay, sətir sayı və əməliyyatı edən admin qeyd olunur. Yoxlanılan, indeksə uyğun və həqiqətən indekslənmiş səhifələr ayrıca göstəricilərdir. Paneldə operatorun təqdim etdiyi bərpa sınağı tarixini göstərmək üçün `LAVBE_LAST_RESTORE_CHECK` parametrini yalnız təsdiqlənmiş tarixlə doldurun. IndexNow və təmizləmə işlərinin son uğurlu icra vaxtları scheduler-in nəticəsindən götürülür. Göndəriş növbəsinin yaşı və çatdırılma xətaları ayrıca göstərilir. Vaxt hədləri `config/growth.php` faylındadır.
