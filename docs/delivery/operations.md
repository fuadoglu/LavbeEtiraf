# Shared hosting, əməliyyat və buraxılış

Son sınaqların əhatəsi və ayrıca təsdiq tələb edən işlər [audit qeydində](audit-remediation.md) göstərilir. [3 dekabr layihə auditi](project-audit-2026-12-03.md) həmin tarixdəki vəziyyəti təsvir edir. İctimai Worker üçün [keçid qaydalarını](cloudflare/production.md) da yoxla.

## Faktiki təsdiq tələb edən qapılar

| Qapı | Məsul | Sübut |
|---|---|---|
| Hüquqi operator və qaydalar | Məhsul sahibi/operator | Təsdiqlənmiş hüquqi kimlik, əlaqə, məlumat axını, hosting lokasiyası, 18+ yanaşması və bazar tələbləri |
| Hosting | Development və operator | PHP CLI, MySQL/MariaDB, unikal açarlar, cron, HTTPS, SMTP, URL rewrite, açıq qovluq, izolə edilmiş backup/restore sınağı |
| 17 dil | Codex və məhsul sahibi | Tərcümə baxışı 22 noyabr 2026-da təsdiqlənib; hər dil üçün real moderasiya, ilkin məzmun və cihaz sınağı ayrıca yoxlanır |
| Axtarış | Operator və development | Search Console, Bing, XML/dil auditləri və IndexNow sınaq hadisəsi |
| Ölçmə | Operator və development | GA4 veb axını, seçilmiş razılıq rejimi, şəbəkədə məxfilik, imtina və geri götürmə sınaqları |
| AdSense aktivləşdirmə | Operator | Təsdiqlənmiş sayt, reklam icazəsi, CMP nəticəsi, ads.txt, mobil yerləşim və Policy Center yoxlaması |
| AI xidmətinin ayrıca aktivləşdirilməsi | Operator və moderasiya rəhbəri | [İş qaydası](staff-automation.md) üzrə məlumat axını, hüquqi əsas və lazım olan razılıq, bildirişin UTC vaxtı, model və qiymət yoxlaması, büdcə, sınaq qrupu üzrə sübut və dayandırma məşqi. Bunlar yoxdursa xidmət bağlı qalır. |
| Tam buraxılış | Məhsul sahibi | İşlədilmiş qəbul matrisi, real shared hosting smoke/yük, restore və rollback sübutu |

PWA manifesti və təhlükəsiz ümumi offline fallback tətbiq olunur; şəxsi səhifələr offline cache-ə düşməməlidir. Quraşdırma, iOS/Android ikon davranışı və airplane-mode axını real staging domenində cihazlarla sınaqdan keçirilməyənədək təsdiqlənmiş sayılmır. AdSense, CMP və GA4 üçün də canlı inteqrasiya burada təsdiqlənməyib; monetizasiya və ölçmə xarici razılıqla ayrıca yoxlanmalıdır. Məhsulun mövcud funksiyaları reklamsız işə hazır ola bilər. AdSense-in xarici təsdiqi reklam açarından asılı buraxılış əməliyyatıdır. Şəxsi operator qeydləri və real xidmət məlumatı açıq repoda saxlanmır. Əsas seçim Aİ regionunda məlumatın yeri aydın olan shared hostingdir. Faktiki provayder təsdiqlənənədək istehsal qabiliyyəti barədə iddia yoxdur.

## İstehsal quraşdırması

### LAV-123 · Təmiz arxiv və mərhələli keçid

Paylaşılan hostinqdə yalnız məzmun izi olan Vite faylları bir il keşlənir. HTML, xidmət işçisi, giriş və oxucu məlumatlarına bu qaydanı tətbiq etmə. Veb serverdə PHP girişi yalnız `public/index.php` üzərindən olmalıdır. Buraxılış sınağında keş başlığını, gizli faylların qorunmasını və TLS sertifikatının `.well-known` yolunu ayrıca yoxla. Məşhur lentdə səhifə sayını hesablamaq üçün reytinq sorğusu təkrarlanmır. Nəşr mənbəyi üzrə indeks üçün miqrasiyanı və geri dönüşü ayrıca bazada yoxla.

