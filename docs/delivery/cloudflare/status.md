# CF-01 və CF-02 · Sınaq vəziyyəti

İstinad [831d3c3](https://github.com/fuadoglu/LavbeEtiraf/commit/831d3c36c6d1958c5db7763af5af0c1f55901ce6). İş [#275](https://github.com/fuadoglu/LavbeEtiraf/issues/275). [Qərar](decision.md), [test təlimatı](../../../cloudflare/README.md), [ölçülər](seo-performance.md), [geri dönüş](runbook.md).

| Yoxlama | Vəziyyət | Sübut və sərhəd |
|---|---|---|
| CF-01 | PASS | [İnventar](inventory.json) 54 GET, 55 POST, bir qarışıq tərif, 115 Artisan marşrutu, 117 Blade, 62 miqrasiya, 12 planlı iş və heartbeat |
| İstinad tətbiqi | PASS | composer test ilə SQLite 486 test, 90 666 təsdiq. python3 scripts/check_local_release.py ilə MariaDB 12 test, 138 təsdiq, paralel 36 GET, iki göndəriş, cron, bərpa və yenidən tətbiq |
| CF-02 lokal funksiyalar | PASS | 389 Vitest testi, o cümlədən 382 HTTP müqayisəsi, giriş sərhədi, 85 JS-siz görünüş, hədd, müəlliflik və paralellik |
| Axtarış | PASS | npm run bench ilə 1 071 sorğu və 11 781 fraqment, tam sıra və ilk səhifə |
| Müəlliflik | PASS | Laravel formatlı sintetik cihaz və müəllif kukiləri, iki sessiya, Origin, CSRF, beş rəqabətli bərpa, köhnə icazələrin ləğvi, geri çəkmə |
| Paralellik | PASS | Lokal D1 üzərində 10 dövr, 6 qrup, hərəsində 20 çağırış. Təsdiq, planlı yayım, reaksiya, eyni və fərqli rezervlər, təkrar hadisə. Uğursuz batch bütöv geri qaytarılır |
| Tutum | PASS | İki sorğu optimallaşdırması və təkrar ölçmə. Local workerd, istehsal ölçüləri açıqdır |
| Cloudflare staging, real CPU və disk | BLOCKED | Resurs yaratmağa ayrıca icazə verilməyib |
| Tam keçid | NOT RUN | Real məlumat, DNS, yayımlama, xarici xidmət və ödəniş dəyişdirilməyib |

[Paritet matrisi](parity.csv) 116 metod və yol göstərir. GET üçün HEAD ayrıca sayılmır. Status, yönləndirmə, cookie adları, keş və DB təsiri Laravel-də boş qonaq sorğusunun müşahidəsidir. Rol sütunu tələb olunan girişi bildirir. 8 HTTP və 3 sahiblik sətri qismən sınaqdan keçib. Manifestin 17 cavabı tam müqayisə edilib. 12/116 sətrə toxunulub (10,3%). Yalnız manifest üzrə cavab, giriş və keş müqayisəsi bağlanıb (1/116). Qalan 104 sətrə NOT RUN verilib.

Test sxeminin məhdudiyyətlərinə bir XML hissəsi, dil başına 1 000 yazı, qısa mətnlər, məhdud yazma davranışı daxildir. Bütün açıq ünvanlar, uzun mətn, düzəliş və davam, real MFA və sessiya keçidi ayrıca sınaq tələb edir. Staging və production bağlıdır.

## SEO ilə birlikdə yoxlama

[İnteqrasiya #282](https://github.com/fuadoglu/LavbeEtiraf/issues/282) üçün [LAV-132 f9b9b4c](https://github.com/fuadoglu/LavbeEtiraf/pull/276), [LAV-135 98a6333](https://github.com/fuadoglu/LavbeEtiraf/pull/281) və [LAV-134 fcf1dd3](https://github.com/fuadoglu/LavbeEtiraf/pull/279) bir iş ağacında sınaqdan keçir. İstinad versiyasına bir miqrasiya, dörd sütun, bir tranzaksiya və bir sətir kilidi əlavə edilib. 17 dildə hərəsi doqquz əlavə sorğu ilə yoxlanan lent yenilikləri həftəlik və populyar sıralamanı da əhatə edir.

## CF-03

[İlkin versiya ef9b932](https://github.com/fuadoglu/LavbeEtiraf/pull/277) təmiz checkout-da və altı CI yoxlamasında keçdi. [Lokal keçid məşqi](migration.md) üzrə təcrid olunmuş sxem, checkpoint, təkrar idxal, delta və yeni yazının geriyə tətbiqi yoxlandı. İctimai keçid və real məlumat ixracı bağlıdır. İdxal sxemindən 95 SSR, axtarış və XML sorğusu keçdi. Növbəti addım CF-04 oxucu interfeysi və PWA-dır.

İnteqrasiya yoxlamasında composer test ilə 496 test və 95 017 təsdiq, MariaDB-də 13 test və 144 təsdiq, 61 JavaScript və 14 sənəd testi keçdi. Tətbiqin yığımı, Pint, sənəd yoxlaması, geri dönüş və təkrar tətbiq də keçdi. Qarışıq sınağın ilk keçidində boş kateqoriya üçün 404 gözləntisi səhv idi. Laravel-də həmin səhifənin 200 və noindex saxladığı ayrıca yoxlanıldı. Boş alt mövzu üçün 404 tələbi qüvvədədir.

## CF-04 üzrə ilk mərhələ

[Birgə yoxlamanın 322ca95 versiyası](https://github.com/fuadoglu/LavbeEtiraf/pull/283) GitHub-da altı yoxlamadan keçdi. [Oflayn rejim #284](https://github.com/fuadoglu/LavbeEtiraf/issues/284) üçün 17 manifest, 85 JS-siz görünüş və Chromium-da xidmət işçisinin yenilənməsi və geri dönüşü yoxlanır. Digər tətbiqin keşi qalır. Köhnə versiya üçün sintetik versiya açarı və eyni statik qabıq işlədilir. Müqayisə tarixi production versiyasının tam surəti ilə aparılmayıb.

- PASS — Laravel ilə JSON, HTTP statusu, keş müddəti, kukisiz cavab, icon və manifest ünvanları. Mənbə aktivlərin ötürülməsi, silinmiş yazı üçün lokal mətnlə 410, oflayn rejimdə yalnız ümumi səhifə. Şəxsi ekranları və formaları lokal test serveri simulyasiya edir. İlk sınaqda boş 410 Chromium-un daxili xəta səhifəsini göstərirdi. İkinci sınaqda aktivləşmə tamamlanmadan keş yoxlanırdı. Hər iki düzəlişdən sonra sınaq üç ardıcıl dəfə keçdi.
- NOT RUN — bütün Blade komponentlərinin vizual uyğunluğu, mobil Safari, hesabdan asılı olmayan cihaz idarəsi, qaralama və real formalar. Mövzu naviqasiyasının növbəti sınağı aşağıdadır.
- BLOCKED — real staging və provayder sərfi. Mövcud xərc cədvəlində statik faylların Worker çağırışı yaratmadığı fərz edilir. Yerli təhlükəsizlik sınağında bütün fayllar Worker-dən keçir. Bu qaydanı staging-də saxlayarkən statik sorğular ayrıca ölçülüb modelə daxil edilməlidir.

## CF-04 üzrə oxucu lenti

[7426e34](https://github.com/fuadoglu/LavbeEtiraf/pull/285) GitHub-da altı yoxlamadan keçdi. [LAV-138](https://github.com/fuadoglu/LavbeEtiraf/issues/286) tərkibində naviqasiya, 24 illüstrasiya, klaviatura, mövzu və rejim seçimi üzrə [131 brauzer görünüşü](seo-performance.md) yoxlanıb. Əlavə SQL sorğusu və statik fayllar üçün iki fərqli [xərc ssenarisi](decision.md) qeyd olunub. Əhatə 12 marşrut daxilində genişləndiyi üçün metod və yol sayı dəyişmir.

Növbəti mərhələ CF-04 daxilində dil keçidi, tam oxu kartları, axtarış və detal axınları, tövsiyələr, şərhlər, paylaşma, cihaz yaddaşı və qaralamadır. Bütün bunlar və CF-05–CF-09 tam bağlanmadan, real staging ölçülmədən canlı keçidə icazə verilmir.
