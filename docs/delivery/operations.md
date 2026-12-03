# Shared hosting, əməliyyat və buraxılış

Cari texniki tapıntılar, məsul şəxslər və buraxılışa hazırlıq ardıcıllığı [3 dekabr layihə auditində](project-audit-2026-12-03.md) toplanıb.

## Faktiki təsdiq tələb edən qapılar

| Qapı | Məsul | Sübut |
|---|---|---|
| Hüquqi operator və qaydalar | Məhsul sahibi/operator | Təsdiqlənmiş hüquqi kimlik, əlaqə, məlumat axını, hosting lokasiyası, 18+ yanaşması və bazar tələbləri |
| Hosting | Development və operator | PHP CLI, MySQL/MariaDB, unikal açarlar, cron, HTTPS, SMTP, URL rewrite, açıq qovluq, izolə edilmiş backup/restore sınağı |
| 17 dil | Codex və məhsul sahibi | Tərcümə baxışı 22 noyabr 2026-da təsdiqlənib; hər dil üçün real moderasiya, ilkin məzmun və cihaz sınağı ayrıca yoxlanır |
| Axtarış | Operator və development | Search Console, Bing, XML/dil auditləri və IndexNow sınaq hadisəsi |
| Ölçüm | Operator və development | İstehsal GA4 və CMP doğrulaması, şəbəkə məxfilik testi, consent rəddində davranış |
| AdSense aktivləşdirmə | Operator | Verified domen, uyğun consent, ads.txt və mobil yerləşim, Policy Center yoxlaması |
| Tam buraxılış | Məhsul sahibi | İşlədilmiş qəbul matrisi, real shared hosting smoke/yük, restore və rollback sübutu |

PWA manifesti və təhlükəsiz ümumi offline fallback tətbiq olunur; şəxsi səhifələr offline cache-ə düşməməlidir. Quraşdırma, iOS/Android ikon davranışı və airplane-mode axını real staging domenində cihazlarla sınaqdan keçirilməyənədək təsdiqlənmiş sayılmır. AdSense, CMP və GA4 üçün də canlı inteqrasiya burada təsdiqlənməyib; monetizasiya və ölçmə xarici razılıqla ayrıca yoxlanmalıdır. Məhsulun mövcud funksiyaları reklamsız işə hazır ola bilər. AdSense-in xarici təsdiqi reklam açarından asılı buraxılış əməliyyatıdır. Şəxsi operator qeydləri və real xidmət məlumatı açıq repoda saxlanmır. Əsas seçim Aİ regionunda məlumatın yeri aydın olan shared hostingdir. Faktiki provayder təsdiqlənənədək istehsal qabiliyyəti barədə iddia yoxdur.

## İstehsal quraşdırması

Lokal inkişafda moderatorun MFA addımını müvəqqəti ötürmək üçün `.env`-də `APP_ENV=local` və `MODERATOR_LOCAL_SKIP_MFA=true` birlikdə qoyula bilər. Bu seçim default olaraq bağlıdır və staging/production-da kod səviyyəsində təsirsizdir. İctimai buraxılışdan əvvəl flag-i false et, config cache-i yenilə və real moderator hesabında MFA enroll/challenge smoke testini işlə. Lokal istisna şifrə, təsdiqlənmiş hesab və aktiv grant tələblərini ləğv etmir.

1. Staging və istehsalın DB, mail, domain və GA mühitlərini ayır. Staging-i girişlə qoru. İstehsal sirləri repo və build loguna düşməsin.
2. Artifact-i lock faylından hazırla, PHP uzantılarını və versiyanı yoxla, asset-ləri əvvəlcədən build et. Document root `public/` olur. Əvvəl staging miqrasiya və backup testindən keç.
3. Backup və undo planını yoxla. Son DB dəyişikliklərini geriyə uyğun apar. Miqrasiyadan sonra app health, HTTPS, cron kilidi, queue, səhifə dili, yazı, moderator axını və sitemap smoke testini işlə.
4. Yük sınağında eyni vaxtda oxu, yazı, rəy, sitemap və batch cron işləsin. CPU, DB və hostinq proses limiti məlum olduqda nəticə və qəbul edilən trafik ssenarisini qeyd et. Real resurs sayı olmadan tutum vəd etmə.
5. Sürət və məxfilik yoxlamasından sonra xarici aktivləşdirmələri mərhələli aç. Əsas oxu, yazı, moderasiya və SEO qanuni buraxılış qapılarından keçir.