1. PR və yoxlamaları tutuşdur. `git status --porcelain` boş olmalıdır. `python3 scripts/build_release.py --output-dir ../lavbe-releases` cari `HEAD` üzrə Git arxivindən yığır. Asılılıqlar artıq keşdədirsə `--offline` əlavə etmək olar. Nəticədə commit, SHA-256 və `lavbe-<commit>.tar.gz` yolu görünür. Mənbə versiyasını dəyişmədən təkrar yığım və açılmış arxivin `route:list` yoxlaması mümkündür.
2. Arxivi sayt kökündən kənara, yeni və boş buraxılış qovluğuna köçür. Serverdə `sha256sum` nəticəsini müqayisə et. Arxivin kökü Laravel tətbiqidir. Yalnız `public/` vebə açılır. Arxivdə `.env`, şəxsi bildirişlər, əvvəlki DB, loglar, sınaq nümunələri və Node yoxdur. Giriş məlumatlarını yalnız serverdə saxla. Mövcud istehsal tətbiqini yeniləyərkən APP_KEY və MFA açarını qorumaq vacibdir.
3. Staging-də ictimai girişi bağla. PHP versiyasını, Composer platforma tələblərini, boş qovluqların yazma hüquqlarını, server vaxtını, DB izolyasiyasını, saxlanmış nüsxədən bərpanı və köhnə URL inventarını yoxla. Köhnə tətbiqin bazasını avtomatik miqrasiya hədəfi kimi seçmə. Yeni və köhnə cədvəllər, yazı sahibliyi, moderasiya vəziyyəti və URL-lər uyğunlaşdırılmalıdır.
4. Ayrı konfiqurasiyada `php artisan migrate:status`, təsdiqlənmiş miqrasiyalar üçün `php artisan migrate --force`, sonra `php artisan config:cache` və `php artisan view:cache` işlə. Müvafiq mühitin cron və SMTP sınağını, heyətin MFA girişini və oxucu axınlarını yoxla. `php artisan lavbe:release-check` istehsal üçün nəzərdə tutulub. Staging-də production nəticəsi qəsdən mənfidir.
5. Trafiki çevirməzdən əvvəl istehsal parametrləri ilə `lavbe:release-check`, `/ready`, `/scheduler-health`, açıq lent və sitemap nəticələrini saxla. Dəyişiklik yalnız müvafiq sənədlər və bərpa sübutu hazır olanda həyata keçirilir. Keçiddən sonra HTTPS, köhnə URL-lər, razılıq, Google alətləri və real mobil cihazlar üçün sınaqları təkrar et. Xəta zamanı trafiki əvvəlki tətbiqə qaytar və yeni yazıların itirilməməsini yoxla.

Avtomatik yoxlama APP_KEY formatını, MFA açarının ondan fərqliliyini, sessiya qorumasını, poçt göndərənini, Vite manifestini, statik faylları və miqrasiyaları da nəzərə alır. Saxlama müddəti tam müsbət gün olmalıdır. Yanlış dəyər veriləndə avtomatik silmə başlamır. Söndürülmüş əlavə xidmətin yoxlamadan keçməsi onun işə salındığını və ya provayderin hesabı təsdiqlədiyini göstərmir.

### Birbaşa Google bağlantıları

