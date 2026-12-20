# SSR, axtarış və sürət

## Müqayisə

Sabit UTC saatı, 221 açıq və altı qeyri-ictimai sintetik nümunə. 17 dildə əsas dil lenti, səhifə 1, 0, 2, 3, ailə kateqoriyası və alt mövzusu, boş kateqoriya, detal, GET və POST axtarış, dil üzrə XML, ümumi sitemap və yeddi görünməyən ünvan üzrə üç sıralama, köhnə kateqoriya parametri, izləmə parametri və etibarsız ünvanlar daxil olmaqla cəmi 365 HTTP müqayisəsi var. Cavab statusu, yönləndirmə və X-Robots-Tag, uğurlu HTML üçün dil, başlıq, əsas başlıq, description, robots, OG, Twitter, canonical, alternate, next, JSON-LD, etirafların sırası, keçidləri və görünən mətn sınaqdan keçir. XML bütöv müqayisə edilir. Müvəqqəti tokenlər və sessiya dəyərləri hesabatda saxlanmır. HTML və şəxsi məlumatlar üçün private, no-store məcburidir. Manifest və statik fayllar ayrıca yoxlanır.

Chromium, 390×844, JavaScript söndürülmüş halda 85 görünüşdə mətn, başlıq, kart sayı və əsas URL yoxlanır. Qərar vizual uyğunluq iddiası daşımır. Tam vizual müqayisə, bütün naviqasiya, tövsiyələr, tam formalar, WebKit və Lighthouse ayrıca mərhələdədir. 0, 1, 4, 5, 6 sərhədləri, təkrar mətnli alt mövzu, silinmədən sonrakı görünmə ayrıca sınaqdan keçir. LAV-132 qaydasına əsasən təkrar mətnlər həm kateqoriya, həm də alt mövzu həddində bir dəfə sayılır. Bakı vaxtı ilə bazar ertəsi sərhədi və fərqli dəstək və rəy sayları ilə sıralama ayrıca yoxlanır.

## Lokal ölçülər

17 dil və 21 sorğu ilə hər həcmdə 357 tam sıralama, 357 ilk səhifə və 3 927 önizləmə uyğunluğu yoxlanır. PHP eyni dil və mətn üçün bir dəfə həqiqi ConfessionSearch indeksini qurur, təkrarlanan sintetik sənədlərə həmin qramları köçürür. Hər sorğu həqiqi Laravel sorğu qurucusundan keçir. İki simvola qədər fraqmentlərdə literal axtarış, uzunda FTS5 trigram namizədləri və dəqiq yoxlama tətbiq olunur. İlk 12 nəticə üçün dil üzrə zaman indeksi sınaqdan keçirilib.

| Sətir | Lokal D1 bayt | Laravel SQLite bayt | Dil uyğunluğu əvvəl → sonra | İlk səhifə oxumaları əvvəl → sonra |
|---:|---:|---:|---:|---:|
| 1 000 | 483 328 | 2 945 024 | 1 000 → 17 | 33 989 → 20 066 |
| 10 000 | 4 562 944 | 22 495 232 | 10 000 → 17 | 186 690 → 47 596 |
| 100 000 | 49 283 072 | 228 343 808 | 100 000 → 17 | 1 523 317 → 132 394 |

Qısa mətnlər və test sxemi real tutumu göstərmir. Ölçülən 600 min yazma əməliyyatı bir günlük pulsuz D1 limitindən altı dəfə çoxdur. Yükləmə tam lokal aparılıb. Həqiqi sınaqda gündə 70 min sətirlik yazma büdcəsi seçilsə ən azı doqquz günə bölünməlidir. Sürət ölçüsünə ikinci müqayisə və JavaScript önizləmələri də daxildir.

[241 HTTP sorğusu](load.json) üçün ilkin lent cavabı 12,81 ms, bütün sınaq prosesləri üzrə CPU 2 364 ms olub. Prosesə verilənlərin hazırlanması, Node, workerd və sürücü daxildir. Bu rəqəm provayderin çağırış üzrə CPU göstəricisini vermir. Hər səthdə 40 ardıcıl, sonra 20 paralel sorğu göndərilib. Ümumi HTML keşi bağlıdır.

| Səth | SQL | Lokal oxuma | Median ms | p95 ms | Pik p95 ms |
|---|---:|---:|---:|---:|---:|
| Lent | 2 | 30 | 2,60 | 3,25 | 26,31 |
| Kateqoriya | 2 | 98 | 1,91 | 2,95 | 25,25 |
| Detal | 1 | 1 | 1,26 | 1,87 | 13,39 |
| Axtarış | 1 | 12 | 1,97 | 3,07 | 25,00 |
