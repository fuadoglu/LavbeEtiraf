# Codex icra backlog-u

GitHub Issues icra statusunun mənbəyidir. Bu sənəd iş həcmini, məsuliyyəti, asılılığı və qəbul referensini saxlayır. Məhsul sahibi istiqaməti və dil baxışını təsdiqləyir. Codex hər işi ayrıca branch-də icra edir, test edir, push edir və PR açır. Sprintin nəticəsi işlək daxili artımdır. İctimai buraxılış [qapılar](operations.md) keçəndə edilir.

| Sprint | Məqsəd | İşlər |
|---|---|---|
| Baza | İcra sənədləri və doğrulama | LAV-000 |
| 1 | Serverdən lokal lent və UI | LAV-001, LAV-002, LAV-003 |
| 2 | Qonaq etirafından açıq yayıma | LAV-004, LAV-005, LAV-006 |
| 3 | Rəy, şikayət, davam və şəxsi idarəetmə | LAV-007, LAV-008, LAV-009 |
| 4 | 17 dil, cihaz sınaqları və PWA | LAV-010, LAV-011, LAV-012 |
| 5 | Ölçüm, xarici axtarış və tam buraxılış | LAV-013, LAV-014, LAV-015 |
| 6 | Layihə sabit dəyərlərinin auditi | LAV-016 |
| 7 | Oxucu kəşfi və açıq müəllif adı | LAV-030 |
| 8 | Etiraf bildiriş formalarının modal təqdimatı | LAV-031 |
| 9 | Modal popup-ların mobil/desktop uyğunlaşması | LAV-032 |
| 10 | Popup-ların bütün ekranlarda mərkəzlənməsi | LAV-033 |
| 11 | Başlıq ikonlarının dil menyusundan sonra düzülməsi | LAV-034 |
| 12 | Etiraf altında thread-li rəy və reaksiya | LAV-035 |
| 13 | Bütün artan siyahıların nömrəli səhifələnməsi | LAV-036 |
| 14 | Davamı gələnlər lentinin Məşhur etiraflarla əvəzlənməsi | LAV-037 |
| 15 | Seçilmiş dilin desktop və mobil header təqdimatı | LAV-038 |
| 16 | Azərbaycan nümunələri və Lavbe wordmark loqosu | LAV-039 |
| 17 | 17 dildə yeni mövzu taksonomiyası | LAV-040 |
| 18 | Təqdim olunan Lavbe logosu və lələk favicon-u | LAV-041 |
| 19 | 12 kateqoriya üçün unikal və mövzuya uyğun ikonlar | LAV-042 |
| 20 | Etiraf oxunuşlarını brauzer profilinə görə unikallaşdır və kateqoriya favicon-u göstər | LAV-043 |
| 21 | Unikal oxunuş sayını etiraf kartının alt sağında göstər | LAV-044 |
| 22 | Tövsiyə olunan etirafları müxtəlif kateqoriyalardan göstər | LAV-045 |
| 23 | Footer-i əlçatan və responsive standartlara uyğunlaşdır | LAV-046 |
| 24 | Footer-də ürəkli Lavbe loqosu və sağda yığcam keçidlər | LAV-047 |
| 25 | Footer-dən operator keçidini çıxar və linkləri kiçikləşdir | LAV-048 |
| 26 | Ana lentin scroll və kart qarşılıqlı təsirlərini cilala | LAV-049 |
| 27 | Tövsiyə olunan etiraflarda yalnız başlıqları göstər | LAV-050 |
| 28 | Lent sıralama tablarına ikon əlavə et və ölçülərini bərabərləşdir | LAV-051 |
| 29 | Etiraf tövsiyələrini qarışdır və təkrarsız et | LAV-052 |
| 30 | Etiraf detalına paylaş düyməsi əlavə et | LAV-053 |
| 31 | Feed tab ikonları və etiraf əməliyyatlarını yan-yana düz | LAV-054 |
| 32 | Qonaqdan izləmək üçün giriş çağırışını çıxar | LAV-055 |
| 33 | Etiraf şikayəti və hüquqi bildirişi bir düymədə birləşdir | LAV-056 |

## LAV-000 · İcra spesifikasiyası

**Asılılıq:** baza commit. **Qəbul:** DOC-01.

Sahiblik/münaqişə, lent, reklam/razılıq, 17 dil və 12 kateqoriya reyestri, wireframe və backlog xəritəsini hazırlanmış repoya əlavə et. PR-da düzgün və mutasiya edilmiş nümunələr üzrə validator nəticələrini göstər.

## LAV-001 · Tətbiq əsası

**Asılılıq:** baza commit. Sənəd PR-ı ilə paralel başlaya bilər. **Qəbul:** BAS-01.

Laravel 13, minimum PHP 8.4, Blade, nümunə mühit faylı, Composer lock və MySQL ailəsi ilə smoke test. `public/` entry point, health və lokaldan quraşdırma əmrləri. CI sənəd və tətbiq sınağını işlədir. **Sübut:** təmiz checkout logu və CI yoxlaması.

