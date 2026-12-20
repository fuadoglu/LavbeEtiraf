# SSR, axtarış və sürət

## Müqayisə

Sabit UTC saatı, 221 açıq və altı qeyri-ictimai sintetik nümunə. 17 dildə əsas dil lenti, səhifə 1, 0, 2, 3, ailə kateqoriyası və alt mövzusu, boş kateqoriya, detal, GET və POST axtarış, dil üzrə XML, ümumi sitemap və yeddi görünməyən ünvan üzrə üç sıralama, köhnə kateqoriya parametri, izləmə parametri və etibarsız ünvanlar daxil olmaqla ilkin 365 HTTP müqayisəsi var. 17 manifest və 238 əlavə açılışla bu say 620-yə çatır. Yeni sınaqlar hər dildə iki cihaz ünvanını, yazı formasını, dəstəklənənləri, axtarışın ilkin görünüşünü, iki köhnə yönləndirməni və yeddi hüquqi səhifəni əhatə edir. Cavab statusu, yönləndirmə və X-Robots-Tag, uğurlu HTML üçün dil, başlıq, əsas başlıq, description, robots, OG, Twitter, canonical, alternate, next, JSON-LD, etirafların sırası, keçidləri və görünən mətn sınaqdan keçir. XML bütöv müqayisə edilir. Müvəqqəti tokenlər və sessiya dəyərləri hesabatda saxlanmır. HTML və şəxsi məlumatlar üçün private, no-store məcburidir. Manifest və statik fayllar ayrıca yoxlanır.

Chromium, 390×844, JavaScript söndürülmüş halda 85 görünüşdə mətn, başlıq, kart sayı və əsas URL yoxlanır. Qərar vizual uyğunluq iddiası daşımır. Klaviatura və toxunma yoxlamaları aşağıdadır. Lighthouse ayrıca mərhələdədir. 0, 1, 4, 5, 6 sərhədləri, təkrar mətnli alt mövzu, silinmədən sonrakı görünmə ayrıca sınaqdan keçir. LAV-132 qaydasına əsasən təkrar mətnlər həm kateqoriya, həm də alt mövzu həddində bir dəfə sayılır. Bakı vaxtı ilə bazar ertəsi sərhədi və fərqli dəstək və rəy sayları ilə sıralama ayrıca yoxlanır.

## Cari yük sınağı

[CF-10 üzrə yeni profil](load.json) və [miqyas ölçməsi](scale.json) daha sonrakı sxem və ictimai versiya yoxlamalarını əhatə edir. 100 min qısa sintetik mətn üçün yerli D1 həcmi 77 660 160 baytdır. [Versiyaların əlavə olunduğu ayrıca sınaq](index-options.json) və [xərc qərarı](decision.md) indeks, fon işləri və disk ehtiyatını da nəzərə alır.

| Səth | SQL | Oxuma | Yazma | Median ms | p95 ms | Pik p95 ms |
|---|---:|---:|---:|---:|---:|---:|
| Lent | 2 | 30 | 0 | 4,43 | 6,17 | 52,98 |
| Kateqoriya | 3 | 104 | 0 | 4,84 | 7,1 | 89,25 |
| Detal | 7 | 43 | 0 | 5,1 | 7,11 | 63,47 |
| Axtarış POST | 2 | 79 | 3 | 6,06 | 11,07 | 153,77 |
| Axtarış GET | 0 | 0 | 0 | 1,83 | 4,03 | 26,21 |
| Yazı GET | 0 | 0 | 0 | 2,11 | 4,03 | 26,45 |
| Müzakirəli detal | 7 | 706 | 0 | 7,43 | 9,8 | 96,43 |

İcra müddətləri lokal maşının yükündən asılıdır. Real şəbəkə, hesab və CPU hədləri ayrıca ölçülməlidir.

## İlkin lokal ölçülər

