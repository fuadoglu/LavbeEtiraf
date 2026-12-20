# SSR, axtarış və sürət

## Müqayisə

Sabit UTC saatı, 221 açıq və altı qeyri-ictimai sintetik nümunə. 17 dildə əsas dil lenti, səhifə 1, 0, 2, 3, ailə kateqoriyası və alt mövzusu, boş kateqoriya, detal, GET və POST axtarış, dil üzrə XML, ümumi sitemap və yeddi görünməyən ünvan üzrə üç sıralama, köhnə kateqoriya parametri, izləmə parametri və etibarsız ünvanlar daxil olmaqla ilkin 365 HTTP müqayisəsi var. 17 manifest və 238 əlavə açılışla bu say 620-yə çatır. Yeni sınaqlar hər dildə iki cihaz ünvanını, yazı formasını, dəstəklənənləri, axtarışın ilkin görünüşünü, iki köhnə yönləndirməni və yeddi hüquqi səhifəni əhatə edir. Cavab statusu, yönləndirmə və X-Robots-Tag, uğurlu HTML üçün dil, başlıq, əsas başlıq, description, robots, OG, Twitter, canonical, alternate, next, JSON-LD, etirafların sırası, keçidləri və görünən mətn sınaqdan keçir. XML bütöv müqayisə edilir. Müvəqqəti tokenlər və sessiya dəyərləri hesabatda saxlanmır. HTML və şəxsi məlumatlar üçün private, no-store məcburidir. Manifest və statik fayllar ayrıca yoxlanır.

Chromium, 390×844, JavaScript söndürülmüş halda 85 görünüşdə mətn, başlıq, kart sayı və əsas URL yoxlanır. Qərar vizual uyğunluq iddiası daşımır. Klaviatura və toxunma yoxlamaları aşağıdadır. Lighthouse ayrıca mərhələdədir. 0, 1, 4, 5, 6 sərhədləri, təkrar mətnli alt mövzu, silinmədən sonrakı görünmə ayrıca sınaqdan keçir. LAV-132 qaydasına əsasən təkrar mətnlər həm kateqoriya, həm də alt mövzu həddində bir dəfə sayılır. Bakı vaxtı ilə bazar ertəsi sərhədi və fərqli dəstək və rəy sayları ilə sıralama ayrıca yoxlanır.

## Lokal ölçülər

17 dil və 21 sorğu ilə hər həcmdə 357 tam sıralama, 357 ilk səhifə və 3 927 önizləmə uyğunluğu yoxlanır. PHP eyni dil və mətn üçün bir dəfə həqiqi ConfessionSearch indeksini qurur, təkrarlanan sintetik sənədlərə həmin qramları köçürür. Hər sorğu həqiqi Laravel sorğu qurucusundan keçir. İki simvola qədər fraqmentlərdə literal axtarış, uzunda FTS5 trigram namizədləri və dəqiq yoxlama tətbiq olunur. İlk 12 nəticə üçün dil üzrə zaman indeksi sınaqdan keçirilib.

| Sətir | Lokal D1 bayt | Laravel SQLite bayt | Dil uyğunluğu əvvəl → sonra | Yalnız ID əvvəl → sonra | Tam axtarışın ilk səhifəsi |
|---:|---:|---:|---:|---:|---:|
| 1 000 | 831 488 | 2 945 024 | 1 000 → 17 | 33 989 → 20 066 | 31 032 |
| 10 000 | 6 189 056 | 22 495 232 | 10 000 → 17 | 186 690 → 47 596 | 269 899 |
| 100 000 | 65 077 248 | 228 343 808 | 100 000 → 17 | 1 523 317 → 132 394 | 2 619 148 |

Hər ölçüdə 17 dil üzrə 357 sorğu var. Son sütun ilk səhifənin tam sayı, başlıq üstünlüyü, ardıcıllığı və mətnlərini qaytaran SQL-in cəmi oxunuşudur. 100 min yazıda bu sorğunun p95 dəyəri 8 590, maksimumu 8 592 sətirdir. POST sorğusunda sürət həddi üçün əlavə oxuma ayrıca ölçülür. Qısa sintetik mətnlər real disk sərfini müəyyənləşdirmir. İndekslərlə 896 774 lokal yazma ölçülüb. Gündə 70 min yazma ayrılsa, bu hissə üçün ən azı 13 gün lazımdır.

