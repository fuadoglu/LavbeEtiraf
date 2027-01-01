# LAV-158 · İctimai xidmətə keçid

[İş #326](https://github.com/fuadoglu/LavbeEtiraf/issues/326) · [Qəbul matrisi](../acceptance.md) · [Bərpa qaydası](runbook.md).

İlkin keçid pulsuz planda aparılıb. LAV-167 zamanı sahib Workers Paid planına keçib. Domen qeydiyyatçısı dəyişmir. Əvvəlki arxiv bu işə daxil deyil. Buraxılış statusunu yalnız faktiki host, aktiv D1 bağlantısı və HTTP yoxlamaları ilə müəyyən et.

## İcra mühitləri

- İctimai xidmət yalnız `src/production.ts` girişindən işləyir. `src/index.tsx` ayrıca yerləşdirilmir. Qapalı mühitin kodu, sınaq rejimi və saxta provayderlər ictimai sorğuya hüquq vermir. Yalnız əsas HTTPS ünvanı qəbul olunur. WWW və HTTP üçün oxu sorğuları eyni yol ilə əsas ünvana qaytarılır.
- `wrangler.production.jsonc` yerli şablondur. Həqiqi hesab, DB və yayım konfiqurasiyasını repodan kənarda saxla. Workers.dev, önbaxış, jurnal toplama və avtomatik marşrutlar şablonda bağlıdır. Aktivlərdən əvvəl Worker işləməlidir. Sahibin seçdiyi planı dəyişmə. CPU və D1 göstəricilərini trafik artdıqca yenidən ölç.
- `APP_KEY`, `MFA_KEY`, `OPERATOR_EMAIL`, `DATABASE_SEAL` Worker sirləri ilə ötürülür. D1-dəki mövcud admin açarlarını qoru. Hər mühit ayrıca baza möhürü alır. Özəl giriş ünvanını ictimai əlaqə kimi göstərmə. `OPERATOR_NAME`, `PRIVACY_EMAIL` və 17 dildə `OPERATOR_NOTICES` ver. Böyük bildiriş faylını yerləşdirmə zamanı ayrıca, aktivlərə daxil olmayan modul kimi bağla.
- Admin paneli istifadəçi girişi və MFA tələb edir. Daxili hesab ləqəbi ilə giriş, xarici poçtla dəvət, köhnə hesab köçürməsi və laboratoriya idarəetməsi bağlıdır. AI və ödənişli xidmətləri aktivləşdirmə. Reklamın göstərilməsi ilə nəşriyyatçının texniki təsdiq faylını ayır.
- Təsdiqlənmiş saxlanma müddətləri rədd edilmiş mətn və silinmiş yazının iştirakı üçün 30 gün, bağlanmış işlərin izahları üçün 90 gündür. Açıq şikayət, etiraz və saxlama qərarı olduqda aid məlumat qorunur. Oxucu məlumatı ayrıca təmizlənir.

## Rəy gizlətmə qaydasının yenilənməsi (LAV-182)

1. D1 bərpa nöqtəsini və əvvəlki Worker versiyasını qeydə al. Yeni Worker-dən əvvəl `0036_cancel_hidden_responses.sql` miqrasiyasını əvvəlcə sınaq surətində, sonra təsdiqli buraxılışda tətbiq et. Miqrasiya hazırda gizli rəylərə aid gözləyən müəllif cavablarını ləğv edir. Açıq rəylər üzrə keçmiş qərarları təxmin etmir. Əvvəllər bərpa edilmiş rəylərin gözləyən cavablarını moderator ayrıca yoxlamalıdır.
2. Miqrasiyadan sonra gizli rəylərin gözləyən müəllif cavablarının sayı sıfır olmalıdır. Yalnız ümumi sayı yoxla. Yeni Worker-də `staff_cancel_hidden_responses` triggeri çatışmadıqda `/ready` 503, sxem tam olduqda 200 qaytarır. Sintetik sınaqda həm birbaşa, həm də şikayətlə gizlətmə və bərpadan sonra köhnə təsdiq sorğusu 409 verməlidir.
3. Geriyə dönüşdə əvvəlki Worker və statik faylları birlikdə qaytar. Uyğun triggeri saxla. Ləğv edilmiş cavabları yenidən növbəyə salma.

## Ardıcıllıq və yoxlama

1. Hazırkı DNS qeydlərini, MX, TXT, SRV və DNSSEC vəziyyətini, sertifikatı, əvvəlki origin və iş qrafikini təsdiqlə. Provayderin proksi IP-lərini origin kimi idxal etmə. İki yeni ad serverindən ayrı-ayrılıqda cavab al. Poçt ayrıca hosta getməlidir. Aktiv zona və TLS təsdiqlənənədək köhnə origin işlək qalır.
2. Əsas bazanın ehtiyat nüsxəsini təcrid olunmuş sistemdə bərpa et. Təsdiqli nəşrləri, özəl vəziyyətləri, versiyaları, əlaqələri, mövzuları, müəllifləri, dəstək və oxunuşları, audit və çatdırılma tarixçəsini tutuşdur. Köhnə sessiya və MFA sirlərini idxal etmə. Yeni cihaz kodları köhnə brauzerdəki dəstəyin geri götürülməsini təmin etmir. Tamamlanmış IndexNow hadisələrini yenidən göndərmə. Çatdırılma axtarış indeksinə daxil olmanın sübutu deyil.
3. Laravel yazılarını və köhnə planlayıcını dayandırıb son fərqi yoxla. Hər iki tərəfdə olan yeni qeydləri qoru. Eyni sətrin fərqli versiyalarını avtomatik əzmə. Özəl Worker-in planlayıcısını dayandır. D1-də `workspace_identity` üzrə mühitləri bir əməliyyatda dəyiş. Yalnız bir aktiv host olmalıdır. Köhnə heyət sessiyalarını ləğv et.
4. `PRODUCTION_MODE=readonly-v1` ilə əsas domen və WWW üçün Worker marşrutlarını qoş. `/ready`, `/robots.txt`, `/sitemap.xml`, dil xəritələri, aktivlər, canonical, etiraf mətnləri, giriş və şikayət formalarını yoxla. Özəl səhifələr `no-store` və `noindex` almalıdır. `python3 -B scripts/check_seo_release.py https://lavbe.com` əmrini repo kökündən işlə.
5. Bu yoxlamalar keçəndə `PRODUCTION_MODE=public-v1` seç, tək dəqiqəlik planlayıcını qoş və `/scheduler-health` cavabını yoxla. Adminin real MFA girişi sahibin cihazı ilə tamamlanır. Həssas məzmunu və sirləri sınaq hesabatına salma.
6. Yazılar başlamazdan əvvəl xəta yaranarsa marşrutları əvvəlki origin-ə qaytar, yeni planlayıcını bağla və əvvəlki yazı sistemini bərpa et. Yazılar başladıqdan sonra əvvəlcə hər iki tərəfdə yazını dondur, yeni versiyaları və silinmələri qoruyaraq geri sinxronlaşdır. Köhnə nüsxəni birbaşa bərpa etmə.

## Sınaqlar

`cloudflare/` daxilində `npm run typecheck` və `npm run test:evidence` əmrlərini işlə. Geniş HTTP müqayisəsi üçün `LAVBE_FULL_CRAWL=1 npm run test:evidence` istifadə et. İctimai giriş sınaqları yerli workerd və təcrid olunmuş D1 üzərində aparılır. Xarici şəbəkə bağlıdır. Həqiqi domen və sahib hesabı üzrə sınaqlar ayrıca qeyd edilir.

### HTML və ölçmə razılığı

- Worker yalnız `text/html` cavablarında `Cache-Control` başlığına bir dəfə `no-transform` əlavə edir. Bu göstəriş vasitəçilərdən cavabı dəyişməməyi tələb edir. Mövcud keş qaydaları, o cümlədən `private` və `no-store` saxlanılır.
- `tests/production-runtime.test.ts` bu davranışı `/up`, `/az` və `/az/moderation/login` ünvanlarında yoxlayır. `/ready`, `/robots.txt` və `/sitemap.xml` üçün əvvəlki keş qaydaları dəyişməməlidir.
- Yayımdan sonra razılıq verilməmiş təmiz brauzer profilində həmin üç HTML səhifəsinin cavabını və şəbəkə sorğularını ayrıca yoxla. Cloudflare-in avtomatik ölçmə skripti (`static.cloudflareinsights.com/beacon.min.js`), `/cdn-cgi/rum` sorğusu və Google Analytics çağırışı görünməməlidir. Hesabatda yalnız yoxlanan yol və nəticəni qeyd et.

### Dil seçimi və formalar

- Dil keçidinin ayrıca dəqiqəlik limiti `lavbe.rate_limits.actions.language_selection` parametrindən gəlir. Məhdudiyyət eyni şəbəkədəki oxucular üçün ortaqdır. Sahibliyin dəyişdirilməsi və giriş limitləri ayrıca qalır.
- Etibarlı dil seçimi brauzerə `303` və seçilmiş dilin ünvanını verir. Keçid zamanı yazılar bağlıdırsa, forma köhnəlibsə və ya seçim düzgün deyilsə, brauzerdə uyğun dildə HTML xəta səhifəsi görünməlidir. Boş fayl endirilməməlidir. Texniki yoxlama ünvanları və fayl sorğuları öz cavab növünü saxlayır.

## Xarici xidmətlər

- GA4 yalnız yazı rejimində, uyğun səhifədə, cihazın açıq razılığı və paneldə etibarlı aktiv ayar olduqda işləyir. Skripti yükləməzdən əvvəl razılıq və ayar versiyası eyni domendən yenidən yoxlanılır. Ölçmədə səhifənin növü və dili saxlanılır. Etirafın başlığı, identifikatoru, sorğu sətri və xam istinad ünvanı göndərilmir. Yalnız siyahıda olan axtarış xidmətinin təmiz kök ünvanı qəbul edilir. Razılığın geri götürülməsi yeni hadisələri dayandırır.
- `ads.txt` paneldə yadda saxlanmış açarı və nəşriyyatçı kodunu yoxlayır. Söndürülmüş seçim üstün tutulur. Faylın dərc edilməsi reklamı açmır.
- IndexNow üçün əvvəlcə `INDEXNOW_KEY` ilə eyni məzmunun ictimai HTTPS ünvanında təsdiq faylından oxunduğunu yoxla. Yalnız bundan sonra yazı rejimində `INDEXNOW_ENABLED=1` ver. Planlayıcı çatdırılmış qeydləri saxlayır. Yeni açıq ünvanları və əvvəllər açıq olub geri çəkilmiş ünvanları birbaşa IndexNow-a təqdim edir. Xəta halında təkrar cəhdlərin sayını və vaxtını məhdudlaşdırır.
- GA4 üçün `www` üzərində yalnız dilə uyğun, ayrıca `credentialless` çərçivə ünvanı açılır. Birbaşa keçid, HTTP, kuki və əlavə parametr rədd edilir. `www` üzərində ayrıca tətbiq yerləşdirmə. Bu seçim Google sayt sahibliyi vermir. DNS dəyişmir. [Ölçmə qaydasını](measurement-search.md) yoxla.
- Canlı Google Analytics qəbulu, reklam təsdiqi və axtarış indeksinin faktiki vəziyyəti ayrı-ayrı provayder yoxlamalarıdır.

### IndexNow göndərişinin bərpası · LAV-174

[İş #357](https://github.com/fuadoglu/LavbeEtiraf/issues/357) · SEO-12. [IndexNow](https://www.indexnow.org/faq) HTTP 429 zamanı göndərişi saxlamağı, `Retry-After` müddətini gözləməyi və yükü azaltmağı tövsiyə edir. Dəqiq gündəlik hədd açıqlanmır.

- [LAV-193](https://github.com/fuadoglu/LavbeEtiraf/issues/395) üzrə Worker eyni hostdan ardıcıl 429 cavabları aldıqda hər cavabın alındığı andan ən azı 1, 2, 4, 8, 16 və sonra 24 saat gözləyir. Sətir üzrə daha uzun fasilə saxlanır. 429 və 503 üçün daha uzun `Retry-After` cavabın alındığı andan saniyə ilə və ya HTTP tarixi ilə hesablanır.
- İkinci ardıcıl 429-dan sonra hər planlı sorğu yalnız bir uyğun URL göndərir. Uyğun URL tapılmadıqda və ya sorğu uğursuz olduqda bu məhdudiyyət qalır. Çıxarılmalar üstünlük alır. Digər ünvanların cəhdləri xərclənmir. Əlavə sorğu yoxdur. 200 və 202 normal paketi bərpa edir. Qəbul cavabı indekslənməyə zəmanət vermir.
- Yalnız `discovery_tasks` cədvəlinin `indexnow` sətrində `cursor` 429 sayını altıya qədər saxlayır. Tək URL yoxlaması başlayandan sonra başqa xəta bu sayı sıfırlamır. Son cəhdin nəticəsini `last_issue` göstərir. Əvvəlki versiyanın `quota` qeydi bir cavab sayılır. `next_attempt_at` vaxtını qabağa çəkmə. `failed` və `delivered` qeydlərini yenidən göndərmə.
- `tests/production-indexnow.test.ts` sintetik cavablarla fasiləni, paralel icranı, çıxarılmanı və bərpanı yoxlayır. Dayandırmaq üçün `INDEXNOW_ENABLED` keçidini söndür. Əvvəlki Worker paketinə qayıdış D1 miqrasiyası tələb etmir.

## Heyət paneli · LAV-159

[İş #328](https://github.com/fuadoglu/LavbeEtiraf/issues/328) gündəlik naviqasiyanı və mövcud məlumatların təqdimatını əhatə edir. Server administratora 14, moderatora 8 bölmə verir. Menyu axtarışı yalnız həmin keçidlərin və qrupların adlarını brauzerdə süzür. Sorğu şəbəkəyə göndərilmir və saxlanmır. Enter ilk uyğun keçidi açır. Escape əvvəl süzgəci təmizləyir, sonra mobil menyunu bağlayır. Tab ilə menyudan çıxanda fokus yeni elementdə qalır və mobil menyu bağlanır. JavaScript söndürüləndə bütün icazəli keçidlər açıq menyuda qalır.

- Baxış növbəsində dörd əsas göstərici müvafiq siyahıları açır. Təcili şikayətlər ümumi şikayətlərin bir hissəsidir və cəmdə yalnız bir dəfə sayılır. Əlavə göstəricilər ümumi sayın altındadır. Dil və təyinat seçimi müvafiq növbələrə ötürülür. Axtarış mətni ünvan sətrinə çıxmır.
- Növbə və yayımlanmış etiraflar səhifələrindən tək və toplu yazıya birbaşa keçmək olur. Axtarış cavabında və etirafın təfərrüatında aid olduğu siyahı aktiv qalır.
- Sayt ayarlarında hər iki saxlama düyməsi eyni formaya bağlıdır. Versiya, MFA, icazə və CSRF yoxlamaları eyni qalır. SEO və gəlir bölməsində keçidlər yalnız göstərilən hissələrə aparır. İlk keçid Search Console və IndexNow daxil olmaqla məlumat mənbələrinin cari vəziyyətini göstərir. IndexNow üçün sınaq mühitində göndəriş bağlıdır. İctimai mühitdə planlı işlərin tarixçəsi göstərilir. Həmin başlıq avtomatik göndərişin vəziyyətini təsdiqləmir.
- AI planında gündəlik göstəricilər, həftəlik proqnoz və yoxlama nəticələri ayrı qruplaşdırılır. Cədvəl ekran enini aşdıqda yalnız cədvəlin daxilində üfüqi hərəkət edilir. İlk sütun görünür və mövzu keçidi uyğun qaydanın redaktəsinə aparır. AI limitləri, xərclər və xidmətlərin aktivləşmə şərtləri dəyişmir.

## Buraxılış paketinin bərpası · LAV-160

[İş #330](https://github.com/fuadoglu/LavbeEtiraf/issues/330) üçün ilkin canlı versiya [lavbe-cf-158-live](https://github.com/fuadoglu/LavbeEtiraf/tree/lavbe-cf-158-live) etiketi ilə qorunur. Tətbiqin giriş modulu, planlayıcı, 17 dildə təsdiqlənmiş ictimai bildiriş, statik faylların mənbələri və D1 miqrasiyaları Git-dədir. Hesab və baza identifikatorları, giriş açarları, D1 yazıları, e-poçt və DNS idarəetməsi ayrıca qorunur. Etiketi təkbaşına yerləşdirmək həmin xidmətləri yaratmır.

Təmiz iş ağacında versiyaları kilidlənmiş asılılıqları quraşdır. [Nümunəni](../../../cloudflare/release/wrangler.example.json) repodan kənar şəxsi qovluğa köçür. Mövcud Worker, hesab, D1 və ictimai operator sahələrini təsdiqlənmiş dəyərlərlə doldur. İctimai əlaqə ünvanı bildirişlərdə yığılarkən əvəzlənir. Konfiqurasiyaya heç bir sirr yazma. Nümunədə IndexNow bağlıdır. Aktiv versiyanı təkrarlayanda faktiki dəyişənləri, cədvəli, modul və bağlama adlarını müqayisə et.

Aşağıdakı addımlarda `PRIVATE_CONFIG` mövcud konfiqurasiyanın tam yoludur. `NEW_PACKAGE` əvvəlcədən yaradılmamış, repodan kənar şəxsi qovluğun yoludur.

~~~sh
composer install --no-interaction --prefer-dist
npm ci --ignore-scripts --no-audit
npm run build
cd cloudflare
npm ci --ignore-scripts --no-audit
npm run catalog
python3 -B -m unittest discover -s scripts -p 'test_package_production.py'
python3 -B scripts/package_production.py --config "$PRIVATE_CONFIG" --notices release/notices.json --output "$NEW_PACKAGE" --dry-run
~~~

Yığım skripti şəbəkəyə yayım etmir. O, `dist/entry.js` faylını və ayrıca statik faylları yaradır. Tək aktiv versiya, onun faktiki JS modulu, statik fayllar, bağlama adları, D1 hədəfi və dəqiqəlik planlayıcı yoxlanılır. Əvvəlki versiyaya qayıtmaq tələb olunarsa, yalnız uyğun kod və aktivlər bərpa olunur. Məlumat bazası köhnə vəziyyətə qaytarılmır.

[Şəxsi brauzer qaydası](../../moderation-privacy.md) paneldə tətbiq kodundan sonra 30 günlük təsdiq seçimi verir. Server mövcud sessiya cədvəlindən istifadə edir. Bu dəyişiklik üçün D1 miqrasiyası və ya canlı hesabların dəyişdirilməsi tələb olunmur.

## Ölçmə və axtarış · LAV-161

Bu buraxılışdan əvvəl `0031_observability.sql` miqrasiyasını mövcud bazaya bir dəfə tətbiq et. Yeni cədvəllər əvvəlki kodla uyğundur. Geri dönüş zamanı əvvəlki Worker və statik faylları bərpa et. Müşahidələri və istifadəçi məlumatlarını silmə.

### GA4 Realtime üçün məhdud oxu

1. Operatorun konkret resurs üzrə icazəsi ilə Google Analytics Data API-ni aktiv et. GA4-də Property access management vasitəsilə yalnız həmin resursda Viewer seç. Xərc və gəlir göstəricilərini məhdudlaşdır. Hesab səviyyəsində rol vermə.
2. İctimai veb axınının resursunu, axın nömrəsini və ölçmə kodunu panel ayarı ilə tutuşdur. Xidmət hesabından yalnız `analytics.readonly` ilə [Realtime sorğusunu](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/runRealtimeReport) yoxla. Operator Viewer üçün icazə veribsə və axının bütün dəyərləri eynidirsə `GA4_REPORT` adlı Worker sirrində `property`, `stream` və `measurement` mətn sahələri olan JSON saxla. Bu konfiqurasiyada açar və endpoint olmur. Google ünvanı hələ tanımırsa və Data API 403 qaytarırsa, eyni təsdiqlənmiş axın gözləmə rejimində qala bilər. Panel girişin olmadığını göstərir. Worker icazə vermir, başqa resurs seçmir və məlumat uydurmur. Kvota ilə bağlı olmayan 403 cavabından sonra 6, 12 və daha sonra ən azı 24 saat fasilə saxlanır. Viewer verildikdən sonra növbəti uğurlu cavabı yoxla.
3. Planlayıcı yalnız aktiv ölçmə kodu uyğun gələndə hər beş dəqiqədə bir dəfə sorğu verir. Günə maksimum 288 cəhd var. D1-də `search_sync` cədvəlinin `ga4` sətrini və paneldə ölçmə mənbələrini yoxla. Axın dəyişirsə əvvəlcə sirri sil, ayarın versiyasını yenilə, yeni axını yoxla və konfiqurasiyanı yenidən yerləşdir.
4. [LAV-191](https://github.com/fuadoglu/LavbeEtiraf/issues/392) üzrə yalnız Realtime sorğusunda ardıcıl HTTP 429 cavablarından sonra 1, 2, 4, 8, 16 və sonra 24 saat gözlə. Müddət cavabın başlıqları alındığı andan hesablanır. Daha uzun `Retry-After` saniyə və ya HTTP tarixi ilə qüvvədə qalır. `next_at` bu hədlərdən sonra ilk uyğun beşdəqiqəlik icranı göstərir. Məsələn, 00:02-də planlanan sorğu ilk 429 cavabını 00:06-da alırsa, növbəti cəhd ən tez 01:07-də baş verir.
   - Ölçmə kodu eyni qalırsa, sorğu zamanı və ya cavabdan sonra ayarlar dəyişəndə fasilə və ardıcıl 429 sayı qorunur. Eyni kodu tanımaq üçün `quotaScope` sahəsində onun SHA-256 nəticəsi saxlanır. Əvvəldən yazılmış `next_at` vaxtı qısaldılmır. Köhnə qeyddə `quotaScope` yoxdursa versiyalar arasında ölçmə kodunun eyniliyi təxmin edilmir.
   - Yeni ayarlarda əvvəlki hesabat, kvota qalığı və diaqnostika göstərilmir. GA4 bağlıdırsa və ya ölçmə kodu uyğun gəlmirsə yeni sorğu başlamır. Köhnə cavab daha yeni cəhdin nəticəsini yaza bilmir. Uğurlu, hətta boş hesabat adi cədvəli bərpa edir. OAuth və Search Console üçün əvvəlki qayda qalır.
5. [Google kvotaları](https://developers.google.com/analytics/devguides/reporting/data/v1/quotas) üzrə saatlıq və günlük hədlər ayrıdır. HTTP 429 təkbaşına hansı həddin dolduğunu göstərmir. `search_sync.evidence.quota` yalnız son uğurlu hesabatda (`last_success`, UTC) qaytarılmış [kvota göstəricilərini](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/PropertyQuota) saxlayır. Saatlıq, günlük və layihə üzrə saatlıq tokenlər, paralel sorğular və layihə üzrə saatlıq server xətaları üçün yalnız `consumed` və `remaining` tam ədədlərini yoxla. Bu müşahidə əlavə sorğu tələb etmir. Paneldəki kvota xətası brauzerdən hadisə göndərilməsini qiymətləndirmir.
   - [LAV-190](https://github.com/fuadoglu/LavbeEtiraf/issues/391) üzrə `runRealtimeReport` sorğusunun HTTP 429 cavabında `google.rpc.ErrorInfo.reason` sahəsindən yalnız `RATE_LIMIT_EXCEEDED`, `QUOTA_EXCEEDED` və `RESOURCE_EXHAUSTED` kodları qəbul edilir. `error.status` sahəsindəki `RESOURCE_EXHAUSTED` yalnız ümumi siqnaldır.
   - Paneldə kvota növü yalnız `google.rpc.ErrorInfo.metadata.quota_limit` və ya `google.rpc.QuotaFailure.violations[].quotaId` sahəsində tanınmış bir ad olduqda göstərilir. Dəqiq uyğunluq tələb olunur. İcazəli adlar `tokensPerHour`, `tokensPerDay`, `tokensPerProjectPerHour`, `concurrentRequests` və `serverErrorsPerProjectPerHour` ilə məhduddur. Adlar ziddiyyətlidirsə növ göstərilmir. `diagnostic.quotaLimit` cari xətaya aiddir. `quota.*.remaining` yalnız son uğurlu cavabın müşahidəsidir.
   - Xəta mətnini, metadata obyektini, resurs və layihə identifikatorlarını saxlamırıq. Cavabın oxunmasına 250 millisaniyə, 16 KiB və 64 oxuma həddi qoyulur. Hədd aşılırsa və ya cavab yarımçıqdırsa HTTP 429 və əvvəlki qayda ilə hesablanan `next_at` qalır. Növbəti uğurlu hesabat diaqnostikanı təmizləyir. OAuth və Search Console dəyişmir.
6. Hesabatı dayandırmaq üçün yalnız `GA4_REPORT` sirrini sil və resursda Viewer rolunu geri götür. Search Console hesabı və təsdiq faylı ayrıca idarə olunur. Hər iki giriş ləğv edilirsə əvvəlcə bu addımı tamamla.

### Search Console üçün təhlükəsiz qoşulma

1. Google Cloud layihəsində Search Console API-ni aktiv et. Bu layihə üçün ayrıca xidmət hesabı yarat. Domen sahibinin təsdiqlədiyi `sc-domain:lavbe.com` və ya `https://lavbe.com/` resursuna yalnız oxuma imkanı ver. Başqa saytlara və Cloud layihəsinə rol vermə.
   - İstisna yalnız operatorun ayrıca təsdiqi ilə mümkündür. Lavbe üçün icazə verilmiş yeganə sahiblik resursu `https://lavbe.com/` prefiksidir. Bu rol həmin resursun istifadəçilərini də idarə edə bilir. Operator eyni xidmət hesabı üçün ayrıca yalnız Lavbe GA4 resursunun Viewer roluna icazə verib. Bu iki xidmətin oxu sorğuları ayrı tokenlər alır.
   - Google Site Verification API-də `SITE` və `FILE` seç, təsdiq üçün yalnız `siteverification.verify_only` istə. Verilən fayl adını ayrıca `GOOGLE_SITE_FILE` Worker sirri kimi yerləşdir. Dəqiq ünvanın yönləndirməsiz cavabını yoxla. Həmin resursu təsdiqlə və `sites.list` ilə giriş sərhədini yoxla. DNS-ə toxunma. Fayl təkrar təsdiqlər üçün qalır.
   - Girişi dayandıranda əvvəlcə `SEARCH_CONSOLE_ACCOUNT` sirrini sil, sonra təsdiq faylını çıxar, Search Console-da bu hesabın sahibliyini və Google Cloud-da açarı ləğv et. Başqa sahibləri dəyişmə.
2. Təsdiqlənmiş xidmət hesabının JSON açarını qorunan fayldan mövcud ictimai Worker-in `SEARCH_CONSOLE_ACCOUNT` adlı **secret** sahəsinə ötür. Məsələn, əvvəlcədən yoxlanmış paket qovluğunda `node_modules/.bin/wrangler secret put SEARCH_CONSOLE_ACCOUNT --config wrangler.jsonc < "$PRIVATE_ACCOUNT_FILE"` işlə. Bu, ayrıca Worker buraxılışı yarada bilər. Açarı repoya, panel formasına, loga, adi dəyişənə və ya çata yazma. Köhnə açarı yalnız yoxlamadan sonra ləğv et.
3. Növbəti planlı icranı paneldə yoxla. Secret yoxdursa heç bir sorğu göndərilmir. Xidmət yalnız Google-un siyahısındakı dəqiq domen və ya HTTPS kökünü seçir. Sabit Google ünvanlarına imzalanmış qısa müddətli sorğu ilə `webmasters.readonly` icazəsi alınır. Yönləndirmə izləmir. Sorğular yalnız açıq etirafları əhatə edir. Xidmət səhvləri cavab mətni olmadan qruplaşdırılır. Açarı silmək planlı sorğuları dayandırır.
4. Hər 15 dəqiqədə bir yoxlama, ən çox 96 gündəlik cəhd və əlavə tətbiq həddi var. Eyni vaxt üçün tək D1 icazəsi alınır. İlkin 24, 72 və 168 saatlıq pəncərələrə üstünlük verilir. KO, JA və EN üzrə 12 mövzu dövr edir. Tarix keçibsə müşahidə real vaxtla saxlanır. Səhifə versiyası dəyişibsə köhnə sübut həmin səhifəyə aid edilmir. API Google indeksinin vəziyyətini göstərir. Canlı baxış və Page indexing ixracı üçün provayderin ayrıca hesabatını istifadə et.
5. Google performans günləri Sakit okean vaxtı, xidmət və növbə vaxtları UTC-dir. Son 35 gündə tapılmış ən yeni yekun günə qədər 28 günlük pəncərə dillər üzrə növbə ilə yenilənir. Sıfır sətir və ya icazə xətası əvvəlki günü silmir. Hər nəticə qismən ola bilər. CSV üçün “Axtarış” panelindəki formatdan və önizləmədən istifadə et. Axtarış sözlərini və şəxsi URL-ləri idxal etmə. Qəbul edilən hostdan kənar cavab URL-ləri yüklənmir.

### Razılıq və reklam

İctimai Worker üçün [LAV-169 üzrə əhatə və geri dönüş qaydalarını](measurement-search.md) tətbiq et. İstehsal paketinə yeni açar daxil edilmir. Operatorun icazə verdiyi əhatə xidmətin mövcud ayrıca Worker konfiqurasiyasında göstərilir. Server sayğacı, məhdud GA4 və AdSense üzrə təsdiqlənmiş ölkələri admin panelində “Ölçmə mənbələri” bölməsindən tutuşdur. Həmin göstərici konfiqurasiyadakı əhatədir. Faktiki hadisələr və reklam uyğunluğu ayrıca yoxlanır.

Unikal oxu, könüllü daxili sayım, GA4, reklam və tövsiyə tarixçəsi ayrı seçimlərdir. GA4 yalnız uyğun səthdə işləyir. Aktiv vaxt və son hissənin görünməsi ayrı hadisələrdir. Sessiya üzrə tövsiyə tarixçəsi ilkin vəziyyətdə bağlıdır. `APPROVED_LOCAL_COUNTS` yalnız ayrıca məxfilik qərarından sonra `v1` kimi təyin oluna bilər. Hətta bu halda brauzerdə ayrıca razılıq tələb olunur. Günlük 10 000 uyğun cavab həddi və 90 günlük saxlama tətbiq edilir. Bu rəqəm unikal insan sayı deyil.

`APPROVED_GOOGLE_ADS` ilkin olaraq yoxdur. Şəbəkə təsdiqi, düzgün nəşriyyatçı, saytın öz Google CMP mesajı, təsdiqlənmiş slotlar, müstəqil məzmun uyğunluğu və ayrıca buraxılış qərarı olmadan `certified-v1` təyin etmə. Canlıda yalnız razılıqlı, uyğun lentdə bir reklam nəzərdə tutulur. Yüklənmədən əvvəl imzalanmış sorğu, məzmun versiyası və CMP cavabı yoxlanılır. Eyni yerləşdirmədə telefon və masaüstü üçün uyğun slot seçilir. Şəxsi, müəllifə məxsus, müzakirəli və fərdi etiraf səhifələrinə reklam əlavə edilmir. Paneldən söndürmə, imtina və ayar versiyası yenidən yoxlanmalıdır. Ödəniş, reklam baxışı və gəlir üçün yalnız provayderin faktiki hesabatı əsasdır.

## Oxu və kəşf üzrə buraxılış protokolu · LAV-162 və LAV-163

| İş | Dəyişiklik və qəbul sınağı | Qalıq risk və geri dönüş |
| --- | --- | --- |
| A · Ölçmə | `public-analytics.tsx`, `local-counts.ts`, `service-status.tsx`. Əvvəllər boş hesabatın səbəbi görünmürdü. Mənbə və uyğunluq ayrı göstərilir. `provider-monitor`, `production-entry`, `consent` sınaqları real provayderə trafik göndərmir. | Real GA4 və AdSense nəticələri üçün xarici sübut gözlənilir. Hesabat sayğaclarını ayrıca söndür. |
| B · Axtarış | `search-console.ts`, `production-indexnow.ts`. Mövcud idxalın yanında könüllü, yalnız oxuyan API və versiyaya bağlı müşahidələr. `provider-monitor`, `staff-growth`, `production-indexnow` sınaqları. | Xidmət hesabı olmadan avtomatik Google yoxlaması işləmir. Secret-i silməklə yoxlama dayanır. IndexNow təsdiqi indeks sübutu sayılmır. |
| C–E · HTML və URL | `view.tsx`, `staff-shell.tsx`, `production.ts`, `feed.tsx`. Tam HTML-də bir doctype, etibarlı açıq yollar üçün bir yönləndirmə, səhifə nömrəsi və lokallaşdırılmış başlıq. Axtarış aparılmayana qədər dil xətası mətni DOM-da boş qalır. `production-entry`, `reader-standards`, `parity` və `test_check_seo_release`. | Keçmiş nəticələrin yenilənməsi axtarış xidmətinə bağlıdır. Əvvəlki Worker və statik paketi birlikdə qaytar. |
| F · Yük | `data.ts`, `0032_sparse_topics.sql`, `bench/reader-load.ts`, `bench/lighthouse.mjs`. Ayrı alt mövzu indeksi. Şəxsi HTML üçün ümumi keş və sıxılma açılmayıb. | Alt mövzular çoxaldıqca qazanc azalır. İlkin buraxılışdan əvvəlki paket saxlanılır. D1 indekslərini Worker geri qaytarılmadan silmə. |
| G · İstifadə | `support.tsx`, `app.js`, `lavbe.css`, `reader-standards.test.ts`. Say düymənin ayrıca təsviridir. Həftə sıfırlananda yeni lentə keçid göstərilir. Ekran klaviaturası üçün görünən sahə hesablanır. | Chromium və WebKit emulyasiyası keçirilib. Fiziki iOS və Android klaviaturası, iki real cihaz, uzunmüddətli oflayn yenilənmə və 28 günlük sahə ölçməsi üçün xarici sübut gözlənilir. |
| P2 · Əhatə | `staff-growth.tsx`, `detail-data.ts`, `eligibility`, `staff-growth`, `detail`, `bench/link-graph.ts`. Mövzu və alt mövzu hədləri eynidir. Dil seçiləndə mənbə, təkrar, son yenilənmə, etiraflardan birbaşa keçidlər və GSC nümunəsi açılır. | Daxili saylar axtarış həcmini göstərmir. Oxşar başlıq, eyni hash və ya eyni ilk 96 normallaşdırılmış simvol yalnız redaktorun yoxlaması üçündür. Avtomatik silinmə və ictimai etiket yoxdur. |

### Əməliyyat ardıcıllığı

- Hazırkı paketi, aktiv versiyanı, D1 əlaqəsini və aktiv planı yoxla. `0031_observability.sql`, `0032_sparse_topics.sql` və `0033_reader_rotation.sql` yalnız əlavə cədvəl və indekslər yaradır. İctimai tətbiqdən əvvəl sıra ilə tətbiq et. Köhnə arxivi və istifadəçi mətnlərini dəyişmə.
- `cloudflare` qovluğunda `node_modules/.bin/tsx bench/reader-load.ts` yalnız müvəqqəti D1-də 1 000, 10 000, 50 000 və 100 000 qeyd işlədir. Alt mövzusu olmayan bazada sitemap üçün 2 sorğuda 3 001/30 001/150 001/300 001 əvəzinə 2 001/20 001/100 001/200 001 oxu, sıfır yazı alındı. Hədd sınağı 21 sətir, son səhifə üçün dəqiq ümumi say hələ də xətti xərcdir. Host CPU ölçümü Worker prosessor vaxtını əvəz etmir.
- `node_modules/.bin/tsx bench/link-graph.ts` sınağında 12 kateqoriya üzrə 720 sintetik qeyddən heç bir tövsiyə almayanların sayı 708-dən 0-a, ən uzun yol 60-dan 30 addıma, ən köhnə yazıya yol 60-dan 3 addıma düşdü. Bir tövsiyə sorğusu orta hesabla 550 əvəzinə 591 sətir oxudu. Aralıq versiyada qlobal ID diapazonu seyrək dillərdə bəzi keçidləri eyni yazılara yönəldirdi. Yekun seçim eyni dilin indeksində bir səhifə irəli gedir və sona çatanda əvvələ qayıdır. Böyük ID boşluqları olan 72 sintetik qeydin hər biri ən azı bir keçid aldı. Mətn tipli böyük ID-lərin istifadə olunduğu köçürmə görünüşü adi iki seçim siyahısını saxlayır. Bu seçim real link sayını saxlamır. Cari dil üzrə indeksli keçid bir yeri əvvəlki yazılara ayırır. Həqiqi klik təsiri ölçülməyib.
- Mövzu prioriteti cari AZ boşluqları, TR pul mövzusu və sonra faktiki Google göstərimləri ilə təsdiqlənən mövzulardır. `grief` valideynlik açarı və əvvəlki ünvanlar qorunur. Mənşəyi dəqiq təsdiqlənməyən köhnə yazılar avtomatik oxucu yazısı sayılmır. Mümkün gələcək önizləmə yalnız təsdiqlənmiş redaksiya mənbəyi üçün başlığın altında kiçik mənbə sətridir. Ona ayrıca məhsul qərarı lazımdır.
- Məhdud yoxlama üçün repo kökündə `python3 -B scripts/check_seo_release.py https://lavbe.com` işlə. Tam yoxlama üçün `cloudflare` qovluğunda kataloq qurulduqdan sonra `node scripts/check-graph.mjs https://lavbe.com` istifadə et. Yalnız icazəli buraxılışda, D1 oxu büdcəsi yetərlidirsə işlə. Ardıcıl GET sorğuları, saniyədə təxminən üç sorğu həddi və 2 500 sorğulu qoruyucu limit var. İlk 429, 5xx, gözlənilməyən keçid və ya uyğunluq xətasında dayanır. Yalnız dil və ümumi saylar çıxarılır.
- Buraxılışdan sonra aktiv Worker modulu, statik fayllar, D1, cron, 17 dil, admin girişinin məxfiliyi, AI vəziyyəti və ödənişsiz planı yoxla. Uyğunsuzluq varsa əvvəlki Worker versiyasını və statik fayllarını bütöv qaytar. Yeni cədvəllər və indekslər əvvəlki Worker-ə mane olmur.

### LAV-164 üçün keçid ardıcıllığı

[Ölçmə, axtarış və köhnə ünvanlar](measurement-search.md) üzrə müstəqil qəbul protokolunu tətbiq et. İctimai buraxılışdan əvvəl D1 üçün bərpa nöqtəsini və əvvəlki Worker versiyasını qeydə al. Əvvəlcə yalnız əlavə cədvəl yaradan `0034_search_reporting.sql` miqrasiyasını sınaq surətində və təsdiqlənmiş buraxılışda tətbiq et. `search_daily` olmadan yeni admin hesabatını yayımlama. Sonra eyni commit-dən paket yığ. Geriyə dönüş zamanı köhnə Worker-i qaytar və yeni cədvəli saxla. Köhnə müşahidələri silmə.

## LAV-167 · Sorğu sərfi və büdcə

[İş #344](https://github.com/fuadoglu/LavbeEtiraf/issues/344) · CF-02, CF-10, SEO-19. Sxem və xidmət dəyişmir. Geri dönüş üçün əvvəlki Worker paketini qaytar. Yeni indeks, daimi sayğac və məzmun keşi əlavə edilməyib.

### Hər buraxılışda lokal yoxlama

`cloudflare/` daxilində kilidlənmiş asılılıqlarla `npm run build` və `npm run bench:d1` işlə. `npm run check` bu sınağı da çağırır. Müqayisə üçün eyni sınaq skriptini və eyni asılılıqları əvvəlki və yeni Worker mənbələri ilə işlət. Lokal D1-də 790 sintetik yazı, 17 dil, hər dildə səkkiz dolu mövzu, bir təsdiqli versiya və sınaq əməkdaşı var. Ölçmə hazırlıqdan sonra başlayır. Hər yol üçün SQL əmrlərinin sayı, `meta.rows_read` və `meta.rows_written` toplanır. Giriş yoxlamaları daxildir. Hər ssenaridə sıfır yazı, 50-dən çox olmayan SQL əmri və [ayrı oxu həddi](../../../cloudflare/bench/d1-budget.ts) tələb edilir.

| Ssenari | Əvvəl oxunan sətir | İndi oxunan sətir | İndi SQL sayı |
| --- | ---: | ---: | ---: |
| Sitemap indeksi | 3950 | 36 | 2 |
| Bir dilin XML hissəsi | 4044 | 3259 | 6 |
| İlk lent | 181 | 181 | 3 |
| Boş həftəlik lent | 35 | 1 | 1 |
| İkinci səhifə | 205 | 173 | 3 |
| Mövzu | 202 | 202 | 3 |
| Etiraf səhifəsi | 431 | 394 | 7 |
| Dərc olunmuş yazıların növbəsi | 3996 | 1975 | 5 |
| SEO və gəlir paneli | 14308 | 12722 | 30 |
| Boş müzakirə növbəsi | 812 | 16 | 3 |
| Search Console üçün dil növbəsində uyğun URL seçimi | 2370 | 142 | 1 |

- İndeks yalnız tam ədəd açarlarının diapazonu bütün mümkün ünvanların bir hissəyə sığdığını sübut etdikdə dil üzrə mövcudluğu yoxlayır. Digər hallarda hissələrin sayını hesablamaq üçün dəqiq sayım qalır. Dil XML-i üçün əks dil keçidləri yalnız göstərilən səhifələrə hesablanır. Hədlər fərqli mətnlərə əsaslanır. Bu nümunədə dil XML-i üç əlavə SQL əmri ilə daha az sətir oxuyur.
- Səhifələmə dəqiq qalır. Böyük səhifə nömrələri və tam sayım dil üzrə yazı sayı ilə bahalaşır. SEO panelinin tam statistikasını, axtarışı və tövsiyələri kataloq böyüdükcə ayrıca ölç. Search Console dil növbəsində uyğun URL tapmasa ümumi seçimə qayıdır.
- IndexNow hadisələri tranzaksiyada növbəyə düşür. Adi çatdırılma əvvəlki dəqiqəlik cədvəldədir. Çatışmayan qeydlərin bərpa sorğusu UTC ilə saatın 01, 16, 31 və 46-cı dəqiqələrində işləyir. Böyük geriləmiş növbənin bərpası bir neçə dövr çəkə bilər. Host üzrə gözləmə və paralel göndərmə kilidi qorunur.
- Keçid, geri çəkilmə, `hreflang`, mövzu hədləri, görünürlük və əməkdaş icazələrini tam sınaq dəsti ilə yoxla. Sxem və idxal üçün bütövlük yoxlamaları qalır. Adi monitorinqdə ağır diaqnostikanı təkrarlamadan aqreqat telemetriyadan istifadə et.

### Aylıq izləmə

[Workers Standard](https://developers.cloudflare.com/workers/platform/pricing/) üçün baza ayda 5 ABŞ dollarıdır. Hesab üzrə 10 milyon sorğu və 30 milyon CPU millisaniyəsi daxildir. [D1](https://developers.cloudflare.com/d1/platform/pricing/) üçün 25 milyard oxunan və 50 milyon yazılan sətir, 5 GB saxlama daxildir. Hədləri qərar zamanı provayderdə yenidən yoxla.

1. Hesab dövrü üzrə bütün Worker və bazaların cəmini götür. CPU mikrosaniyələrini 1000-ə böl. Saxlamanı ayrıca ölç. Sətirlərlə yanaşı SQL çağırışlarını da müqayisə et. [D1 analitikası](https://developers.cloudflare.com/d1/observability/metrics-analytics/) üzrə sorğu seçməsini hesabın yekun sərfinə əlavə etmə.
2. Dövrün proqnozu üçün indiki sərfin üzərinə son tam günlərin orta sərfini qalan günlərin sayına vurub əlavə et. Ən sıx günlə ikinci proqnoz qur. Buraxılışdan əvvəl və sonra bərabər müddət, mümkün qədər oxşar trafik və hər min sorğuya düşən sətir sayı üzrə müqayisə apar.
3. Proqnoz hər hansı daxil edilmiş həcmin 70 faizinə çatırsa ən çox sərf edən sorğu qruplarını ayır. 90 faizdə qeyri-təcili diaqnostika və idxalı təxirə sal, avtomatlaşdırılmış trafik və bahalı filtr sorğularını yoxla. Geri çəkilmə, moderasiya, bərpa və giriş nəzarətini saxlamaq vacibdir. Bu rəqəmlər əməliyyat tövsiyəsidir. Avtomatik dayandırma aktivləşdirilmir.
4. [Workers xərc məhdudiyyəti](https://developers.cloudflare.com/workers/platform/spend-management/) xidmətin əlçatanlığına təsir edə bilər və D1 üçün ayrıca sərt hədd vermir. Tarif dəyişməsi, ödənişli əlavə və avtomatik dayandırma ayrıca sahib qərarı tələb edir.

## LAV-179 · Birgə buraxılış və geri dönüş

[İş #368](https://github.com/fuadoglu/LavbeEtiraf/issues/368) üzrə LAV-170–178 dəyişiklikləri LAV-169 sxeminə əsaslanır. Yeni miqrasiya, aktivləşdirmə və ya səlahiyyət lazım deyil. D1 bərpa nöqtəsini, aktiv versiyanı, bağlı xidmətləri, planlayıcını və statik faylları əvvəlki buraxılış qaydası ilə yoxla. Təsdiqlənmiş ölçmə və reklam əhatəsini dəyişmə.

Geri dönüşdən dərhal əvvəl D1-də yalnız aşağıdakı cəmi oxu. Avtomatik təmizləmə ilə eyni vaxtda kodu dəyişmə.

```sql
SELECT count(*) AS markers FROM reader_report_submissions
WHERE typeof(encrypted_details)='text' AND encrypted_details LIKE 'expired:v1:%';
```

- Say sıfırdırsa və təmizləmə başlamayıbsa, əvvəlki Worker koduna və onun statik fayllarına qayıtmaq olar.
- İşarə varsa, sayı yoxlamaq mümkün deyilsə və ya təmizləmə gedirsə, LAV-172-dən əvvəlki oxunuş və silmə koduna qayıtma. Köhnə oxucu tarixçəni aça bilmir, köhnə təmizləmə işarəni silə bilər. [#358](https://github.com/fuadoglu/LavbeEtiraf/pull/358) ilə uyğun oxucu, saxlanma və işarə yoxlamasını, eyni tətbiq açarını və uyğun statik faylları qoruyan düzəliş yığ. İzahı olmayan köhnə qeydi özbaşına təsdiqlənmiş silinmə sayma.
- Geri dönüş zamanı D1-i əvvəlki nüsxə ilə əvəz etmə. Saxlanma müddəti bitdiyi üçün silinmiş məlumat kod dəyişikliyi ilə bərpa olunmur. Google və IndexNow üçün mövcud gözləmələri sıfırlama.

### Google Discover

LAV-201 mövcud Search Console bağlantısından istifadə edir. İctimai Worker-də əvvəlki resurs və yalnız oxu icazəsi qalır. Əlavə açar, Cloudflare trigger-i və D1 miqrasiyası tələb olunmur. İlk uyğun planlı icrada, sonra növbəti Sakit okean günündə 08:05 UTC-dən etibarən bir sorğu edilir. Kvota və daha gec təkrar cəhd vaxtı qorunur. `search_sync` daxilində `discover` işi ayrıca saxlanılır. `search_daily` cədvəlində `discover:` ilə başlayan resurs açarı yalnız bu hesabat üçündür. Sətirlər markerlə eyni D1 paketində və cari icra icazəsi ilə yazılır.

Yayımdan sonra administrator panelində [Discover göstəricilərini](../search-automation.md#google-discover) seçilmiş Search Console resursu və tarixlərlə tutuşdurun. Google hesabat verməyibsə bunu sıfır trafik kimi qeydə almayın. Geri dönüş əvvəlki Worker versiyası ilə mümkündür. Əvvəlki versiya ayrıca açarları oxumur.

## LAV-206 · Açıq oxu üçün hazırlıq

`public-v1` və `readonly-v1` rejimlərində `/ready` lentin görünürlük və kart sorğusunu `LIMIT 0` ilə hazırlayır. Bu yoxlama yazıları oxumadan müəllif, təsdiqlənmiş versiya, sahiblik, rəy və davam asılılıqlarını yoxlayır. Sxem natamamdırsa cavab 503 və `no-store` olur. Sxemin detallarını cavaba yazmaq olmaz. Trafiki açmazdan əvvəl sxemi bərpa et, sonra `/ready`, dil lenti, açıq etiraf və `/sitemap.xml` üçün 200 cavabını ayrıca yoxla.

## LAV-207 · D1 axtarış indeksinin yenilənməsi

1. D1 bərpa nöqtəsini və Worker versiyasını qeyd et. `0036` səviyyəsində dolu sintetik sınaq bazasına `0037_public_search.sql` tətbiq et. Hədəfdə FTS5 `contentless_delete=1`, triqram axtarışı, triggerlər və indeksin tam yenilənməsi üçün vaxt və yazı limitlərini əvvəlcə yoxla. Uyğunluq təsdiqlənməsə keçidi dayandır.
2. Miqrasiya yalnız törəmə `terms` indeksini əvəz edir. `searchable_stories` açıq status, təsdiq, silinmə, nəşr vaxtının mövcudluğu və cari versiyanın uyğunluğunu yoxlayır. Tarixi versiyasız qeydlər üçün də lentin qaydası tətbiq edilir. Gələcək tarixli açıq qeydlərin vaxtı çatanda əlavə yazı lazım olmasın deyə dəqiq vaxt həddini sorğu yoxlayır. Dil, hərfi uyğunluq və görünürlük hər nəticədə yenidən yoxlanır.
3. Eyni sintetik məlumatla gizlətmə, bərpa, geri çəkmə, təkrar nəşr və silinməni sına. `npm run bench:d1` ilə lokal oxunuşları və nəticələrin ardıcıllığını yoxla. Canlı xidmətdə mətnləri və sorğuları jurnala yazma.
4. Təsdiqli keçiddə yazıları və planlı işləri dayandır, miqrasiyanı tətbiq et və yoxlamalar keçənədək bağlı saxla. Uğursuzluqda yazıları açmadan əvvəl D1 bərpa nöqtəsinə və uyğun Worker versiyasına qayıt. Sonradan yazı qəbul edilibsə əvvəlcə dəyişiklikləri qoruma və təkrar tətbiq planını yoxla.

## LAV-209 · Search Console məlumatının yenilənməsi

Discover üçün növbəti cəhd adi gözləmə, növbəti Sakit okean gününün 08:05 UTC həddi və etibarlı `Retry-After` vaxtından ən gec olanına çatmış ilk planlı icrada edilir. Saniyə ilə verilən müddət cavabın qəbul edildiyi andan hesablanır. HTTP tarixi mütləq vaxtdır. Digər hesabatların qrafiki dəyişmir.

Veb hesabatının hər səhifəsində `error` sahəsi olan HTTP 200 cavabı natamam idxal sayılır. İlk səhifənin sətirləri ayrıca yazılmır. Əvvəlki uğurlu məlumat, göstəricilər və son uğur vaxtı qalır. `{}` və `{"rows":[]}` etibarlı boş səhifələrdir. Yeni icazə və ya miqrasiya tələb edilmir.

## LAV-211 · Redaksiya arxivinin oxunuşu

[İş #432](https://github.com/fuadoglu/LavbeEtiraf/issues/432) · CF-02, CF-10. 1 yanvar 2027-ci ildə 20:45 və 20:47 UTC-də 19 səhifəli sorğu 59 793 sətir oxudu. 18:36 və 18:44 UTC-də də eyni forma göründü. Hər iki interval arxivi təkrarlara qarşı yoxlayan xarici redaksiya tapşırığının icrası ilə üst-üstə düşür. Tapşırıqda eyni sütunlar və filtr var. Auditdə D1 API sorğuları Cloudflare MCP vasitəsilə gəlib. Tətbiqin axtarışına, lentinə, cron-a və sxemə dəyişiklik lazım olmadı.

### Oxu qaydası

- Avtomatlaşdırmanın arxiv addımında bu iki SELECT-i parametr bağlayaraq işlət. Tapşırığın saxlanmış mətnini ayrıca yoxla. Worker yayımı kənar tapşırığı yeniləmir.
- Bütün oxunuşlar üçün bir UTC vaxtı götür (`YYYY-MM-DD HH:MM:SS`). [Səhifə](../../../cloudflare/operations/archive-page.sql) üçün ilk parametr əvvəl boş sətir, növbəti çağırışlarda son açıq ID-dir. İkinci parametr sabit vaxtdır. 100-dən az nəticədə dayan. Dəqiq 100-ün qatında son boş səhifəni də yoxla.
- `CROSS JOIN` əvvəl mövcud unikal açıq açar indeksində irəliləməyə imkan verir. `searchable_stories` təsdiqlənmiş cari versiyanı yoxlayır. Vaxt sərhədi gələcək nəşrləri kənarda saxlayır.
- Sonda [nəzarət sorğusuna](../../../cloudflare/operations/archive-check.sql) eyni vaxtı ver. Sayı, sıralanmış ID-ləri, nəşr, görünürlük və alt mövzu versiyalarını tutuşdur. Ayrı oxunuşlar vahid tranzaksiya deyil. Uyğunsuzluq, kəsilmə, xəta və ya irəliləməyən kursor zamanı natamam siyahı ilə işləmə. Yalnız tam yoxlanmış açıq arxivə keç və ya dayan. Mətn, açar və sorğu parametrlərini jurnala çıxarma.

### Yoxlama

`cloudflare/` altında `npm run build` və `npx vitest run tests/archive-read.test.ts --disableConsoleIntercept` işlət. 1 575 sintetik qeyddə əvvəlki OFFSET planı 50 400 sətir, yeni səhifələr 4 725, ayrıca yoxlama 4 725 sətir oxudu. Hər yeni mərhələ üçün hədd qeydlərin sayının dörd qatıdır. Yazma sayı sıfırdır. Test gizlətmə, silinmə, bərpa, geri çəkilmə, təsdiq, vaxt sərhədi və son səhifəni əhatə edir.

Canlıda yalnız aqreqat sınaq aparıldı. 16 səhifə və yekun yoxlama ayrı-ayrılıqda 1 573 qeyd saydı və hər biri 4 721 sətir oxudu. Məzmun çıxarılmadı, yazma olmadı. Bu ölçü planlı icranın nəticəsi deyil. Növbəti tam icrada D1 sorğu qruplarını və tamamlanma statusunu tutuşdur. OFFSET təkrarlanarsa, tapşırığın arxiv addımını bu şablonlarla müqayisə et. Xəta zamanı natamam arxivdən istifadəyə icazə vermə.
