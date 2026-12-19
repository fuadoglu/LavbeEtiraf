# Qeydiyyatsız Lavbe üçün keçid və yoxlama

[İş 238](https://github.com/fuadoglu/LavbeEtiraf/issues/238) funksional auditdəki 24 tapıntını əhatə edir. [Məhsul qərarı](../product.md), [qəbul matrisi](acceptance.md) və [köhnə yazıların köçürülməsi](../architecture/reader-retirement.md) birlikdə tətbiq olunur.

## Mərhələlər və sınaqlar

| Sıra | Audit | Ssenari | Əsas avtomatik yoxlama |
|---|---|---|---|
| 1 | 01–02 | Geri çəkilmiş yazı gizlətmə və bərpadan sonra qapalı qalır. Cihazı unutmaq başqa qonağa toxunmur. | GuestIsolationTest, ReportsAndAppealsTest |
| 2 | 03–06, 09, 12 | İkinci brauzerdə yalnız kodla bərpa, köhnə kodun ləğvi, digər rəylər və reaksiyalar, etirazın göndərilməsi, əlaqəli müraciətlər, qaralama və şəxsi siyahı | GuestIsolationTest, ParticipationWorkflowTest, ReportsAndAppealsTest, draft-storage.test.mjs |
| 3 | 10, 15 | Oxucu hesabının təsdiqi və izləmə ləğv edilir. Köhnə giriş yalnız ayrıca yazını köçürməyə imkan verir. Heyətin dəvəti, səlahiyyəti və bərpası ayrıdır. | AccountWorkflowTest, ModerationWorkspaceTest |
| 4 | 07–08, 11, 13–14, 16–19, 23 | İmza və kateqoriya, təkrar paketin bloklanması, açıq cavab seçimi, dəstək müddəti, müəllif cavabı, əməliyyat nəticəsi, dil dəyişikliyi, gizlətmə səbəbi və iş bölgüsü | ModerationWorkflowTest, ModerationCompletionTest, ParticipationWorkflowTest, ReaderDiscoveryTest, ReportsAndAppealsTest |
| 5 | 20–22, 24 | Reklam qərarının saxlanması, inteqrasiya xətası, davam dərcində indeks siqnalı, dil üzrə saylar, işlərin sağlamlığı, hesabatın idxalı | GrowthTest, SearchConsoleTest, MySqlSmokeTest, ParticipationWorkflowTest |

## Keçiddən əvvəl və sonra

1. Ehtiyat nüsxə və bərpa sınağını sənədləşdir. Əvvəlki versiyanın oxucu bildirişlərini dayandır. Yeni kodun `php artisan lavbe:readers:status` saylarını yoxla. Real ad, mətn və giriş məlumatını hesabatda yazma.
2. Miqrasiyaları və yığılmış resursları eyni versiyadan tətbiq et. Eyni sayları yenidən yoxla. Köhnə hesabları, məktub növbəsini və müəllif əlaqələrini kütləvi silmə. Aktiv admin və moderatorun girişi ilə dil icazəsini ayrıca sına.
3. Sintetik müəlliflə iki ayrı brauzerdə etiraf və rəy yarat, kodu bir dəfə işlət, əvvəlki girişi yoxla. Yaddaş bağlı və açıq olduqda sınağı təkrarla. Ortaq cihazda qaralamanı da sil. Kod və cihaz girişinin hər ikisi itərsə açıq müəllif nömrəsi ilə bərpa mümkün deyil.
4. Uyğunsuzluq olarsa dəyişiklik edən sorğuları saxla. Yeni yazıları, qərarları və rotasiya edilmiş kodların heşlərini qoruyaraq [geri dönüş qaydasını](../architecture/reader-retirement.md) tətbiq et. Miqrasiyanı kor-koranə geri çevirmə. Buraxılış və xidmət aktivləşdirməsi üçün [ayrıca yoxlamalar](operations.md) qüvvədədir.

## Axtarış və reklam hesabatı

Admin `/{locale}/moderation/growth` səhifəsində dil üzrə nəşri, axtarış və reklam əhatəsini, növbələri və son uğurlu işləri yoxlayır. Ölçülməyən göstəriciləri sıfır sayma. [Aylıq CSV sütunları və reklam qaydaları](../seo-ads-analytics.md) idxaldan əvvəl yoxlanmalıdır. Həqiqi gəlir üçün təsdiqlənmiş AdSense hesabatı lazımdır. Bu ekran reklamı avtomatik açmır.

- `php artisan lavbe:seo-audit --locale=az` konfiqurasiya edilən tətbiqin açıq URL-lərini yoxlayır. Bütün dillər üçün dil filtrini çıxar. Texniki uyğunluq Google-da indekslənməyə zəmanət vermir.
- Səlahiyyətli mühitdə HTTPS `APP_URL` ilə eyni saytın tam URL prefiksini (sonunda /) və ya `sc-domain:host` mülkiyyətini `SEARCH_CONSOLE_PROPERTY` kimi təyin et. `SEARCH_CONSOLE_ACCESS_TOKEN` üçün məxfi saxlayıcıdan yalnız oxu səlahiyyətli, qüvvədə olan OAuth tokeni ver. Bu dəyər qısamüddətlidir. Davamlı iş üçün [OAuth yeniləməsini](search-automation.md) qur.
- `php artisan lavbe:search-console 2026-11 --locale=az` nümunəsində ayı hesabat ayı ilə əvəz et. [Search Analytics](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) saytın həmin dil prefiksi üzrə yekunlaşmış klik və göstərimlərini verir. Cari ay natamam ola bilər.
- Yalnız cari ayda, xidmətin Sakit okean vaxtına əsasən, `--inspect` seçimi ilə [URL Inspection](https://developers.google.com/webmaster-tools/v1/urlInspection.index/inspect) işlətmək olur. `SEARCH_CONSOLE_INSPECTION_LIMIT` bir icranın yoxlama sayını məhdudlaşdırır. Standart hədd 100-dür. [İndeks nəticəsində](https://developers.google.com/webmaster-tools/v1/urlInspection.index/UrlInspectionResult) yalnız PASS təsdiq kimi sayılır. Kvota bütün dəsti ödəmirsə dili daralt. Yoxlama indekslənmə sorğusu göndərmir.
- Avtomatik sınaqlar sintetik HTTP cavablarından istifadə edir. Həqiqi Google mülkiyyəti, gəlir, poçt çatdırılması, fiziki cihaz və hostinq yoxlamaları ayrıca aparılır.