[421 HTTP sorğusunda](load.json) ilk cavab 35,84 ms olub. Hər səthə 40 ardıcıl və 20 paralel sorğu düşür. Əlavə yeddi sorğu eyni Hono marşrutları üzrə D1 sayğaclarını ölçür. Host proseslərinin CPU vaxtı 7 906 ms olub. Bu ölçüyə Node, workerd, məlumatın hazırlanması və test sürücüsü daxildir. Cloudflare hesabında faktiki CPU ölçülməyib.

| Səth | SQL | Oxuma | Yazma | Median ms | p95 ms | Pik p95 ms |
|---|---:|---:|---:|---:|---:|---:|
| Lent | 2 | 30 | 0 | 6,69 | 8,34 | 86,54 |
| Kateqoriya | 3 | 104 | 0 | 6,45 | 10,12 | 68,13 |
| Detal | 7 | 43 | 0 | 4,29 | 5,73 | 49,85 |
| Axtarış POST | 2 | 79 | 3 | 4,06 | 5,54 | 47,61 |
| Axtarış GET | 0 | 0 | 0 | 1,78 | 2,43 | 21,26 |
| Yazı GET | 0 | 0 | 0 | 2,4 | 3,73 | 49,42 |
| Müzakirəli detal | 7 | 670 | 0 | 7,83 | 14,62 | 92,01 |

Müzakirəli nümunədə 88 namizəd, 12 əsas rəy, hərəsinə iki cavab və 10 davam var. Kiçik yük sınağı ilə böyük kataloq ayrı ölçülüb. [Xərc hesabı](decision.md) axtarış üçün 100 minlik kataloqdan istifadə edir.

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

## LAV-139 üzrə görünüşlər

Eyni statik fayllar və boş sintetik baza ilə Azərbaycan dilində 12 GET səhifəsi yanaşı açıldı. Sınağa /my, /my/device, /supported, /write, /search və yeddi hüquqi səhifə daxildir. Chromium 320 və 1440 px, WebKit 390 px, gündüz rejimi və söndürülmüş JavaScript istifadə olundu. "Mənim" səhifəsində bərpa bölməsindən əvvəl 17,6 px boşluq və dəstək səhifəsində iki ikonun ölçüsü düzəldildi.

36 cütdə üfüqi daşma, başlıq mövqeyi və sənəd hündürlüyü fərqi qalmadı. 28 cüt piksellər üzrə eyni oldu. 12/255 kanal fərqi həddini bir cütdə 144 piksel keçdi. Bu, WebKit-də kuki səhifəsinin başlığına və görüntünün 0,016 faizinə uyğun gəlir. Şəkillər yalnız başlanğıc vəziyyəti göstərir. Sonradan açılan bərpa sahəsinin hündürlüyü ayrıca brauzer sınağında ölçülür.

## CF-05 · İctimai ünvanların tam müqayisəsi

[LAV-140](https://github.com/fuadoglu/LavbeEtiraf/issues/290) üçün əsas dəstdə 1 939, genişləndirilmiş dəstdə 3 129 Laravel cavabı lokal Worker ilə müqayisə olunur. Geniş dəst əsas dəstin yerini tutur. İki nəticə toplanmır. 17 dil, 204 kateqoriya, 1 224 alt mövzu, 221 ictimai etiraf və 102 bağlı vəziyyət yoxlanıb. Sabit kataloqdakı 51 açılış və 221 mətn ünvanı, XML və lent keçidləri tutuşdurulub. Sınaq sürücüsü yalnız bir cavabı yaddaşda saxlayır.

Köhnə keçidlər, həqiqi 404 və 410, robots.txt, ads.txt, IndexNow açar yolu, XML aliasları, başlıqlar və gizli sınaq rejimi ayrıca yoxlanıb. Real istehsal açarı və domeni sınaqda istifadə edilmir. Təsdiqdən və geri çəkilmədən sonra axtarış, HTML və XML eyni ictimai mətni göstərməlidir. Tarix yalnız ictimai məzmun yenilənəndə dəyişir.

50 100 mətn və 85 açılış ünvanında birinci XML 50 000, ikinci 185 fərqli ünvan qaytardı. Hər ikisi sıxılmadan 50 MiB həddindən kiçikdir. İtki və təkrar sıfırdır. Ölçü və say sınağı sabit kataloqda aparılıb. Ayrı zamanlarda oxunan XML hissələri üçün paralel istehsal yenilənməsi barədə zəmanət vermir. Qismən indeks 100 min qısa mətnli nümunədə lokal D1 həcmini 63 475 712 baytdan 65 077 248 bayta, indeksli yazma sayını 800 000-dən 896 774-ə qaldırdı. Real CPU, tam mətnli disk və səlahiyyətli staging sınağı açıqdır.
