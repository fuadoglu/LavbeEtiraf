# SSR, axtarış və sürət

## Müqayisə

Sabit UTC saatı, 221 açıq və altı qeyri-ictimai sintetik nümunə. 17 dildə əsas dil lenti, səhifə 1, 0, 2, 3, ailə kateqoriyası və alt mövzusu, boş kateqoriya, detal, GET və POST axtarış, dil üzrə XML, ümumi sitemap və yeddi görünməyən ünvan üzrə üç sıralama, köhnə kateqoriya parametri, izləmə parametri və etibarsız ünvanlar daxil olmaqla cəmi 365 HTTP müqayisəsi var. Cavab statusu, yönləndirmə və X-Robots-Tag, uğurlu HTML üçün dil, başlıq, əsas başlıq, description, robots, OG, Twitter, canonical, alternate, next, JSON-LD, etirafların sırası, keçidləri və görünən mətn sınaqdan keçir. XML bütöv müqayisə edilir. Müvəqqəti tokenlər və sessiya dəyərləri hesabatda saxlanmır. HTML və şəxsi məlumatlar üçün private, no-store məcburidir. Manifest və statik fayllar ayrıca yoxlanır.

Chromium, 390×844, JavaScript söndürülmüş halda 85 görünüşdə mətn, başlıq, kart sayı və əsas URL yoxlanır. Qərar vizual uyğunluq iddiası daşımır. Tam vizual müqayisə, bütün naviqasiya, tövsiyələr, tam formalar, WebKit və Lighthouse ayrıca mərhələdədir. 0, 1, 4, 5, 6 sərhədləri, təkrar mətnli alt mövzu, silinmədən sonrakı görünmə ayrıca sınaqdan keçir. LAV-132 qaydasına əsasən təkrar mətnlər həm kateqoriya, həm də alt mövzu həddində bir dəfə sayılır. Bakı vaxtı ilə bazar ertəsi sərhədi və fərqli dəstək və rəy sayları ilə sıralama ayrıca yoxlanır.

## Lokal ölçülər

17 dil və 21 sorğu ilə hər həcmdə 357 tam sıralama, 357 ilk səhifə və 3 927 önizləmə uyğunluğu yoxlanır. PHP eyni dil və mətn üçün bir dəfə həqiqi ConfessionSearch indeksini qurur, təkrarlanan sintetik sənədlərə həmin qramları köçürür. Hər sorğu həqiqi Laravel sorğu qurucusundan keçir. İki simvola qədər fraqmentlərdə literal axtarış, uzunda FTS5 trigram namizədləri və dəqiq yoxlama tətbiq olunur. İlk 12 nəticə üçün dil üzrə zaman indeksi sınaqdan keçirilib.

| Sətir | Lokal D1 bayt | Laravel SQLite bayt | Dil uyğunluğu əvvəl → sonra | İlk səhifə oxumaları əvvəl → sonra |
|---:|---:|---:|---:|---:|
| 1 000 | 503 808 | 2 945 024 | 1 000 → 17 | 33 989 → 20 066 |
| 10 000 | 4 710 400 | 22 495 232 | 10 000 → 17 | 186 690 → 47 596 |
| 100 000 | 50 716 672 | 228 343 808 | 100 000 → 17 | 1 523 317 → 132 394 |

Qısa mətnlər və test sxemi real tutumu göstərmir. Ölçülən 600 min yazma əməliyyatı bir günlük pulsuz D1 limitindən altı dəfə çoxdur. Yükləmə tam lokal aparılıb. Həqiqi sınaqda gündə 70 min sətirlik yazma büdcəsi seçilsə ən azı doqquz günə bölünməlidir. Sürət ölçüsünə ikinci müqayisə və JavaScript önizləmələri də daxildir.

[241 HTTP sorğusu](load.json) üçün ilkin lent cavabı 14,86 ms, bütün sınaq prosesləri üzrə CPU 3 305 ms olub. Prosesə verilənlərin hazırlanması, Node, workerd və sürücü daxildir. Bu rəqəm provayderin çağırış üzrə CPU göstəricisini vermir. Hər səthdə 40 ardıcıl, sonra 20 paralel sorğu göndərilib. Ümumi HTML keşi bağlıdır.

| Səth | SQL | Lokal oxuma | Median ms | p95 ms | Pik p95 ms |
|---|---:|---:|---:|---:|---:|
| Lent | 2 | 30 | 3,42 | 4,48 | 38,73 |
| Kateqoriya | 3 | 104 | 3,50 | 4,96 | 40,52 |
| Detal | 1 | 1 | 1,57 | 1,96 | 14,79 |
| Axtarış | 1 | 12 | 2,62 | 3,91 | 42,22 |

## Oxucu naviqasiyası

Lokal 390 px sınağındakı 85 görünüşə 320 və 1440 px enlərində 17 dildə ailə mövzusu, bir dildə 12 illüstrasiya cütü əlavə edilib. 131 görünüş Chromium-da JS olmadan açılır. Hər iki əlavə endə 13 mövzu keçidi və üç sıralama seçimi görünür. Mobil menyu açıldıqdan sonra ekranın eni yoxlanır. Laravel ilə masaüstü və mobil kateqoriya, sıralama, alt mövzu və naviqasiya keçidlərinin mətni, aktivliyi, URL-i və şəkillərin yolu müqayisə edilir.

JS aktiv olduqda Enter ilə açılış, Tab, Escape, fokusun qaytarılması, gecə rejimi və yenidən yükləmə ayrıca sınaqdan keçir. Tam vizual müqayisə və fiziki cihaz nəticəsi açıqdır. Alt mövzular üçün altı açar üzrə indeksli mövcudluq yoxlaması kateqoriya sorğusunu üç SQL əməliyyatına, nümunədə 104 oxumaya çatdırır. Ölçmə kodu tətbiqlə eyni sorğu qurucusunu çağırır. Ölçü HTML cavabına aiddir, statik resursların endirilməsini əhatə etmir.

## Kartların vizual müqayisəsi

AZ ailə səhifəsində 13 sintetik yazı ilə birinci kart Chromium-da, JS bağlı halda ölçüldü. İlk yoxlamada kartın müəllif kodu, UUID əsasında seçilən nişanı, tarixi və oxu keçidinin işarəsi yox idi. Bunlar bərpa edildi. 17 dildə HTTP sınağı həmin məlumatları və mövzu mətnini də qarşılaşdırır.

| Ekranın eni | Laravel hündürlüyü | Worker əvvəl | Worker sonra | Worker və Laravel üzrə ilk kartın yuxarı kənarı |
|---|---:|---:|---:|---:|
| 390 px | 221,53 | 140,03 | 221,53 | 323,94 və 431,28 |
| 1440 px | 226,06 | 133,67 | 226,06 | 382,92 və 457,47 |

Tam səhifə vizual uyğunluğu açıqdır. Mövzu üzrə yazı təklifləri, dil və dəstək seçimi, mobil alt naviqasiya, aktivlik sayları və yazma əməliyyatları həmin fərqlərin bir hissəsidir. Sınaq mətni qısadır. Uzun mətn, davam, rəy və real cihazlar ayrıca yoxlanmalıdır.