**Tarixi yoxlama qeydi.** 2026-11-19 macOS development mühitində PHP 8.4.10, Composer 2.8.10 və MariaDB 12.1.2 ilə işlədildi. Təmiz Laravel install-dan Composer lock `laravel/framework` v13.43.0 versiyasını seçdi. `php artisan migrate --force` keçdi; MySQL smoke testi 1 test/3 assertion, Laravel suite 3 test/7 assertion, `/up` sorğusu HTTP 200 qaytardı. `python3 scripts/check_docs.py` 15 sənəd və 27 qəbul ID-sini yoxladı, unittest 7 test keçirdi, atlas yoxlaması 18 ekran/180 UI kombinasiyasını yoxladı. Təmiz GitHub Actions [Application run](https://github.com/fuadoglu/LavbeEtiraf/actions/runs/44426405266) MySQL 8.4 migration, Laravel suite və smoke testini, [Documentation run](https://github.com/fuadoglu/LavbeEtiraf/actions/runs/44426405252) isə sənəd workflow-unu keçirdi.

## LAV-196 · Carbon təhlükəsizlik yeniləməsi

**Issue:** [#403](https://github.com/fuadoglu/LavbeEtiraf/issues/403). **Asılılıq:** LAV-001. **Qəbul:** BAS-01, BAS-02.

Composer kilidində yalnız `nesbot/carbon` paketini düzəlişli stabil versiyaya keçir. Paket auditində istisna yaratmadan təmiz quraşdırmanı, tətbiq matrisini və Worker uyğunluğunu yoxla.

## LAV-205 · PHP və Worker asılılıqlarının auditini bərpa et

**Issue:** [#420](https://github.com/fuadoglu/LavbeEtiraf/issues/420). **Asılılıq:** LAV-196. **Qəbul:** BAS-01, BAS-02.

PHP və Worker kilidlərində bildirilmiş paketləri yenilə. Quraşdırmanı, asılılıqların üç ayrı auditini, Laravel testlərini və yerli Worker yığımını yoxla. Sınaq asılılıqları auditdə qalır.

## LAV-002 · Dizayn sistemi və ekran komponentləri

**Asılılıq:** LAV-000, LAV-001. **Qəbul:** UI-01, UI-04.

Ortaq Blade başlığı, naviqasiya, forma, status, kart, mövzu paneli, skeleton, modal və sistem ekranları. Gündüz/gecə, fokus, azaldılmış hərəkət və yerli Lucide aktivləri. **Sübut:** wireframe-a uyğun mobil/masaüstü müqayisə və klaviatura sınağı.

**Tarixi yoxlama qeydi.** 2026-11-19: `npm ci --ignore-scripts && npm run build` keçdi; CSS bundle 15.27 KB, JavaScript 1.02 KB oldu. `composer test` 7 test/21 assertion, `composer test:mysql` 1 test/3 assertion keçdi. Mobil IAB və masaüstü Chrome-da ana görünüş, gündüz/gecə, kateqoriya və 404 yoxlandı; admin mock/modal mobil preview-da Escape ilə bağlandı və fokus açan düyməyə qayıtdı. Chrome 159-da 320 CSS px viewport-da ana və Ailə səhifəsinin `documentWidth`/`bodyWidth` ölçüləri 320px oldu; üfüqi səhifə daşması yox idi, tema dəyişməsi işlədi, kateqoriya keçidinin toxunma hündürlüyü 44px idi. Klaviaturada 8 Tab addımından sonra fokus Dostlar keçidinə çatdı və mövzu paneli onu görünən etmək üçün 38px sürüşdü. `scripts/check_wireframes_browser.py` Playwright/Chromium 159 ilə 320, 390 və 1366px enlərində 270 atlas vəziyyəti/rejim kombinasiyasını yoxladı. Admin mock yalnız `local`/`testing` mühitində açılır və sintetik məlumat göstərir. Bu nəticələr lokal baxışdır; iOS Safari, Android Chrome və standalone cihaz sınaqları LAV-012-də qalır.

## LAV-003 · Dil reyestri, ana səhifə və lent

**Asılılıq:** LAV-000, LAV-001, LAV-002. **Qəbul:** UI-02, LOC-01, LOC-06.

Dil seçiminin prioriteti, axtarışlı menyu, kateqoriya və üç lent rejimi, ilkin HTML və 12 kartlıq nömrəli linklər. Daxili axtarış eyni dilə məhdud qalır. **İcra:** `/{locale}/` və `/{locale}/topics/{key}` HTML, 17 UI locale faylı, public-only read model, səhifələmə və POST axtarış. Əvvəl əlavə edilmiş, istifadə olunmayan feed cursor LAV-071-də çıxarılıb. Fixture yalnız test factory-dən gəlir. **Sübut:** feature/unit sınaqlar; real qonaq/moderasiya yazı modeli LAV-004/005-dən sonra tamamlanacaq, bu mərhələdə tətbiq iddiası yoxdur.

## LAV-004 · Qonaq etirafı və sahiblik

**Asılılıq:** LAV-000, LAV-001, LAV-002, LAV-003. **Qəbul:** OWN-01, OWN-03.

Mətn forması, seçilən dil və mövzu, yaş bildirişi, idempotent göndəriş, alias, sessiya/qonaq açarı və rotasiya olunan bərpa. **Sübut:** paralel bərpa və cross-owner imtina, açar və mətnin ictimai cavaba düşməməsi.

İlkin qonaq göndərişi `unpublished` etiraf və `pending` dəyişməz mətn versiyası yaradır; sonrakı LAV-030 qərarına əsasən başlıq məcburidir və 120, mətn isə 6 000 Unicode code point ilə məhdudlaşır. İctimai feed/read model boş və dərcsiz qalır. İctimai ID, hər etiraf üzrə ayrıca və bazada unikal `Lavbe #XXXXXXXX`, cari Laravel session ID-si, istəyə bağlı cihaz cookie-si və bərpa sirri ayrı dəyərlərdir. Session ID HMAC-SHA-256 ilə sahiblik cədvəlində bağlanır; 256-bit recovery və seçilərsə owner cookie dəyərləri yalnız HMAC-SHA-256 heşi ilə saxlanır. Uzunömürlü HttpOnly/Secure/SameSite cookie yalnız cihazı yadda saxlamaq seçiləndə verilir. Idempotency replay eyni nəticəyə yönəlir, amma sirri ikinci dəfə qaytarmır; fərqli payload `409` alır. POST recovery tranzaksiyada etirafı və sahiblik sətrini kilidləyir, sessiya ID-sini və bərpa dəyərlərini rotasiya edib köhnə icazələri ləğv edir. Şəxsi səthlər `private, no-store`, noindex və no-referrer qaytarır. Saxlama xətası yalnız SQLSTATE loglayır, mətn və sirləri loglamır. **LAV-004 sərhədi:** moderator keçidi və yayımlama yoxdur.

## LAV-005 · Moderasiya və dərc keçidləri

**Asılılıq:** LAV-004. **Qəbul:** MOD-01, MOD-04.

Moderator identifikasiyası `users` hesabına bağlı olur, amma adi hesab özü-özünə moderator deyil. Moderator grant-ı aktivləşdirilmiş və auditlənmiş roldur; etirafın `locale` dəyərinə görə ayrıca dil grant-ı tələb olunur. Sonrakı LAV-083 qərarına əsasən aktiv `admin/*` qrantı bütün 17 dildə moderasiya və yazı icazəsi verir; `users` sətrində təkcə admin flag-i icazə yaratmır. Server MFA təsdiqini sessiyaya bağlayır və TOTP sirrini şifrəli saxlayır. Paneldə hər sorğu üçün LAV-125 üzrə uyğun təsdiq müddəti yoxlanır. Dil və rol səlahiyyətini yalnız aktiv admin səbəb göstərməklə dəyişə bilər.

Qərar POST-u `target_id`, `target_type`, `revision_id`, `expected_lock_version`, `decision`, səbəb və təsadüfi idempotency key daşıyır. Server grant, MFA, cari active revision, həmin revision-ın qərara açıq vəziyyətini və lock version-u eyni tranzaksiyada yenidən yoxlayır; köhnə tab `409` alır. Moderator baxışında cari pending mətn, əvvəlki public revision (varsa), locale/kateqoriya və siyasət konteksti göstərilir; qonaq session/cookie/recovery dəyərləri, xam IP və e-poçt göstərilmir. Düzəliş istə/rədd üçün müəllifə göstərilən səbəb tələb olunur; yalnız daxili qeyd müəllif cavabına düşmür.

Audit append-only qərar qeydi kimi aktor ID-si, grant snapshot-ı, target/revision, əvvəlki/yeni status, decision, sanitizasiya olunmuş səbəb, request ID, lock version, zaman və əvvəlki/yeni public revision ID/hash saxlayır. Mətn, token, session, recovery sirri, IP və e-poçt audit payload-a daxil edilmir. İctimai indeks və ya cache üçün yan təsirlər outbox-dadır. Revision statusu, active review, public pointer, görünürlük sayğacı, audit və uyğun outbox event eyni MySQL transaction-da yazılır. Xarici xidmət çağırışı transaction daxilində edilmir; outbox consumer hadisə generation-ını yoxlayır ki, köhnə event yeni görünürlüyü geri çevirməsin.

MVP qərarları: `approve`, `request_changes`, `reject`, `hide`, `restore` və `terminal_delete` ayrı əmrlərdir. `approve` yalnız cari pending revision-a açıq pointer verir; `request_changes`/`reject` əvvəlki public pointer-ı saxlayır; `hide` public pointer-ı oxudan çıxarır və `visibility_version` artırır; `restore` yalnız əvvəl təsdiqlənmiş revision-ı ayrıca cari məzmun/reklam baxışından sonra göstərə bilər; `terminal_delete` terminal status verir və açıq məzmunu silir, mətnsiz audit markerini saxlayır. Müəllif `withdrawn` vəziyyətinə keçirəndə köhnə approval əmri etibarsız qalır. Bir moderator öz grant-ını yarada və ya başqa istifadəçinin MFA qurğusunu dəyişə bilməz.

**Sübut:** OWN-01 pending-only invariantı qorunur; MySQL integration testlərdə language grant mismatch=404/403 policy, MFA yoxdursa və ya vaxtı keçibsə qorunan sorğunun təsdiq səhifəsinə yönləndirilməsi, köhnə revision/lock version=409, qərar idempotency replay, audit redaksiyası, approve/revoke-outbox transaction atomikliyi, moderator icazə dəyişikliyi audit-i, və geri çəkmə–approve, hide–approve, double-approve yarışlarının nəticəsi yoxlanır. Hər yarışda yalnız bir cari expected-version əmri uğur qazanır, stale qərar public məzmunu bərpa etmir. İstehsal moderator hesabı və TOTP secret seed edilmir; ilkin hesablar ayrıca səlahiyyətli əməliyyat addımıdır.

## LAV-006 · Açıq etiraf və texniki SEO

**Asılılıq:** LAV-003, LAV-005. **Qəbul:** SEO-01, SEO-02, SEO-04.

Etiraf HTML-si, sabit canonical, status, həqiqi lastmod, locale sitemap, kateqoriya indeksi və uyğun hreflang. **Sübut:** aktiv, redaktə edilmiş, geri çəkilmiş və silinmiş URL-lərin HTML/XML auditini eyni fixture-lə işlə.

**İcra:** `/{locale}/confession/{public_id}` yalnız approved cari public revision-ı render edir; public olmayan vəziyyət 404, əvvəl public olmuş terminal silinmə 410-dur. `public_updated_at` yalnız təsdiqlənmiş məzmun yenilənəndə dəyişir, status keçidi bunu saxtalaşdırmır. `/sitemap.xml` locale üzrə bölünən sitemap URL-lərini göstərir; locale sitemap-ləri home, beş canlı materialı olan kateqoriyalar və canlı confession URL-lərini ehtiva edir. Sitemap `public, no-cache, must-revalidate` qaytarır; iştirakçı və razılıq vəziyyətinə görə dəyişən detail HTML-i isə `private, no-store`-dur. Gizlətmə/silmə vəziyyəti hər yeni detail sorğusunda origin-də yoxlanır. Hreflang yalnız semantik baxımdan eyni home/kateqoriya səhifələri üçündür; müstəqil confession-lar tərcümə kimi işarələnmir.

## LAV-007 · Rəylər, davam və dəstək

**Asılılıq:** LAV-004, LAV-005, LAV-006. **Qəbul:** MOD-03, OWN-03.

Ayrı rəy formu, rəyə birbaşa cavab, müəllif cavabı, eyni hekayədə davam, dəstək və rəy reaksiyası. Yalnız təsdiq edilmiş canlı uşaq materialı göstər. **Sübut:** rəy bağlama, rəy gizlətmə, paralel valideyn gizlətməsi və bildiriş təkrarı sınaqları.

**Tətbiq kontraktı:** Rəy, birbaşa cavab və müəllif cavabı mətnləri dəyişməz revision-larda gözləyir; yalnız moderatorun təsdiqlədiyi cari revision ictimai olur. Rəy sahibi anonim iştirakçı alias-ı, sessiya, seçilən cihaz cookie-si və rotasiya olunan birdəfəlik bərpa kodu ilə idarə edir. Bərpa sirri yalnız HMAC heşi ilə saxlanır. Rəy thread-i birbaşa cavab səviyyəsi ilə məhdudlaşır; cavaba cavab qəbul edilmir. Oxucu hər təsdiqlənmiş açıq rəydə sessiya üzrə unikal reaksiya verib geri götürə bilər. Müəllifin rəyə ayrıca bir cavab yeri qalır; düzəliş yeni pending revision yaradır. Davam yalnız etiraf sahibinə açıqdır. Rəyin açıq/bağlı seçimi yeni göndərişi bloklayır, əvvəl təsdiqlənmiş rəyləri saxlayır. Dəstək etiraf-sessiya iştirakçısı üzrə unikal aktiv reaksiyadır; say parent kilidi altında dəyişir. Moderasiya qərarı parent lock, target/revision lock, audit və outbox-u eyni tranzaksiyada yazır. Uşaq təsdiqi/gizlətməsi parent visibility version-ını artırır; parent gizlədilməsi bütün uşaq sorğularını public scope-dan çıxarır. Rəy bildirişləri 15 dəqiqəlik outbox qrup açarı ilə birləşir, davam başına bir hadisə yaranır. Outbox-da mətn yoxdur, çatdırılma LAV-009-a aiddir. İctimai detail-in iştirakçıya görə dəyişən HTML-i `private, no-store` olur.

**Hazırkı sübut:** SQLite feature suite comment privacy/recovery, rəy bağlama, support idempotency və geri götürmə, continuation, author response və comment-hide cascade-ni yoxlayır. MariaDB lokal ayrılmış test bazasında bütün migration-lar və MySQL qrupundakı 6 test/74 assertion, o cümlədən close-review/submit və parent-hide/comment-publish prosesslərarası yarışları keçir.

**Tarixi yoxlama qeydi.** 2026-11-19: `composer test` 44 test/367 assertion keçdi; LAV-007 feature ssenariləri comment pending məxfiliyi və bərpası, eyni-sessiya idempotent replay, rəyin bağlanması, support-un təkrarsız aktivləşməsi və geri götürülməsi, müəllif davamı/cavabı, moderator təsdiqi, outbox idempotency və rəy gizlədiləndə cavabın gizlənməsini yoxladı. `vendor/bin/pint` keçdi. `npm run build` keçdi (CSS 17.04 KB, JS 2.47 KB). `python3 scripts/check_docs.py` 15 sənəd/27 qəbul ID-si, Python unittest 9 test keçdi. Ayrılmış lokal MariaDB `lavbe_lav007_test` bazasında təmiz migrations və `composer test:mysql` 6 test/74 assertion keçdi, o cümlədən paralel rəy bağlama/göndəriş və parent hide/comment publish yarışları. Lokalda `/up` HTTP 200; detail-də iştirakçıya görə dəyişən HTML `private, no-store`. [Documentation CI](https://github.com/fuadoglu/LavbeEtiraf/actions/runs/44495634801) və [Laravel/MySQL CI](https://github.com/fuadoglu/LavbeEtiraf/actions/runs/44495634850) keçdi.

## LAV-008 · Şikayət, təcili baxış və etiraz

**Asılılıq:** LAV-005, LAV-007. **Qəbul:** MOD-02, MOD-04.

Etiraf/rəy üçün fərqli şikayət hədəfi, hədəf+kanal üzrə birləşən şikayət qrupu, reporter və eyni fakt üzrə tək göndəriş; yeni fakt həmin qrupa əlavə olunur və bağlanmış işi açır, səbəblər, təhdid üçün server hesablı təcili prioritet və ayrıca hüquqi bildiriş növbəsi. Kütləvi şikayət məzmunu avtomatik gizlətmir. Moderator dili/MFA yoxlaması ilə şikayət kontekstini görür və səbəbli dismiss/hide qərarı verir; audit və görünürlük eyni tranzaksiyadadır. Gizlədilən etiraf və rəy sahibi həmin hide auditinə yalnız bir dəfə etiraz edə, moderator isə etirazı uphold/restore edə bilər; uyğun başqa təsdiqlənmiş moderator olduqda ilkin qərar verən şəxs yenidən baxmır. İzahlar şifrələnir, reporter identity HMAC olur, xam IP/session/token auditə düşmür. Hüquqi səbəblər ayrıca növbəyə düşür; hüquqi operator/SLA faktı burada təsdiqlənmir. **Sübut:** SQLite feature suite 4 test/49 assertion ilə hədəf və kanal ayrımını, hesab üzrə deduplikanı, təhdid prioritetini, şifrəli izahı, məzmunun dəyişməməsini, qüvvədə olan MFA təsdiqini və dil icazəsini, dismiss/hide auditini və sahibə bağlı tək etiraz/bərpanı yoxlayır. Ayrılmış MariaDB-də təmiz migration və `composer test:mysql` 7 test/85 assertion keçdi; prosesslərarası eyni hesab şikayəti bir göndəriş/group count yaradır.

**Tarixi yoxlama qeydi.** 2026-11-19: LAV-008 feature suite 4 test/49 assertion keçdi. `composer test` 48 test/416 assertion keçdi. Təmiz migrations ayrılmış MariaDB `lavbe_lav008_test` bazasında uğurla tətbiq olundu; `composer test:mysql` 7 test/85 assertion keçdi, o cümlədən eyni hesabdan paralel report göndərişi bir submission və qrup sayında bir artım yaradır. UI mətnləri az/en paketlərindədir; qalan 15 dil LAV-010-da tamamlanır. Brauzer cihaz sınağı, hüquqi operator/SLA və production server/provider aktivləşdirməsi buraxılış qapılarındadır.

## LAV-009 · Hesab, Mənim və bildirişlər

**Asılılıq:** LAV-004, LAV-005, LAV-007. **Qəbul:** OWN-02, ADV-03.

Təsdiqli e-poçt qeydiyyatı, giriş/parol bərpası, şəxsi Mənim bölməsi, sübutla qonaq etiraf və rəy sahiblik transferi, account-only izləmə, tətbiqdaxili seçimlər və e-poçt üçün ayrıca opt-in. Mövcud participation outbox qısa scheduler komandası ilə idempotent hesab bildirişinə çevrilir; mail mətnində yalnız ümumi fəaliyyət bildirişi və şəxsi bölməyə keçid var. **Sübut:** e-poçt təsdiqi və hesablararası izolyasiya, exact-target sahiblik, duplicate outbox, opt-in mail payload məxfiliyi, şəxsi cavab `no-store`; MySQL-də paralel eyni-hesaba transfer.

**Yerli yoxlama:** `composer test` 52 test/482 assertion; təmiz MariaDB `lavbe_lav009_test` migration və `composer test:mysql` 8 test/97 assertion; Pint, docs validatoru, 9 Python test, 18 ekran/180 UI atlas vəziyyəti və frontend build keçdi. Production mail relay qoşulu deyil. Merge-dən sonra GitHub PR checks qalır.

**Tarixi yoxlama qeydi.** 2026-11-19: LAV-009 feature suite 4 test/66 assertion, `composer test` 52 test/482 assertion keçdi. Təmiz ayrılmış MariaDB `lavbe_lav009_test` bazasında migration-lar tətbiq edildi və `composer test:mysql` 8 test/97 assertion keçdi, o cümlədən paralel eyni-hesab sahiblik iddiası. `vendor/bin/pint`, docs validatoru (15 sənəd/27 qəbul ID-si), Python unittest (9), UI atlası (18 ekran/180 vəziyyət) və `npm run build` keçdi. Lokal tətbiq `127.0.0.1:8000`-də `/az/` və `/az/account/login` üçün HTTP 200 qaytarır; `/up` route-u framework-un Laravel health nümunəsini qaytardığı üçün lokal smoke nəticəsi kimi istifadə edilmir. Production e-poçt provider-i qoşulmayıb; fake transport və testlər e-poçtu yoxlayır.

## LAV-010 · 17 dil paketi və sahib baxışı

**Asılılıq:** LAV-003, LAV-008, LAV-009. **Qəbul:** LOC-02, LOC-03.

Codex hər dil paketi üçün mətnləri, kateqoriyaları və hüquqi draftları hazırlayır. Variantlar ekrana görə ixrac edilir və məhsul sahibi dəyişikliklərə baxır. **Sübut:** paket validatoru, düzəliş diff-i və qeydə alınmış baxış. Xarici hüquqi faktlar draftı keçmədən açılmır.

**Cari qərar:** məhsul sahibi 22 noyabr 2026-da bütün 17 dildə tərcümə baxışının tamamlandığını təsdiqləyib. Köhnə paket ixracı PR-ları cari runtime mənbəyinə birləşdirilmir. Sonrakı mətn dəyişiklikləri PR diff-i ilə yenidən baxılır; faktiki hüquqi təsdiq və real cihaz sınaqları ayrı qalır.

## LAV-011 · PWA, oflayn və opt-in push

**Asılılıq:** LAV-002, LAV-004, LAV-009, LAV-010. **Qəbul:** PWA-01, ADV-03.

Manifest, ikon, standalone, statik service worker keşi, tərcüməli oflayn görünüş, istifadəçinin seçdiyi 7 günlük etiraf qaralaması və Web Push. **Sübut:** təmiz/qədim keş, iPhone/Android standalone və həssas şəbəkə/keş audit nəticəsi.

## LAV-012 · Cihaz, UI və dil sınaqları

**Asılılıq:** LAV-006, LAV-007, LAV-008, LAV-010, LAV-011. **Qəbul:** UI-01, UI-03, UI-04, LOC-03.

Kiçik mobil, iOS Safari, Android Chrome, masaüstü və standalone. Gündüz/gecə, klaviatura, geri düyməsi, dəstək və şikayətlər. **Sübut:** viewport və dil bazası, ekran görüntüləri, cihaz/OS versiyası və faktiki nəticə.

## LAV-013 · GA4, CMP və AdSense

**Asılılıq:** LAV-006, LAV-007, LAV-009, LAV-010. **Qəbul:** ADV-01, ADV-02, ADV-03.

Səth whitelist, Consent Mode, təsdiqlənmiş reklam dili və məzmunu, bir manual slot, ads.txt, təcili söndürmə. **Sübut:** sintetik network trace-də əvvəl-sonra-geri alma, uyğun olmayan rəy və ayrıca rəy formu. İstehsal ID-ləri səlahiyyətli hesabla qoşulur.

## LAV-014 · Xarici axtarış yoxlaması

**Asılılıq:** LAV-006, LAV-008. **Qəbul:** SEO-03, SEO-04.

Search Console, Bing, IndexNow outbox, iş nəticəsi və retry, sitemap və status auditi. **Sübut:** testdə provider contract və retry. İstehsalda təsdiqlənmiş domen, sitemap və canlı bildiriş qeydi. İndeks mövqeyi xarici nəticədir.

IndexNow yalnız HTTPS `APP_URL` host-u üçün işləyir; `INDEXNOW_KEY` yoxdursa dispatcher heç nə göndərmir. Key faylı yalnız konfiqurasiya olduqda açılır. Outbox çatdırılması `lavbe:indexnow` scheduler əmri ilədir. Search Console/Bing property və sitemap canlı yoxlaması operatorun buraxılış qapısıdır; production sirri repository-yə əlavə edilmir. Rəsmi Bing sənədi legacy SOAP/POX API üçün 2026-08-31 retirement tarixini göstərdiyindən legacy submit route istifadə edilmir.

## LAV-015 · Shared hosting buraxılış sübutu

**Asılılıq:** LAV-010, LAV-011, LAV-012, LAV-013, LAV-014. **Qəbul:** OPS-01, OPS-02, OPS-03.

Real hosting, cron, SMTP, rollback, məlumatın geri gəlməməsi, 17 dilin istismar təminatı və istifadəçi axınları. Əvvəl staging, sonra yayım səlahiyyəti. **Sübut:** runbook, rollback və real yükləmə nəticəsi. Hesab və hüquqi təsdiqlər [əməliyyat qapılarına](operations.md) uyğun bağlanır.

## LAV-016 · Layihə üzrə hardcode auditi

**Asılılıq:** cari tətbiq. **Qəbul:** CFG-01.

Dəyişdirilə bilən limit, pagination, cookie ömrü, rate limit, transaction retry, SEO/cache/pagination parametrləri müvafiq `config/*.php` faylında tək mənbədən idarə olunur; forma və server yoxlamaları eyni dəyərləri oxuyur. Locale mətnləri 17 dil paketindədir. Offline səhifə həmin paketlərdən generasiya olunan tərcümə JSON-unu service worker keşindən oxuyur. Theme palitrası, app adı, hüquqi parametrlər, idempotency key formatı, müəllif aliası, HTTP header-ları və route regex-ləri təkrarsız sahibə malikdir. **Sübut:** CFG-01 config-limit form/server uyğunluğu, generatorun 17 locale çıxışı, code review və CI yoxlamaları. Protokol/kriptoqrafik/DB schema enum və CSS layout kontraktları config deyil; istisnaların səbəbləri `docs/architecture/hardcode-audit.md` sənədindədir.

## LAV-030 · Oxucu kəşfi və açıq müəllif adı

**Asılılıq:** LAV-006, LAV-007, LAV-010. **Qəbul:** DISC-01, OWN-04, UI-05.

Ortaq başlıqda ürək nişanı cari sessiyanın dəstəklədiyi etirafların siyahısını açır. Siyahı bütün dillərdəki açıq etirafları əhatə edir, amma private/no-store/noindex qalır. Hər açıq etirafın altında eyni dildə, cari etirafın kateqoriyasından fərqli və bir-birindən təkrarlanmayan kateqoriyalardan ən çox üç tövsiyə göstərilir. Etiraf başlığı məcburidir; müəllif istəyə görə ad-soyadını yaza bilər. Ad təsdiqlənmiş revision-ın bir hissəsi olur və yalnız həmin revision açıq olanda görünür. Footer-dən hüquqi/standart səhifələrə keçid saxlanır. **Sübut:** session scope, cross-locale supported list, kateqoriya üzrə unikal public recommendation filters, approval-only public author, title validation və footer route feature testləri.

## LAV-031 · Etiraf bildiriş formalarının modal təqdimatı

**Asılılıq:** LAV-002, LAV-008. **Qəbul:** UI-06.

Etiraf detalındakı icma şikayəti və hüquqi bildiriş native dialog popup-da formanı dərhal göstərir. Paylaşılan form hissəsi ayrıca GET səhifələrdə də eyni qalır. `showModal()` dəstəyi olmadıqda və ya JavaScript sönülü olduqda href ayrıca forma səhifəsinə aparır. Server endpoint, CSRF, rate limit, private response headers və hüquqi/adi şikayət axınları dəyişmir. **Sübut:** dialog klaviatura/backdrop bağlanması və fokusun trigger-ə qayıtması, form POST davranışı və JS-siz fallback.

## LAV-032 · Modal popup-ların mobil/desktop uyğunlaşması

**Asılılıq:** LAV-031. **Qəbul:** UI-07.

Dialog en və hündürlüyünü vizual viewport-a bağla, kiçik ekranlarda safe-area kənarlarını saxla və uzun məzmunu öz daxilində skrolla. Başlıq və bağlama düyməsi skroll zamanı görünən qalsın; sahələr dar eni aşmasın. Masaüstündə dialog ortalanmış, oxunaqlı eni saxlasın. **Sübut:** build və 320/360/390/768/1366px enlər, aşağı/landscape hündürlüklərdə responsive UI baxışı.

## LAV-033 · Popup-ların bütün ekranlarda mərkəzlənməsi

**Asılılıq:** LAV-031, LAV-032. **Qəbul:** UI-08.

Mobil üçün tətbiq olunmuş alt kənar margin-ini ləğv et; dialog-u viewport-a fixed inset ilə bağlayıb bütün margin-ləri auto et. Kiçik hündürlükdə də safe-area boşluqları daxilində qalan max-height-i saxla; uzun form daxilən skrollansın. **Sübut:** build və portret, landşaft, masaüstü viewport-larda mərkəzlənmə.

## LAV-034 · Başlıq ikonlarının dil menyusundan sonra düzülməsi

**Asılılıq:** LAV-002, LAV-003, LAV-030. **Qəbul:** UI-09.

Header utility controls sırası: dil menyusu, axtarış, dəstəklənən etiraflar, görünüş rejimi. Mövcud label, route, active state və mobil responsivlik toxunulmaz qalır. **Sübut:** Blade header render-i və build.

## LAV-035 · Etiraf altında thread-li rəy və reaksiya

**Asılılıq:** LAV-007. **Qəbul:** UI-10, OWN-05, MOD-05.

Etiraf detalında rəy formu, hər açıq rəydə sessiya üzrə dəyişdirilə bilən bəyənmə və üst səviyyəli rəylərdə birbaşa cavab formu göstərilir. Thread yalnız bir cavab səviyyəsinə icazə verir. `parent_public_id` eyni etirafda açıq və təsdiqlənmiş kök rəyi göstərməlidir; server bunu həm göndərişdə, həm də moderasiya təsdiqində yenidən yoxlayır. Cavablar mövcud rəy moderasiyası və sahiblik/bərpa axınından keçir. Ana rəy gizlədiləndə açıq cavablar gizlənir, pending cavablar ləğv edilir; ana bərpa olunsa belə cavablar avtomatik dərc edilmir. Cavab önbaxışı məhdud saydadır və ayrıca səhifələnir; moderasiya növbəsində cavabın hədəf rəyi görünür. **Sübut:** inline forma, ana rəy yoxlaması, reaksiya idempotentliyi/geri götürmə, pending məxfiliyi, cavab moderasiyası, gizlətmə/bərpa keçidi, sənəd və build yoxlamaları.

## LAV-036 · Bütün artan siyahıların nömrəli səhifələnməsi

**Asılılıq:** LAV-003, LAV-007, LAV-009, LAV-030, LAV-035. **Qəbul:** PAG-01, UI-02.

Artan bütün istifadəçi və moderasiya siyahılarına mərkəzi ölçü, stabil ikinci sıralama açarı və paylaşılan responsiv idarə əlavə olunur. İlk, son və cari səhifələr, yaxın nömrələr, ellipsis, əvvəlki/növbəti, bölmə anchor-u və müstəqil query açarı işləyir. Axtarış paginasiya POST formu ilə sorğunu URL/referrer-dən kənar saxlayır; private siyahıların no-store davranışı qalır. Feed-dən sonsuz kart əlavə etmə UI-sı çıxarılır; ana/kateqoriya feed-i də nömrəli, adi HTML səhifələrindən istifadə edir. Moderasiya adminində hesab seçimi bütün verified user-ləri yaddaşa yükləmək əvəzinə axtarış və səhifələmə ilə işləyir. **Sübut:** public/account/moderation list controller və view-lər, invalid page cavabı, responsive control, build, sənəd və CI yoxlamaları.

## İş dövrü

Hər issue məqsədi, asılılığı, qəbul ID-si və sübutu daşıyır. Branch → commit → push → draft/hazır PR → CI → sahib baxışı. Sprint sonunda nəticə, blok, cavabdeh və növbəti prioritet yazılır. CI adı sabitləşəndən sonra main üçün yoxlama qaydası tətbiq edilir. GitHub statusunu sprint sənədində təkrarlama. Sənədlər push olunanda yeni Codex icrası avtomatik başlanmır.

## LAV-037 · Məşhur etiraflar lenti

**Asılılıq:** LAV-003, LAV-007, LAV-036. **Qəbul:** FEED-01, LOC-02, PAG-01.

Oxucu lentindəki “Davamı gələnlər” sıralamasını “Məşhur etiraflar” sıralaması ilə əvəz et. Xal bütün müddət üzrə aktiv dəstək reaksiyalarını və təsdiqlənmiş unikal açıq rəyçiləri mövcud çəki qaydası ilə hesablayır; bərabərlik yayım vaxtı və ID ilə həll olunur. Davam məzmunu etirafın detail səhifəsində qalır. 17 dilin etiketlərini və lent müqaviləsini yenilə. **Sübut:** sıralama sorğusu, dil paketləri, pagination/filter davranışı, build, Pint, sənəd validatorları və CI.

## LAV-038 · Header-də seçilmiş dilin native adı

**Asılılıq:** LAV-002, LAV-003, LAV-010, LAV-034. **Qəbul:** UI-11, LOC-01.

Desktop header-də cari locale kodunu gizlədib bayraq, tam native ad və dropdown işarəsi göstər. Mobil enlərdə native ad və dropdown işarəsini vizual gizlət, yalnız bayraq saxla; accessible name native dildən gəlməlidir. Axtarışlı seçim menyusunun native/ingilis adları, seçilmiş işarəsi və POST davranışı qorunur. Ekran spesifikasiyası və atlası uyğunlaşdır. **Sübut:** render edilmiş Blade, CSS build, atlas görünüşü, Pint və sənəd yoxlaması; ayrıca cihaz sınağı aparılıbsa nəticəsi göstərilir.

## LAV-039 · Azərbaycan nümunələri və Lavbe wordmark loqosu

**Asılılıq:** LAV-002, LAV-003, LAV-038. **Qəbul:** DEMO-01, BRAND-01, UI-01.

Yerli demo seeder-ə 12 sabit kateqoriya üçün bir-birindən fərqli, təbii Azərbaycan dilində uydurma etiraf əlavə et; əvvəlki hekayələri və təkrar çağırışın idempotentliyini saxla, production seed yoluna qoşma. Mövcud monoqramı açıq lisenziyalı Lucide Feather ikonu ilə əvəzlə, eyni SVG-ni favicon mənbəyi et. “Lavbe” wordmark-ına Caveat əl yazısı fontu tətbiq et, fontu lokal paketlə və lisenziyasını saxla. Ekran atlasını, dizayn sistemi, məhsul və backlog sənədlərini yenilə. **Sübut:** seeder mühit yoxlaması/idempotent nəticə, font/icon lisenziyası, build, Pint, Blade cache, sənəd yoxlaması və CI.

PR #85-də əlavə olunan Lucide/Caveat wordmark [LAV-041](#lav-041--təqdim-olunan-lavbe-logosu-və-lələk-favicon-u) ilə istifadəçinin verdiyi vektor logo ilə əvəz olunur. LAV-039-un Azərbaycan demo hekayələri saxlanır.


## LAV-040 · Kateqoriyaları yenilə və mövcud yas etiraflarını təsnif et

**Asılılıq:** LAV-003, LAV-010, LAV-039. **Qəbul:** TAX-01, LOC-02, DEMO-01.

İstifadəçinin təqdim etdiyi 12 mövzunu sabit daxili açarlara uyğunlaşdır. 17 dildə həm kateqoriya adlarını, həm izahlarını yaz; izahı kateqoriya lentində, yazı formasındakı bələdçidə və moderasiya baxışında göstər. Köhnə `grief` məzmunu yeni `life-changes` mövzusuna uyğundur; bir dəfəlik migration mövcud confession və revision kateqoriyalarını dəyişir, audit/outbox qeydlərinə toxunmur. Tarixi `grief` açarı yeni “Valideyn olmaq” mövzusuna təyin edilir; local demo seeder-in iki valideynlik nümunəsi əlavə olunur, əvvəlki yas nümunələri `life-changes`-də saxlanır. Migration mövzu açarı metadatasını dəyişir, confession mətnini və müəllif məlumatını oxumur və loglamır. **Sübut:** 17 locale üzrə catalog yoxlaması, data migration və seeder idempotentliyi, sənəd validatoru və CI.

## LAV-041 · Təqdim olunan Lavbe logosu və lələk favicon-u

**Asılılıq:** LAV-002, LAV-039. **Qəbul:** BRAND-01.

İstifadəçinin verdiyi şəffaf logo şəklini tam vektor konturlara çevir. Mövcud başlıq yerində bütöv lələk və “Lavbe” söz nişanını göstər; mövcud naviqasiya və digər ekranları dəyişmə. Əsas rəng və ürək vurğusu CSS dəyişənləri ilə idarə olunsun, SVG `currentColor` ilə rənglənə bilsin. Eyni logodakı lələk konturunu ayrıca SVG favicon və uyğun ICO fallback et. SVG-də raster/base64 yerləşdirmə olmasın. **Sübut:** SVG path quruluşu, açıq fon preview-u, favicon preview-u, Blade kompilyasiyası, build, sənəd validatoru və CI.

## LAV-042 · Kateqoriyalara unikal mövzu ikonları

**Asılılıq:** LAV-040. **Qəbul:** CAT-01.

12 sabit kateqoriya açarına mövzu mənasına uyğun, bir-birindən fərqli Lucide SVG seç. İkonları lokal açıq mənbə paketindən build zamanı sinxronlaşdır; naviqasiya çiplərində və etiraf kartlarında lokallaşdırılmış adla yanaşı göstər. Dekorativ ikonlar link adını əvəz etmir. **Sübut:** kataloqda ikon unikallığı, build və sənəd yoxlaması.

## LAV-043 · Unikal oxunuş və kateqoriya favicon-u

**Asılılıq:** LAV-006, LAV-042. **Qəbul:** READ-01, FAV-01.

Yalnız açıq/təsdiqlənmiş etiraf detail GET sorğusunda birinci tərəf brauzer profili cookie-si ilə oxunuş say. Xam tokeni yox, confession üzrə ayrıca HMAC heşi saxla; DB unikal məhdudiyyəti paralel sorğularda da dublikatı dayandırsın. IP, user-agent, referer və etiraf mətni ölçmə cədvəlinə daxil olmasın. Oxunuş sayını lent kartlarında və detail-də 17 dildə göstər. Kateqoriya lentində və həmin kateqoriyadakı etirafda kateqoriyanın öz yerli SVG-sini favicon et; ümumi səhifələrdə lələk qalsın. Cookie silinməsi, 365 gündən çox fəaliyyətsizlik və başqa profilin yeni oxucu kimi sayılması məhdudiyyətini, həmçinin kuki bildirişinin buraxılışdan əvvəl hüquqi baxışa ehtiyacını sənədləşdir. Etiraf daimi silinəndə oxucu heşləri və sayğac da silinir. **Sübut:** unikal/müxtəlif cookie feature sınaqları, count görünməsi, migration, favicon head, build, sənəd validatoru və CI.

## LAV-044 · Kartda oxunuş sayının yeri

**Asılılıq:** LAV-043. **Qəbul:** UI-12.

Lent kartında oxunuş göstəricisini yuxarıdakı kateqoriya/tarix metadata sətrindən çıxarıb kartın alt sağındakı footer-ə yerləşdir. Müəllif adını footer-in solunda saxla; dar mobil enlərdə elementlər səliqəli qırılmalı və oxunuş sağ kənara hizalanmalıdır. Etiraf detail səhifəsinin göstəricisinə toxunma. **Sübut:** HTML/feature yoxlaması, 320 px responsiv baxış, CSS build və sənəd validatoru.

## LAV-045 · Tövsiyələri kateqoriyalar arasında müxtəlifləşdir

**Asılılıq:** LAV-030. **Qəbul:** DISC-01.

Etiraf detail-ində cari etirafı və onun kateqoriyasını çıxar. Eyni dildəki açıq/təsdiqlənmiş etiraflardan hər kateqoriya üçün dəstək sayı, yayım vaxtı və ID-yə görə ən yaxşı namizədi seç; kateqoriya başına yalnız birini götür, ən güclü üç fərqli kateqoriyanın yalnız başlıqlarını linklə göstər. **Sübut:** kateqoriya təkrarı, cari kateqoriya, dil sərhədi, sıralama, maksimum say və yalnız başlıq görünüşü feature sınaqları, build, sənəd validatoru və CI.

## LAV-046 · Footer-i əlçatan və responsive standartlara uyğunlaşdır

**Asılılıq:** LAV-002, LAV-030. **Qəbul:** UI-05.

Footer-i mövcud Lavbe wordmark-ı və lokallaşdırılmış təsviri ilə saytın vizual dilinə uyğunlaşdır. Bütün yeddi mövcud hüquqi/məlumat səhifəsini cari dildə adlandırılmış, ayrıca naviqasiya landmark-ında göstər; cari səhifəni `aria-current` ilə işarələ. Mobil grid, 44 px toxunma hündürlüyü, görünən fokus, rəng kontrastı, mətnin böyüməsi və safe-area/fixed mobil naviqasiya boşluğunu qoruyub 320 px ekranda yoxla. Operator, müəllif hüququ və əlaqə barədə təsdiqlənməmiş fakt əlavə etmə. **Sübut:** bütün 17 locale üçün link və səhifə feature yoxlaması, responsive CSS build, Blade cache və sənəd validatoru.

## LAV-047 · Footer-də ürəkli Lavbe loqosu və sağda yığcam keçidlər

**Asılılıq:** LAV-046. **Qəbul:** UI-05.

Footer-i sol wordmark və sağda yığcam, əlçatan adlandırılmış hüquqi keçidlərlə bir sırada göstər. Wordmark-da Lavbe-nin “v” hərfinin yerindəki ürək vurğusu kiçik ölçüdə də tanınsın. Çıxarılmış “Lavbe · Etiraflar Vadisi” signature sətrini göstərmə. Altı lokallaşdırılmış link, cari səhifənin `aria-current` işarəsi, 44 px hədəf, mobil qırılma və alt safe-area boşluğu saxlanır. **Sübut:** HTML/feature sınağı, CSS build, 320 px və desktop vizual baxış, sənəd yoxlaması.

## LAV-048 · Footer-dən operator keçidini çıxar və linkləri kiçikləşdir

**Asılılıq:** LAV-047. **Qəbul:** UI-05.

Footer-də `operator` keçidini göstərmə; operator məlumatı səhifəsinin marşrutu birbaşa URL ilə əlçatan qalsın. Qalan altı linkin şriftini `.88rem`-dən `.8rem`-ə endir, 44 px toxunma hündürlüyünü və bütün responsive/əlçatan davranışı saxla. **Sübut:** 17 locale üzrə footer-də operator keçidinin olmaması və səhifənin HTTP 200 cavabı, CSS build, sənəd validatoru.

## LAV-049 · Ana lentin scroll və kart qarşılıqlı təsirlərini cilala

**Asılılıq:** LAV-002, LAV-003. **Qəbul:** UI-13.

Mobil mövzu zolağına nazik, görünən scrollbar, üfüqi overscroll containment və proximity scroll snap əlavə et; mövcud responsive naviqasiya və URL-lər dəyişmir. Kartlarda yalnız hover-capable pointer üçün yumşaq sərhəd/kölgə, klaviatura fokusu üçün focus-within halqası göstər. Transform və davamlı animasiya əlavə etmə; global reduced-motion qaydasını saxla. **Sübut:** desktop/mobile browser baxışı, focus/hover CSS, CSS build və sənəd validatoru.

## LAV-050 · Tövsiyə olunan etiraflarda yalnız başlıqları göstər

**Asılılıq:** LAV-045. **Qəbul:** DISC-01.

Tövsiyə blokundakı feed kartları sadə, başlıqdan ibarət link siyahısı ilə əvəz et. Tövsiyənin xülasəsi, müəllifi, tarixi, kateqoriyası, oxunuş sayı və digər metadata bu blokda görünməsin. Locale-ə uyğun confession route, üç fərqli kateqoriyadan seçim və mövcud sıralama qorunur. **Sübut:** görünən tövsiyə sayı/başlıq, xülasə və metadata olmaması, feature testi, CSS build və sənəd validatoru.

## LAV-051 · Lent sıralama tablarına ikon əlavə et və ölçülərini bərabərləşdir

**Asılılıq:** LAV-002, LAV-003. **Qəbul:** UI-14, DISC-01.

Yeni, Bu həftə və Məşhur etiraflar tablarına fərqli Lucide SVG ikonları əlavə et. Tabları bütün ekran enlərində eyni üç-sütunlu grid hüceyrədə göstər; dar ekranda label-lar bir neçə sətirə keçəndə ikonlarla toqquşmasın. `aria-current`, focus və locale label-ları saxla. `recommended_heading`-in Azərbaycan mətnini “Başqa etirafları oxu” et; digər locale mətnlərinə toxunma. **Sübut:** üç tabın HTML/ikon yoxlaması, build, UI test və brauzer baxışı.

## LAV-052 · Etiraf tövsiyələrini qarışdır və təkrarsız et

**Asılılıq:** LAV-045, LAV-050. **Qəbul:** DISC-01.

“Başqa etirafları oxu” blokunda cari etirafı və kateqoriyasını, başqa dilləri və açıq/təsdiqlənməmiş olmayan qeydləri çıxar. Hər uyğun kateqoriyadan dəstək/yayım sırası ilə ən çox səkkiz namizəddən ibarət məhdud hovuz yarat; hər sorğuda hər kateqoriyadan təsadüfi bir etiraf seç, kateqoriyaları da qarışdır və ən çox üç fərqli başlıq göstər. Beləliklə ən çox dəstəklənən etiraf həmişə avtomatik seçilmir, nəticədə nə etiraf ID-si, nə də kateqoriya təkrarlanır. Hovuz ölçüsü və nəticə sayı konfiqurasiyadadır; tam cədvəl üzrə təsadüfi sıralama etmə. **Sübut:** uyğunluq filtrləri, kateqoriya/ID unikallığı, maksimum say, namizəd variasiyası, build və sənəd yoxlaması.

## LAV-053 · Etiraf detalına paylaş düyməsi əlavə et

**Asılılıq:** LAV-006. **Qəbul:** SHARE-01.

Etiraf səhifəsində mövcud əməliyyatlar sırasına uyğun paylaş düyməsi göstər. Təhlükəsiz Web Share API olduqda canonical URL və təsdiqlənmiş başlığı paylaş; əks halda clipboard-a yaz, clipboard mövcud deyilsə və ya xətaya düşərsə seçilə bilən canonical URL-i aç. Statusu canlı regionla elan et; paylaş pəncərəsinin istifadəçi tərəfindən bağlanmasını xəta kimi göstərmə. Düymə, nəticə və fallback mətnləri 17 locale-də verilir. JavaScript söndürüldükdə URL əl ilə kopyalana bilən formada qalır. **Sübut:** Blade feature və JavaScript unit testləri, 17 dil paketi, CSS/JS build və sənəd yoxlaması.

## LAV-054 · Feed tab ikonları və etiraf əməliyyatlarını yan-yana düz

**Asılılıq:** LAV-034, LAV-051, LAV-053. **Qəbul:** UI-15.

Yeni, Bu həftə və Məşhur etiraflar ikonlarını label-larının solunda yerləşdir, bərabər üç sütunlu tab ölçüsünü qoru. Etiraf detail-ində dəstək, təsdiqlənmiş hesab üçün izləmə və paylaş əməliyyatlarını yan-yana düymə et; dəstək sayını qısa rəqəm kimi düyməyə daxil et və tam say məlumatını əlçatan addan saxla. “Etirafı paylaş” label-ını dəyişmə. Dar enlərdə düymələr eyni sırada qalsın, mətn hündürlüyə qırıla bilsin və fokus/hover vəziyyətləri görünsün. **Sübut:** feature DOM, CSS qırılma qaydası, build və docs testləri.

## LAV-055 · Qonaqdan izləmək üçün giriş çağırışını çıxar

**Asılılıq:** LAV-054. **Qəbul:** UI-15.

Etiraf detail-ində qonağa göstərilən “daxil ol və e-poçtu təsdiqlə” izləmə keçidini və artıq istifadə olunmayan locale mətnlərini çıxar. Təsdiqlənmiş hesabla daxil olan oxucu izləmə düyməsini saxlayır. Qonaq üçün dəstək/say və paylaş düymələri iki bərabər sütunda; təsdiqlənmiş oxucu üçün bu ikisi və izləmə üç bərabər sütunda görünür. **Sübut:** qonaq və təsdiqlənmiş hesab üzrə render feature testləri, responsive CSS və docs yoxlaması.

## LAV-056 · Etiraf şikayəti və hüquqi bildirişi bir düymədə birləşdir

**Asılılıq:** LAV-031, LAV-033, LAV-054. **Qəbul:** UI-16.

Etiraf mətninin altındakı icma şikayəti və hüquqi bildiriş linklərini çıxar. Əməliyyat sətrində bərabər hündürlüklü “Şikayət et” düyməsini dəstək/paylaşma (və təsdiqlənmiş hesabda izləmə) düymələrinin yanında göstər; seçim popup-u icma şikayəti və hüquqi bildiriş variantlarını versin və mövcud forma popup-larını açsın. İç-içə dialog açılarkən seçim popup-u əvvəl bağlanır. JavaScript olmayanda hər iki seçim birbaşa mövcud forma URL-lərindən işləyir. Bütün üç/dörd əməliyyat düyməsi eyni ölçülü responsiv sütunlarda qalır. **Sübut:** şikayət düyməsi və variant route-larının DOM yoxlamaları, dialog handoff JavaScript testi, CSS/build, 17 locale və CI.


## LAV-057 · Oxu və yazı axınlarında məzmunu önə çək

**Issue:** [#120](https://github.com/fuadoglu/LavbeEtiraf/issues/120). **Asılılıq:** LAV-002, LAV-003, LAV-004, LAV-006, LAV-030, LAV-040, LAV-043. **Qəbul:** UI-17, UI-18, UI-19, UI-20.

21 noyabr UI auditinin əsas ekran təkliflərini tətbiq et, Laravel/Blade skeletini saxla. Dolu ana lentdə geniş giriş mətnini gizlət; mobil filtrləri mövzu açılan seçimi və sıralama ilə bir sətirdə yığ, masaüstündə 12 mövzunu sol siyahıda, oxu lentini mərkəzdə göstər. Kart parçalarını ən çox üç sətirdə saxla. Yazı formasını mətn sahəsi ilə başlat, başlıq və mövzunu ardınca qoy; müəllif adını adsız qalmağın mümkün olduğunu bildirən bağlı seçimə keçir, brauzerin ad təklifini söndür. Etiraf detail-ində kateqoriya təkrarlanmasın, başlıq və hekayə dərhal başlasın. Oxunuş sayğacı əsas hekayədən sonra qalsın, yayımlanmış davam əməliyyat və rəylərdən əvvəl göstərilsin. Tarixlər locale-ə uyğun oxunaqlı formatda təqdim edilsin. Gündüz/gecə palitrası auditdə təklif olunan gavalı və isti krem tonlarına keçirilsin. Laravel skeleti, ilkin HTML, şəxsi/ictimai keş, server validasiyası və sahiblik yoxlaması, eyni dildəki məzmun, 17 dil paketi və 12 sabit kateqoriya açarı qorunur. **Sübut:** feature/component testləri, responsive browser baxışı 320/390/1440 CSS px-də, gecə rejimi, WCAG kontrast hesabı, atlas və sənəd validatorları, CI. Bu mühitdə iPhone Safari, Android Chrome və VoiceOver yoxlaması ayrıca əlçatan deyilsə icra olunmuş kimi göstərilmir.

## LAV-058 · UI auditindən qalan dörd düzəliş

**Issue:** [#123](https://github.com/fuadoglu/LavbeEtiraf/issues/123). **Asılılıq:** LAV-004, LAV-006, LAV-009, LAV-037, LAV-043, LAV-057. **Qəbul:** OWN-06, SEO-05, UI-21, UI-22.

Qonaq “Mənim” bölməsində yalnız həmin brauzerdə cihaz yaddaşı açıq razılıqla qeydiyyata alınmış etirafların başlığını və moderation vəziyyətini görüb açsın. Dəyişməyən owner-session, ayrıca recovery secret, account claim, CSRF, `HttpOnly/Secure/SameSite`, HMAC hash, private/no-store və noindex sərhədlərini qoruyun. Yazı forması 17 locale-də təsdiqdən sonra açıq yayım və axtarış sistemlərində görünmə ehtimalını açıq desin. Feed kartı təsdiqlənmiş rəy sayını və ya yayımlanmış davamı faydalı siqnal kimi göstərsin; oxunuş sayı sıfırdırsa göstərilməsin, fəaliyyət və oxunuş yoxdursa alt metadata sətri gizlənsin. Mobil popular sort label qısalsın, desktop full locale label saxlasın. **Sübut:** remembered device isolation/migration/claim testləri; 17 locale key-coverage; feed visibility/activity tests; 320/390 viewport sort-label checks; lint/build/CI və sənəd yoxlaması.

## LAV-059 · Buraxılış auditi: oxucu saxlanması, qonaq cihazı və bildiriş retry-si

**Issue:** [#125](https://github.com/fuadoglu/LavbeEtiraf/issues/125). **Asılılıq:** LAV-004, LAV-009, LAV-010, LAV-014, LAV-058. **Qəbul:** READ-02, OWN-07, OPS-04, LOC-04.

Oxucu cookie-sinin müddəti 365 günlük fəaliyyətsizlik qaydasına uyğun uzadılsın; DB-də son aktivlik yenilənsin və köhnə heşlər məhdud paketlərlə gündəlik silinsin. “Cihazı unut” köhnə cihaz və confession cookie-lərini ləğv etsin, bərpa kodunu saxlasın; yeni göndəriş per-confession cookie yaratmasın. E-poçt xətaları artan fasilə, son uğursuzluq vəziyyəti və konkret yenidən növbəyə qoyma əmri ilə idarə olunsun. `pt-BR` URL-i locale reyestrindən qurulsun. Kuki davranışı 17 dildə açıqlansın.

Staging SMTP/MySQL yükü, backup bərpası, CMP/AdSense və hüquqi təsdiq bu kod dəyişikliklərinin sübutu deyil; [əməliyyat qapılarında](operations.md) qalır. **Sübut:** feature testləri, 17 locale-key və docs validatoru, Pint/build, GitHub MySQL CI. Göstərilməyən staging və cihaz sınaqları icra olunmuş sayılmır.

## LAV-060 · Məxfilik qorunan quraşdırıla bilən web app qabığı

**Issue:** [#129](https://github.com/fuadoglu/LavbeEtiraf/issues/129). **Asılılıq:** LAV-002, LAV-006, LAV-010, LAV-059. **Qəbul:** PWA-02.

Locale-ə uyğun web app manifest və mövcud lələk ikonunun 192/512 PNG ölçülərini əlavə et. Təhlükəsiz origin-də service worker-i qeydiyyata al. Yalnız ümumi offline səhifəni quraşdırmada cache-lə; navigation HTML, etiraf, hesab, moderator, şikayət və API cavablarını heç vaxt yazma. Yalnız eyni-origin Vite hash-li asset-i uğurlu GET-dən sonra cache edilə bilər. **Sübut:** manifest/locale route, script qeydiyyatı, worker cache siyasəti üçün avtomatik yoxlamalar; mobil install və airplane mode yalnız staging-də yoxlanır.

## LAV-061 · 17 dilli mətnlər və oxu/yazı axınının UI düzəlişləri

**Issue:** [#126](https://github.com/fuadoglu/LavbeEtiraf/issues/126). **Asılılıq:** LAV-010, LAV-057, LAV-058, LAV-060. **Qəbul:** LOC-01, LOC-02, UI-23, UI-24, UI-25, UI-26.

Bütün 17 dil üzrə istifadəçi mətnlərini nəzərdən keçir və hüquqi məlumatları faktiki konfiqurasiya ilə uzlaşdır. Şifrə bərpa səhifəsinə girişə qayıdış keçidi əlavə et. Lent və etiraf səhifəsində oxunuş sayını göz ikonu ilə qısa göstər. Yazı formasının paylaşım seçimlərini həmişə açıq saxla; etiraf mətninin altında 6 000-dən geriyə lokallaşdırılmış simvol sayğacı ver. **Sübut:** locale üzrə render feature tests, Unicode sayğac JavaScript testi, 17 dil key coverage, docs/Python yoxlaması, build və CI. Hüquqi mətnə owner baxışı buraxılış qapısıdır.

## LAV-062 · Ortaq cihaz sahibliyi və rəy kukilərinin artımı

**Issue:** [#137](https://github.com/fuadoglu/LavbeEtiraf/issues/137). **Asılılıq:** LAV-007, LAV-058, LAV-059. **Qəbul:** OWN-07.

Yadda saxlanan cihaz üçün etiraf və rəylər eyni `lavbe_device` sirrinin HMAC heşindən istifadə etsin; hər yeni rəy üçün ayrıca kuki buraxılmasın. “Cihazı unut” əməliyyatı həmin cihazla bağlı qonaq etiraf/rəy sahibliklərini və sorğuda təqdim edilmiş köhnə `lavbe_owner_*`/`lavbe_comment_*` girişlərini ləğv etsin. Hesaba bağlanmış qeydlər başqa cihaz əməliyyatından təsirlənməsin. Bərpa sirləri müstəqil qalsın; köhnə rəy kukiləri keçid dövründə giriş və hesab iddiası üçün işləsin. **Sübut:** 200 sintetik rəy üçün bir cihaz heşi, yeni endpoint-lərdə yalnız ortaq kuki, cihazdan unutma, köhnə kuki keçidi, bərpa və hesab izolyasiyası testləri; MySQL CI və docs yoxlaması.

## LAV-063 · Forma bərpası, Unicode limiti və locale kənar halları

**Issue:** [#139](https://github.com/fuadoglu/LavbeEtiraf/issues/139). **Asılılıq:** LAV-007, LAV-010, LAV-011, LAV-061. **Qəbul:** UI-27, CFG-02, LOC-05.

Rəy/cavab xətasını forma və hədəf rəyə bağla; səhv cavab forması yenidən açıq olsun, digər formalarda `body` xətası görünməsin. Dil axtarışında boş nəticəni elan et, menyu bağlananda sorğunu sıfırla və klaviatura davranışını tamamla. Etiraf mətni üçün HTML-in UTF-16 `maxlength` məhdudiyyətini code point sayan server və sayğacla eyniləşdir; limiti JS-siz də server qoruyur. İzləmə məktubunda `pt-BR` mətn kodu və `pt-br` URL segmentini ayır. Offline shell-də seçilmiş URL locale-i device language-dan üstün tut, document language/direction-ı uyğunlaşdır, locale JSON əlçatmaz olduqda fallback mətn və retry saxla. Sahib qərarı: comment/reply formaları ayrıca 18+ checkbox tələb etmir; checkbox yaşın yoxlanması kimi təqdim edilmir. **Sübut:** synthetic form/locale feature testləri, JS input və PWA sınaqları, 17 locale key coverage, `offline-copy.json` generator yoxlaması, build, docs/Python yoxlamaları və MySQL CI.

## LAV-064 · Oxunuş sayğacında DB lock contention

**Issue:** [#141](https://github.com/fuadoglu/LavbeEtiraf/issues/141). **Asılılıq:** LAV-042, LAV-059, LAV-062. **Qəbul:** READ-03.

Oxunuşu yalnız detail route etirafın public status, publish tarixi və təsdiqlənmiş public revision-ını yoxladıqdan sonra qeyd et. Təkrar oxunuşda etiraf sətrini kilidləmə; oxucu heşinin unikal DB indeksinə güvən və yalnız yeni heş üçün public status şərti ilə sayğacı atomik artır. Görünürlük dəyişibsə oxucu insert-i də rollback olsun. **Sübut:** təkrar profil, bot/prefetch və 404 testləri; MySQL duplicate insert deadlock retry/count consistency smoke. p95 və lock-wait azalması ölçülmüş yük müqayisəsi olmadan iddia edilmir.

## LAV-065 · Tövsiyə namizədlərinin qısa keş hovuzu

**Issue:** [#143](https://github.com/fuadoglu/LavbeEtiraf/issues/143). **Asılılıq:** LAV-047, LAV-063. **Qəbul:** DISC-01, DISC-02.

Dil üzrə kateqoriya sıralamasını hər detail sorğusunda təkrar etmə; kiçik namizəd ID hovuzunu Laravel-in konfiqurasiya olunmuş cache store-unda qısa müddət saxla. Hər renderdə ID-ləri public scope və cari approved revision ilə yenidən təsdiqlə ki, silinən/gizlədilən etiraf dərhal tövsiyədən çıxsın. **Sübut:** cache-hit SQL regression, TTL/config yoxlaması, story withdraw-dan sonrakı render, dil/kateqoriya/unikallıq sınaqları və MySQL CI.

## LAV-066 · Populyar və həftəlik reytinqin dil üzrə daraldılması

**Issue:** [#145](https://github.com/fuadoglu/LavbeEtiraf/issues/145). **Asılılıq:** LAV-047, LAV-055. **Qəbul:** FEED-01, FEED-02.

Support və təsdiqlənmiş unikal rəyçi aqreqatlarını sorğu anında bütün dillər üzrə qruplaşdırma. Aqreqatları əvvəlcə tələb olunan locale-in açıq etirafları və cari təsdiqlənmiş revision-ı ilə birləşdir, sonra confession üzrə qruplaşdır. Aktiv support, təsdiqlənmiş unikal rəyçi, həftə sərhədi və sabit sıra semantikasını saxla. **Sübut:** populyar/həftəlik regression, generated SQL-də hər iki aqreqatın locale/revision şərtləri, tam test və MySQL CI. Realist kataloqla query planı və p95 müqayisəsi ayrıca buraxılış ölçüsüdür.

## LAV-111 · Bu həftə yayımlanan etirafları göstər

**Issue:** [#232](https://github.com/fuadoglu/LavbeEtiraf/issues/232). **Asılılıq:** LAV-066. **Qəbul:** FEED-01, FEED-02, FEED-03.

“Bu həftə” bölməsinin əsas meyarı etirafın yayım tarixidir. Cari təqvim həftəsində yayımlanmış təsdiqli açıq etiraflar yenidən köhnəyə sıralanır. Standart saat qurşağı Bakı vaxtıdır və həftə bazar ertəsi başlayır. Nəticə yoxdursa həftəyə aid mesaj cari dildə göstərilir. **Sübut** həftə sərhədi, gələcək tarix, əvvəlki yayımda cari aktivlik, dil və kateqoriya filtrləri, səhifələmə, boş vəziyyət və populyarlıq sınaqları.

## LAV-067 · Axtarışda SQL wildcard simvollarını literal qəbul et

**Issue:** [#147](https://github.com/fuadoglu/LavbeEtiraf/issues/147). **Asılılıq:** LAV-009. **Qəbul:** SEARCH-01, FEED-01.

İstifadəçi `%`, `_` və seçilən escape simvolunu axtaranda LIKE pattern-in idarəetmə simvolu deyil, literal mətn kimi işlənsin. Eyni locale və təsdiqlənmiş public revision filtrlərini, POST/məxfilik sərhədini saxla. **Sübut:** literal wildcard, escape simvolu, diakritik, qısa söz və CJK feature testləri; MySQL CI. Böyük kataloq üçün full-text indeks və p95 ölçüsü bu işdən sonra ayrıca benchmark-a bağlıdır.

## LAV-068 · İzləyici bildirişlərini hissələrlə çatdırmaq

**Issue:** [#149](https://github.com/fuadoglu/LavbeEtiraf/issues/149). **Asılılıq:** LAV-063, LAV-064. **Qəbul:** OPS-05, OPS-03.

Outbox event-ə son işlənmiş follower user ID cursor-u əlavə et. Hər dəfə konfiqurasiya olunan ölçüdə izləyici hissəsi və bildirişləri qısa tranzaksiyada emal et; yarımçıq event-i dispatched sayma və növbəti cron icrasında cursor-dan davam et. Unikal `(user_id,event_key)` qaydasını qoruyaraq bulk insert-or-ignore et. **Sübut:** iki istifadəçidən kiçik batch ilə yarımçıq saxla/yenidən başlat, bütün uyğun izləyicilərin bir dəfə almasını yoxla; MySQL migration/CI və 10,000 synthetic recipient üzrə memory boundedness/load yoxlaması.

## LAV-069 · Sitemap sayımlarını dil və kateqoriya üzrə qruplaşdırmaq

**Issue:** [#151](https://github.com/fuadoglu/LavbeEtiraf/issues/151). **Asılılıq:** LAV-042, LAV-063. **Qəbul:** SEO-01, SEO-02, SEO-06.

Sitemap indeksində hər dil üçün ayrıca `COUNT(*)` və ilk locale xəritəsində ayrıca category aggregation etmə. Public revision filtri ilə bir locale/category grouped nəticəsindən həm per-locale total, həm kateqoriya availability çıxar. XML row batch-ı, alternates, URL cap, lokallaşdırılmış path və withdrawal davranışını saxla. **Sübut:** index/locale query count, XML range, geri çəkilmiş hekayə testləri və MySQL CI. İllik həcmdə son səhifə vaxtı ayrı benchmark tələb edir.

## LAV-070 · Oxucu sayğacı üçün ayrıca opt-in

**Issue:** [#153](https://github.com/fuadoglu/LavbeEtiraf/issues/153). **Asılılıq:** LAV-042, LAV-063, LAV-064. **Qəbul:** READ-01, READ-02, READ-04.

Sahibin “365 günlük oxucu kukisi” qərarını Codex-ə həvalə etməsi əsasında məxfilik yönümlü opt-in seç: açıq seçimdən əvvəl reader ID/hash yazma. İmtina və geri götürmə yeni ölçməni dayandırsın, əvvəlki reader kukisini təmizləsin, ictimai oxunuşa mane olmasın. Preferensiyanı zəruri first-party cookie-də saxla, cookie notice səhifəsindən dəyişməyə icazə ver, bütün dillərdə məqsəd və müddəti açıq yaz. Global config bütün izləməni söndürə bilsin. **Sübut:** accept/decline/withdraw, preference TTL/secure/HttpOnly, public read və no-row/no-reader-cookie testləri; 17 locale coverage və MySQL CI. Hüquqi operatorun son region baxışı buraxılış qapısıdır.

## LAV-071 · Lentdə cursor/fragment yolunu çıxarmaq

**Issue:** [#155](https://github.com/fuadoglu/LavbeEtiraf/issues/155). **Asılılıq:** LAV-036, LAV-069. **Qəbul:** UI-02, SEO-04, PAG-02.

Nömrəli HTML pagination lent üçün yeganə naviqasiya müqaviləsi olsun. UI-də bağlı olan cursor/fragment endpoint-i, client recovery kodu, snapshot/cache xidməti, yalnız ona aid config/schema/test-ləri çıxar; ümumi keş təmizləmə funksiyasını saxla. `FeedQuery`, sıralama, pagination page-size limitləri, canonical, robots, kateqoriya filter-i və JavaScript-siz davranış toxunulmaz qalsın. **Sübut:** ana/kateqoriya səhifələrində səhifələrarası ayrıq kartlar, query/filter davamlılığı, cursor route-un 404 olması və migration-ların MySQL CI-də keçməsi.

## LAV-072 · Gavalı mürəkkəbi görünüşü

**Issue:** [#157](https://github.com/fuadoglu/LavbeEtiraf/issues/157). **Asılılıq:** LAV-016, LAV-071. **Qəbul:** UI-01, UI-02, LOC-01, UI-28.

“Gavalı mürəkkəbi” editorial dizaynı yeganə və daimi görünüşdür; əvvəlki klassik görünüşə keçid yoxdur. Görünüş seçicisi və onun cihaz yaddaşı çıxarılır. Skelet və əməliyyatlar dəyişmədən başlıq/kart/təsvir ölçüləri, mətn eni, desktop mövzu rail-i, sıralama tabları, detail, yazı və müzakirə formaları vahid editorial vizual pillədə qalır; gündüz/gecə, mobil en, fokus, rəng kontrastı və reduced-motion qorunur. **Qəbul:** UI-01, UI-02, LOC-01, UI-28.

## LAV-077 · Auditdə təsdiqlənmiş etibar və məxfilik qüsurları

**Issue:** [#166](https://github.com/fuadoglu/LavbeEtiraf/issues/166). **Asılılıq:** LAV-007, LAV-008, LAV-011, LAV-042. **Qəbul:** OWN-01, MOD-02, READ-01, UI-25, LOC-06.

Girişdən sonra qonaq sahibliyini yeni sessiyaya daşı, izləməni dayandıranda yalnız seçilmiş etirafı sil, admin axtarışını grant yaratma route-undan ayır. Təkrar eyni faktı idempotent saxla; eyni reporterdən yeni fakt gəldikdə qrupa əlavə et, təhdidi təcili prioritetə qaldır və həll edilmiş qrupu yenidən aç. Qaralamanı yalnız açıq seçimlə 7 gün cihazda saxla, əl ilə silməni və köhnə qaralamanın avtomatik göstərilmədən birdəfəlik bərpasını təmin et. 404 pagination oxunuş sayını artırmasın. **Sübut:** 127 SQLite PHP testi, 21 JavaScript testi, 9 sənəd testi, 17 dil validatoru, frontend build və route cache keçdi. MySQL paralel/migration sınağı yerli mühitdə icra edilməyib; CI nəticəsi PR-da ayrıca yoxlanır.

## LAV-078 · Moderator iş sahəsinin UX və responsiv dizaynı

**Issue:** [#168](https://github.com/fuadoglu/LavbeEtiraf/issues/168). **Asılılıq:** LAV-005, LAV-008, LAV-036, LAV-072. **Qəbul:** UI-29, MOD-01, MOD-02.

Moderatorun bütün səlahiyyətli səhifələrini oxucu üçün dar yazı sütunundan ayır. İş sahəsində sabit bölmə naviqasiyası, mobil açılan menyu, aydın boş vəziyyət, meta məlumatları və qərar formaları olsun. Grant ekranında axtarış və mövcud səlahiyyətlər ayrı səthlərdə, etiraf/şikayət/etiraz baxışında məzmunla qərar sahəsi masaüstündə ayrı sütunlarda, telefonda oxu sırası ilə alt-alta görünür. Giriş və MFA ekranları eyni vizual dilə uyğunlaşır. Oxucu statistikasına razılıq bildirişi şəxsi moderator səhifəsində görünmür. **Sübut:** feature testləri, build, sənəd yoxlaması, 320/390/desktop gündüz/gecə baxışı, üfüqi daşma yoxlaması və CI.

## LAV-079 · Moderator panelindən etiraf əlavə etmək

**Issue:** [#170](https://github.com/fuadoglu/LavbeEtiraf/issues/170). **Asılılıq:** LAV-078, LAV-001, LAV-008. **Qəbul:** UI-30, OWN-01, MOD-01.

Moderator iş sahəsində etiraf yazma bölməsini mövcud yazı forması ilə paylaş. İlkin LAV-079 mərhələsində yazı pending baxışdan keçirdi; LAV-083 heyət üçün bu qərarı birbaşa auditli yayımla əvəz edir. Panel route-u həm oxunuşda, həm göndərişdə aktiv səlahiyyət və qüvvədə olan MFA təsdiqi tələb etsin. Daxil olmuş hesabın etirafı ona bağlansın, qonaq bərpa axını dəyişməsin. Göndərişdən sonra status və növbə keçidləri görünsün. **Sübut:** PHP feature testləri, 17 dil və sənəd yoxlaması, frontend build, mobil/desktop baxışı və MySQL CI.

## LAV-080 · Lokal moderator MFA fasiləsi və forma məsafəsi

**Issue:** [#172](https://github.com/fuadoglu/LavbeEtiraf/issues/172). **Asılılıq:** LAV-005, LAV-078. **Qəbul:** MOD-06, UI-31.

Məhsul sahibinin lokal inkişaf istəyi üçün `APP_ENV=local` və ayrıca açıq `MODERATOR_LOCAL_SKIP_MFA=true` şərtlərini birlikdə tələb et. Şifrə və aktiv səlahiyyət yoxlaması qalır; qeyri-lokal mühitdə config true olsa da MFA məcburidir. Lokal seçim söndürüləndə MFA axını yenidən açılır. MFA formunda kod sahəsi ilə düyməyə ayrıca məsafə ver. **Sübut:** mühit sərhədi və login/route feature testləri, CSS build, 320/390 px baxışı, CI.

## LAV-081 · Moderator yazı formasında dil keçidi

**Issue:** [#174](https://github.com/fuadoglu/LavbeEtiraf/issues/174). **Asılılıq:** LAV-010, LAV-079. **Qəbul:** LOC-07, UI-30.

Moderatorun yeni etiraf yazma GET route-unu təhlükəsiz locale return siyahısına daxil et. Dil dəyişəndə ana səhifə yerinə seçilən dildə eyni forma açılır; POST route-u, xarici ünvan və məxfi URL həmin siyahıya daxil edilmir. Aktiv moderator hesabı, MFA, private/no-store və noindex qaydaları saxlanır. **Sübut:** locale seçimi və moderator feature testləri, sənəd yoxlaması, frontend build və CI.

## LAV-082 · Etiraf üzrə unikal açıq müəllif kodu

**Issue:** [#176](https://github.com/fuadoglu/LavbeEtiraf/issues/176). **Asılılıq:** LAV-004, LAV-079. **Qəbul:** OWN-08, OWN-04.

Bir moderator hesabının yazdığı çoxsaylı etiraflar daxildə həmin hesaba bağlı qalır, oxucuya göstərilən səkkiz simvollu anonim müəllif kodları isə bazada unikal olur. Mövcud duplicate/null kodları yalnız zəruri qeydlərdə migration ilə düzəlt, yeni kodda pre-check və unikal indekslə yarışları qoru, nadir DB kolliziyasında məhdud təkrar cəhd et. Qonaq və moderator eyni göndəriş axınından istifadə edir. **Sübut:** SQLite və MySQL migration/test, 10 etiraf sınağı, sənəd yoxlaması və CI.

## LAV-083 · Admin iş sahəsi və heyətin birbaşa yayımı

**Issue:** [#178](https://github.com/fuadoglu/LavbeEtiraf/issues/178). **Asılılıq:** LAV-005, LAV-079, LAV-082. **Qəbul:** MOD-07, ADV-04, UI-30.

Admin qrantı 17 dilin bütün moderasiya və yazı səlahiyyətini verir; moderator yalnız verilmiş dillərdə işləyir. Heyət etirafı audit və outbox ilə atomik dərc olunur, qonaq pending axını saxlanır. Admin yalnız yoxlanan GA4 və AdSense ID-lərini, qlobal və detal yerləşim açarlarını, ayrıca məzmun uyğunluğunu idarə edir. Hər iki xarici xidmət başlanğıcda söndürülür, ayrı razılıq tələb edir. Faktiki domen, CMP, AdSense hesabı, ads.txt və hüquqi təsdiq olmadan ictimai reklam aktivləşməsi buraxılış qapısında qalır. **Sübut:** PHP/JS, docs, build və MySQL CI.

## LAV-084 · Son məhsul qərarlarını sənədlərdə uzlaşdır

**Issue:** [#180](https://github.com/fuadoglu/LavbeEtiraf/issues/180). **Asılılıq:** LAV-030, LAV-035, LAV-070, LAV-077, LAV-082, LAV-083. **Qəbul:** OWN-04, OWN-08, MOD-07, ADV-03, ADV-04, UI-05, PWA-01, READ-02.

Məhsul sahibinin son qərarlarını işlək kod və qəbul meyarı ilə eyni sözlərlə sənədləşdir: məcburi başlıq, hər etirafa ayrıca unikal müəllif kodu, aktiv `admin/*` qrantının 17 dil səlahiyyəti, heyətin birbaşa auditli yayımı, etiraf altında inline rəy forması və ayrıca fallback, detail üçün `private, no-store`, razılığa bağlı oxunuş sayğacı, statik PWA keşi və footer-dən çıxarılmış operator keçidi. README-nin cari vəziyyətini tamamlanmış tətbiq işlərindən və hələ açıq olan real cihaz, hosting, hüquqi və xarici servis qapılarından ayır. Köhnə iş mərhələlərinin tarixi qeydini cari qayda kimi təqdim etmə. **Sübut:** sənəd validatoru və unittest, uyğun PHP feature testləri, son `origin/main` ilə müqayisə.

## LAV-085 · Ümumi UI auditində təsdiqlənmiş qüsurlar

**Issue:** [#182](https://github.com/fuadoglu/LavbeEtiraf/issues/182). **Asılılıq:** LAV-070, LAV-072. **Qəbul:** UI-14, UI-15, UI-17, UI-20, UI-22, UI-32.

Gavalı mürəkkəbi skeletini saxlayaraq naməlum locale URL-sinin razılıq aktiv olanda da 404 göstərməsini təmin et. Mobil razılıq bildirişini alt naviqasiyanın üstündə, seçimlər və tam izahla görünən saxla ki, ilk etiraf kartı aşağı itələnməsin. 320 px-də sıralama sözlərini bölmədən, ikonları solda və tabları bərabər saxla; uzun mövzu adı ilə tarix kartda eyni yuxarı sətirdən başlasın. Dəstək düyməsinin əlçatan adı görünən yazı və sayı ehtiva etsin, qeydiyyatın giriş keçidi rəngsiz də seçilsin, gecə rejimində aktiv tabın kontrastı AA həddini keçsin. **Sübut:** 404 feature testi, sənəd yoxlaması, frontend build, Chrome-da 320/390/1440 px və axe yoxlaması. Fiziki cihaz yoxlaması ayrıca qalır.

## LAV-088 · Gavalı mürəkkəbi palitrasının yenilənməsi

**Issue:** [#186](https://github.com/fuadoglu/LavbeEtiraf/issues/186). **Asılılıq:** LAV-072, LAV-085. **Qəbul:** UI-20, UI-28.

Gündüz krem və giləmeyvə, gecə gavalı və şaftalı tonları tətbiq edilir. Lent kartının səthi, aktiv seçim, forma sahələri və razılıq bildirişinin sərhədləri eyni palitradan gəlir. Oflayn qabıq və atlas rəngləri yenilənir. Sübut üçün işlək brauzer görünüşündə hər rejim, dar ekran, kontrast və standart testlər yoxlanır.

## LAV-089 · Mövzuya yaxın tövsiyələr və mətn keçidləri

**Issue:** [#188](https://github.com/fuadoglu/LavbeEtiraf/issues/188). **Asılılıq:** LAV-072. **Qəbul:** DISC-01, DISC-02, UI-28.

Kateqoriyaların yaxınlığına əsasən eyni dildə müxtəlif etirafları seç. Yer varsa fərqli bir mövzu təklif et, yeni etiraflara dəstək sıralaması ilə yanaşı hovuzda yer ver. Hovuz dil üzrə keşlənir, public revision hər sorğuda yenidən yoxlanır. Yalnız başlıq adi, altxətli mətn keçidi kimi görünür. Regresiya sınağı yaxın kateqoriyaların sırasını, kəşf yerini və gizlədilmiş namizədin çıxarılmasını yoxlayır.

## LAV-090 · Davamlı oxu və tövsiyələrin yeri

**Issue:** [#190](https://github.com/fuadoglu/LavbeEtiraf/issues/190). **Asılılıq:** LAV-089. **Qəbul:** DISC-01, DISC-02, UI-28.

Tövsiyələr etiraf əməliyyatlarından dərhal sonra göstərilir. Rəylər başlığındakı mətn keçidi birbaşa rəy sahəsinə aparır. Cari sessiyada uyğun oxunmamış seçimlər sırasını qoruyur, oxunmuşlar yalnız seçim çatışmırsa istifadə olunur. Hovuzun kateqoriya müxtəlifliyi, açıq revision yoxlaması və məhdud sessiya yaddaşı qorunur. Eyni kateqoriyada ortaq başlıq sözləri olan namizədə üstünlük verilir.

## LAV-091 · Mobil lentdə ayrıca kateqoriya cərgəsi

**Issue:** [#192](https://github.com/fuadoglu/LavbeEtiraf/issues/192). **Asılılıq:** LAV-085, LAV-088. **Qəbul:** UI-14, UI-17, UI-28, UI-32.

760 px-dək kateqoriya seçimini və üç bərabər sıralama tabını ayrıca tam enli cərgələrdə göstər. Aktiv kateqoriyanın adı və ikonu görünsün, uzun ad sətirə yayılsın. 601–760 px-də ilk razılıq bildirişi də məzmunu aşağı itələməsin. 390×844 px-də ilk kart y≤240 px-dən başlasın. 761 px-dən etibarən kateqoriya sütunu işləsin.

## LAV-092 · Praktik axtarış səhifəsi

**Issue:** [#194](https://github.com/fuadoglu/LavbeEtiraf/issues/194). **Asılılıq:** LAV-068, LAV-088. **Qəbul:** SEARCH-01, UI-28.

İlk axtarışda qısa nümunələr və mövzu keçidləri göstər. Nəticədən sonra sorğu sahədə qalsın və nəticələrin ümumi sayı görünsün. Başlıq uyğunluqları mətn uyğunluqlarından əvvəl gəlsin, hər qrup yenidən köhnəyə sıralansın. Nəticəsiz vəziyyətdə qısa ipucu və mövzu keçidləri, POST səhifələmə, məxfilik və 17 dil qorunur.

## LAV-093 · Dəstəklənənlər və axtarış mövzularının düzülüşü

**Issue:** [#196](https://github.com/fuadoglu/LavbeEtiraf/issues/196). **Asılılıq:** LAV-092. **Qəbul:** DISC-01, SEARCH-01, UI-28.

Dəstəklənənlərdə sessiyadakı açıq etirafların ümumi sayını və ən son dəstəkdən başlayaraq nömrəli siyahını göstər. Boş vəziyyətdə dəstəyin necə verildiyini izah et və oxumağa/axtarışa yol ver. Axtarışda 12 kateqoriyanı bərabər ölçülü xanalara düz, uzun adlar tam görünsün. Cari dil və görünürlük qaydaları saxlanır.

## LAV-094 · Axtarışda uyğun mətn parçası və mövzu filtri

**Issue:** [#198](https://github.com/fuadoglu/LavbeEtiraf/issues/198). **Asılılıq:** LAV-092, LAV-093. **Qəbul:** SEARCH-01, UI-28.

Nəticədə uyğun ifadənin ətrafındakı açıq mətn görünür. Vurğu HTML-ə təhlükəsiz çıxarılır. Mövzu seçimi POST gövdəsi və səhifələmə ilə daşınır, yenidən axtarış birinci səhifədən açılır. Yerli mobil brauzerdə oxu və geri dönüş də yoxlanır.

## LAV-095 · Başlıq ikonlarının vahid görünüşü

**Issue:** [#200](https://github.com/fuadoglu/LavbeEtiraf/issues/200). **Asılılıq:** LAV-088, LAV-094. **Qəbul:** UI-09, UI-28.

Axtarış, dəstək və rejim ikonları eyni şəffaf fonu və ortaq hover/fokus üslubunu istifadə edir. Cari bölmə ikon rəngi və aria-current ilə seçilir. Gündüz və gecə rejimində mobil və masaüstü ölçülərində yoxlanır.

## LAV-096 · Gecə rejimində isti gavalı səthlər

**Issue:** [#202](https://github.com/fuadoglu/LavbeEtiraf/issues/202). **Asılılıq:** LAV-088. **Qəbul:** UI-20, UI-28.

Gecə səthlərində isti gavalı tonu, köməkçi kateqoriya və tövsiyə elementlərində yumşaq vurğu istifadə olunur. Əsas düymə və aktiv seçimlərin rəngi qorunur. Dizayn sistemi, atlas və oflayn palitra uyğunlaşdırılır. Brauzerdə gecə rejiminin əsas səhifələri, kontrast və dar ekran yoxlanır.

## LAV-097 · Baxış, rəy və dəstək göstəriciləri

**Issue:** [#204](https://github.com/fuadoglu/LavbeEtiraf/issues/204). **Asılılıq:** LAV-043, LAV-093. **Qəbul:** UI-12, UI-21, UI-24.

Lent, axtarış və dəstək kartlarında, eləcə də etiraf mətninin altında ortaq ikonlu statistika göstərilir. Əsas rəy sayı təsdiqlənmiş açıq rəyləri əhatə edir və rəy səhifələməsinin ümumi sayı ilə eynidir. Kartlarda sıfırlar gizlənir, etiraf detalında isə üç göstəricinin hamısı görünür.

## LAV-098 · Çoxdilli axtarışa hazırlıq

**Issue:** [#206](https://github.com/fuadoglu/LavbeEtiraf/issues/206). **Asılılıq:** LAV-006, LAV-014. **Qəbul:** SEO-01, SEO-02, SEO-03, SEO-04, SEO-06, SEO-07, SEO-08, SEO-09.

Məzmun dilini yazı formasında seç, zərurət olduqda ilk dərc qərarında düzəlt, sonra URL-ni sabit saxla. Təsdiqlənmiş mətndən metadata yarat, əsas arxiv keçidlərini açıq saxla və [canlı domen keçidini](operations.md) xarici sübutla yoxla.

## LAV-099 · Çoxdilli footer düzülüşü

**Issue:** [#208](https://github.com/fuadoglu/LavbeEtiraf/issues/208). **Asılılıq:** LAV-088. **Qəbul:** UI-33.

Altı hüquqi/məlumat keçidi üçün masaüstündə altı, aralıq ölçüdə üç, mobildə iki sütun ayır. Tam tərcümələri, keçid sırasını və fokus davranışını saxla.

## LAV-100 · Moderasiya axınları və toplu yayım

**Issue:** [#210](https://github.com/fuadoglu/LavbeEtiraf/issues/210). **Asılılıq:** LAV-098. **Qəbul:** MOD-08, MOD-09, MOD-10.

Müəllifə qərar və yeni versiya axını, moderasiya tarixçəsi, kateqoriya təyini, kanonik dil icazəsi və təkrar təsdiqə davamlı toplu CSV yayımı əlavə et. CSV nümunəsini, sahə izahlarını və hazır yazı promptunu idxal qaydasına uyğun göstər. Prompt hesabın icazəli dilini, kateqoriyanı və cari idxal limitini istifadə edir.

## LAV-101 · Heyət iş sahəsi və növbə təyinatı

**Issue:** [#212](https://github.com/fuadoglu/LavbeEtiraf/issues/212). **Asılılıq:** LAV-100. **Qəbul:** UI-34, MOD-11.

Növbə göstəriciləri, birləşdirilmiş filtrlər, auditli iş götürmə, təhlükəli qərarların ayrıca təsdiqi və vahid responsiv heyət görünüşü.

## LAV-102 · Vahid admin forma və düymə görünüşü

**Issue:** [#214](https://github.com/fuadoglu/LavbeEtiraf/issues/214). **Asılılıq:** LAV-101. **Qəbul:** UI-29, UI-35.

Bütün heyət ekranlarında sahə, seçim siyahısı, fayl girişi, checkbox və əməliyyatlar eyni ölçü, boşluq, fokus və xəta qaydasından istifadə edir. Panelin cari naviqasiyası və iş axınları qorunur.

## LAV-103 · Cilalanmış admin və moderator paneli

**Issue:** [#216](https://github.com/fuadoglu/LavbeEtiraf/issues/216). **Asılılıq:** LAV-102. **Qəbul:** UI-29, UI-35, UI-36.

Sol menyu, mobil naviqasiya, növbə göstəriciləri, siyahı kartları və qərar səthləri ortaq vizual iyerarxiyaya uyğunlaşdırılır.

## LAV-104 · Admin hesabı və yığcam heyət menyusu

**Issue:** [#218](https://github.com/fuadoglu/LavbeEtiraf/issues/218). **Asılılıq:** LAV-103. **Qəbul:** MOD-12, UI-37.

Adminin öz hesabı üçün ad, giriş e-poçtu və şifrə idarəsi, həmçinin masaüstü heyət naviqasiyasının yığcamlaşdırılması.

## LAV-105 · Heyət palitrası və yüngül naviqasiya

**Issue:** [#220](https://github.com/fuadoglu/LavbeEtiraf/issues/220). **Asılılıq:** LAV-104. **Qəbul:** UI-37, UI-38.

Heyət paneli oxucu saytının gündüz və gecə palitrasına uyğunlaşdırılır. Masaüstü və mobil eyni naviqasiya ağacından istifadə edir; heyət menyusu aktiv grant məlumatını sorğudan təkrar oxumur.

## LAV-106 · Layihə auditinin P1 və P2 düzəlişləri

**Issue:** [#222](https://github.com/fuadoglu/LavbeEtiraf/issues/222). **Asılılıq:** LAV-105. **Qəbul:** ACC-06, PWA-01, PWA-03, MOD-13, OPS-06, BAS-01.

Şifrə bərpası köhnə hesab sessiyalarını ləğv edir. Yeni şifrələr qeydiyyat, bərpa və heyət hesabında eyni bayt həddinə tabedir. Qaralama qonaq, oxucu hesabı və heyət sahəsi üzrə ayrılır. Dil dəyişməsi və MFA yenilənməsi heyəti yoxlanmış GET ekranına qaytarır. Toplu formanın qayda keçidi altxətli, oflayn mətn isə URL-in dilindədir. Standart test fabrikinin ID-si ictimai marşruta uyğundur və CI PHP formatını yoxlayır. Məhdud təmizləmə və görünürlük jurnalı izolə bərpa ilə yoxlanır. Canlı SEO və faktiki saxlanma təsdiqləri əməliyyat sənədində izlənir.

## LAV-107 · Yekun web və mobil UI cilası

**Issue:** [#224](https://github.com/fuadoglu/LavbeEtiraf/issues/224). **Asılılıq:** LAV-099, LAV-105, LAV-106. **Qəbul:** UI-39.

Razılıq bildirişi açıqkən yazı, axtarış, lent və footer üzərində klaviatura fokusunu görünən saxla. Aralıq ölçüdə başlığın naviqasiyasını, dil seçicisinin cari və fokus vəziyyətlərini, mobil əməliyyat sırasını və yazı formasının ilkin ölçüsünü Gavalı mürəkkəbi dizaynına uyğun cilala.

Yazı, “Mənim”, cihaz etirafları və ayrıca şikayət forması üçün mövcud səhifə başlığı üslubunu ortaq tətbiq et.

“Dəstəklədiklərim” siyahısı təkrar sorğudan sonra cari dəstək vəziyyətini göstərir. Qonaq eyni sessiyada hesaba daxil olduqdan sonra əvvəlki dəstəyini geri götürə bilir. Yazı formasındakı mövzu bələdçisində kateqoriya adları qalın göstərilir.

Yazı formasında ilk seçim toxunuşunda sürüşmə mövqeyini qoru. Qaralama seçimlərini yanaşı göstər. Üst menyudan dil dəyişəndə məzmun dilinin standart seçimini yenilə və formadakı ayrıca dil seçimini qaralama ilə saxla. Paylaşım qaydalarını yazı forması içindən tam mətnli dialoqda aç. “Mənim”də etiraf, rəy, izləmə və bildiriş siyahılarına ayrıca keçid ver. FAV-01 üzrə brauzer tabı ikonunu səhifənin və ya aktiv bölmənin mövcud ikonuna uyğunlaşdır. Ana lentdə seçilmiş sıralama öz ikonunu göstərir. Sıralama parametrsiz ana səhifə və ikon təyin edilməyən səhifələr Lavbe lələyindən istifadə edir.

## LAV-112 · Buraxılış öncəsi P0–P2 audit düzəlişləri

**Issue:** [#234](https://github.com/fuadoglu/LavbeEtiraf/issues/234). **Asılılıq:** LAV-106. **Qəbul:** BAS-01, BAS-02, OPS-07, SEARCH-01, SEARCH-02.

PHP lock faylındakı məlum təhlükəsizlik bildirişləri bağlanır. Main üçün PR və CI nəticələri tələb olunur, asılılıqlar gündəlik yoxlanır. Tətbiq hazırlıq endpoint-ində verilənlər bazasını və sxemi yoxlayır. İctimai axtarış təsdiqli mətn üçün dil üzrə simvol indeksi və konfiqurasiya olunan limit tətbiq edir. **Sübut** Composer və npm auditləri, PHP/JS/sənəd testləri, MySQL və MariaDB, hazırlıq sərhədləri, indeks miqrasiyası və sintetik kataloqda sorğu planı.

## LAV-108 · Çoxdilli toplu etiraf paketləri

**Issue:** [#226](https://github.com/fuadoglu/LavbeEtiraf/issues/226). **Asılılıq:** LAV-100, LAV-107. **Qəbul:** MOD-09.

Bir ümumi say seçilmiş dil və kateqoriyalara bölünür. Bölüşdürmə, uzunluq planı, prompt və CSV nümunəsi 17 dildə göstərilir. Server təsdiqdən əvvəl faktiki sətir sayını, hər cütün bölgüsünü, sahə qaydalarını və təkrarlanan mətnləri yoxlayır. Redaktəyə qayıdanda paket planı saxlanır. Əvvəlki birbaşa CSV idxalı öz sütunlarını və yayım qaydalarını saxlayır.

## LAV-109 · P1–P3 audit tapıntılarının düzəlişi

**Issue:** [#228](https://github.com/fuadoglu/LavbeEtiraf/issues/228). **Asılılıq:** LAV-108. **Qəbul:** MOD-01, MOD-09, MOD-13, LOC-07, OWN-05, DISC-01, SEARCH-01, READ-04.

DB yazma xətası yalnız sabit mesaj və SQLSTATE ilə loglanır. MFA vaxtı bitəndə yoxlanmış toplu önbaxış ilkin müddət və aktiv dil icazələri ilə bərpa olunur. İlkin MFA girişində cəhd limiti tətbiq edilir. Moderatorun interfeys dili və məzmun icazəsi ayrı işləyir. Rəy reaksiyasından sonra cari səhifə və müzakirə, razılıq seçimindən sonra axtarış nəticələri qorunur. Dəstək düyməsinin görünən və əlçatan adları uyğunlaşdırılır. JavaScript yüklənməyəndə heyət paket planını serverdə yeniləyə bilir.

## LAV-110 · Buraxılışdan əvvəl GitHub reposunun təmizlənməsi

**Issue:** [#230](https://github.com/fuadoglu/LavbeEtiraf/issues/230). **Asılılıq:** LAV-109. **Qəbul:** DOC-02, BAS-01.

README-də cari quraşdırma, yoxlama və buraxılış qaydaları saxlanır. Tarixi sınaq sübutları aid olduğu işin altında qalır. Artıq işə qoşulmayan şrift və frontend asılılıqları çıxarılır. Git lokal mühit və SQLite fayllarını nəzərə almır. GitHub məxfi təhlükəsizlik bildirişini və birləşdirilmiş branch-lərin avtomatik təmizlənməsini dəstəkləyir. `main` tarixçəsi force-push və silinmədən qorunur. Keçmiş branch-ləri yalnız birləşmə və cari Git istinadları təsdiqlənəndə təmizlə. **Sübut** təmiz checkout, asılılıq auditləri, Git ignore yoxlaması, GitHub ayarları və CI.

## LAV-113 · Lent və etirafın oxu təcrübəsi

**Issue:** [#236](https://github.com/fuadoglu/LavbeEtiraf/issues/236). **Asılılıq:** LAV-107, LAV-111. **Qəbul:** CAT-01, UI-01, UI-09, UI-12, UI-13, UI-14, UI-17, UI-18, UI-20, UI-28, UI-32, UI-38, UI-39, UI-40.

Lavbe-nin oxucu və heyət ekranlarında ortaq palitra, başlıq pilləsi, kart səthi və forma ölçüləri yenilənir. Ana lentdə ilkin etiraflar razılıq seçimindən qabaq oxuna bilir. Mobil mövzular səhifə ilə birlikdə sürüşür və Escape ilə bağlanır. Yazıdan əvvəl moderator baxışı, açıq dərc və axtarışda görünmə izah edilir. Axtarışda mövzu filtri və mövzulara baxış fərqli etiketlə göstərilir. Qəbul yoxlaması 17 dil, mobil və masaüstü, iki rəng rejimi, klaviatura və ilkin server HTML-ni əhatə edir.

Məhsul sahibinin son qərarına uyğun pastel rəngli xatirə dəftəri üslubu tətbiq edilir. Mövzular masaüstündə solda, hekayələr bir sütunda yerləşir. Başlıqlar Caveat, etiraf mətni Source Serif 4, idarə etiketləri Onest şriftindədir. Əvvəlki ikon ünvanlarında əl işi üslubunda çəkilmiş SVG-lər saxlanır. Yığım onları yoxlayır. Rəng və ölçü qaydaları heyət ekranlarını da əhatə edir. Yazı və oxu ekranı vahid sütun quruluşuna keçir. Kartdakı ayrıca mövzu keçidi sıralamanı saxlayır. Etirafın mənzərə nişanı açıq UUID əsasında seçilir. Kiçik ekranlarda yüngül WebP faylları işlədilir. Aktiv naviqasiya, tabların eyni hündürlüyü və hər iki görünüşdə üfüqi daşma ayrıca yoxlanır.

Daxili səhifələr də eyni dəftər üslubunda hazırlanır. Hesab və şəxsi siyahılarda aktiv bölmə, razılıq seçimləri, rəyin vəziyyəti, müraciət nəticələri və xəta ekranları ayrıca yoxlanır. Nümunə məlumatla hazırlanmış Blade görünüşləri, beş dialoq, yeddi hüquqi səhifə və heyət paneli mobil və masaüstü ölçülərdə sınaqdan keçirilir. Yoxlama üçün həqiqi mətn və giriş məlumatlarından istifadə edilmir.

## LAV-114 · Qeydiyyatsız oxucu, heyət və ölçmə

**Issue:** [#238](https://github.com/fuadoglu/LavbeEtiraf/issues/238). **Asılılıq:** LAV-112, LAV-113. **Qəbul:** OWN-02, OWN-03, OWN-06, OWN-07, OWN-09, OWN-10, ACC-06, MOD-14, PWA-03, LOC-04, ADV-05, SEO-10, OPS-05, OPS-08.

[İcra ardıcıllığı](guest-first.md) bu qərarın əhatəsini göstərir. Əvvəlki mərhələlərdəki oxucu hesabı, izləmə, bildiriş və hesabdan asılı giriş qeydləri tarixçədir. Qüvvədə olan qərar oxucunun yazılarına sessiya, könüllü brauzer yaddaşı və hər yazı üçün ayrıca bərpa kodu ilə girişidir. Hesablar yalnız heyət üçündür.

## LAV-115 · Çoxdilli axtarış və ölkələr üzrə hesabat

**Issue:** [#240](https://github.com/fuadoglu/LavbeEtiraf/issues/240). **Asılılıq:** LAV-114. **Qəbul:** SEO-01, SEO-02, SEO-03, SEO-08, SEO-10, SEO-11, SEO-12, SEO-13, SEO-14.

İlkin HTML və XML-də eyni dil keçidləri, kökdən təqdim edilən dil xəritələri, izləmə parametrləri daşımayan səhifələmə və yalnız açıq versiyadan strukturlaşdırılmış məlumat nəzərdə tutulur. IndexNow dəyişiklikləri toplu göndərir. Google inteqrasiyası üçün [əməliyyat qaydaları](search-automation.md) təqdimat, gündəlik hesabat və limitli yoxlamanı ayırır. Buraxılış sübutları, xarici xidmətlərin qəbul vəziyyəti və həqiqi ziyarətlər ayrıca ölçülür.

## LAV-116 · Heyət növbəsi, gündəlik məzmun planı və AI baxışı

**Issue:** [#242](https://github.com/fuadoglu/LavbeEtiraf/issues/242). **Asılılıq:** LAV-114, LAV-115. **Qəbul:** MOD-15, UI-41, AI-01, AI-02, AI-03, AI-04.

Əvvəlki mərhələlərdə təsvir olunan əl ilə moderasiya əsas rejim olaraq qalır. Məhdud avtomatik təsdiq yalnız yeni etirafın və əsas rəyin ilk versiyasına şamil olunur. Əvvəlcə paneldə qərar və səbəbin uyğunluğu, şikayətin cari baxış müddəti, filtrə qayıdış və CSV önbaxışı yoxlanır. Sonra [AI iş sahəsində](staff-automation.md) mənbə, boş yer və büdcə hesablanır. Uydurma hekayə və müzakirə sualı hazırlamaq, onları yayımlamaq, qonaq yazılarını qiymətləndirmək və təsdiqləmək dörd ayrı icazədir. Hamısı ilkin olaraq bağlıdır. Sınaq məlumatı canlı pilot üçün sübut sayılmır. İctimai yayım, provayder seçiminin təsdiqi və faktiki məlumat ötürülməsi ayrıca operator qərarıdır.

## LAV-117 · Heyət paneli, redaksiya planı və reklam ölçmələri

**Issue:** [#244](https://github.com/fuadoglu/LavbeEtiraf/issues/244). **Asılılıq:** LAV-116. **Qəbul:** UI-42, AI-05, AI-06, ADV-06.

[LAV-119 · Vahid admin və moderator paneli](https://github.com/fuadoglu/LavbeEtiraf/issues/248) bu işin davamıdır. [İş sahəsinin quruluşu](../ui/design-system.md) və UI-35–38, UI-41, UI-42 üzrə yoxlamalar bütün heyət səhifələrini əhatə edir.

Oxucu tərəfdə xatirə dəftəri saxlanır. Heyət üçün ayrıca iş üslubu əvvəlki ortaq palitra və 48 px sahə qərarını əvəz edir. [Yazı planı](staff-automation.md) 17 dilin gündəlik danışığını, mənbəli detalları, süjet və ifadə oxşarlığını, dil və mövzular arasında bölgünü nəzərə alır. OpenAI hazırlığı və istifadəsi açarları göstərmədən izlənir. [GA4 və AdSense](../seo-ads-analytics.md) idarəsində mobil reklam, satıcı təsdiqi və faktiki göstəricilər ayrıdır. Canlı hesablar, razılıq infrastrukturu, dil nümunələri və cihaz sınaqları operatorun buraxılış yoxlamasına qalır.

## LAV-118 · GitHub Actions-da PHP quraşdırması

**Issue:** [#246](https://github.com/fuadoglu/LavbeEtiraf/issues/246). **Asılılıq:** LAV-112. **Qəbul:** BAS-01, BAS-02.

`Application` və `Dependency audit` işlərində Node.js 24 ilə işləyən [setup-php 2.41.0](https://github.com/shivammathur/setup-php/releases/tag/2.41.0) eyni commit SHA-sı ilə sabitlənir. Əvvəlki davranışı saxlamaq üçün `update: 'false'` yalnız PHP quraşdırma addımına tətbiq olunur. Yoxlamada hər iki işin jurnalı və GitHub bildirişləri Node.js 20 xəbərdarlığına görə nəzərdən keçirilir.

## LAV-119 · Vahid heyət paneli

**Issue:** [#248](https://github.com/fuadoglu/LavbeEtiraf/issues/248). **Asılılıq:** LAV-117. **Qəbul:** UI-42.

Heyət panelinin naviqasiyası, başlıqları, formaları və bütün cihaz enlərində iş axını [#249](https://github.com/fuadoglu/LavbeEtiraf/pull/249) ilə birləşdirilib.

## LAV-120 · Buraxılış öncəsi əməliyyat, kəşf və gəlir auditi

**Issue:** [#250](https://github.com/fuadoglu/LavbeEtiraf/issues/250). **Asılılıq:** LAV-115, LAV-116, LAV-117, LAV-118. **Qəbul:** OPS-09, SEO-15, ADV-07, ADV-08, AI-07, MOD-16, DISC-01, DISC-02, DISC-03.

Əvvəl boş dillərin axtarışa çıxmasını, xarici mühitə çıxışı, razılığın geri alınmasını, yayım məlumatlarını və bərpanı yoxla. Sonra idarəetmə, büdcə, ölçmə və reklamı, ardınca planlı nəşr, axtarış, tövsiyə və hesabatı inkişaf etdir. Canlı xidmətlər və hostinq ayrıca qərar tələb edir.

## LAV-127 · Heyətin giriş xətalarından sonra düzgün səhifəyə qayıdış

**Issue:** [#264](https://github.com/fuadoglu/LavbeEtiraf/issues/264). **Asılılıq:** LAV-119. **Qəbul:** MOD-19, PWA-02, UI-31.

Manifest sorğusunu sessiyadan ayır. Yanlış şifrə və koddan sonra [giriş formasını](../moderation-privacy.md) dil və xəta mesajı ilə birlikdə qoru. Hər dilin manifestini yoxla.

## LAV-128 · Admin panelində model və xərc nəzarəti

**Issue:** [#266](https://github.com/fuadoglu/LavbeEtiraf/issues/266). **Asılılıq:** LAV-120. **Qəbul:** AI-09.

[AI idarəetməsi](staff-automation.md) model versiyasını tariflə birlikdə seçir. Sıfır büdcə, dəyişən tarif, köhnəlmiş ayar və əlçatmaz model sınaqları saxta HTTP cavabları ilə aparılır.

## LAV-129 · Yazı modeli və alt mövzu təqvimi

**Issue:** [#268](https://github.com/fuadoglu/LavbeEtiraf/issues/268). **Asılılıq:** LAV-128. **Qəbul:** AI-02, AI-05, AI-10, SEO-17.

[Redaksiya planı](staff-automation.md) mətn yaratma və təhlil xərclərini ayırır. Təqvim bütün dillərdə sınaqdan keçirilir. LAV-130 açıq təqdimatı bütün etiraflar üçün eyniləşdirir. Texniki mənbə yalnız daxili istifadə üçündür.

## LAV-135 · Google yoxlama limiti və müşahidə müddəti

**Issue:** [#280](https://github.com/fuadoglu/LavbeEtiraf/issues/280). **Asılılıq:** LAV-129. **Qəbul:** SEO-20, SEO-10, SEO-12.

[Axtarış avtomatlaşdırması](search-automation.md) ortaq limiti, uğursuz cəhdləri, versiyaya bağlı müşahidəni və gecikən nəticələri izah edir. Testlər sintetikdir. Xidmət hesabı və aktivləşdirmə dəyişmir.

## LAV-130 · Vahid açıq etiraf lenti

**Issue:** [#270](https://github.com/fuadoglu/LavbeEtiraf/issues/270). **Asılılıq:** LAV-129. **Qəbul:** DISC-02, AI-02, AI-05, SEO-17, SEO-18, UI-43.

[Lent](../architecture/feed-contract.md) bütün təsdiqlənmiş etirafları eyni qaydada sıralayır. Texniki məlumat və model daxili auditdə qalır. LAV-202 oxucuya təqdimetmə yolunu bildirir. Köhnə ayrıca lent ana səhifəyə və ya kateqoriyaya yönəlir. Reklam icazəsi ayrıca yoxlanır.

## LAV-121 · Çoxdilli axtarış ifadələri və alt mövzular

**Issue:** [#252](https://github.com/fuadoglu/LavbeEtiraf/issues/252). **Asılılıq:** LAV-120. **Qəbul:** LOC-08, DISC-04, SEO-16, AI-08.

17 dil üçün ölkə üzrə axtarış ifadələrini araşdır, menyu adı ilə SEO başlığını ayır. Sabit 12 kateqoriyanı qoruyaraq onların altında avtomatik alt mövzu seçimi, redaktor düzəlişi və ilk açıq yazıdan oxuma keçidi yarat. Yazısız mövzuları da ideya kimi göstər. İndeksləməyə yalnız kifayət qədər fərqli, açıq yazısı olan səhifələri təklif et. Etiraf və axtarış formalarına könüllü alt mövzu seçimi əlavə et. Yazı seçimində moderator düzəlişini, müəllif seçimini və sonra avtomatik uyğunluğu nəzərə al.

## LAV-208 · Alt mövzu lentinin səhifələməsini və yönləndirməsini uyğunlaşdır

**Issue:** [#423](https://github.com/fuadoglu/LavbeEtiraf/issues/423). **Asılılıq:** LAV-121. **Qəbul:** CF-05, SEO-19, DISC-04.

Alt mövzu səhifəsi hər fərqli mətn üçün cari dildə və həmin mövzuda görünən ən kiçik ID-li etirafı seçir. Sıralama, həftə süzgəci, səhifə sayı və standart ünvana keçid həmin seçimə əsaslanır. Kateqoriya lenti dəyişmir.

## LAV-126 · Yayımlanmış etiraflar və ilk girişdə kuki seçimləri

**Issue:** [#262](https://github.com/fuadoglu/LavbeEtiraf/issues/262). **Asılılıq:** LAV-119, LAV-120. **Qəbul:** MOD-18, UI-42, UI-32, ADV-10, READ-04, SEARCH-01.

Heyət menyusunda [yayımlanmış etirafları](../moderation-privacy.md) ayrıca göstər. Dil icazələrini, son dərcdən başlayan sıralamanı, filtrləri və açıq versiyaya keçidi yoxla.

İlk girişdə oxu statistikası, Google Analytics və Google reklamları üçün [ortaq seçim](../architecture/traffic-and-privacy.md) təklif et. Bildirişin təkrarını, toplu qəbul və imtinanı, fərdi seçimlərin dəyişdirilməsini və axtarışa qayıdışı sına. Reklamın faktiki göstərilməsi ayrıca [buraxılış yoxlaması](operations.md) tələb edir.

## LAV-122 · Kateqoriya başlıqlarında xatirə dəftəri rəsmləri

**Issue:** [#254](https://github.com/fuadoglu/LavbeEtiraf/issues/254). **Asılılıq:** LAV-121. **Qəbul:** UI-43.

12 kateqoriyanın hər birinə [iki fərqli akvarel rəsmi](../ui/illustrations.md) əlavə et. Başlıqda və alt mövzuya keçəndə eyni cüt görünsün. Səhifə yalnız həmin mövzunun rəsmlərini yükləsin. Mətnin, keçidlərin və ana səhifənin mövcud görünüşünü qoru.

## LAV-125 · Admin və moderator üçün giriş təsdiqinin müddəti

**Issue:** [#260](https://github.com/fuadoglu/LavbeEtiraf/issues/260). **Asılılıq:** LAV-005, LAV-083. **Qəbul:** MOD-01, MOD-12, MOD-13, MOD-17, ADV-04, UI-31.

[Heyətin giriş təsdiqini](../moderation-privacy.md) gündəlik işlərdə son uğurlu MFA yoxlamasından 8 saat keçənədək qüvvədə saxla. Sessiyada hərəkət bu vaxtı uzatmasın. Köhnə sessiyalara avtomatik əlavə vaxt vermə. Həssas dəyişikliklər və daimi silmə üçün 5 dəqiqəlik həddi qoru. Avtomatlaşdırmanın təcili dayandırılmasına adi təsdiqlə icazə ver. Müddətlərin sərhədini, icazənin itirilməsini, təsdiqdən sonra təhlükəsiz qayıdışı və 17 dildə göstərilən izahı yoxla.

## LAV-123 · İctimai buraxılış öncəsi yoxlama və düzəlişlər

**Issue:** [#256](https://github.com/fuadoglu/LavbeEtiraf/issues/256). **Asılılıq:** LAV-122. **Qəbul:** UI-40, UI-41, UI-42, MOD-09, MOD-13, MOD-16, DISC-04, READ-01, SEO-15, SEO-16, AI-08, ADV-07, OPS-09, OPS-10.

Oxucunun yazdığı mətni və heyətin sessiya daxilindəki keçidlərini qoru. Axtarış və oxunuş statistikasını dərc vəziyyəti ilə uyğunlaşdır. Birbaşa Google inteqrasiyalarını, AI xərc hədlərini və istehsal sazlamalarını yoxla. [Buraxılış paketini](operations.md) yoxlanmış commit-dən hazırla. İctimai domenə keçidin sübutunu lokal sınaqdan ayrıca saxla.

Toplu planı, CSV-ni, qərar ekranını və növbə filtrini ortaq alt mövzu kataloquna bağla. Köhnə CSV-ləri qoru. Paylaşılan hostinq üçün məşhur etirafların say sorğusunda reytinqi təkrar hesablama. Bədii mətnin olub-olmadığına indekslə bax.

İlkin admin və moderator girişində MFA üçün [yerli QR kod](../moderation-privacy.md) göstər. Google Authenticator ilə skanı, əl ilə girişi və səhifə yeniləndikdə eyni açarın işləməsini yoxla. UI-31 və MOD-01 üzrə yalnız sintetik nümunədən istifadə et.

PWA-02 üzrə domen keçidində köhnə tətbiqin service worker və ikon keşlərini yenilə. CDN üzərindən versiyalı ünvanların buraxılış paketi ilə eyniliyini yoxla.

## LAV-124 · Google Analytics və AdSense üçün ayrı razılıq

**Issue:** [#258](https://github.com/fuadoglu/LavbeEtiraf/issues/258). **Asılılıq:** LAV-123. **Qəbul:** ADV-02, ADV-07, ADV-08, ADV-09, OPS-10.

Cookiebot seçimini saxla. Google rejimində GA4-ü oxucunun ayrıca analitika seçiminə, reklamı isə həm Lavbe-dəki icazəyə, həm də Google-un razılıq nəticəsinə bağla. [İnteqrasiyaları](../seo-ads-analytics.md) ayrı-ayrılıqda işə salmağı və dayandırmağı yoxla. Hesab və domen təsdiqini, real şəbəkə sınağını və reklam göstərimini avtomatik testlərdən ayrı sənədləşdir.

## LAV-133 · Cloudflare üçün lokal uyğunluq sınağı

**Issue:** [#275](https://github.com/fuadoglu/LavbeEtiraf/issues/275). **Asılılıq:** LAV-130. **Qəbul:** CF-01, CF-02, OWN-09, SEO-01, SEARCH-01.

[Qərar](cloudflare/decision.md), [ölçmələr](cloudflare/seo-performance.md), [sınaq vəziyyəti](cloudflare/status.md) və [geri dönüş](cloudflare/runbook.md) alternativ tətbiqin sərhədlərini müəyyən edir. İstehsal Laravel olaraq qalır.

## LAV-134 · Lokal miqrasiya məşqi

**Issue:** [#278](https://github.com/fuadoglu/LavbeEtiraf/issues/278). **Asılılıq:** LAV-133. **Qəbul:** CF-03, CF-02, OWN-09.

[Miqrasiya müqaviləsi](cloudflare/migration.md) yalnız təcrid edilmiş sintetik bazaların sxemini və geri dönüş məşqini əhatə edir.

## LAV-131 · AI istehsalı üzrə audit

**Issue:** [#272](https://github.com/fuadoglu/LavbeEtiraf/issues/272). **Asılılıq:** LAV-130. **Qəbul:** AI-11, AI-12, AI-13, AI-01, AI-05, AI-07, AI-09, AI-10.

[İstehsal qaydaları](staff-automation.md) büdcə, vaxt və dil üzrə keyfiyyət nəzarətini, insan yazılarına görə azalan həcmi və aylıq göstəriciləri təsvir edir. Yoxlamalar yalnız sintetik məlumat və imitasiya edilmiş HTTP cavabları ilə aparılır. Canlı sorğu, ödəniş və aktivləşdirmə bu işə daxil deyil.

## LAV-132 · Lent ünvanları və ictimai kəşf

**Issue:** [#274](https://github.com/fuadoglu/LavbeEtiraf/issues/274). **Asılılıq:** LAV-130. **Qəbul:** SEO-08, SEO-11, SEO-15, SEO-16, SEO-17, SEO-18, SEO-19, FAV-01.

Standart səhifə və sıralama ünvanlarını birləşdir. 17 dildə məzmunun təsdiqi, geri çəkilməsi, bərpası və silinməsinin HTML, xəritə və bildirişlərə təsirini birlikdə sına.

## LAV-136 · SEO dəyişikliklərinin alternativ tətbiqdə yoxlanması

**Issue:** [#282](https://github.com/fuadoglu/LavbeEtiraf/issues/282). **Asılılıq:** LAV-132, LAV-134, LAV-135. **Qəbul:** CF-01, CF-02, CF-03, SEO-19, SEO-20.

Lent, sıralama, yönləndirmə və indeksləmə qaydalarını 17 dildə eyni məlumatla müqayisə et. Yoxlama büdcəsini və yeni müşahidə sütunlarını sxemə daxil et, geri dönüşü təkrar sına.

## LAV-137 · Oxucu tətbiqinin oflayn rejimi və manifesti

**Issue:** [#284](https://github.com/fuadoglu/LavbeEtiraf/issues/284). **Asılılıq:** LAV-136. **Qəbul:** CF-04, PWA-01, PWA-02.

17 manifesti, ikonları, versiyalı faylları, keş yenilənməsini və geriyə keçidi müqayisə et. Oflayn rejimdə şəxsi ekranın və silinmiş yazının mətni görünməməlidir.

## LAV-138 · Oxucu lentinin mövzuları və sıralaması

**Issue:** [#286](https://github.com/fuadoglu/LavbeEtiraf/issues/286). **Asılılıq:** LAV-137. **Qəbul:** CF-04, SEO-19, UI-01, UI-03.

Mövzu siyahısını, illüstrasiyaları, dərc olunmuş alt mövzulara keçidləri, sıralama və mövzu rənglərini eyni tərcümələr və Vite resursları ilə göstər. Keçidləri Laravel cavabı ilə müqayisə et. Mobil klaviatura, fokus və ekran enini yoxla.

## LAV-139 · Oxucu əməliyyatları və şəxsi formalar

**Issue:** [#288](https://github.com/fuadoglu/LavbeEtiraf/issues/288). **Asılılıq:** LAV-138. **Qəbul:** CF-04, CF-06, PWA-03, SEO-19, LOC-01, SEARCH-01, OWN-06, OWN-07, OWN-09, OWN-10, UI-10, MOD-03, ADV-10, READ-04.

Dil seçimi və axtarışda yazılan mətni qoru. Təsdiqlənməmiş versiyaları açıq səthlərdən ayır. İki cihaz, təkrar sorğu, bərpa kodunun rotasiyası, şikayət, rəylər və razılıqla sayılan unikal baxışı sintetik məlumatla sına. [Ölçmələri](cloudflare/seo-performance.md) və [qalan işi](cloudflare/status.md) sənədləşdir.

## LAV-140 · Axtarış xidmətləri və çoxhissəli XML

**Issue:** [#290](https://github.com/fuadoglu/LavbeEtiraf/issues/290). **Asılılıq:** LAV-139. **Qəbul:** CF-05, SEO-01, SEO-06, SEO-08, SEO-09, SEO-12, SEO-19, ADV-04.

17 dilin sabit ünvanlarını, əvvəlki yönləndirmələri, texniki faylları və səhifə başlıqlarını eyni sintetik kataloqda tutuşdur. Son təsdiq, geri çəkmə və silinmə zamanı HTML, axtarış və XML uyğun qalsın. 50 min URL həddində səhifələməni yoxla. Standart sınaq rejimində kənar indekslənməni bağla. [Sınaq nəticələrini](cloudflare/seo-performance.md) qeyd et.

## LAV-142 · Qonaq etirazı və seçilmiş yazının köçürülməsi

**Issue:** [#293](https://github.com/fuadoglu/LavbeEtiraf/issues/293). **Asılılıq:** LAV-140. **Qəbul:** CF-06, MOD-02, OWN-02, OWN-06, OWN-10.

Etirazı son gizlətmə qərarı və təsdiqlənmiş sahib ilə bağla. Köhnə hesabdan yalnız seçilən yazını köçür. Bərpa zamanı əvvəlki sessiyanı, təkrarı və paralel təsdiqləri sına. [Məhdudiyyətlər](cloudflare/status.md) yerli sınaqla istehsal qərarını ayırır.

## LAV-144 · Heyət girişi, dəvət, profil və dil səlahiyyətləri

**Issue:** [#297](https://github.com/fuadoglu/LavbeEtiraf/issues/297). **Asılılıq:** LAV-142. **Qəbul:** CF-07, MOD-07, MOD-12, MOD-19.

Yerli sintetik mühitdə heyət sessiyasını oxucu brauzerinə bağla. Dəvət avtomatik səlahiyyət vermir. MFA, bərpa, təkrar təsdiq, profil, dil icazəsi, audit və son administratorun qorunması paralel sorğularda da işləməlidir. Əlaqə və kodlar kənar xidmətə getmir.

## LAV-145 · Heyətin iş növbəsi və etiraf qərarları

**Issue:** [#298](https://github.com/fuadoglu/LavbeEtiraf/issues/298). **Asılılıq:** LAV-144. **Qəbul:** CF-07, MOD-01, MOD-11, ADV-05.

Moderatorun dil sərhədini, məxfi axtarışı, təyinatı, açıq və gözləyən versiyaları, müəllifə özəl cavabı və məzmunun geri götürülməsini yoxla. Yayımla reklam icazəsi ayrı qərarlardır. Geri qaytarılmayan əməliyyatda aktual MFA və admin rolu tələb olunur.

## LAV-146 · İştirak, şikayət və etiraz üzrə moderasiya

**Issue:** [#301](https://github.com/fuadoglu/LavbeEtiraf/issues/301). **Asılılıq:** LAV-145. **Qəbul:** CF-07, MOD-01, MOD-02, MOD-11.

Rəy, cavab və davamı ayrıca təsdiqlə. Məhdud giriş, sahibliyin yoxlanması, eyni işə ikinci moderator baxışı və gizlədilən məzmunun bərpası lokal sınaqda sübut olunmalıdır.

## LAV-147 · Birbaşa və planlı yayım, toplu idxal

**Issue:** [#303](https://github.com/fuadoglu/LavbeEtiraf/issues/303). **Asılılıq:** LAV-146. **Qəbul:** CF-07, MOD-07, MOD-09.

Dil icazəsini və MFA-nı göndəriş anında təkrar yoxla. Tək və toplu yayım üçün təkrar göndərişdən qorunma, təqvim, vaxtı çatmış yazının dərc edilməsi və ləğv, şifrəli CSV önbaxışı və atomik dərc sınaqları tələb olunur.

## LAV-141 · Axtarış sistemləri üzrə ölçülərin mənbəyi və yoxlanması

**Issue:** [#291](https://github.com/fuadoglu/LavbeEtiraf/issues/291). **Asılılıq:** LAV-135. **Qəbul:** SEO-21, SEO-20, SEO-10, SEO-12, MOD-09, LOC-02.

Bing, Yandex və operatorun yoxladığı CSV qeydlərini mənbə, tarix, sayt və cari açıq versiya ilə bağla. Google və IndexNow nəticələrini ayrı göstər. Admin üçün təzə MFA, təhlükəsiz ixrac, kliklərin və göstərimlərin çəkili cəmi, gündəlik keyfiyyət, prioritet yoxlamalar və 17 dildə kateqoriya əhatəsi tələb olunur. [İş qaydası](search-providers.md).

## LAV-143 · Axtarış buraxılışının ikinci auditi və performans

**Issue:** [#294](https://github.com/fuadoglu/LavbeEtiraf/issues/294). **Asılılıq:** LAV-132, LAV-135, LAV-141. **Qəbul:** SEO-22, SEO-19, SEO-20, SEO-21.

A8 üzrə gecikmiş sitemap cavabı, əhatə hesabı, host, təkrar təqdimat və OAuth səlahiyyətlərini yenidən sına. Sintetik kataloqun ölçüsünü dəyişərək SQL sayını, p50, p95, yaddaş və paralel işi müqayisə et. Mobil ölçməni canlı istifadəçi nəticələrindən ayrı saxla. [Sübut və geri dönüş](seo-verification.md).

## LAV-148 · Axtarış sübutları və reklam ayarları

**Issue:** [#305](https://github.com/fuadoglu/LavbeEtiraf/issues/305). **Asılılıq:** LAV-143, LAV-147. **Qəbul:** CF-07, CF-09, SEO-21, ADV-05.

Lokal Worker-də adminə şirkət parametrləri, reklam uyğunluğu və müşahidə hesabatı ver. Dil və görünürlük sərhədlərini, təhlükəsiz ixracı, idxalın bütövlüyünü, 17 dili, ayrı razılıqları və xarici sorğuların bağlı qalmasını yoxla.

## LAV-149 · Redaksiya avtomatlaşdırmasının lokal sınağı

**Issue:** [#308](https://github.com/fuadoglu/LavbeEtiraf/issues/308). **Asılılıq:** LAV-148. **Qəbul:** CF-07, CF-08, AI-01.

İdarəetmə, dil səlahiyyəti, büdcə, rezervasiya, əvvəlki qərarın yoxlanması, təkrar yayımın qarşısının alınması və vaxtı keçən qaralama ssenarilərini sintetik adapterlə yoxla. Xarici xərc, jurnal və real xidmət istifadəsi olmamalıdır.

## LAV-150 · Planlayıcı, növbə və hazırlıq yoxlamaları

**Issue:** [#310](https://github.com/fuadoglu/LavbeEtiraf/issues/310). **Asılılıq:** LAV-149. **Qəbul:** CF-08, OPS-01, SEO-20, SEO-21.

On iki iş, bir ürək döyüntüsü, icazəsiz icranın rəddi, təkrar çatdırma, dayanmış işin bərpası, yalnız sintetik axtarış adapterləri, saxlanma və mühitə aid giriş məhdudiyyətləri yoxlanır. D1 işin vəziyyətini saxlayır. Növbəyə məxfi mətn, e-poçt və açar yazılmır.

## LAV-151 · Mobil görünüş və şriftlərin yüklənməsi

**Issue:** [#312](https://github.com/fuadoglu/LavbeEtiraf/issues/312). **Asılılıq:** LAV-143, LAV-150. **Qəbul:** CF-09, SEO-22.

Şrift gecikəndə mətnin hərəkətini azalt, dəftər üslubunu saxla. Beş dil, üç səhifə növü, beş təkrar üzrə dəyişiklikdən əvvəl və sonra median və ən zəif nəticəni bildiriş və sınaq reklam yerləri ilə birlikdə müqayisə et.

## LAV-152 · Açıq versiya və unudulmuş cihaz

**Issue:** [#314](https://github.com/fuadoglu/LavbeEtiraf/issues/314). **Asılılıq:** LAV-151. **Qəbul:** CF-05, CF-06, SEO-19.

Təsdiqlənmiş versiyanın yazısı, mətni və görünən müəllif adı ictimai nüsxəyə uyğun gəlməlidir. Gözləyən və ya rədd edilmiş dəyişiklik açıq nəticələrə düşmür. Cihazı unutduqdan sonra əvvəlki brauzer sessiyası ilə şəxsi siyahı, reaksiyalar, saxlanmış sahələr və sahiblik bərpa olunmur.

## LAV-153 · Yük, disk və növbə xərcləri

**Issue:** [#316](https://github.com/fuadoglu/LavbeEtiraf/issues/316). **Asılılıq:** LAV-152. **Qəbul:** CF-10.

Gündəlik planlaşdırmanı lokal D1-də ölç. Bağlı versiyalarla tam 100 minlik sınağı və alternativ indekslərin təsirini müqayisə et. Disk həddi, ilk dolan kvota, gəlir və xəbərdarlıqları sənədləşdir.

## LAV-154 · Yerli qəbul sübutları və geri dönüş

**Issue:** [#318](https://github.com/fuadoglu/LavbeEtiraf/issues/318). **Asılılıq:** LAV-153. **Qəbul:** CF-01, CF-03, CF-11.

Marşrut müqaviləsini ssenari nəticəsindən ayır. İmzalı reklam yoxlaması, ayrıca rəy və bərpa səhifələri üzrə səhv statuslarını uyğunlaşdır. Mühitləri ayır, lokal sınaqda canlı xidmətə çıxış vermə. İşlək Laravel üzərində yeni sintetik etiraf və cihaz hüquqlarının geri dönüşünü, ziddiyyət zamanı imtinanı yoxla.

## LAV-155 · Ayrı D1 bazası ilə qapalı oxu sınağı

**Issue:** [#320](https://github.com/fuadoglu/LavbeEtiraf/issues/320). **Asılılıq:** LAV-154. **Qəbul:** CF-04, CF-05, CF-11.

Sınaq xidmətini yalnız daxili RPC çağırışı ilə aç. 17 dilin lent və etiraf səhifələrini sintetik məlumatla göstər. Yazı, kənar şəbəkə, açıq ünvan, qismən idxal və istifadəçi sessiyalarının ötürülməsini blokla. Lokal ölçmələri və provayderin nəticələrini ayrıca göstər.

## LAV-156 · Qapalı dinamik Cloudflare mühiti

**Issue:** [#322](https://github.com/fuadoglu/LavbeEtiraf/issues/322). **Asılılıq:** LAV-155. **Qəbul:** CF-04, CF-05, CF-06, CF-07, CF-08, CF-10, CF-11.

Sahibin ayrıca tapşırığı ilə [boş D1 bazası və dinamik Worker](cloudflare/workspace.md) qur. İlk admin girişində MFA tələb et. Qonağın yazı, rəy, davam və dəstəyini, moderator təsdiqini, adminin birbaşa, toplu və planlı yayımını ayrıca yoxlama bazasında sına. İstehsal məlumatı, domen dəyişikliyi, ödəniş və xarici göndərişlər həcmin xaricindədir.

## LAV-157 · Cloudflare-də oxucu və heyət səhifələrinin Laravel ilə müqayisəsi

**Issue:** [#324](https://github.com/fuadoglu/LavbeEtiraf/issues/324). **Asılılıq:** LAV-156. **Qəbul:** CF-01, CF-04, CF-05, CF-06, CF-07, CF-08, CF-09, CF-10, CF-11.

[Qapalı mühitdə](cloudflare/workspace.md) 119 marşrutun cavabını və rol üzrə davranışları ayrıca yoxla. Oxucu kartları, səhifələmə, cihaz məxfiliyi, şikayətlər, heyətin yazı və təqvim formaları, növbə, dil və geri keçidlər üzrə fərqləri aradan qaldır. Yazma sınaqlarını ayrıca sintetik bazada apar. Əsas domen, köhnə məlumatlar və ödənişli xidmətlər dəyişmir.

## LAV-158 · Domen və ictimai Cloudflare xidməti

**Issue:** [#326](https://github.com/fuadoglu/LavbeEtiraf/issues/326). **Asılılıq:** LAV-157. **Qəbul:** CF-04, CF-05, CF-06, CF-07, CF-08, CF-09, CF-10, CF-11, CF-12.

[İctimai keçid](cloudflare/production.md) üçün ayrıca Worker qur. Əsas məzmunu, sonrakı dəyişiklikləri, tarixçəni və sayğacları qoru. Şəxsi giriş və administrator səlahiyyəti ayrılır. Pulsuz tarifdən kənara çıxma. Köhnə arxivə toxunma.

## LAV-206 · Worker hazırlıq yoxlamasını açıq oxu sxemi ilə uyğunlaşdır

**Issue:** [#421](https://github.com/fuadoglu/LavbeEtiraf/issues/421). **Asılılıq:** LAV-158. **Qəbul:** OPS-07, CF-12.

Worker `/ready` sorğusu lentin görünürlük şərtini və kartların SQL sorğusunu da yoxlayır. Müəllif sütunu və ya davamlar cədvəli çatışmırsa hər iki iş rejimi 503 qaytarır.

## LAV-159 · Heyət panelində axtarış və gündəlik işlər

**Issue:** [#328](https://github.com/fuadoglu/LavbeEtiraf/issues/328). **Asılılıq:** LAV-158. **Qəbul:** UI-29, UI-35, UI-36, UI-37, UI-38, CF-04, CF-05.

[Cloudflare heyət panelində](cloudflare/production.md) bütün keçidləri, sayğacları, filtrləri və qərarları saxla. Menyuda bölmə axtarışını, növbədən əməliyyata keçidi və uzun səhifələrdə istiqamətlənməni asanlaşdır. 17 dil, hər iki rol, dar ekran, klaviatura və JavaScript-siz ilkin HTML üzrə yoxla.

## LAV-160 · Cloudflare paketinin bərpası və şəxsi brauzerdə MFA

**Issue:** [#330](https://github.com/fuadoglu/LavbeEtiraf/issues/330). **Asılılıq:** LAV-158. **Qəbul:** MOD-17, CF-04, CF-07, CF-12, LOC-01.

[İctimai Worker paketini](cloudflare/production.md) repodan bərpa et və yayım nüsxəsi ilə müqayisə et. Canlı verilənlər və giriş sirləri Git-dən kənarda qalır. Heyətə şəxsi brauzer seçimi ver. Müddətin dəyişməməsini, ləğvi, həssas əməliyyatları, fərqli hesabı və 17 dilin mətnlərini yoxla.

## LAV-161 · Məxfilik, faktiki ölçmə və axtarış sübutu

**Issue:** [#332](https://github.com/fuadoglu/LavbeEtiraf/issues/332). **Asılılıq:** LAV-160. **Qəbul:** CF-07, CF-08, CF-09, CF-12, SEO-12, SEO-13, SEO-14, SEO-20, SEO-21.

Razılığın ləğvini, həssas səhifələrin təcridini və IndexNow limitlərini yoxla. Operator panelində sübut, əhatə, mənbə, gecikmə və səbəb ayrı görünsün. GSC avtomatlaşdırmasını yalnız təsdiqli property və icazə ilə işlət.

## LAV-162 · Standart HTML, canonical URL, sürət və əlçatanlıq

**Issue:** [#333](https://github.com/fuadoglu/LavbeEtiraf/issues/333). **Asılılıq:** LAV-161. **Qəbul:** CF-04, CF-05, CF-09, CF-10, SEO-08, SEO-09, SEO-19, LOC-01.

Standart sənəd rejimini, GET və HEAD normallaşdırmasını, həqiqi 404 cavablarını, 17 dil, klaviatura, mobil, razılıq, həftə keçidi, D1 və səhifə sürətini sına.

## LAV-163 · Məzmun əhatəsi, daxili keçidlər və buraxılış nəzarəti

**Issue:** [#334](https://github.com/fuadoglu/LavbeEtiraf/issues/334). **Asılılıq:** LAV-162. **Qəbul:** CF-05, CF-10, CF-12, SEO-06, SEO-11, SEO-16, SEO-18, SEO-21, SEO-22.

Mövzu həddi, təkrarlar, mənşə, etibarlı tövsiyələr və strukturlaşdırılmış məlumatlar eyni görünürlük qaydasını qorusun. Canlı kodun Git ilə uyğunluğunu yoxla.

## LAV-164 · Razılıqlı oxu, Google hesabatları və köhnə ünvanlar

**Issue:** [#338](https://github.com/fuadoglu/LavbeEtiraf/issues/338). **Asılılıq:** LAV-163. **Qəbul:** ADV-02, ADV-03, ADV-09, CF-05, CF-09, CF-12, SEO-13, SEO-14, SEO-19

Təcrid edilmiş oxu ölçməsini, Google-un saat qurşağı ilə gündəlik axtarış nəticələrini və sübutlu köhnə URL inventarını [buraxılış protokolu](cloudflare/measurement-search.md) ilə yoxla. Google-da qəbul və sonrakı tarama ayrıca təsdiq tələb edir.

## LAV-195 · URL Inspection sorğusunun gözləmə müddəti

**Issue:** [#401](https://github.com/fuadoglu/LavbeEtiraf/issues/401). **Asılılıq:** LAV-164. **Qəbul:** SEO-03, CF-08.

Yalnız Google URL Inspection ünvanına POST sorğusunu 15 saniyəyədək gözlə. Digər xidmətlər üçün 7 saniyə limitini, eyni dövrə üzrə tək cəhdi və uğursuz sorğudan əvvəlki son uğurlu nəticəni qoru.

## LAV-165 · Google resursunun sərhədi və real ölçmənin yoxlanması

**Issue:** [#340](https://github.com/fuadoglu/LavbeEtiraf/issues/340). **Asılılıq:** LAV-164. **Qəbul:** ADV-02, ADV-03, CF-05, CF-09, SEO-13, SEO-19

Ayrıca təsdiqlənən HTTPS resursu üçün Google faylı yalnız öz ünvanında oxunur. Planlayıcı həmin resursdan kənara çıxmır. Google-un cavabı, D1-də müşahidə və GA4 Realtime qəbulu ayrı yoxlanır. Ayrıca Viewer təsdiqi yalnız Lavbe resursuna aiddir. Son yarım saat üzrə saylar təkrar toplanmır, ayar versiyası dəyişəndə əvvəlki nəticə gizlədilir. Sınaq hadisələri, identifikatorlar və məxfi açarlar repoya yazılmır.

## LAV-166 · İtkisiz redaktə və mobil oxu

**Issue:** [#342](https://github.com/fuadoglu/LavbeEtiraf/issues/342). **Asılılıq:** LAV-165. **Qəbul:** UI-03, UI-06, UI-07, UI-08, UI-09, UI-10, UI-11, UI-15, UI-16, UI-17, UI-18, UI-19, UI-24, UI-25, UI-26, UI-27, UI-28, UI-32, UI-39, UI-40, CFG-02, LOC-01, LOC-02, LOC-03, LOC-04, LOC-05, LOC-06, LOC-07, LOC-08, PWA-03, ADV-02, ADV-03.

Yazı səhifəsinə təkrar keçidi, Unicode limitlərini və könüllü qaralamanı sına. Mobil menyu, ilk razılıq, redaktor və müzakirə keçidinin [ölçmələrini](ui-writing-166.md) sintetik lokal mühitdə təkrarla.

## LAV-167 · D1 oxunuşları və aylıq xərc

**Issue:** [#344](https://github.com/fuadoglu/LavbeEtiraf/issues/344). **Asılılıq:** LAV-166. **Qəbul:** CF-02, CF-10, SEO-19.

Sitemap, lent, tövsiyələr, moderasiya, Search Console və IndexNow üçün təkrar oxunuşları azalt. Eyni sintetik məlumatla D1 sətir sərfini [ölç](cloudflare/production.md). Nəticələrin görünürlüğü, səhifələmə, rol sərhədləri, geri çəkilmə və göndərmə qaydalarını sına. Hesab üzrə aylıq proqnozu sintetik ölçülərdən ayrı saxla.

## LAV-168 · Google hesabatları və ilk ziyarət bildirişi

**Issue:** [#346](https://github.com/fuadoglu/LavbeEtiraf/issues/346). **Asılılıq:** LAV-167. **Qəbul:** ADV-02, ADV-03, ADV-09, ADV-10, SEO-13, LOC-01.

İlk girişdə 17 dildə qısa məlumat göstər. Könüllü seçimi, yarımçıq mətni və imtinanı qoru. GA4 hesabatının girişini, reklam xidmətini və hər Search Console işini [ayrıca yoxla](cloudflare/measurement-search.md). Hesab səlahiyyəti ilə oxucunun seçimini ayrı saxla.

## LAV-189 · Reklam yüklənərkən lentin ünvanı və boş yer

**Issue:** [#388](https://github.com/fuadoglu/LavbeEtiraf/issues/388). **Asılılıq:** LAV-168. **Qəbul:** ADV-07, ADV-08, ADV-09.

URL fraqmenti olduqda Worker lentində reklam xidmətini yükləmə. Sorğudan sonra cavab və məzmun gəlməyən yeri yığışdır. Yüklənmiş və optimallaşdırılmış reklam yerini qoru. Reklam icazəsinin geri götürülməsini sintetik sınaqda yoxla.

## LAV-192 · Reklam kukiləri və fərdiləşdirmə seçimi

**Issue:** [#394](https://github.com/fuadoglu/LavbeEtiraf/issues/394). **Asılılıq:** LAV-013. **Qəbul:** ADV-01, LOC-02.

Məxfilik və kuki səhifələrinin ilkin HTML-ində 17 dildə reklam kukiləri, əvvəlki ziyarətlər və Google-da fərdiləşdirməni söndürmək yolu göstərilir. Keçidlər özləri xarici sorğu başlatmır. Kuki səhifəsində ümumi icazə və imtina düymələrinin hansı üç seçimə aid olduğu ayrıca oxu statistikası ayarından fərqləndirilir. Yayım üçün dil və hüquqi baxış ayrıca qalır.

## LAV-169 · Müstəqil server statistikası və Google Consent Mode v2

**Issue:** [#348](https://github.com/fuadoglu/LavbeEtiraf/issues/348). **Asılılıq:** LAV-168. **Qəbul:** ADV-11, ADV-09, ADV-10, LOC-01.

Yalnız açıq HTML cavablarını şəxsiyyətsiz say. Könüllü sayımı, unikal oxunuşu və Google hesabatını ayrıca göstər. Oxucu ayrıca sayğacı söndürüb aça bilsin. Operator xidmətlərin ölkə üzrə əhatəsini müstəqil idarə etsin. [Ölçmə müqaviləsi](cloudflare/measurement-search.md) seçimdən əvvəl kukisiz rejimi, imtinanı, büdcəni və geri dönüşü müəyyən edir.

## LAV-188 · Aktiv oxu müddətinin ölçülməsi

**Issue:** [#387](https://github.com/fuadoglu/LavbeEtiraf/issues/387). **Asılılıq:** LAV-169. **Qəbul:** ADV-02, ADV-06, ADV-11.

Taymerin kiçik gecikmələrində aktiv oxu vaxtını itirmə. Yalnız icazəli etiraf səhifəsində fokusda keçən vaxtı hesabla. [Ölçmə qaydası](cloudflare/measurement-search.md) üzrə bir hərəkətdən sonra 15 saniyəlik oxunu və tövsiyə keçidini sintetik brauzerdə yoxla.

## LAV-170 · GA4 Realtime hesabatının HTTP 429-dan sonra bərpası

**Issue:** [#352](https://github.com/fuadoglu/LavbeEtiraf/issues/352). **Asılılıq:** LAV-169. **Qəbul:** ADV-02.

[Realtime hesabatında](cloudflare/production.md#ga4-realtime-üçün-məhdud-oxu) ardıcıl 429 cavablarından sonra fasiləni mərhələli artır. Google-un göstərdiyi vaxtı və mövcud cəhd həddini qoru. Uğurlu cavabdan sonra adi cədvəli bərpa et. OAuth, Search Console və oxucu seçimləri dəyişmir.

## LAV-171 · Laravel-də iştirak məhdudiyyətlərinin bərpası

**Issue:** [#351](https://github.com/fuadoglu/LavbeEtiraf/issues/351). **Asılılıq:** LAV-106, LAV-120. **Qəbul:** OPS-02, OPS-06, OPS-09, MOD-03, MOD-05.

Etiraf açıq qaldıqda rəy, birbaşa cavab, müəllif cavabı və davamın məhdudiyyətlərini mətnsiz jurnaldan ayrıca bərpa et. [İzolə olunmuş bərpa məşqində](operations.md) köhnə nüsxəni, təkrar icranı, daha yeni qərarı və icazəli məzmunun görünməsini yoxla.

## LAV-172 · Şikayət izahının saxlanma müddəti

**Issue:** [#353](https://github.com/fuadoglu/LavbeEtiraf/issues/353). **Asılılıq:** LAV-146, LAV-158. **Qəbul:** MOD-02, MOD-14, CF-07, OPS-06, LOC-02.

Worker-də [izahın silinməsini](../moderation-privacy.md) qeyd et. Müddətdən əvvəl, təmizləmədən sonra və yeni faktla açılan işdə tarixçəni, dil səlahiyyətini, təkrarı və qərarı yoxla. Saxlanan izahların bütövlük yoxlamasını qoru.

## LAV-173 · Worker asılılıqları və gündəlik audit

**Issue:** [#356](https://github.com/fuadoglu/LavbeEtiraf/issues/356). **Asılılıq:** LAV-112. **Qəbul:** BAS-02.

Composer və hər iki npm ağacı üçün nəticələri ayrıca göstər. Worker sınaqlarında `linkedom` üçün `htmlparser2` versiyası ayrıca seçilir. Birbaşa asılılıq uyğun versiyaya keçəndə bu məhdudiyyəti götürüb təmiz quraşdırma, audit və DOM sınaqlarını təkrarla. Ortaq dil, mövzu, JavaScript və üslub dəyişikliyi də Worker sınaqlarını başlatmalıdır.

## LAV-174 · IndexNow üçün domen üzrə fasilə

**Issue:** [#357](https://github.com/fuadoglu/LavbeEtiraf/issues/357). **Asılılıq:** LAV-169. **Qəbul:** SEO-12, CF-08.

HTTP 429-dan sonra yeni paket əvvəlki fasiləni qısaltmır. Provayderin daha uzun gözləmə tələbi qorunur. Ardıcıl məhdudiyyətlərdə yalnız bir uyğun ünvan sınaqdan keçir. Uğursuz yekun qeydlər avtomatik yenidən göndərilmir.

## LAV-193 · IndexNow cavabı gecikəndə və sınaq uğursuz olanda fasilənin qorunması

**Issue:** [#395](https://github.com/fuadoglu/LavbeEtiraf/issues/395). **Asılılıq:** LAV-174. **Qəbul:** SEO-12, CF-08.

[429 fasiləsini](cloudflare/production.md#indexnow-göndərişinin-bərpası--lav-174) cavabın alındığı andan hesabla. Tək ünvanla yoxlama başlayıbsa yalnız 200 və ya 202 cavabından sonra toplu göndərişə qayıt. Yekun qeydləri yenidən göndərmə.

## LAV-175 · Search Console ölkə hesabatının yenilənməsi

**Issue:** [#359](https://github.com/fuadoglu/LavbeEtiraf/issues/359). **Asılılıq:** LAV-164. **Qəbul:** SEO-14, SEO-21.

Worker-də eyni gün və dil üzrə ölkə bölgüsünü [son uğurlu idxaldan](cloudflare/measurement-search.md) göstər. Ölkənin çıxarılması, boş və natamam cavab, əvvəlki CSV məlumatının qorunması və təkrar uğurlu idxal sintetik provayderlə yoxlanır.

## LAV-194 · Search Console dövrü və cihaz bölgüsünün əhatəsi

**Issue:** [#396](https://github.com/fuadoglu/LavbeEtiraf/issues/396). **Asılılıq:** LAV-175. **Qəbul:** SEO-14, SEO-21.

Search Analytics cavabının formatını hər səhifədə yoxla. Səhv format əvvəlki uğurlu seçməni dəyişməsin. Admin panelində [günlərin və bölgünün əhatəsini](cloudflare/measurement-search.md) resurs, əsas host və seçilmiş dil üzrə ayır. Əlavə Google sorğusu göndərmə.

## LAV-176 · Qaralamanın müddəti və planlaşdırılmış yazının təsdiqi

**Issue:** [#361](https://github.com/fuadoglu/LavbeEtiraf/issues/361). **Asılılıq:** LAV-166. **Qəbul:** PWA-03, LOC-06, MOD-16, LOC-02.

Hər iki tətbiqdə [cihazdakı qaralamanı](../architecture/system.md) 7 gün keçdikdən sonra növbəti istifadədə təmizlə. Laravel-də uğurlu planlaşdırmanın təsdiqini cari göndərişlə əlaqələndir. Fərqli vərəqləri və digər nüsxələrin qorunmasını sintetik mətnlə yoxla.

## LAV-177 · Hüquqi sənədlərdə və 410 səhifəsində dil seçimi

**Issue:** [#362](https://github.com/fuadoglu/LavbeEtiraf/issues/362). **Asılılıq:** LAV-139. **Qəbul:** LOC-06, CF-04, UI-05.

Hər iki tətbiq 17 dildə yeddi hüquqi sənədin açarını qoruyur. Dil seçimində naməlum səhifə, başqa domen və uyğun olmayan yol seçilmiş dilin lentinə aparır. Worker silinmiş yazının 410 ekranında mətn göstərmədən dil formasına CSRF dəyəri verir. Düzgün sorğu 303, etibarsız təsdiq 403 qaytarır.

## LAV-178 · Gündəlik statistikanın saxlanma müddəti

**Issue:** [#364](https://github.com/fuadoglu/LavbeEtiraf/issues/364). **Asılılıq:** LAV-169. **Qəbul:** CF-08, CF-09.

Hər iki sayım söndürüldükdə də 90 günlük saxlanma həddi qüvvədədir. Yazı rejimində cari UTC günü və əvvəlki 89 gün qalır. Yalnız oxu rejimi məlumatı dəyişmir.

## LAV-179 · Birgə buraxılış yoxlaması

**Issue:** [#368](https://github.com/fuadoglu/LavbeEtiraf/issues/368). **Asılılıq:** LAV-170, LAV-171, LAV-172, LAV-173, LAV-174, LAV-175, LAV-176, LAV-177, LAV-178. **Qəbul:** BAS-02, CF-04, CF-07, CF-08, CF-09, ADV-02, PWA-03, SEO-14, LOC-06.

Yuxarıdakı doqquz PR-ın son versiyasını birlikdə yoxla. Əvvəlcə tətbiq matrisi, kilidlər, sənədlər və sintetik Worker sınaqları keçməlidir. Təsdiqli yayımda aktiv versiyanı, statik faylları, D1 bağlantısını, planlayıcını, 17 dili və icazələrin geri götürülməsini tutuşdur. Yeni regional ölçmə və reklam səlahiyyəti verilmir. Geri dönüşdə əvvəlki Worker və statik fayllar birlikdə bərpa edilir. Silinmə müddəti bitmiş məlumatlar geri qaytarılmır.

## LAV-180 · Hədəfi silinmiş şikayət və etirazların baxışı

**Issue:** [#371](https://github.com/fuadoglu/LavbeEtiraf/issues/371). **Asılılıq:** LAV-172. **Qəbul:** MOD-02, MOD-14, OPS-06, CF-07.

Worker və Laravel-də hədəfi əlçatan olmayan [açıq işləri](../moderation-privacy.md) yalnız oxu sorğusu ilə say. Mətnsiz kartı, müstəqil baxışı, səbəbli bağlamanı, təkrar əməliyyatı, saxlanma istisnasını və müddət başa çatdıqdan sonra təmizləməni sintetik məlumatla yoxla.

## LAV-181 · Qonaq göndərişinə cavab çatmadıqda təkrar yoxlama

**Issue:** [#373](https://github.com/fuadoglu/LavbeEtiraf/issues/373). **Asılılıq:** LAV-176. **Qəbul:** OWN-01, CF-06, PWA-03, LOC-06, LOC-02.

Laravel və Worker-də [təkrar göndərişin qaydasını](../architecture/ownership-and-publication.md) tətbiq et. Sintetik 201 cavabını brauzerə çatdırmadan saxla. Yeniləmə, dil dəyişikliyi, paralel cəhd, sahiblik dəyişikliyi və dəyişmiş mətni sına. Bərpa sirrinin təkrarlanmadığını yoxla.

## LAV-204 · Cavabı itmiş qonaq göndərişində cihaz girişini qoru

**Issue:** [#419](https://github.com/fuadoglu/LavbeEtiraf/issues/419). **Asılılıq:** LAV-181. **Qəbul:** OWN-01, OWN-06, CF-06, PWA-03.

İlk 201 cavabını kukilərlə birlikdə itir. Dil dəyişikliyindən sonra dəyişməmiş yazını yenidən yoxla. Cihaz seçimi hər iki cəhddə təsdiqlənibsə, ayrıca yeni sessiya yalnız brauzerə çatmış kuki ilə yazını idarə edə bilir. İmtina və ləğv edilmiş giriş üçün də sınaq apar.

## LAV-182 · Əsas rəylə birlikdə gizlənən cavablar

**Issue:** [#372](https://github.com/fuadoglu/LavbeEtiraf/issues/372). **Asılılıq:** LAV-146, LAV-171. **Qəbul:** MOD-02, MOD-03, MOD-05, LOC-01.

Gizlətmə zamanı gözləyən müəllif cavablarını ləğv et. Bərpadan sonra köhnə təsdiq sorğusu həmin versiyanı yayımlamamalıdır. Cavab sahibinin status səhifəsi, etiraz forması və göndərişi yalnız öz cavabına aid cari qərarı əsas götürür.

## LAV-183 · Cihazı unutma cavabının ölçüsü

**Issue:** [#374](https://github.com/fuadoglu/LavbeEtiraf/issues/374). **Asılılıq:** LAV-179. **Qəbul:** OWN-07.

Laravel-də bir cihazın bütün girişlərini ləğv et. Sorğuda olmayan hər etiraf və rəy üçün kuki silmə başlığı yaratma. 1, 200 və 250 rəy, köhnə giriş, yad sessiya və bərpa ssenarilərini yoxla.

## LAV-184 · Açıq AI etiraflarının maya dəyəri

**Issue:** [#375](https://github.com/fuadoglu/LavbeEtiraf/issues/375). **Asılılıq:** LAV-179. **Qəbul:** AI-12.

Laravel hesabatında aylıq yaradılma xərcini həmin işlərdən açıq qalan unikal AI etiraflarının sayına böl. Gizlətmə, bərpa və silinmə zamanı tarixçəni və xərc cəmlərini qoru.

## LAV-185 · Şəxsi siyahı və müzakirə səhifələri

**Issue:** [#376](https://github.com/fuadoglu/LavbeEtiraf/issues/376). **Asılılıq:** LAV-179. **Qəbul:** CF-04, LOC-06.

Cihaz siyahısında müsbət tam səhifə nömrəsini yalnız bir dəfə qəbul et. Cavab səhifəsini yalnız cari yazının uyğun açıq müzakirəsinə bağla. Düzgün keçidləri saxla.

## LAV-186 · Dildəki hərflər və axtarışın D1 yükü

**Issue:** [#377](https://github.com/fuadoglu/LavbeEtiraf/issues/377). **Asılılıq:** LAV-179. **Qəbul:** SEARCH-01, SEARCH-02, CF-10.

Vurğulama zamanı uyğunluğu indekslə eyni dil qaydasına görə tap. Təhlükəsiz mətni və orijinal simvolları saxla. Mövcud FTS indeksində kiçik nəticəni birbaşa yoxla, böyük siyahıda uyğun dil üzrə tam sayı və sıralamanı qoru. Hədləri ayrıca yoxla.

## LAV-207 · Gizlədilmiş və geri çəkilmiş mətnləri D1 axtarış indeksindən çıxar

**Issue:** [#422](https://github.com/fuadoglu/LavbeEtiraf/issues/422). **Asılılıq:** LAV-186. **Qəbul:** SEARCH-02, CF-02, CF-05.

`0037_public_search.sql` köhnə axtarış indeksini görünürlük qaydasına görə yenidən qurur. Etiraf və ya versiya dəyişəndə gizli, geri çəkilmiş, silinmiş və təsdiqlənməmiş mətnlər üzrə uyğunluqlar çıxarılır. Nəticə sayı və sırası indekssiz sorğu ilə tutuşdurulur.

## LAV-187 · Audit düzəlişlərinin birgə yoxlanması

**Issue:** [#382](https://github.com/fuadoglu/LavbeEtiraf/issues/382). **Asılılıq:** LAV-180, LAV-181, LAV-182, LAV-183, LAV-184, LAV-185, LAV-186. **Qəbul:** OWN-01, OWN-07, MOD-02, MOD-05, MOD-14, CF-04, CF-06, CF-10, PWA-03, AI-12, SEARCH-01, SEARCH-02.

Şikayət və etiraz üçün mətnsiz iş kartı, göndərişin təkrarı, rəy cavabları, cihaz girişləri, maya dəyəri, səhifələmə və axtarışı birgə yoxla. Yeddi işin sınaqlarını və məxfilik sərhədlərini qoru. [0036 qaydası](cloudflare/production.md) üzrə əvvəlcə yerli D1-də gizli rəyə bağlı gözləyən müəllif cavablarının ləğvini, yeni triggeri və hazır olma yoxlamasını sına. Canlı keçid üçün sahibin qərarı ayrıca olmalıdır. Reklam və ölçmə icazələrini dəyişmə.

## LAV-190 · GA4 Realtime kvota xətasının səbəbi

**Issue:** [#391](https://github.com/fuadoglu/LavbeEtiraf/issues/391). **Asılılıq:** LAV-170. **Qəbul:** ADV-02.

[Realtime hesabatında](cloudflare/production.md#ga4-realtime-üçün-məhdud-oxu) HTTP 429 üçün yalnız tanınmış səbəb və kvota növünü göstər. Əvvəlki uğurlu hesabatın qalığını ayrıca saxla. Cavabın məzmununu oxumaq mümkün olmadıqda da HTTP statusunu və növbəti cəhd vaxtını qoru.

## LAV-191 · GA4 Realtime sorğularında tam gözləmə müddəti

**Issue:** [#392](https://github.com/fuadoglu/LavbeEtiraf/issues/392). **Asılılıq:** LAV-170, LAV-190. **Qəbul:** ADV-02.

[Realtime sorğusunun](cloudflare/production.md#ga4-realtime-üçün-məhdud-oxu) HTTP 429 cavabından sonra gözləmə müddətini cavabın alındığı andan hesabla. Eyni ölçmə kodu üçün ayar dəyişikliyi müddəti qısaltmır və ardıcıllığı pozmur. Yeni versiyaya köhnə nəticə və xəta məlumatları daşınmır.

## LAV-198 · Naşir və redaksiya səhifələri

**Issue:** [#407](https://github.com/fuadoglu/LavbeEtiraf/issues/407). **Asılılıq:** LAV-099. **Qəbul:** UI-33, UI-44.

Qonaq alt menyuda Haqqımızda, Əlaqə və Redaksiya siyasətini 17 dildə tapa bilir. Mövcud altı hüquqi keçid və operatorun ayrıca ünvanı qorunur. Əlaqə səhifəsi şikayəti müvafiq yazıya, məlumat sorğusunu açıq məxfilik kanalına yönəldir. Redaksiya siyasəti materialın mənbəyini, moderator qərarının həddini, düzəlişi və geri götürməni izah edir. Bu iş reklamı və avtomatlaşdırmanı aktivləşdirmir. Yekun dil baxışını məhsul sahibi keçirir.

## LAV-199 · Mövzu sayları və nəticəsiz axtarış

**Issue:** [#409](https://github.com/fuadoglu/LavbeEtiraf/issues/409). **Asılılıq:** LAV-198. **Qəbul:** UI-45, UI-46, SEARCH-01, SEARCH-02, DISC-04, CF-04, CF-10.

17 dildə əsas lentdə hər mövzunun neçə açıq yazısı olduğunu göstər. Az yazılı kateqoriyadan geniş lentə keçid ver. Nəticəsiz axtarışda uyğun mövzu və məlum alternativ yazılış təklif et. Mövcud sıralama, axtarışın məxfiliyi, səhifələmə, indeksləmə meyarı və reklam ayarları qorunur. Laravel və Worker üçün ilkin HTML, mobil görünüş və D1 oxu həddi yoxlanır.

## LAV-202 · Etirafın təqdim edilmə yolu

**Issue:** [#414](https://github.com/fuadoglu/LavbeEtiraf/issues/414). **Asılılıq:** LAV-130, LAV-198. **Qəbul:** UI-48, AI-02, AI-05, SEO-17.

Lent kartında və etiraf səhifəsində imzanı saxla, mənbə haqqında təsdiqlənən məlumatı ayrıca göstər. Qeyd 17 dilə uyğun olmalı və etiraf səhifəsindən həmin dildə redaksiya siyasətinə keçid verməlidir. Keçmiş qeydlərin müəllifini təxmin etmə.

## LAV-203 · Mobil ekranda mənbə qeydinin yeri

**Issue:** [#417](https://github.com/fuadoglu/LavbeEtiraf/issues/417). **Asılılıq:** LAV-202. **Qəbul:** UI-48, UI-39.

Mobil lentdə mənbə qeydini imza və kateqoriyanın altında ayrıca sətirdə göstər. Fərdi səhifədə imzanı və tarixi birlikdə ortala, redaksiya keçidinin toxunma sahəsini genişləndir. 17 dildə ilkin HTML və geniş ekran görünüşü qorunsun.

## LAV-200 · Rəy və cavab formalarında 18 yaş tələbi

**Issue:** [#411](https://github.com/fuadoglu/LavbeEtiraf/issues/411). **Asılılıq:** LAV-199. **Qəbul:** UI-47, UI-10, UI-27, CF-04.

17 dildə rəy və cavab sahələrinin yanında 18 yaş həddini göstər. İstifadə şərtlərinə və icma qaydalarına keçidlər yazılmış mətni qoruyur. Bildiriş ilkin HTML-də gəlir və xəta zamanı sahə ilə əlaqəsini saxlayır. Açıq oxu, könüllü cihaz yaddaşı, moderasiya və məlumatların saxlanması dəyişmir.

## LAV-201 · Google Discover hesabatı

**Issue:** [#413](https://github.com/fuadoglu/LavbeEtiraf/issues/413). **Asılılıq:** LAV-194. **Qəbul:** SEO-23, SEO-10.

Səlahiyyətli Search Console resursunda Google Discover üçün ayrıca 28 günlük hesabat göstər. Yalnız yekun tarix, klik və göstərim məlumatlarını qəbul et. Çatışmayan günləri sıfırla doldurma. Adi axtarış, URL Inspection, GA4 və digər hesabatların məzmununu dəyişmə.

## LAV-209 · Discover gözləmə vaxtını və Search Console hesabatının bütövlüyünü qoru

**Issue:** [#424](https://github.com/fuadoglu/LavbeEtiraf/issues/424). **Asılılıq:** LAV-201. **Qəbul:** SEO-14, SEO-21, SEO-23, CF-08.

Discover provayderin bildirdiyi təkrar sorğu vaxtını 24 saatla məhdudlaşdırmır. Veb hesabatında istənilən səhifənin HTTP 200 cavabında `error` varsa son uğurlu məlumat və vaxt saxlanır. Sınaqlar saxta saat və lokal provayderlə aparılır.

## LAV-211 · Redaksiya arxivinin D1 oxunuşlarını azalt

**Issue:** [#432](https://github.com/fuadoglu/LavbeEtiraf/issues/432). **Asılılıq:** LAV-167, LAV-207. **Qəbul:** CF-02, CF-10.

[Arxiv oxunuşunda](cloudflare/production.md) son açıq açardan davam et. Cari təsdiq və nəşr vaxtını qoru, sonda say, sıra və versiyaları tutuşdur. Canlı və sintetik göstəriciləri ayrı saxla.

## LAV-210 · Axtarış formasında Unicode həddini qoru

**Issue:** [#431](https://github.com/fuadoglu/LavbeEtiraf/issues/431). **Asılılıq:** LAV-186. **Qəbul:** SEARCH-01, SEARCH-02.

Worker və Blade formalarında 120 kod nöqtəsinə qədər sorğunu itkisiz qəbul et. Chromium və WebKit-də JavaScript ilə və onsuz sərhədləri yoxla.

## LAV-212 · Axtarış önbaxışında qrafemləri qoru

**Issue:** [#433](https://github.com/fuadoglu/LavbeEtiraf/issues/433). **Asılılıq:** LAV-186. **Qəbul:** SEARCH-02.

Worker və Laravel-də önbaxışın hər iki kənarında birləşən işarələri və emojiləri bütöv saxla. Uyğun söz və ilkin yazılış dəyişməsin.

## LAV-213 · P1 · Qaralama idarələrini yalnız saxlama işləyəndə aktivləşdir

**Issue:** [#437](https://github.com/fuadoglu/LavbeEtiraf/issues/437). **Asılılıq:** LAV-204. **Qəbul:** PWA-03, UI-39.

Skript və yaddaş hazır olmayanda işləməyən seçim və düymə aktiv görünməsin. Mətn itirilməsin, adi göndəriş mümkün qalsın. Saxlama yalnız uğurlu yazıdan sonra təsdiqlənsin. Yeni tab, silmə və yaddaş xətası sınaqdan keçsin.

## LAV-214 · P1 · Gecikmiş axtarış cavabı yeni mətni silməsin

**Issue:** [#438](https://github.com/fuadoglu/LavbeEtiraf/issues/438). **Asılılıq:** LAV-210. **Qəbul:** SEARCH-01, UI-03.

Yeni giriş və ya filtr dəyişikliyi köhnə cavabı etibarsız etsin. Mətn, seçim, kursor və fokus qorunsun. Təkrar axtarış və səhifələmə işləsin.

## LAV-215 · P1 · İri şriftlə dar ekranda oxucu menyusunu əlçatan saxla

**Issue:** [#439](https://github.com/fuadoglu/LavbeEtiraf/issues/439). **Asılılıq:** LAV-151. **Qəbul:** UI-39, UI-03.

17 dildə lent, axtarış, yazı və “Mənim” ekranlarında iri şriftlə üfüqi daşma olmasın. İdarələr və fokus əlçatan qalsın. Standart şrift, gündüz və gecə görünüşü qorunsun.

## LAV-216 · P2 · Yazı xətasını səhv sahənin yanında göstər

**Issue:** [#440](https://github.com/fuadoglu/LavbeEtiraf/issues/440). **Asılılıq:** LAV-204. **Qəbul:** UI-27, UI-03.

Xəta müvafiq sahəyə proqramla bağlansın, sahənin yanında oxunsun və düzəlişdə təmizlənsin. Saxlama statusu və sayğac işləsin, ilkin HTML və skriptsiz forma qorunsun.

## LAV-217 · P2 · Axtarış xətasında ikinci avtomatik POST-u dayandır

**Issue:** [#441](https://github.com/fuadoglu/LavbeEtiraf/issues/441). **Asılılıq:** LAV-210. **Qəbul:** SEARCH-01, SEARCH-02.

Uğursuz sorğu avtomatik təkrarlanmasın. Mətn və filtr saxlanılsın, əlçatan bildiriş olsun, istifadəçi yenidən cəhd edə bilsin. JavaScript olmadan forma işləsin.

## LAV-218 · P2 · Skriptsiz dil seçimində yanlış göndərişi aradan qaldır

**Issue:** [#442](https://github.com/fuadoglu/LavbeEtiraf/issues/442). **Asılılıq:** LAV-151. **Qəbul:** UI-27, LOC-01.

Filtr yalnız davranışı hazır olanda görünsün. 17 dil klaviatura ilə və skriptsiz birbaşa seçilsin. Skriptlə tək nəticə, çox nəticə, boş nəticə və Escape yoxlanılsın.

## LAV-219 · P2 · Axtarışda 120 simvol həddini və aşımı izah et

**Issue:** [#443](https://github.com/fuadoglu/LavbeEtiraf/issues/443). **Asılılıq:** LAV-210. **Qəbul:** SEARCH-01, CFG-02.

17 dildə hədd konfiqurasiyadan göstərilsin. Aşım miqdarı bildirilsin və düzəlişdə silinsin. 120 və 121 Unicode kod nöqtəsi, emoji, kənar boşluqlar, JavaScript ilə və onsuz sınaqdan keçsin.

## LAV-220 · P2 · Təsdiqdə açıq imzanı və bərpa addımını aydınlaşdır

**Issue:** [#444](https://github.com/fuadoglu/LavbeEtiraf/issues/444). **Asılılıq:** LAV-204. **Qəbul:** OWN-01, UI-25.

Adı təkrar göstərmədən dərcdə hansı imzanın görünəcəyini 17 dildə izah et. Bərpa addımı keçiddən əvvəl gəlsin. Kopyalama yalnız açıq əmrlə başlasın, əl ilə köçürmə işləsin. Kod URL, keş, jurnal və ya əlavə yaddaşa çıxmasın.
