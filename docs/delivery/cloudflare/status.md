# CF-01 və CF-02 · Sınaq vəziyyəti

İstinad [831d3c3](https://github.com/fuadoglu/LavbeEtiraf/commit/831d3c36c6d1958c5db7763af5af0c1f55901ce6). İş [#275](https://github.com/fuadoglu/LavbeEtiraf/issues/275). [Qərar](decision.md), [test təlimatı](../../../cloudflare/README.md), [ölçülər](seo-performance.md), [geri dönüş](runbook.md).

| Yoxlama | Vəziyyət | Sübut və sərhəd |
|---|---|---|
| CF-01 | PASS | [İnventar](inventory.json) 54 GET, 55 POST, bir qarışıq tərif, 115 Artisan marşrutu, 117 Blade, 62 miqrasiya, 12 planlı iş və heartbeat |
| İstinad tətbiqi | PASS | composer test ilə SQLite 486 test, 90 666 təsdiq. python3 scripts/check_local_release.py ilə MariaDB 12 test, 138 təsdiq, paralel 36 GET, iki göndəriş, cron, bərpa və yenidən tətbiq |
| CF-02 lokal funksiyalar | PASS | 371 Vitest testi, o cümlədən 365 HTTP müqayisəsi, giriş sərhədi, 85 JS-siz görünüş, hədd, müəlliflik və paralellik |
| Axtarış | PASS | npm run bench ilə 1 071 sorğu və 11 781 fraqment, tam sıra və ilk səhifə |
| Müəlliflik | PASS | Laravel formatlı sintetik cihaz və müəllif kukiləri, iki sessiya, Origin, CSRF, beş rəqabətli bərpa, köhnə icazələrin ləğvi, geri çəkmə |
| Paralellik | PASS | Lokal D1 üzərində 10 dövr, 6 qrup, hərəsində 20 çağırış. Təsdiq, planlı yayım, reaksiya, eyni və fərqli rezervlər, təkrar hadisə. Uğursuz batch bütöv geri qaytarılır |
| Tutum | PASS | İki sorğu optimallaşdırması və təkrar ölçmə. Local workerd, istehsal ölçüləri açıqdır |
| Cloudflare staging, real CPU və disk | BLOCKED | Resurs yaratmağa ayrıca icazə verilməyib |
| Tam keçid | NOT RUN | Real məlumat, DNS, yayımlama, xarici xidmət və ödəniş dəyişdirilməyib |

[Paritet matrisi](parity.csv) 116 metod və yol göstərir. GET üçün HEAD ayrıca sayılmır. Status, yönləndirmə, cookie adları, keş və DB təsiri Laravel-də boş qonaq sorğusunun müşahidəsidir. Rol sütunu tələb olunan girişi bildirir. 8 HTTP və 3 sahiblik sətri qismən sınaqdan keçib. 11/116 sətrə toxunulub (9,5%). Tam ssenari, bütün rol, forma, UI və keş şərtləri ilə bağlanmış sətir sayı 0/116-dır. Qalan 105 sətrə NOT RUN verilib.

Test sxeminin məhdudiyyətlərinə bir XML hissəsi, dil başına 1 000 yazı, qısa mətnlər, məhdud yazma davranışı daxildir. Bütün açıq ünvanlar, uzun mətn, düzəliş və davam, real MFA və sessiya keçidi ayrıca sınaq tələb edir. Staging və production bağlıdır.

## SEO ilə birlikdə yoxlama

[İnteqrasiya #282](https://github.com/fuadoglu/LavbeEtiraf/issues/282) üçün [LAV-132 f9b9b4c](https://github.com/fuadoglu/LavbeEtiraf/pull/276), [LAV-135 98a6333](https://github.com/fuadoglu/LavbeEtiraf/pull/281) və [LAV-134 fcf1dd3](https://github.com/fuadoglu/LavbeEtiraf/pull/279) bir iş ağacında sınaqdan keçir. İstinad versiyasına bir miqrasiya, dörd sütun, bir tranzaksiya və bir sətir kilidi əlavə edilib. 17 dildə hərəsi doqquz əlavə sorğu ilə yoxlanan lent yenilikləri həftəlik və populyar sıralamanı da əhatə edir.

## CF-03

[İlkin versiya ef9b932](https://github.com/fuadoglu/LavbeEtiraf/pull/277) təmiz checkout-da və altı CI yoxlamasında keçdi. [Lokal keçid məşqi](migration.md) üzrə təcrid olunmuş sxem, checkpoint, təkrar idxal, delta və yeni yazının geriyə tətbiqi yoxlandı. İctimai keçid və real məlumat ixracı bağlıdır. İdxal sxemindən 95 SSR, axtarış və XML sorğusu keçdi. Növbəti addım CF-04 oxucu interfeysi və PWA-dır.

İnteqrasiya yoxlamasında composer test ilə 496 test və 95 017 təsdiq, MariaDB-də 13 test və 144 təsdiq, 61 JavaScript və 14 sənəd testi keçdi. Tətbiqin yığımı, Pint, sənəd yoxlaması, geri dönüş və təkrar tətbiq də keçdi. Qarışıq sınağın ilk keçidində boş kateqoriya üçün 404 gözləntisi səhv idi. Laravel-də həmin səhifənin 200 və noindex saxladığı ayrıca yoxlanıldı. Boş alt mövzu üçün 404 tələbi qüvvədədir.
