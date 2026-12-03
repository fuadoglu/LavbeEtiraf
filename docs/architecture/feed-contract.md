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

## Axtarış

Axtarış eyni locale-də təsdiqlənmiş public scope-u yoxlayır. Forma POST edir; axtarış mətni URL, səhifə mənbəyi, referrer və analitikaya düşmür. Nəticələr `noindex`, `private, no-store` qaytarır və reklam/analitika daşımır. `%`, `_` və escape işarəsi literal kimi işlənməlidir. Böyük kataloqda tam mətn indeksi, tokenizer keyfiyyəti və sürət üçün hostingə uyğun ayrıca benchmark qalır.

## SEO və görünürlük

Canonical HTML səhifələri öz nömrəli URL-sinə işarə edir. Feed fragment endpoint-i yoxdur. Sitemap yalnız canlı public etirafları göstərir. Geri çəkmə və silmə sorğudan dərhal sonra feed və XML-dən məzmunu çıxarır; kənar keş yalnız bunun origin-də yenidən yoxlanmasına zəmanət verərsə istifadə oluna bilər. İctimai etiraf detail-i iştirakçıya görə dəyişən hissələr ehtiva edə bilər və ümumi HTML CDN keşi almır.

**Əlaqəli qəbul:** UI-02, FEED-01, FEED-02, FEED-03, SEO-04, PAG-02.
