# LAV-158 · İctimai xidmətə keçid

[İş #326](https://github.com/fuadoglu/LavbeEtiraf/issues/326) · [Qəbul matrisi](../acceptance.md) · [Bərpa qaydası](runbook.md).

Sahib əsas bazadan köçürməni və pulsuz Cloudflare keçidini təsdiqləyib. Domen qeydiyyatçısı dəyişmir. Əvvəlki arxiv bu işə daxil deyil. Buraxılış statusunu yalnız faktiki host, aktiv D1 bağlantısı və HTTP yoxlamaları ilə müəyyən et.

## İcra mühitləri

- İctimai xidmət yalnız `src/production.ts` girişindən işləyir. `src/index.tsx` ayrıca yerləşdirilmir. Qapalı mühitin kodu, sınaq rejimi və saxta provayderlər ictimai sorğuya hüquq vermir. Yalnız əsas HTTPS ünvanı qəbul olunur. WWW və HTTP üçün oxu sorğuları eyni yol ilə əsas ünvana qaytarılır.
- `wrangler.production.jsonc` yerli şablondur. Həqiqi hesab, DB və yayım konfiqurasiyasını repodan kənarda saxla. Workers.dev, önbaxış, jurnal toplama və avtomatik marşrutlar şablonda bağlıdır. Aktivlərdən əvvəl Worker işləməlidir. Pulsuz planı dəyişmə. CPU və D1 göstəricilərini trafik artdıqca yenidən ölç.
- `APP_KEY`, `MFA_KEY`, `OPERATOR_EMAIL`, `DATABASE_SEAL` Worker sirləri ilə ötürülür. D1-dəki mövcud admin açarlarını qoru. Hər mühit ayrıca baza möhürü alır. Özəl giriş ünvanını ictimai əlaqə kimi göstərmə. `OPERATOR_NAME`, `PRIVACY_EMAIL` və 17 dildə `OPERATOR_NOTICES` ver. Böyük bildiriş faylını yerləşdirmə zamanı ayrıca, aktivlərə daxil olmayan modul kimi bağla.
- Admin paneli istifadəçi girişi və MFA tələb edir. Daxili hesab ləqəbi ilə giriş, xarici poçtla dəvət, köhnə hesab köçürməsi və laboratoriya idarəetməsi bağlıdır. AI və ödənişli xidmətləri aktivləşdirmə. Reklamın göstərilməsi ilə nəşriyyatçının texniki təsdiq faylını ayır.
- Təsdiqlənmiş saxlanma müddətləri rədd edilmiş mətn və silinmiş yazının iştirakı üçün 30 gün, bağlanmış işlərin izahları üçün 90 gündür. Açıq şikayət, etiraz və saxlama qərarı olduqda aid məlumat qorunur. Oxucu məlumatı ayrıca təmizlənir.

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

- GA4 yalnız yazı rejimində, uyğun səhifədə, cihazın açıq razılığı və paneldə etibarlı aktiv ayar olduqda işləyir. Skripti yükləməzdən əvvəl razılıq və ayar versiyası eyni domendən yenidən yoxlanılır. Ölçmədə səhifənin növü və dili saxlanılır. Etirafın başlığı, identifikatoru, sorğu sətri və istinad ünvanı göndərilmir. Razılığın geri götürülməsi yeni hadisələri dayandırır.
- `ads.txt` paneldə yadda saxlanmış açarı və nəşriyyatçı kodunu yoxlayır. Söndürülmüş seçim üstün tutulur. Faylın dərc edilməsi reklamı açmır.
- IndexNow üçün əvvəlcə `INDEXNOW_KEY` ilə eyni məzmunun ictimai HTTPS ünvanında təsdiq faylından oxunduğunu yoxla. Yalnız bundan sonra yazı rejimində `INDEXNOW_ENABLED=1` ver. Planlayıcı çatdırılmış qeydləri saxlayır. Yeni açıq ünvanları və əvvəllər açıq olub geri çəkilmiş ünvanları birbaşa IndexNow-a təqdim edir. Xəta halında təkrar cəhdlərin sayını və vaxtını məhdudlaşdırır.
- Canlı Google Analytics qəbulu, reklam təsdiqi və axtarış indeksinin faktiki vəziyyəti ayrı-ayrı provayder yoxlamalarıdır.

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

### Search Console üçün təhlükəsiz qoşulma

1. Google Cloud layihəsində Search Console API-ni aktiv et. Bu layihə üçün ayrıca xidmət hesabı yarat. Domen sahibinin təsdiqlədiyi `sc-domain:lavbe.com` və ya `https://lavbe.com/` resursuna yalnız oxuma imkanı ver. Başqa saytlara, Cloud layihəsinə və ya hesab idarəsinə rol vermə.
2. Təsdiqlənmiş xidmət hesabının JSON açarını qorunan fayldan mövcud ictimai Worker-in `SEARCH_CONSOLE_ACCOUNT` adlı **secret** sahəsinə ötür. Məsələn, əvvəlcədən yoxlanmış paket qovluğunda `node_modules/.bin/wrangler secret put SEARCH_CONSOLE_ACCOUNT --config wrangler.jsonc < "$PRIVATE_ACCOUNT_FILE"` işlə. Bu, ayrıca Worker buraxılışı yarada bilər. Açarı repoya, panel formasına, loga, adi dəyişənə və ya çata yazma. Köhnə açarı yalnız yoxlamadan sonra ləğv et.
3. Növbəti planlı icranı paneldə yoxla. Secret yoxdursa heç bir sorğu göndərilmir. Xidmət yalnız Google-un siyahısındakı dəqiq domen və ya HTTPS kökünü seçir. Sabit Google ünvanlarına imzalanmış qısa müddətli sorğu ilə `webmasters.readonly` icazəsi alınır. Yönləndirmə izləmir. Sorğular yalnız açıq etirafları əhatə edir. Xidmət səhvləri cavab mətni olmadan qruplaşdırılır. Açarı silmək planlı sorğuları dayandırır.
4. Hər 15 dəqiqədə bir yoxlama, ən çox 96 gündəlik cəhd və əlavə tətbiq həddi var. Eyni vaxt üçün tək D1 icazəsi alınır. İlkin 24, 72 və 168 saatlıq pəncərələrə üstünlük verilir. KO, JA və EN üzrə 12 mövzu dövr edir. Tarix keçibsə müşahidə real vaxtla saxlanır. Səhifə versiyası dəyişibsə köhnə sübut həmin səhifəyə aid edilmir. API Google indeksinin vəziyyətini göstərir. Canlı baxış və Page indexing ixracı üçün provayderin ayrıca hesabatını istifadə et.
5. Google performans günləri Sakit okean vaxtı, xidmət və növbə vaxtları UTC-dir. Dörd gün əvvəlki yekun gün dil növbəsi üzrə ölkə və cihaz kəsimlərində alınır. Sıfır sətir və ya icazə xətası əvvəlki günü silmir. Hər nəticə qismən ola bilər. CSV üçün “Axtarış” panelindəki formatdan və önizləmədən istifadə et. Axtarış sözlərini və şəxsi URL-ləri idxal etmə. Qəbul edilən hostdan kənar cavab URL-ləri yüklənmir.

### Razılıq və reklam

Unikal oxu, könüllü daxili sayım, GA4, reklam və tövsiyə tarixçəsi ayrı seçimlərdir. GA4 yalnız uyğun səthdə işləyir. Aktiv vaxt və son hissənin görünməsi ayrı hadisələrdir. Sessiya üzrə tövsiyə tarixçəsi ilkin vəziyyətdə bağlıdır. `APPROVED_LOCAL_COUNTS` yalnız ayrıca məxfilik qərarından sonra `v1` kimi təyin oluna bilər. Hətta bu halda brauzerdə ayrıca razılıq tələb olunur. Günlük 10 000 uyğun cavab həddi və 90 günlük saxlama tətbiq edilir. Bu rəqəm unikal insan sayı deyil.

`APPROVED_GOOGLE_ADS` ilkin olaraq yoxdur. Şəbəkə təsdiqi, düzgün nəşriyyatçı, saytın öz Google CMP mesajı, təsdiqlənmiş slotlar, müstəqil məzmun uyğunluğu və ayrıca buraxılış qərarı olmadan `certified-v1` təyin etmə. Canlıda yalnız razılıqlı, uyğun lentdə bir reklam nəzərdə tutulur. Yüklənmədən əvvəl imzalanmış sorğu, məzmun versiyası və CMP cavabı yoxlanılır. Eyni yerləşdirmədə telefon və masaüstü üçün uyğun slot seçilir. Şəxsi, müəllifə məxsus, müzakirəli və fərdi etiraf səhifələrinə reklam əlavə edilmir. Paneldən söndürmə, imtina və ayar versiyası yenidən yoxlanmalıdır. Ödəniş, reklam baxışı və gəlir üçün yalnız provayderin faktiki hesabatı əsasdır.
