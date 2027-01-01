# Lent, səhifələmə və axtarış müqaviləsi

Bu sənəd ana və kateqoriya lentinin server, brauzer və botlar üçün vahid davranışını müəyyən edir. Görünüş [ekran atlasındadır](../ui/screens-and-states.md).

## Tək lent naviqasiyası

Ana və kateqoriya lentləri ilkin HTML-də render olunur. Sonrakı səhifələr `?page=N` ilə adi nömrəli linklərdir; JavaScript söndürüləndə də işləyir. Hər səhifə `config/feed.php → page_size` həddində kart qaytarır. Səhifələmə cari locale, kateqoriya və sort sorğusunu saxlayır. `page=1` əsas URL-ə normallaşır, son səhifədən böyük nömrə 404 verir. Standart `new` sırasının arxiv səhifələri öz canonical URL-i və səhifə nömrəli başlığı ilə indeksə açıqdır. Alternativ sıralamalar və SEO həddindən aşağı kateqoriyalar `noindex,follow` qalır. Nömrəli arxiv URL-ləri sitemap-ə əlavə olunmur.

Lentdə cursor/fragment API-si və sonsuz yükləmə yoxdur. Beləliklə, HTML səhifələmə yeganə naviqasiya mənbəyidir və hər sorğu cari public scope-u yenidən yoxlayır. Nömrəli səhifələr müxtəlif vaxtlarda açılanda arxiv dəyişə bilər: yeni məzmun dərc edilə, köhnəsi gizlədilə bilər. Bu, sabit oxu snapshot-ı deyil, həmişə aktual ictimai lentdir.

Ana və kateqoriya lentləri eyni `FeedQuery` read modelindən istifadə edir. Yalnız cari approved revision, uyğun locale, public status, yayımlanma vaxtı və kateqoriya üzrə nəticə verilir. Sabit tie-break eyni sort dəyərində nəticələri deterministik edir. Pagination dəstək, şərh və moderator siyahıları üçün ayrıca öz parametr adlarını saxlayır.

## Sort qaydaları

İctimai sıralamalar `config/lavbe.php → feed_orders` siyahısından gəlir:

- **Yeni:** `published_at DESC`, sonra etiraf ID-si.
- **Bu həftə** cari təqvim həftəsinin bazar ertəsi saat 00:00-dan indiki anadək yayımlanmış etirafları yenidən köhnəyə göstərir. Həftə sərhədi `LAVBE_FEED_WEEK_TIMEZONE` ilə təyin olunur. Standart `Asia/Baku` saat qurşağıdır və sorğudan əvvəl sərhəd bazadakı UTC vaxtına çevrilir.
- **Məşhur etiraflar** bütün tarix üzrə aktiv unikal dəstəkləri və təsdiqlənmiş unikal rəyçiləri çəkili xala çevirir. Çəkilər `config/feed.php` faylında `support_weight` və `commenter_weight` ilə təyin olunur.

Xal bərabərdirsə yayım vaxtı və ID sabit ardıcıllıq yaradır. Populyarlıq sorğusunun hər iki aqreqatı qruplaşmadan əvvəl cari dilin açıq etiraflarına və təsdiqlənmiş versiyalarına məhdudlaşır. Həftəlik lentdə uyğun etiraf qalmadıqda həmin həftəyə aid boş vəziyyət göstərilir. `EXPLAIN ANALYZE`, istehsala yaxın məlumat həcmi və real hostinqdə p95 ayrıca buraxılış yoxlamalarıdır.

## Başqa etirafları oxu

Bütün təsdiqlənmiş açıq mətnlərin tövsiyə hovuzu ortaqdır. Hər dil üçün 12 kateqoriyanın hər birindən ən yeni dörd və ən çox aktiv dəstəyi olan səkkiz yazı indeksə uyğun sıralanıb bir `UNION ALL` sorğusunda alınır. Əvvəl yeni yazılar götürülür, sonra təkrarlar çıxarılaraq hər mövzuda səkkiz yerə qədər doldurulur. Standart hədlər `config/lavbe.php` faylındadır. On dəqiqəlik ortaq keşdə yalnız ID-lər var. Hər sorğuda həm keş, həm də sessiya üzrə dil, açıq vəziyyət və cari təsdiqli versiya yoxlanır.

Ən çox üç başlıq ayrı-ayrı mövzulardan gəlir. Cari mövzu seçilmir. Yaxın mövzularla yanaşı mümkün olduqda bir yer başqa mövzuya ayrılır. Eyni mövzuda başlığın ortaq söz sayı üstünlük verir. Bərabərlikdə `config/feed.php` üzrə standart əlavə xal `0.75 × dəstək / (dəstək + 5) + 0.25 × oxunuş / (oxunuş + 50)` olur. Burada dəstək aktiv dəstəklərin, oxunuş isə razılıqla ölçülmüş unikal oxunuşların ümumi sayıdır. Bu iki göstəricinin əhatə dairəsi fərqlidir. Buna görə hər biri ayrıca çəkilənir. Xal bir ortaq sözün təsirindən aşağı qalır. Bərabər nəticələr qarışdırılır.

Sessiyada son 30 açılmış yazının ID-si və seçilmiş tövsiyə ID-ləri saxlanır. Oxunmamış tövsiyələr sıralarını qoruyur. Boş yerlər əvvəlcə oxunmamış yazılarla doldurulur. Öncədən yükləmə sessiyanı dəyişmir. Əlavə kuki və oxucu profili yaradılmır.