LAV-009-un izlənən etiraf bildirişləri və LAV-014 IndexNow bildirişləri Laravel scheduler vasitəsilə qısa iş kimi çatdırılır; production-da daimi worker tələb olunmur. Hosting cron-u hər dəqiqə `php /path/to/app/artisan schedule:run` çağırmalıdır. `lavbe:deliver-notifications` participation outbox-u user/event üzrə unikallaşdırır, in-app qeydlər yaradır və yalnız təsdiqlənmiş, e-poçt opt-in etmiş hesab üçün ümumi mətnli məktub göndərir. Mühit mail provider-i qurmadan komanda `MAIL_MAILER=array` və ya `log` ilə smoke test edilə bilər; real SMTP aktivləşdirməsi ayrıca səlahiyyət və staging çatdırılma sınağı tələb edir. `lavbe:indexnow` yalnız moderasiya outbox-dakı etirafın public URL dəyişikliklərini göndərir; key/HTTPS host konfiqurasiyası yoxdursa deaktiv qalır, müvəqqəti xətaları məhdud artan fasilə ilə təkrar edir. Uğursuz göndərişdə mətn deyil, sabit xəta kodu və cəhd sayı qalır.

## Rollback və insident

- Köhnə kod və asset-lər üçün geri dönüş versiyası saxla. Geriyə uyğun olmayan DB əməliyyatını əvvəlcədən planlaşdır. Backup yenidən açılmazdan əvvəl silinmə/gizlətmə jurnalı tətbiq olunur. Bərpa testini izolə mühitdə apar.
- Şəxsi məlumat ifşası zamanı səlahiyyətli moderator dərhal gizlədir. Açıq HTML, XML, preview və cache yoxlanır. Uyğun olduqda axtarış platformasının silmə kanalı ilə əməliyyat aparılır.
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

## Çoxdilli SEO keçidi və canlı qəbul

2026-12-03 auditində `lavbe.com` köhnə `/sitemaps/` strukturunu təqdim edirdi. İndeksdə 27 alt xəritə var idi və yoxlanmış xəritələrdə etiraf URL-i görünmədi. `nl`, `sv`, `nb`, `da`, `fi`, `pt-br` və `pl` yolları həmin auditdə 404 qaytardı. Keçid işi yalnız səlahiyyətli operatorun təsdiqlədiyi hosting və domenlə icra edilir.

1. Keçiddən əvvəl köhnə sitemap-ləri, serverdəki ictimai URL inventarını və Search Console-un son URL hesabatını özəl iş mühitində tutuşdur. Eyni məzmunun dəqiq yeni qarşılığı varsa köhnə URL-dən bir addımlı daimi 301 qur. `/pt` yalnız konkret məzmunun yeni `/pt-br` ünvanı uyğun gəlirsə xəritələnir. Qarşılığı olmayan URL 404, əvvəl ictimai olmuş və daimi silinmiş etiraf 410 qaytarır. Ümumi ana səhifəyə yönləndirmə etmə. Real etiraf yolları və export-lar repoya daxil edilmir.
2. Təsdiqlənmiş canonical HTTPS domenini `APP_URL` kimi qur. Host və HTTPS variantlarının eyni girişə yönləndiyini, staging-in axtarışa qapalı qaldığını, canlı robots.txt faylının etirafları bloklamadığını və CDN-in köhnə sitemap/robots cavablarını saxlamadığını yoxla.
3. `python3 scripts/check_seo_release.py https://lavbe.com` ilə əsas sitemap-i, 17 dil lentini və hər dildən sitemap-dəki bir açıq etirafı yoxla. Tam kataloq üçün köhnə URL xəritəsinin bütün sətirlərini və ən azı ilk/son arxiv və sitemap hissələrini ayrıca tutuşdur. Ən azı bir etiraf hələ yayımlanmayıbsa həmin dilin etiraf qəbul qapısı açıq qalır.
4. Səlahiyyətli Search Console və Bing hesablarında yeni sitemap-i təqdim et. Hər dildən ən azı bir real ictimai URL üzrə canlı cavabı, crawl icazəsini, Google-un seçdiyi canonical-ı və indeks statusunu yoxla. Yeni/yeni redaktə olunmuş və geri çəkilmiş nümunələri də tutuşdur. HTTPS IndexNow bildirişini scheduler nəticəsi ilə təsdiqlə. Dərc, keş və XML qəbulunu indeks vəziyyətindən ayrı qeyd et.
5. Keçiddən sonrakı 7, 14 və 30-cu günlərdə dil URL prefiksi üzrə təqdim edilən və indekslənən URL-ləri, canonical fərqlərini, təəssüratları, klikləri və CTR-i özəl hesabatda müqayisə et. Arxiv keçidləri üçün köhnə nümunələrin lentdən tapılma dərinliyini və crawl davranışını yoxla. Qəbul xətasında [geri dönüş prosedurunu](#rollback-və-insident) işə salmazdan əvvəl hansı host, URL qrupu və ya XML hissəsinin təsirləndiyini qeyd et.
