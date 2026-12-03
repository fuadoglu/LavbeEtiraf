# LavbeEtiraf · 3 dekabr 2026 layihə auditi və icra planı

Baza `main` · `6f8b4ce`. Bu plan mövcud tətbiq, testlər, sənədlər və GitHub buraxılış işləri əsasında hazırlanıb. **İlk iş PHP asılılıqlarını yeniləməkdir.** İctimai buraxılış qərarı hostinq, hüquqi operator, təhlükəsizlik, moderasiya və bərpa sübutlarından sonra verilir. Əməliyyat qaydaları və ilkin RPO/RTO hədəfləri [buraxılış sənədində](operations.md), qəbul ID-ləri [matrisdə](acceptance.md) saxlanır.

## Bu baxışın sübutları

| Yoxlama | Nəticə |
|---|---|
| Build, PHP, JavaScript | Vite yığımı, 137 SQLite PHP testi və 21 JS testi keçdi. Təmiz arxivdə Composer lock-dan quraşdırdıqdan sonra 137 PHP testinin hamısı yenidən keçdi. PHP qrupları hesab/bərpa, qonaq sahibliyi, iştirak, moderasiya, admin, SEO, locale, şikayət, məxfilik və oxunuş sayğacını əhatə edir. |
| MySQL | Eyni baza SHA-sında GitHub MySQL 8.4 miqrasiyası və smoke qrupu keçib. [Application CI](https://github.com/fuadoglu/LavbeEtiraf/actions/runs/45405382442) |
| Sənədlər və atlas | Validator, 9 Python testi və 180 DOM atlas vəziyyəti keçdi. Həqiqi Chromium atlas sınağı 320 px enində dayandı. |
| Canlı tətbiqin lokal HTTP sınağı | Ayrı SQLite bazası və sintetik məzmunla 17 dil × 7 yoxlama, cəmi 119/119. Ana səhifə, yazı, giriş, məxfilik, manifest və sitemap 200, naməlum yol 404. Bir mobil Chrome axınında razılıq seçimindən sonra lent vəziyyəti itdi. |
| Asılılıqlar | `composer audit --locked` üç Symfony paketində beş bildiriş verdi. `npm audit` sıfır bildiriş qaytardı. Lokal vendor ayrıca yoxlanıb, lock faylından əlavə 11 paket var. |
| GitHub | Audit başlananda açıq PR yox idi. Beş açıq iş [#29](https://github.com/fuadoglu/LavbeEtiraf/issues/29), [#31](https://github.com/fuadoglu/LavbeEtiraf/issues/31), [#33](https://github.com/fuadoglu/LavbeEtiraf/issues/33), [#36](https://github.com/fuadoglu/LavbeEtiraf/issues/36), [#64](https://github.com/fuadoglu/LavbeEtiraf/issues/64). |

Fiziki cihazlar, istehsal konfiqurasiyası, hüquqi faktlar, faktiki yük tutumu və xarici hesablar bu auditdə təsdiqlənməyib. 17 dilin məhsul sahibi tərəfindən əvvəlki baxışı qüvvədədir. HTTP matrisi dil baxışını təkrarlamır.

## Təsdiqlənmiş tapıntılar və təhvil meyarları

| ID | Prioritet və sübut | Həll və bağlanma meyarı |
|---|---|---|
| A01 | **P0 · PHP asılılıqları.** Lock faylında HTTP Kernel 8.1.11, Mailer 8.1.10, Routing 8.1.11. Beş paket bildirişi təsdiqlənib. Lavbe-nin faktiki mühitində istismar oluna bilməsi qiymətləndirilməyib. | PHP 8.4/8.5 ilə uyğun, bildirişləri bağlayan patch həllini ayrıca PR-da yığ. Symfony düzəlişləri üçün minimum 8.1.12 və ya uyğun təmiz versiya. Resolver-in gətirdiyi əlavə paket dəyişikliklərini yoxla. Təmiz lock quraşdırması, Composer auditi, PHP/MySQL CI və mail/URL smoke keçsin. Davamlı yoxlama üçün CI-də lock auditini əlavə et. |
| A02 | **P1 · Razılıqdan sonra lent vəziyyəti itir.** Sintetik dolu lentdə Chrome ilə `/az?sort=popular&page=2` üzərində imtina edəndə `/az` açılır. Forma yalnız path göndərir, controller query-ni çıxarır. | Mövcud daxili URL qaydalarından istifadə et, etibarlı `sort` və `page` dəyərlərini ana/kateqoriya lenti üçün saxla. Açıq razılıq, imtina və kuki bildirişindən geri götürməni yoxla. Bütün query-ni köçürmə. Etibarsız dəyər, xarici ünvan, locale və 404 üçün regresiya testi əlavə et. LOC-06, READ-04, UI-32. |
| A03 | **P1 · Saxlanma müddətinin icra sübutu çatmır.** Məxfilik sənədində rədd olunmuş mətn, spam siqnalı və backup üçün başlanğıc müddətləri var. Cari scheduler-də cache və oxucu heşləri üçün təmizləmə görünür. Qalan müddətlər üçün tətbiqdə və bu auditdə əlçatan əməliyyat sübutunda icra təsdiqlənməyib. | Operator cədvəl üzrə məqsəd, TTL, istisna və məsulu təsdiq etsin. Hər məlumat növünə hostinq qaydası və ya məhdud paketli təmizləmə ver. Quru sınaq, sərhəd vaxtı, aktiv şikayət/saxlama istisnası və bərpadan sonra silinmiş məzmunun geri gəlməməsi ilə təsdiqlə. Müddəti hüquqi səhifələrə yalnız təsdiqdən sonra yaz. OPS-02/03, READ-02. |
| A04 | **P2 · Lokal vendor və lock fərqlidir.** `composer install --dry-run` Web Push kitabxanası daxil 11 artıq paket göstərir. Reponun cari Composer kontraktında onlar yoxdur. | Təmiz checkout-u əsas götür, lock fayllarından quraşdır və tətbiqi təkrar sına. Lokal hazırlıq təlimatına lock ilə sinxronlaşdırmanı daxil et. Web Push qərarını ayrıca işdə bağla. |
| A05 | **P2 · UI atlası real Chromium-da 320 px-də uğursuzdur.** `scripts/check_wireframes_browser.py` «Skeleton geometry differs from card at 320» qaytarır. Tapıntı statik atlasdadır. | Atlas kartı və skeleton üçün ortaq həndəsəni düzəlt. Sınaq həddini boşaltmadan 320/390/1366 px və hər iki rejimdə bütün matris keçsin. UI-04, UI-28. |
| A06 | **P2 · Ekran sənədi cari davranışdan geri qalır.** `docs/ui/screens-and-states.md` qaralamanı avtomatik saxlanan kimi, lentin sonunu “Daha çox” kimi göstərir. Cari tətbiqdə qaralama açıq seçimlə 7 gün, lentdə nömrəli HTML keçidi var. | Ekran xəritəsi, atlas və qəbul matrisini cari məhsul qərarına bağla. Opt-in, köhnə qaralamanın bərpası, təmizləmə və nömrəli HTML keçidlərini mövcud PHP/JS testləri ilə tutuşdur. LOC-06, PAG-02. |
| A07 | **P2 · Dəstəklənən mühitlərin CI matrisi natamamdır.** CI-də PHP 8.4 / MySQL 8.4 var. PHP 8.5 və MariaDB üçün cari SHA ilə avtomatik nəticə qeydə alınmayıb. | Minimum və seçilən host versiyasını yoxlayan matrix qur. Təmiz və əvvəlki sxemdən miqrasiya, unikal müəllif kodu, paralel oxunuş, moderasiya və sahibliyi hər reklam edilən DB seçimində yoxla. BAS-01, MOD-01, OWN-08, READ-03. |

Rəsmi A01 bildirişləri [HTTP Kernel](https://symfony.com/cve-2026-133743), [Mailer TLS](https://symfony.com/cve-2026-133751), [Mailer STARTTLS](https://symfony.com/cve-2026-133755), [Routing URL](https://symfony.com/cve-2026-133746) və [Routing host](https://symfony.com/cve-2026-133754) paket davranışlarını izah edir.

## İcra ardıcıllığı və buraxılış qapıları

| Mərhələ | Məsul və asılılıq | Addımlar və qəbul sübutu |
|---|---|---|
| 1 · Asılılıq və CI | İnkişaf · dərhal | A01, A04. Təmiz PHP/npm quraşdırması, yenidən audit, email və URL regresiyası, eyni SHA üzrə GitHub nəticələri. Ardınca A07. |
| 2 · Yerli düzəliş və tam istifadəçi sınağı | İnkişaf · 1-dən sonra, UI işi paralel gedə bilər | A02, A05, A06. Sintetik qonaq → pending → moderator → public → hide/restore, rəy/cavab/reaksiya, iki ayrı qonaqla sahibliyin izolyasiyası, bərpa və hesab bağlama, axtarış/sıralama/pagination, şikayət/etiraz, admin/* və məhdud moderator, dəstək/paylaşım, 17 dil və 404/410. Hər axın üçün gözlənən HTTP statusu və görünürlük yoxlanır. |
| 3 · Hüquqi və moderasiya hazırlığı | Məhsul sahibi/operator + hüquqi baxış · texniki işlə paralel | A03. Operator kimliyi və işlək əlaqə, faktiki təminatçı/region, məlumat axını və müddətlər, 18+ siyasətinin tətbiqi, məlumat sorğusu və silinmə, 17 dildə növbə üçün məsul və əvəzləyici, təcili şikayət məşqi. Sintetik müraciətdən bağlanmaya qədər məsul, vaxt və sübut qeyd edilir. [#64](https://github.com/fuadoglu/LavbeEtiraf/issues/64) |
| 4 · Qapalı staging | İnkişaf + operator · 1/2 və təsdiqlənmiş host | PHP/DB, HTTPS, document root, SMTP, cron, MFA, ayrı açar və test məlumatı, migrasiya və rollback məşqi. İzolə edilmiş backup restore və hide/delete jurnalının tətbiqi. p95, 5xx, DB lock və yaddaş ölçüləri oxu/yazı/rəy/sitemap/cron qarışıq yük altında qeydə alınır. Kataloq artımı üçün feed/search/recommendation/sitemap sorğu planları ölçülür. Hədlər testdən əvvəl faktiki host və trafik ssenarisi ilə razılaşdırılır. [#36](https://github.com/fuadoglu/LavbeEtiraf/issues/36) |
| 5 · Cihaz, PWA və indeksləmə | İnkişaf + operator · staging | iPhone Safari və Android Chrome-da gündüz/gecə, klaviatura, VoiceOver/TalkBack, modal/fokus, razılıq, lokallaşdırma, paylaşım və quraşdırma. Airplane mode, yenidən qoşulma, köhnə cache və şəxsi səhifələrin Cache Storage-dan kənarda qalması. 17 dil sitemap/canonical/robots və terminal silinmə sübutu. Search Console/Bing və IndexNow üçün səlahiyyətli hesab və faktiki nəticə qeydi. [#31](https://github.com/fuadoglu/LavbeEtiraf/issues/31), [#29](https://github.com/fuadoglu/LavbeEtiraf/issues/29) |
| 6 · İctimai buraxılış qərarı və əlavə funksiyalar | Məhsul sahibi · 1–5 üzrə nəticə | Məhsul sahibi faktiki qəbul protokolu ilə əsas buraxılışa qərar verir. GA4 və AdSense ayrıca aktivləşir: CMP, razılıqdan əvvəl/imtina/geri götürmədə şəbəkə izi, ads.txt və təsdiqli domen, mobil yerləşim, məzmuna uyğunluq və qlobal söndürmə sınağı. Web Push üçün ayrıca prioritet qərarı və opt-in, abunə ləğvi, minimal payload, iOS/Android çatdırılma sübutu. [#33](https://github.com/fuadoglu/LavbeEtiraf/issues/33), [#29](https://github.com/fuadoglu/LavbeEtiraf/issues/29) |

Hər icra PR-ı tapıntı ID-si, qəbul ID-si, yoxlama əmri, mühit və nəticəni göstərir. Staging sübutu üçün SHA, cihaz/DB versiyası, sınaq vaxtı, məsul, nəticə və rollback addımı saxlanır. Xarici qapı yalnız faktiki təsdiq və sınaq sübutu ilə bağlanır.

## İcra qeydi · LAV-087

- **A01 və A04.** Dörd bağlı Symfony paketi patch səviyyəsində yeniləndi. Composer lock auditi təmizdir. Lokal vendor lock faylından yenidən quruldu. CI hər uyğunluq işində lock auditini işlədir.
- **A02.** Oxunuş razılığı POST əməliyyatı 303 ilə cari dilin səhifəsinə qayıdır. Lent üçün yalnız tanınan sıralama və etibarlı səhifə nömrəsi ötürülür. Başqa dillərə, kənar ünvanlara və yararsız parametrlərə qarşı regresiya sınağı var.
- **A05 və A06.** Atlas kartı və skeleti eyni sətir hündürlüyünü istifadə edir. Ekran sənədi açıq seçimli 7 günlük qaralamanı və nömrəli HTML səhifələməsini göstərir.
- **A07.** PHP 8.4/8.5, MySQL 8.4/MariaDB 10.6 kombinasiyaları CI-yə əlavə edildi. Mühitlər üzrə nəticə həmin PR-ın yoxlamalarında saxlanır. Köhnə istehsal sxemindən keçid və bərpa məşqi staging-də ayrıca qeydə alınır.
- **A03.** LAV-106 məhdud tətbiq təmizləməsi, aktiv iş istisnası, quru sınaq və izolə bərpa üçün görünürlük jurnalını əlavə edir. Faktiki saxlanma siyasəti, təsdiqlənmiş müddətlər və hostinqdə bərpa sübutu operator qapısında qalır. Aşağıdakı cədvəl həmin təsdiq üçün iş siyahısıdır.

| Məlumat qrupu | Təsdiq və yoxlama |
|---|---|
| Rədd edilmiş revision, bağlı şikayət və etiraz | Operator status, müddətin başlanğıc hadisəsi və istisnanı yazır. İzolə olunmuş test bazasında sərhəddən əvvəl və sonra namizəd sayları müqayisə edilir. Aktiv işlər və ictimai revision pointer-ləri qorunur. |
| Spam siqnalları, sessiya və əməliyyat logları | Operator faktiki tətbiq və hostinq saxlanma yerini, TTL və məsulu qeyd edir. İcra sübutu xoşbəxt yol, vaxtı bitmiş qeyd və qorunmalı qeyd üçün sayla verilir. |
| Backup və silinmə jurnalı | Faktiki backup dövrü və silinmə jurnalının ayrıca qorunması yoxlanır. İzolə bərpadan sonra jurnalı tətbiq et, 404/410, lent və XML-i yoxla, ölçülən RPO/RTO-nu qeyd et. |

Hər qapının nəticəsinə təsdiq tarixi, mühit, SHA və məsul şəxs əlavə edilir. Real cihaz, staging hostu, operator məlumatı, xarici hesablar və real saxlanma sübutları [buraxılış qapılarında](operations.md) izlənir.