## Axtarış

Axtarış seçilmiş dilin təsdiqlənmiş açıq etirafları ilə işləyir. POST forması sorğunu HTTP gövdəsində daşıyır və nəticə formasında saxlayır. Nəticələr `noindex`, `private, no-store` və `no-referrer` qaytarır. Axtarış səhifəsində reklam və analitika söndürülür.

Axtarış formasının `category` və `subtopic` sahələri könüllüdür. Təkcə mövzu ilə axtarış mətn indeksini işlətmədən cari dildə təsdiqlənmiş oxucu yazılarını qaytarır. Alt mövzu yalnız görünən versiyanın mövzu indeksindəki cari seçiminə uyğun gələndə nəticə verir. Mətn və seçim birlikdə veriləndə hər iki şərt ödənməlidir. Səhifələmə və razılıq POST əməliyyatında süzgəclər saxlanır. JavaScript söndürüləndə alt mövzular əsas mövzuya görə qruplaşdırılır. Əsas seçim boşdursa server onu alt mövzunun unikal açarından tapa bilir. Ziddiyyətli cüt 422 qaytarır.

Dil üzrə indeks mətni bir, iki və üç simvol uzunluğunda hissələrə ayırır. Sorğu əvvəl indeksdən namizədləri seçir, sonra başlıq və mətndə ardıcıl literal uyğunluğu təsdiqləyir. Unicode normallaşdırması böyük və kiçik hərfləri uyğunlaşdırır və latın hərflərində vurğusuz axtarışı dəstəkləyir. Azərbaycan və türk dillərində nöqtəli və nöqtəsiz I ayrılır. Yapon kana fərqləri, durğu işarələri, söz fraqmentləri və qısa sorğular saxlanır. Başlıq uyğunluğu öndədir və eyni qrupda tarixlə sıralanır.

Yayım, redaktə, gizlətmə və geri çəkmə indeksi eyni verilənlər bazası əməliyyatında yeniləyir. İlkin miqrasiya mövcud təsdiqlənmiş açıq etirafları paketlərlə indeksləyir. POST axtarışları dillər üzrə ortaq limitə tabedir. Standart limit bir IP üçün dəqiqədə 30 sorğudur və `LAVBE_SEARCH_REQUESTS_PER_MINUTE` ilə dəyişdirilə bilər. Məşhur birsimvollu sorğuda çoxlu uyğunluq ola bilər. Faktiki hostinq üçün kataloq ölçüsü, indeks həcmi və paralel sorğu vaxtı ayrıca ölçülür.

## SEO və görünürlük

Canonical HTML səhifələri öz nömrəli URL-sinə işarə edir. Feed fragment endpoint-i yoxdur. Sitemap yalnız canlı public etirafları göstərir. Geri çəkmə və silmə sorğudan dərhal sonra feed və XML-dən məzmunu çıxarır; kənar keş yalnız bunun origin-də yenidən yoxlanmasına zəmanət verərsə istifadə oluna bilər. İctimai etiraf detail-i iştirakçıya görə dəyişən hissələr ehtiva edə bilər və ümumi HTML CDN keşi almır.

**Əlaqəli qəbul:** UI-02, FEED-01, FEED-02, FEED-03, DISC-01, DISC-02, SEO-04, PAG-02.

## Standart ünvanlar

Lent keçidlərində standart sıra və ilk səhifə yazılmır. GET və HEAD sorğularında `sort=new`, `page=1` və köhnə `?category=…` variantları yalnız dil, kateqoriya, alt mövzu və səhifə yoxlandıqdan sonra bir 301 ilə təmizlənir. UTM qəbul ünvanında qalır. Daxili səhifələmə və canonical onu daşımır. Təkrar və ya massiv şəklində göndərilən naviqasiya açarları 404 alır. `/topic/{category}` dil seçimindən asılı olduğu üçün cavab ümumi keşə yazılmır. Standart sıra ana səhifənin lələk ikonundan istifadə edir. Həftə və məşhur lentin öz ikonları qalır.

Köhnə `/{locale}/fiction` və kateqoriya variantı eyni dildə uyğun ümumi lentə keçir. Onların tarixi səhifə nömrələri ümumi lentdə eyni seçməyə uyğun gəlmir. Fərdi etiraf UUID-ləri və imzalı reklam yoxlaması dəyişmir. Ekvivalenti məlum olmayan ünvanlara kütləvi yönləndirmə yoxdur.

## LAV-208 · Alt mövzu lenti

Laravel və Worker cari dil, kateqoriya və alt mövzu daxilində görünən qeydləri `content_hash` üzrə qruplaşdırır. Hər qrupdan ən kiçik ID-li etiraf seçilir. Həftə süzgəci və populyarlıq sırası bundan sonra tətbiq olunur. Həmin etiraf gizlədilsə, növbəti görünən nüsxə onun yerini tutur.

Səhifənin mövcudluğu, ümumi say, növbəti keçid və standart ünvana yönləndirmə eyni seçimi istifadə edir. 13 etirafdan yalnız 12-si fərqli mətn daşıyırsa, ikinci səhifə həm adi, həm də `sort=new` variantında 404 qaytarır. 13-cü fərqli mətn əlavə ediləndə ikinci səhifə 200, `sort=new` variantı həmin səhifəyə 301 qaytarır. Kateqoriya lenti və fərdi etiraf ünvanları bu qruplaşdırmadan asılı deyil.
