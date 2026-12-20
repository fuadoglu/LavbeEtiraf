# SSR, axtarış və sürət

## Müqayisə

Sabit UTC saatı, 221 açıq və altı qeyri-ictimai sintetik nümunə. 17 dildə əsas dil lenti, səhifə 1, 0, 2, 3, ailə kateqoriyası və alt mövzusu, boş kateqoriya, detal, GET və POST axtarış, dil üzrə XML, ümumi sitemap və yeddi görünməyən ünvan üzrə cəmi 212 HTTP müqayisəsi var. Cavab statusu, yönləndirmə və X-Robots-Tag, uğurlu HTML üçün dil, başlıq, əsas başlıq, description, robots, OG, Twitter, canonical, alternate, next, JSON-LD, etirafların sırası, keçidləri və görünən mətn sınaqdan keçir. XML bütöv müqayisə edilir. Müvəqqəti tokenlər və sessiya dəyərləri hesabatda saxlanmır. Şəxsi keş bütün Worker cavabları üçün məcburidir.

Chromium, 390×844, JavaScript söndürülmüş halda 85 görünüşdə mətn, başlıq, kart sayı və əsas URL yoxlanır. Qərar vizual uyğunluq iddiası daşımır. CSS, bütün naviqasiya, tövsiyələr, tam formalar, WebKit, PWA və Lighthouse ayrıca mərhələdədir. 0, 1, 4, 5, 6 sərhədləri, təkrar mətnli alt mövzu, silinmədən sonrakı görünmə ayrıca sınaqdan keçir. 831d3c3 bazasındakı kateqoriya qaydası saxlanır. #276 qəbul edilərsə normallaşdırma və canonical üzrə müqayisə yenilənməlidir.

## Lokal ölçülər

17 dil və 21 sorğu ilə hər həcmdə 357 tam sıralama, 357 ilk səhifə və 3 927 önizləmə uyğunluğu yoxlanır. PHP eyni dil və mətn üçün bir dəfə həqiqi ConfessionSearch indeksini qurur, təkrarlanan sintetik sənədlərə həmin qramları köçürür. Hər sorğu həqiqi Laravel sorğu qurucusundan keçir. İki simvola qədər fraqmentlərdə literal axtarış, uzunda FTS5 trigram namizədləri və dəqiq yoxlama tətbiq olunur. İlk 12 nəticə üçün dil üzrə zaman indeksi sınaqdan keçirilib.

| Sətir | Lokal D1 bayt | Laravel SQLite bayt | Dil uyğunluğu əvvəl → sonra | İlk səhifə oxumaları əvvəl → sonra |
|---:|---:|---:|---:|---:|
| 1 000 | 483 328 | 2 945 024 | 1 000 → 17 | 33 989 → 20 066 |
| 10 000 | 4 509 696 | 22 495 232 | 10 000 → 17 | 186 690 → 47 596 |
| 100 000 | 49 205 248 | 228 343 808 | 100 000 → 17 | 1 523 317 → 132 394 |

Qısa mətnlər və test sxemi real tutumu göstərmir. Ölçülən 600 min yazma əməliyyatı bir günlük pulsuz D1 limitindən altı dəfə çoxdur. Yükləmə tam lokal aparılıb. Həqiqi sınaqda gündə 70 min sətirlik yazma büdcəsi seçilsə ən azı doqquz günə bölünməlidir. Sürət ölçüsünə ikinci müqayisə və JavaScript önizləmələri də daxildir.

[241 HTTP sorğusu](load.json) üçün ilkin lent cavabı 22,28 ms, bütün sınaq prosesləri üzrə CPU 2 807 ms olub. Prosesə verilənlərin hazırlanması, Node, workerd və sürücü daxildir. Bu rəqəm provayderin çağırış üzrə CPU göstəricisini vermir. Hər səthdə 40 ardıcıl, sonra 20 paralel sorğu göndərilib. Ümumi HTML keşi bağlıdır.

| Səth | SQL | Lokal oxuma | Median ms | p95 ms | Pik p95 ms |
|---|---:|---:|---:|---:|---:|
| Lent | 2 | 30 | 2,48 | 3,61 | 30,04 |
| Kateqoriya | 2 | 98 | 1,86 | 3,71 | 24,58 |
| Detal | 1 | 1 | 1,20 | 2,18 | 17,69 |
| Axtarış | 1 | 12 | 1,97 | 2,75 | 24,07 |