- [Search Console-un HTML teqi](https://support.google.com/webmasters/answer/9008080?hl=en) ilə URL prefiksini təsdiqləmək üçün yalnız `content` dəyərini `GOOGLE_SITE_VERIFICATION` dəyişəninə yaz. Google kodu əsas HTTPS domenində standart dil lentinin ilkin HTML-ində görünür. Domen mülkiyyəti üçün DNS təsdiqi ayrıca aparılır. Təsdiq teqi OAuth icazəsi vermir. [API yoxlamaları](search-automation.md) ayrıca konfiqurasiya olunur.
- GA4 veb axınının ünvanını `APP_URL` ilə tutuşdur. Enhanced Measurement seçimini söndür. Təzə MFA ilə sayt ayarlarında ölçmə ID-sini saxla. [Razılıq rejimini](../seo-ads-analytics.md) yoxla. Google rejimində `LAVBE_CONSENT_PROVIDER=google` və `LAVBE_EXTERNAL_TAGS_READY=true` ilə yalnız GA4-ü aktivləşdirmək olar. Analitika icazəsi verilmədən və geri götürüldükdən sonra yeni hadisə göndərilmədiyini yoxla.
- [AdSense for Content](https://support.google.com/admob/answer/6023158?hl=en-GB) üçün nəşriyyatçı ID-sini yoxla və `/ads.txt` qeydini ayrıca aç. AdSense-də saytın təsdiqini gözlə. Reklam yerlərinin kodlarını, mobil görünüşü, məzmun qərarını və [razılıq tələblərini](https://support.google.com/adsense/answer/13554116?hl=en) yoxla. Google rejimində Auto ads bağlı, European regulations mesajı həmin sayt üçün dərc edilmiş olmalıdır. Yalnız bu şərtlər ödənəndə `LAVBE_GOOGLE_CMP_READY=true` təyin et. Admin panelində qlobal reklamı və uyğun yerləri ayrıca aç. [Gəlir hesabatı](adsense-reports.md) ayrıca oxu icazəsi tələb edir.
- Mühit dəyişəndə `php artisan config:cache`, sonra `php artisan lavbe:release-check` işlə. Şəbəkə sınağında analitika ilə reklam icazələrini ayrı dəyiş. CMP cavabı olmadıqda reklam bloku başlamamalıdır. Problem yaranarsa müvafiq xidməti paneldə dayandır. Hər ikisini dayandırmaq üçün `LAVBE_EXTERNAL_TAGS_READY=false` təyin et və konfiqurasiya keşini yenilə. Satıcı qeydi ayrıca idarə olunur.

### Mühit və giriş

Lokal inkişafda moderatorun MFA addımını müvəqqəti ötürmək üçün `.env`-də `APP_ENV=local` və `MODERATOR_LOCAL_SKIP_MFA=true` birlikdə qoyula bilər. Bu seçim default olaraq bağlıdır və staging/production-da kod səviyyəsində təsirsizdir. İctimai buraxılışdan əvvəl flag-i false et, config cache-i yenilə və real moderator hesabında MFA enroll/challenge smoke testini işlə. Lokal istisna şifrə, təsdiqlənmiş hesab və aktiv grant tələblərini ləğv etmir.

1. Staging və istehsalın DB, mail, domain və GA mühitlərini ayır. Staging-i girişlə qoru. İstehsal sirləri repo və build loguna düşməsin.
2. Artifact-i lock faylından hazırla, PHP uzantılarını və versiyanı yoxla, asset-ləri əvvəlcədən build et. Document root `public/` olur. Əvvəl staging miqrasiya və backup testindən keç.
3. Backup və undo planını yoxla. Son DB dəyişikliklərini geriyə uyğun apar. Miqrasiyadan sonra app health, HTTPS, cron kilidi, queue, səhifə dili, yazı, moderator axını və sitemap smoke testini işlə.
4. Yük sınağında eyni vaxtda oxu, yazı, rəy, sitemap və batch cron işləsin. CPU, DB və hostinq proses limiti məlum olduqda nəticə və qəbul edilən trafik ssenarisini qeyd et. Real resurs sayı olmadan tutum vəd etmə.
5. Sürət və məxfilik yoxlamasından sonra xarici aktivləşdirmələri mərhələli aç. Əsas oxu, yazı, moderasiya və SEO qanuni buraxılış qapılarından keçir.

Oxucu bildirişlərinin göndərişi dayandırılıb. Köhnə növbəni yenidən işə salma. [Keçid qaydaları](guest-first.md) və yazı sahibliyi ayrıca yoxlanır. Hosting cron-u hər dəqiqə `php /path/to/app/artisan schedule:run` çağırmalıdır. `lavbe:indexnow` yalnız moderasiya outbox-dakı etirafın public URL dəyişikliklərini göndərir; key/HTTPS host konfiqurasiyası yoxdursa deaktiv qalır, müvəqqəti xətaları məhdud artan fasilə ilə təkrar edir. Uğursuz göndərişdə mətn deyil, sabit xəta kodu və cəhd sayı qalır.

Miqrasiyadan sonra AI idarəetməsində bütün icazələrin bağlı, büdcələrin sıfır olduğunu yeni quraşdırmada yoxla. Yenilənən mühitdə əvvəlki ayarları ayrıca yoxla. Saytın buraxılışı AI-nin aktivləşdirilməsinə icazə vermir. [AI iş sahəsi](staff-automation.md) üçün cron eyni planlayıcıdan istifadə edir. Lokal və staging mühitində real sorğu açılmır.

### LAV-196 · Carbon yeniləməsi

[İş #403](https://github.com/fuadoglu/LavbeEtiraf/issues/403) üzrə [lokallaşdırılmış tarixlər](https://github.com/CarbonPHP/carbon/security/advisories/GHSA-5cvh-686p-h46c) və [müddət formatları](https://github.com/CarbonPHP/carbon/security/advisories/GHSA-3hfg-7jjg-93f8) üçün 3.17.0 düzəlişli buraxılışdır. Kiliddə yalnız `nesbot/carbon` dəyişir. Yeni Composer quraşdırmasında `composer validate --strict`, `composer install --no-interaction --prefer-dist` və `composer audit --locked --no-interaction` işlə. Xəbərdarlıq istisnası əlavə etmə. PHP tətbiqi və Worker yığımı ayrıca yoxlanılır.

## Rollback və insident

`/up` PHP prosesinin cavabını, `/ready` isə verilənlər bazası bağlantısını, tətbiq miqrasiyalarını və əsas oxu cədvəllərini yoxlayır. Trafiki qəbul etmək üçün `/ready` 200 qaytarmalıdır. Problem zamanı 503 və sabit JSON statusu verilir. Monitorinqə real oxu və sitemap sorğusunu da daxil et.

Axtarış indeksini quran miqrasiyanı yazı əməliyyatları dayandıqdan sonra icra et. Bu, mövcud təsdiqlənmiş açıq etirafları paketlərlə indeksləyir. Qapalı staging-də ölçülmüş miqrasiya vaxtını, verilənlər bazası həcmini və sorğu planını buraxılış qeydinə yaz. Kod geri qaytarılarkən yeni axtarış cədvəlləri ayrıca miqrasiya ilə çıxarıla bilər.

- Köhnə kod və asset-lər üçün geri dönüş versiyası saxla. Geriyə uyğun olmayan DB əməliyyatını əvvəlcədən planlaşdır. Backup yenidən açılmazdan əvvəl silinmə/gizlətmə jurnalı tətbiq olunur. Bərpa testini izolə mühitdə apar.
- Şəxsi məlumat ifşası zamanı səlahiyyətli moderator dərhal gizlədir. Açıq HTML, XML, preview və cache yoxlanır. Uyğun olduqda axtarış platformasının silmə kanalı ilə əməliyyat aparılır.
- AI səhvi zamanı admin bütün avtomatlaşdırmanı dayandırır. Artıq yayımlanmış materialı ayrıca yoxlayır, zəruri hallarda AI paketini geri çəkir və ya problemli qonaq yazısını moderasiya qaydası ilə gizlədir.
- AdSense riski yarananda qlobal reklam açarı söndürülür və keş yenilənir. Məxfilik və təhlükəsizlik insidenti operator proseduruna ötürülür.
- Cron və göndəriş növbəsinin son uğuru, gecikmiş şikayətin yaşı, sitemap uyğunsuzluğu, 5xx və backup sağlamlığı yoxlanılır. Sessiya və mətn loglanmır.

## Buraxılış nəticəsinin formatı

Hər qapı üçün bir qeyd saxlanır: mühit, Git SHA, sınaq vaxtı, məsul şəxs, nəticə, sübut və qalan risk. Faktiki operator, DNS, hosting limiti, reklam hesabı və qanuni təsdiqlər yalnız səlahiyyətli şəxsdən gəlir. Bu məlumat olmadan development sınaqları sintetik mühitdə işləyir. İctimai domen və reklam açarları öz təsdiq qapılarına tabedir.

| Axın | Konkret sübut |
|---|---|
| Məxfilik | İki ayrı qonaq və moderator hesabı ilə sahiblik izolyasiyası, reklamlı detal → rəy formu, razılığın geri alınması və tam şəbəkə izi |
| Yayım və silmə | Əvvəlki backup-dan izolə bərpa. Silinmə/gizlətmə jurnalı replay. Etiraf URL, preview, nömrəli lent və XML təkrar açılmır; istifadə olunmayan fragment API-si yoxdur. |
| Locale və moderator | Sahibin 17 dil üzrə qeydə alınmış baxışı, ölkə/dil fallback sınağı, növbə üzrə məsul və əvəzləyici, təcili şikayətdə real marşrut |
| Cron və xarici sistem | İcazəli interval, uğursuzluq/retry, gecikmiş hadisənin yaşı və eyni bildirişin yalnız bir dəfə nəticə yaratması |
| Performans | Staging-də mobil cihaz, reklamsız və uyğun reklam simulyasiyası, oxu/yazı/cron paralel sınağı. Sahə ölçümü mövcuddursa ayrıca qeyd olunur. |

Backup məqsədi üçün ilkin RPO 24 saat, RTO 4 saatdır. Bunlar sınaqdan əvvəl xidmət vədi deyil. Faktiki qəbulda hostinqin bərpa vaxtı və silinmə jurnalının ayrılıqda qorunması ölçülür. Açıq platformanın gələcək texniki baxışında PHP/Laravel yeniləmələri və Google/hüquqi siyasət dəyişikliyi üçün operator məsuliyyəti saxlanır.

Altı oxucu səhifəsinin 17 dil üzrə məzmunu üçün [#159](https://github.com/fuadoglu/LavbeEtiraf/issues/159) və LegalDraftPageTest istinaddır. Hüquqi baxışda operatorun faktiki adı və işlək müraciət ünvanı, hostinq və poçt təminatçıları, məlumat ötürmələri, hər məqsəd üçün hüquqi əsas, saxlanma müddətləri və tətbiq olunan yurisdiksiyalar təsdiqlənməlidir. Bu faktlar və ya reklam/analitika konfiqurasiyası dəyişəndə müvafiq dil versiyalarını ictimai buraxılışdan əvvəl yeniləyin. İstinad: [Avropa Komissiyasının məlumat subyektlərinin müraciətlərinə dair izahı](https://commission.europa.eu/law/law-topic/data-protection/information-business-and-organisations/dealing-requests-individuals_en).

## Moderasiya məlumatlarının saxlanması və bərpa sınağı

Təsdiq edilmiş cədvəli mühit konfiqurasiyasına köçür. `LAVBE_RETAIN_REJECTED_DAYS` rədd edilmiş reviziyaların qeyri-ictimai mətninə, `LAVBE_RETAIN_RESOLVED_DAYS` bağlı şikayət və etirazların izah sahələrinə, `LAVBE_RETAIN_DELETED_PARTICIPATION_DAYS` daimi silinmiş etirafın bağlı iştirak məlumatlarına tətbiq olunur. Sıfır həmin qrupun təmizlənməsini söndürür. Müddətlər müvafiq olaraq baxış, həll və silinmə tarixindən hesablanır. Açıq şikayət və ya etirazı olan etirafın bütün qrupları avtomatik istisnadır. Təsdiqli cari reviziya, iş nömrələri, audit və təkrar etirazın qarşısını alan qeyd qorunur. Əlavə hüquqi saxlanma tələbi olan mühitdə operator uyğun qayda təsdiqlənənədək həmin təmizləmə qrupunu söndürür.

`php artisan lavbe:prune-moderation-data` hər qrupun növbəti paketini sayır. Sintetik və ya səlahiyyətli izolə nüsxədə müddət sərhədini, saxlanan işləri və təkrar icranı yoxladıqdan sonra `--apply` ilə icra et. Cron üçün `LAVBE_RETENTION_SCHEDULED=true` ayrıca verilir. Hostinq logları, backup dövrü və tətbiqdə saxlanmayan spam siqnalları operatorun təsdiq etdiyi qaydada idarə olunur.

1. Əsas bazada yazılar dayandırıldıqdan sonra `php artisan lavbe:visibility-journal` çıxışını məhdud girişli, backup-dan ayrı və bütövlüyü yoxlanan operator yaddaşına saxla. Jurnal mətn və müəllif adı saxlamır. Etiraf üçün sabit ictimai identifikator, dil, görünürlük versiyası, vəziyyət, keçmiş yayım əlaməti və silinmə tarixi yazılır. İştirak sətirlərində hədəfin növü, məhdudiyyət, etiraf və hədəfin sabit əlaqələri və versiyaları var. Birbaşa cavabda əsas rəyin identifikatoru da saxlanır. Tək müəllif cavabı rəyin identifikatoru ilə seçilir. Operator faylını repoya və ya loglara əlavə etmə.
2. Köhnə backup-ı şəbəkədən izolə olunmuş, yeni DB-də bərpa et. Bərpa prosesi üçün `APP_ENV=restore` qur. Əvvəl `php artisan lavbe:visibility-journal /private/path/visibility.jsonl` ilə tapılan fərqlərin sayını yoxla, sonra `--apply` ilə ən son məhdud görünürlük vəziyyətlərini tətbiq et. Təsdiq edilmiş qaydalara əsasən məzmun təmizləməsini yenidən işlə. Eyni jurnalı ikinci dəfə tətbiq etdikdə sıfır dəyişiklik gözlənir.
3. Keçmişdə ictimai olmuş silinmiş etirafda 410, gizli və geri çəkilmiş etirafda 404 yoxla. Lent, daxili axtarış, önbaxış və XML-də həmin məzmun görünməməlidir. Açıq qalan etirafda ayrıca məhdudlaşdırılmış rəy, birbaşa cavab, müəllif cavabı və davam üçün detalı və sayları yoxla. Digər təsdiqli məzmun və daha yeni qərarlar qorunmalıdır. Sintetik məşqi `python3 scripts/check_local_release.py` ilə təkrarla.
4. Əvvəlki formatın sətirləri yalnız etirafı əhatə edir. Fiziki silinmiş iştirak qeydlərini cari cədvəllərdən çıxarmaq olmur. Məhdudiyyətlərin tamlığını ayrıca təsdiqləmədən və yuxarıdakı yoxlamaları bitirmədən trafiki açma. Faktiki jurnal vaxtını, nüsxənin tarixini, bərpa müddətini və həll edilmiş istisnaları ayrıca qeyd et.

## LAV-121 · Mövcud məzmunun alt mövzu indeksi

1. Ehtiyat nüsxəni yoxla. Sxem yenilənməsində `confession_subtopics` cədvəlini və `confession_revisions.subtopic_key` sütununu yaradan hər iki miqrasiyanı tətbiq et. Əvvəlki yazılarda müəllif seçimi boş qalır. Miqrasiya mövcud yazıları özü təsnif etmir.
2. `php artisan lavbe:subtopics` ilə namizəd sayına bax. `php artisan lavbe:subtopics --apply --batch=100` ilə indeksi qur. Eyni əmri dil nümunələri dəyişəndə və ya yarımçıq icradan sonra yenidən işlətmək olar. Mətn dəyişmir və provayder sorğusu getmir. `LAVBE_AI_REVIEW_SUBTOPICS` standart halda söndürülüb.
3. Ən azı beş fərqli uyğun mətn olan dil və alt mövzuda keçid, sitemap, canonical və dil alternativlərini yoxla. 1–4 fərqli yazıda keçid 200 və `noindex,follow` qaytarmalı, XML xəritəsinə düşməməlidir. Yazısız alt mövzunun adı ideya kimi görünür, onun ayrıca ünvanı 404 qaytarır. Yoxlamanı ayrıca sınaq bazasında `python3 scripts/check_seo_release.py http://127.0.0.1:8124 --allow-empty` ilə təkrarla.
4. Geri qaytarmaq lazım olsa əvvəlcə uyğun tətbiq versiyasına keç. Geri miqrasiyadan əvvəl müəllif və moderator seçimlərini qorumaq üçün hər iki cədvəlin ehtiyat nüsxəsini saxla. Yerli təsnifat təkrar qurula bilər, moderatorun düzəlişləri isə həmin nüsxədən bərpa edilir.

## Çoxdilli SEO keçidi və canlı qəbul

2026-12-03 auditində `lavbe.com` köhnə `/sitemaps/` strukturunu təqdim edirdi. İndeksdə 27 alt xəritə var idi və yoxlanmış xəritələrdə etiraf URL-i görünmədi. `nl`, `sv`, `nb`, `da`, `fi`, `pt-br` və `pl` yolları həmin auditdə 404 qaytardı. Keçid işi yalnız səlahiyyətli operatorun təsdiqlədiyi hosting və domenlə icra edilir.

1. Keçiddən əvvəl köhnə sitemap-ləri, serverdəki ictimai URL inventarını və Search Console-un son URL hesabatını özəl iş mühitində tutuşdur. Eyni məzmunun dəqiq yeni qarşılığı varsa köhnə URL-dən bir addımlı daimi 301 qur. `/pt` yalnız konkret məzmunun yeni `/pt-br` ünvanı uyğun gəlirsə xəritələnir. Qarşılığı olmayan URL 404, əvvəl ictimai olmuş və daimi silinmiş etiraf 410 qaytarır. Ümumi ana səhifəyə yönləndirmə etmə. Real etiraf yolları və export-lar repoya daxil edilmir.
2. Təsdiqlənmiş canonical HTTPS domenini `APP_URL` kimi qur. Host və HTTPS variantlarının eyni girişə yönləndiyini, staging-in axtarışa qapalı qaldığını, canlı robots.txt faylının etirafları bloklamadığını və CDN-in köhnə sitemap/robots cavablarını saxlamadığını yoxla.
3. `python3 scripts/check_seo_release.py https://lavbe.com` ilə əsas sitemap-i, 17 dil lentini və hər dildən sitemap-dəki bir açıq etirafı yoxla. Tam kataloq üçün köhnə URL xəritəsinin bütün sətirlərini və ən azı ilk/son arxiv və sitemap hissələrini ayrıca tutuşdur. Ən azı bir etiraf hələ yayımlanmayıbsa həmin dilin etiraf qəbul qapısı açıq qalır.
4. Səlahiyyətli Google və Bing hesablarında yeni sitemap-in vəziyyətini yoxla. [Avtomatik təqdimat](search-automation.md) uğurlu olubsa Google-a xəritəni yenidən göndərmə. Hər dildən ən azı bir real ictimai URL üzrə canlı cavabı, crawl icazəsini, Google-un seçdiyi canonical-ı və indeks statusunu yoxla. Yeni/yeni redaktə olunmuş və geri çəkilmiş nümunələri də tutuşdur. HTTPS IndexNow bildirişini scheduler nəticəsi ilə təsdiqlə. Dərc, keş və XML qəbulunu indeks vəziyyətindən ayrı qeyd et.
5. Keçiddən sonrakı 7, 14 və 30-cu günlərdə dil URL prefiksi üzrə təqdim edilən və indekslənən URL-ləri, canonical fərqlərini, təəssüratları, klikləri və CTR-i özəl hesabatda müqayisə et. Arxiv keçidləri üçün köhnə nümunələrin lentdən tapılma dərinliyini və crawl davranışını yoxla. Qəbul xətasında [geri dönüş prosedurunu](#rollback-və-insident) işə salmazdan əvvəl hansı host, URL qrupu və ya XML hissəsinin təsirləndiyini qeyd et.

## LAV-120 üzrə buraxılış yoxlamaları

- İctimai açılışdan əvvəl `php artisan lavbe:release-check` işlə. Hər hansı şərt ödənmirsə əmr uğursuz olur. Bu yoxlama SMTP məktubunun çatmasını, sənədlərin hüquqi düzgünlüyünü və fiziki cihazı təsdiqləmir. `/up` prosesə, `/ready` bazaya və miqrasiyalara aiddir. Lokal seeder-in məlum açarları istehsal bazasında aşkarlananda oxu və hazır olma cavabı 503 olur. Bazanı köçürmək əvəzinə təmiz bazaya miqrasiyaları tətbiq et. Avtomatik mətn silinmir.
- Staging virtual hostunu statik fayllar daxil olmaqla HTTPS və server autentifikasiyası ilə qoru. Server yalnız uğurlu girişdən sonra `REMOTE_USER` təyin edir. İstifadəçi başlıqlarını bu dəyişənə çevirmə. `LAVBE_STAGING_USER` həmin giriş adıdır. Debug, boş ad, səhv istifadəçi və HTTP sorğusu bağlıdır. `restore` veb sorğusu qəbul etmir. Hər iki mühit üçün robots bütün yolları bağlayır. Xarici açarları quraşdırma.
- Operator adını və yoxlanmış müraciət ünvanını mühitə, hər dil üçün təsdiqlənmiş açıq məlumatı `storage/app/private/operator-notices.json` faylına dil kodu və sadə mətn cütləri kimi yerləşdir. Mətnə xidmət təminatçıları, məlumatın yeri və ötürülməsi, məqsəd, əsas və saxlanma müddətlərini daxil et. Bütün 17 dildə təsdiqdən sonra `LAVBE_LEGAL_APPROVED=true` seç. Mətni redaktə etdikdə təsdiqi yenilə. Məxfi sübutları bu fayla yazma.
- Müddətlərə təsdiq veriləndə üç müsbət gün dəyərini təyin et. Tətbiqdən əvvəl `php artisan lavbe:prune-moderation-data` ilə təsiri ölç. `LAVBE_RETENTION_APPROVED` və planlı icra açarını yalnız faktiki qərardan sonra aktivləşdir. Son uğurlu ehtiyat nüsxənin UTC vaxtı `LAVBE_LAST_BACKUP_UTC` üçün YYYY-MM-DD HH:MM:SS, ayrıca bazaya son bərpa yoxlaması `LAVBE_LAST_RESTORE_CHECK` üçün YYYY-MM-DD formatındadır. Dəyişəndə konfiqurasiya keşini yenilə. İlkin yoxlama pəncərələri 24 saat və 30 gündür.
- Lokal sınaq üçün PHP, yığılmış aktivlər və MariaDB alətləri olan kompüterdə `python3 scripts/check_local_release.py` işlə. Proses müvəqqəti qovluqda şəbəkəsiz DB yaradır, yalnız sintetik nümunələrdən istifadə edir. Yük rəqəmləri bu kompüterə aiddir. Həqiqi hostinq və müstəqil şifrələnmiş nüsxədən bərpa yenidən yoxlanmalıdır.

## Monitorinq və xərc müqayisəsi

- Xarici uptime monitorunda HTTPS ilə `/up`, `/ready`, `/scheduler-health`, açıq dil səhifəsi və `/sitemap.xml` ünvanlarını izlə. Planlayıcının son uğurlu dəqiqə siqnalı 5 dəqiqədən köhnədirsə `/scheduler-health` boş 503 qaytarır. Normal cavab boş 204-dür. Cron tam dayananda bunu yalnız müstəqil monitor aşkar edə bilər.
- `php artisan lavbe:monitor` istifadəçi məlumatı olmadan nasazlıq kodlarını qaytarır. İstehsalda ayrıca SMTP və `LAVBE_ALERT_EMAIL` veriləndə hər beş dəqiqədən bir planlı yoxlama çalışır. Eyni problemin xəbərdarlığı saatda bir dəfə, aylıq AI həddi isə hər səviyyə üzrə ayda bir dəfə gedir. Yeni SMTP nasazlığında təkrar cəhd mümkündür. Operatorun düzgün poçt ünvanını əvvəlcə sınaq mühitinin poçt tutucusu ilə yoxla.
- Ayrı OpenAI layihəsinin faktiki API məbləğini müqayisə etmək istəyəndə `LAVBE_COSTS_ENABLED` və `LAVBE_COST_PROJECT` qur. [Costs API](https://developers.openai.com/api/reference/resources/admin/subresources/organization/subresources/usage/methods/costs) üçün inzibati açarı veb serverin .env faylına yazma. İzolyasiya edilmiş CLI işinin gizli mühit dəyişəni `LAVBE_COSTS_ADMIN_KEY` ilə hər ayın əvvəlində `php artisan lavbe:costs` çağır. Bu ayrıca cron icazəsi olmayan mühitdə bağlı qalır. Ay parametrini YYYY-MM kimi vermək mümkündür. Yalnız tamamlanmış UTC ayı qəbul olunur. Yarımçıq cavab əvvəlki məbləği əvəz etmir. Hesabatda tarif üzrə təxmin, provayderin USD məbləği və fərqi göstərilir. Keş endirimi və hesablaşma vaxtı fərq yarada bilər. Bu müqayisə gündəlik və aylıq bloklamanı dəyişmir.

### Planlı yayım və inzibati yoxlamalar

- `/{locale}/moderation/write` ekranından admin yayım təqviminə keçə bilər. Vaxt UTC ilə növbəti 90 gün üçün seçilir. Təqvimlə dərhal yayımın sorğuları və qaralamaları ayrıdır. Lokal və sınaq mühitində istehsalın planlı yayımı işə düşmür.
- İstehsalda dəqiqəlik planlayıcı vaxtı çatmış ən çox 20 yazını götürür. `lavbe:publish-scheduled` sətri kilidləyir, hesabı, aktiv admin icazəsini və MFA qeydiyyatını yoxlayır. İcazə geri alınanda onun planları həmin əməliyyatda bağlanır. Yenidən icazə verilməsi onları bərpa etmir. Bir saatdan çox gecikmiş iş dərc edilmir. Texniki səhv üçün ən çox üç cəhd var. Yekun vəziyyətdə şifrəli nüsxə silinir. Hadisə identifikatoru və nəticə auditə yazılır. Problem olduqda təqvim, audit və monitor bildirişlərini birlikdə yoxla.
- Hazırlıq yoxlaması aktiv heyətin MFA qeydlərinin verilən açarla oxunmasını, xəbərdarlıq ünvanını və cron siqnalını yoxlayır. Həqiqi hesab üçün ilkin MFA qurulması, birdəfəlik bərpa kodu və ikinci istifadənin rədd edilməsini ayrıca sına. Kodları, ünvanları və ekran şəkillərini sübut faylına daxil etmə.
- İstehsal konfiqurasiyası və buraxılış qərarı ayrıca yoxlanır. Fiziki iPhone və Android-də quraşdırma, offline ekran, hesabdan çıxış, iki tabda razılığın geri götürülməsi və dil keçidi üzrə nəticələri cihaz modeli, brauzer versiyası, tarix və commit ilə qeyd et. Brauzerdə ölçü sınağı bu yoxlamaları əvəz etmir.
- Tam 17 dil üçün SEO sınağı bütün lentlər dolanda keçirilir. Məhdud başlanğıcda `python3 scripts/check_seo_release.py https://<host> --allow-empty` yalnız məzmunlu dillərin kəşf olunmasını yoxlayır. Search Console və IndexNow nəticələrini [axtarış qaydaları](search-automation.md) ilə müqayisə et.
- [AdSense aylıq hesabatı](adsense-reports.md) və [AI xərcləri, dil keyfiyyəti və icazələr](staff-automation.md) ayrıca idarə edilir. Hesabatın gəlməməsi sıfır gəlir və ya sıfır xərc demək deyil. Testlərdə saxta provayder cavabları istifadə edilir.

## LAV-205 · Kilidlənmiş paketlər

PHP tətbiqində egulias/email-validator 4.0.7, league/commonmark 2.13.2 və nette/utils 4.1.7 istifadə olunur. Worker-in yerli sınaq aləti Miniflare ws 8.23.1 tələb etdiyinə görə yalnız bu asılılıq üçün ws 8.23.4 seçilir. Miniflare və Wrangler yenilənəndə bu seçimi yenidən qiymətləndir. Onlar düzəlişli versiyanı birbaşa dəstəkləyəndə məhdudiyyəti götürüb təmiz quraşdırmanı, hər iki npm auditini, Composer auditini və Worker sınaqlarını təkrarla. Audit hədlərini və development paketlərinin əhatəsini saxla.