Aşağıdakı tarixi [miqyas nəticəsi](https://github.com/fuadoglu/LavbeEtiraf/blob/d54838a3963faad6998514ea0245d2b32980cfd1/docs/delivery/cloudflare/scale.json) ilk məlumat bazası müqayisəsini sənədləşdirir. Hazırkı xərc qərarı yuxarıdakı CF-10 sınağına əsaslanır.

17 dil və 21 sorğu ilə hər həcmdə 357 tam sıralama, 357 ilk səhifə və 3 927 önizləmə uyğunluğu yoxlanır. PHP eyni dil və mətn üçün bir dəfə həqiqi ConfessionSearch indeksini qurur, təkrarlanan sintetik sənədlərə həmin qramları köçürür. Hər sorğu həqiqi Laravel sorğu qurucusundan keçir. İki simvola qədər fraqmentlərdə literal axtarış, uzunda FTS5 trigram namizədləri və dəqiq yoxlama tətbiq olunur. İlk 12 nəticə üçün dil üzrə zaman indeksi sınaqdan keçirilib.

| Sətir | Lokal D1 bayt | Laravel SQLite bayt | Dil uyğunluğu əvvəl → sonra | Yalnız ID əvvəl → sonra | Tam axtarışın ilk səhifəsi |
|---:|---:|---:|---:|---:|---:|
| 1 000 | 962 560 | 2 945 024 | 1 000 → 17 | 33 989 → 20 066 | 31 032 |
| 10 000 | 6 320 128 | 22 495 232 | 10 000 → 17 | 186 690 → 47 596 | 269 899 |
| 100 000 | 65 208 320 | 228 343 808 | 100 000 → 17 | 1 523 317 → 132 394 | 2 619 148 |

Hər ölçüdə 17 dil üzrə 357 sorğu var. Son sütun ilk səhifənin tam sayı, başlıq üstünlüyü, ardıcıllığı və mətnlərini qaytaran SQL-in cəmi oxunuşudur. 100 min yazıda bu sorğunun p95 dəyəri 8 590, maksimumu 8 592 sətirdir. POST sorğusunda sürət həddi üçün əlavə oxuma ayrıca ölçülür. Qısa sintetik mətnlər real disk sərfini müəyyənləşdirmir. İndekslərlə 896 774 lokal yazma ölçülüb. Gündə 70 min yazma ayrılsa, bu hissə üçün ən azı 13 gün lazımdır.

[421 HTTP sorğusunda](https://github.com/fuadoglu/LavbeEtiraf/blob/d54838a3963faad6998514ea0245d2b32980cfd1/docs/delivery/cloudflare/load.json) ilk cavab 22,7 ms olub. Hər səthə 40 ardıcıl və 20 paralel sorğu düşür. Əlavə yeddi sorğu eyni Hono marşrutları üzrə D1 sayğaclarını ölçür. Host proseslərinin CPU vaxtı 6 593 ms olub. Bu ölçüyə Node, workerd, məlumatın hazırlanması və test sürücüsü daxildir. Cloudflare hesabında faktiki CPU ölçülməyib.

| Səth | SQL | Oxuma | Yazma | Median ms | p95 ms | Pik p95 ms |
|---|---:|---:|---:|---:|---:|---:|
| Lent | 2 | 30 | 0 | 4,22 | 5,77 | 47,79 |
| Kateqoriya | 3 | 104 | 0 | 4,55 | 6 | 66,03 |
| Detal | 7 | 43 | 0 | 6,37 | 13,36 | 99,29 |
| Axtarış POST | 2 | 79 | 3 | 4,79 | 8,08 | 99,39 |
| Axtarış GET | 0 | 0 | 0 | 2,46 | 3,64 | 32,93 |
| Yazı GET | 0 | 0 | 0 | 2,88 | 4,1 | 29,78 |
| Müzakirəli detal | 7 | 706 | 0 | 6,57 | 8,4 | 115,15 |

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


## CF-09 · Mobil sürət və görünüş

[LAV-151](https://github.com/fuadoglu/LavbeEtiraf/issues/312) · [Ölçmələr](mobile.json). Beş dildə 15 səhifə qrupu üzrə 75 ilkin və 75 yeni ölçmə. Baza LAV-148-in təcrid olunmuş tətbiqidir. Eyni bundle və eyni sintetik kataloq üzərində yalnız Vite ilə yığılmış oxucu CSS-i və şriftin erkən yüklənməsi dəyişdirildi. Bütün sonrakı arxa plan dəyişikliklərinin performansı bu hesablamaya daxil deyil. Əlavə olaraq inteqrasiya olunmuş tətbiqin 180 sintetik etirafı ilə 15 səhifənin açılması, indekslənmə şərtləri və statik faylları yenidən yoxlandı.

Şrift gecikəndə ekranın yenidən düzülməsi əsas səbəb idi. Səkkiz font-face qaydasında optional seçildi. Caveat ilk açılışda da görünsün deyə bir uyğun yerli fayl qabaqcadan yüklənir. Yapon və Koreya dillərində ehtiyac yoxdur. Gec yüklənən əsas mətn şrifti ilk girişdə sistem şrifti ilə qala bilər. Gecikdirilmiş şrift sınağında ən böyük CLS 0,1369-dan 0-a düşdü. Bildiriş və əvvəlcədən ayrılmış 12 sintetik reklam sahəsində dolma və boşalmadan doğan əlavə CLS 0 oldu.

| Dil və səth | Əvvəl median bal | Əvvəl median CLS | Sonra median bal | Ən zəif bal | Median LCP, ms | Ən gec LCP, ms | Median CLS | Ən yüksək CLS |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| az/feed | 98 | 0.0888 | 100 | 86 | 1067 | 1259 | 0 | 0 |
| az/category | 100 | 0.02584 | 100 | 97 | 1182 | 1213 | 0 | 0 |
| az/story | 100 | 0.00575 | 100 | 96 | 1211 | 1213 | 0 | 0 |
| en/feed | 98 | 0.0888 | 100 | 97 | 1075 | 2459 | 0 | 0.00366 |
| en/category | 100 | 0.02959 | 100 | 100 | 1064 | 1079 | 0 | 0 |
| en/story | 100 | 0.04225 | 100 | 100 | 1212 | 1213 | 0 | 0 |
| tr/feed | 100 | 0.04607 | 100 | 100 | 1068 | 1211 | 0 | 0 |
| tr/category | 100 | 0.02871 | 100 | 100 | 1061 | 1214 | 0 | 0 |
| tr/story | 100 | 0.00707 | 100 | 100 | 1210 | 1212 | 0 | 0 |
| ja/feed | 100 | 0.00116 | 100 | 99 | 1062 | 1065 | 0 | 0 |
| ja/category | 100 | 0.00116 | 100 | 100 | 1061 | 1213 | 0 | 0 |
| ja/story | 100 | 0.00162 | 100 | 100 | 1064 | 1073 | 0 | 0 |
| ko/feed | 100 | 0 | 100 | 100 | 1064 | 1212 | 0 | 0 |
| ko/category | 100 | 0 | 100 | 100 | 1060 | 1212 | 0 | 0 |
| ko/story | 100 | 0.02041 | 100 | 100 | 1065 | 1211 | 0 | 0 |


PASS · Hər üç median həddini ödəyən qruplar 11-dən 15-ə qalxdı. Əlçatanlıq və SEO medianları da 100 oldu.

FAIL · Bütün ayrı ölçmələri eyni həddə saxlamaq üzrə 15 qrupdan 4-də zəif nümunə var. İlk dövrdə paralel lokal işlər zamanı AZ lent, kateqoriya və detal, EN lent. Ən zəif performans 86, ən yüksək LCP 2 459 ms oldu. Kontrol kimi əlavə 12 ölçmədə bal 100, LCP ən çox 1 214 ms, CLS 0 oldu. Bu nəticələr ilkin zəif ölçmələri əvəz etmir. Ən pis göstəriciləri də keçən qrup sayı 8-dən 11-ə yüksəldi.

### Təkrar ölçmə

Ölçmələr yalnız təcrid olunmuş Miniflare və 127.0.0.1 üzərində aparılır. Real hesab, şəbəkə adapteri və xarici reklam sorğusu tələb edilmir. Quraşdırılmış Chrome, Lighthouse 13.6.0 və puppeteer-core 25.19.0 istifadə edilib.

Eyni sintetik verilənlər və eyni brauzerlə iki təmiz Cloudflare quruluşunda işlədin. Hər qovluqda `tests/lab.ts`, `.generated/dist`, `.generated/static`, kataloq və quraşdırılmış yerli Node asılılıqları hazır olmalıdır. `LH_MODULES` həmin Lighthouse quraşdırmasının `node_modules` yoludur. `CHROME_PATH` Chrome icra faylına işarə edir. İki quruluşun çıxışlarını ayrı qovluqlara yazın.

```sh
node --import tsx bench/lighthouse.mjs preflight
node --import tsx bench/lighthouse.mjs baseline > "$RESULTS/baseline.json"
node --import tsx bench/lighthouse.mjs probe > "$RESULTS/attribution.json"
node --import tsx bench/lighthouse.mjs fonts > "$RESULTS/fonts.json"
```

Əlavə nəzarət sınağı yalnız sonrakı quruluşda aparılıb. Eyni vaxtda işləyən lokal sınaq paketlərinin ilk dörd ölçməyə təsirini ayrıca qiymətləndirir. Əsas statistikadakı heç bir nəticəni əvəz etmir.

```sh
node --import tsx bench/lighthouse.mjs control > "$RESULTS/control.json"
node bench/lighthouse-report.mjs "$BEFORE" "$AFTER" > "$RESULTS/mobile.json"
```

Hər dildə 36 sintetik etiraf var. AZ, EN, TR, JA və KO üzrə lent, ailə kateqoriyası və detal beş dövrədə ölçülür. Hər ölçmədə yeni brauzer konteksti açılır. Profil 412 × 823 CSS piksel, DPR 1.75, RTT 150 ms, 1 638.4 kbit/s və 4 qat CPU yavaşıtması ilə simulyasiya edilir. Gzip səviyyəsi 6 olan yerli HTTP/1.1 vasitəçisi mətn resurslarını sıxır. Hesabat ən zəif nəticəni hər göstərici üçün ayrıca hesablayır.

Mətnin tərpənməsi ayrıca profildə yoxlanılır. Əvvəlcə yerli şriftlər saxlanılır, razılıq bildirişi daxil olmaqla ilkin dinamik elementlər yerləşir. İlk görünən məzmundan 550 ms sonra şriftlər buraxılır. Son sınaqda əvvəlcədən ayrılmış 100 px reklam yeri doldurulur və boşaldılır. Reklam sınağı yalnız uyğun dillərdə, DOM daxilində süni blokla ölçülür. Bu ölçmələr Lighthouse nəticələrinə əlavə edilmir. Ayrı qrafem yoxlaması brauzer keşinin ilk və növbəti açılışında həqiqətən istifadə olunan şriftləri müqayisə edir.

Bu sınaq Cloudflare şəbəkə gecikməsini, həqiqi AdSense auksionunu və real istifadəçi göstəricilərini ölçmür. Real p75 LCP, INP və CLS üçün ayrıca kifayət qədər trafik lazımdır.
