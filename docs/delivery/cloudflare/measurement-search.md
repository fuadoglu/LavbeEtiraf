# LAV-164 · İctimai ölçmə və Google axtarışı

21 dekabr 2026 · [#338](https://github.com/fuadoglu/LavbeEtiraf/issues/338) · baza `40818d6`. [Qəbul matrisi](../acceptance.md) və [istehsal qaydaları](production.md) ilə birlikdə istifadə olunur. Hər bir qrupun geri dönüşünü ayrıca yoxla. Bu sənəd yayım, hesab dəyişikliyi və ya xidmət aktivləşdirməsi icazəsi vermir.

## LAV-168 · Xidmətlər üzrə yoxlama

- İlk ziyarətdə məlumat görünür. Bildirişi bağlamaq, oxumağı davam etdirmək və ya seçimləri açmaq razılıq vermir. [Google-un razılıq siyasəti](https://www.google.com/about/company/user-consent-policy/) və [AdSense CMP tələbləri](https://support.google.com/adsense/answer/13554116?hl=en) nəzərə alınır. Google xidmət hesabının icazələri oxucunun seçimini dəyişmir.
- Etirafın əsas ünvanında rəy sahəsi boşdursa toplu icazədən sonra 303 ilə yenidən göstərilən sənədə server öz ölçmə qaydasını tətbiq edir. Yarımçıq rəy və ya qaralama varsa seçim fon sorğusu ilə saxlanır. Açıq sənədin CSP qaydası dəyişmir, ölçmə növbəti uyğun açılışdan başlayır. Rəy mətni seçim sorğusuna qoşulmur.
- GA4 panelində etiketin aktivliyi, hesabatın alınması və sayılan hadisələr ayrıdır. OAuth xətasında xidmət hesabının token alma imkanını, Data API xətasında məhz Lavbe resursunun Viewer rolunu, uyğun axını və API vəziyyətini yoxla. Tək 403 səbəbi müəyyən etmir. Strukturlaşdırılmış cavabın yalnız icazəli xəta kodu, HTTP statusu və mərhələsi saxlanır. Düzəlişdən sonra eyni konfiqurasiya ilə növbəti uğurlu cavabı gözlə. Boş cavab da girişin işlədiyini təsdiqləyir.
- Search Console icmalında bütün göstəricilər eyni D1 sorğusundan gəlir. Sayt siyahısı, sitemap, Search Analytics və URL Inspection ayrıca göstərilir. Xəritənin faktiki oxunma tarixi yoxdursa xətasız cavab da qisməndir. Cari qrafik UTC saatının 05, 20, 35 və 50-ci dəqiqələrində işləyir. Gündə ən çox 96 yoxlama mümkündür. Növbə üç prioritet dilin hər birini 12 mövzu ilə cütləşdirir. Digər hər ikinci dövr 17 dilin növbəsinə ayrılır. Uyğun URL yoxdursa həmin cüt üçün müşahidəyə zəmanət yoxdur.
- Reklam keçidi, ads.txt, təsdiqli xidmət, səhifənin uyğunluğu və CMP ayrı yoxlanır. Cavab gəlmədikdə boş yer silinir. İmtinadan sonra əvvəlki cavabdan istifadə olunmur. Sintetik sınaq Google-un saytı təsdiqlədiyini və ya gəlir olduğunu sübut etmir.
- [LAV-189](https://github.com/fuadoglu/LavbeEtiraf/issues/388) üzrə lentin ünvanında `#` ilə başlayan fraqment varsa brauzer reklam yoxlamasını, CMP və AdSense yükləməsini başlatmır. Ünvan icazə gözlənilərkən dəyişərsə növbəti addım dayandırılır. Reklam sorğusundan 60 saniyə sonra yalnız statusu və məzmunu olmayan boş yer yığışdırılır. Bu müddət tətbiqin seçimidir. [Google-un status qaydasına](https://support.google.com/adsense/answer/10762946?hl=en-GB) əsasən `unfilled` boş yeri göstərir. Vaxt həddi `filled`, `unfill-optimized` və ya daxilində məzmun olan statusu naməlum yerə müdaxilə etmir. Təkrar reklam sorğusu verilmir.
- Panel ana səhifənin və mövzu lentinin reklam ayarlarını ayrıca göstərir. Açıq rəy forması həmin etirafın lentdəki reklam qərarını gizlətmir. Bir etiraf həm açıq rəy formalarının, həm də reklam qərarlarının sayına daxil ola bilər. Reklam qərarları yalnız uyğun dildə, qüvvədə olan versiya ilə yayımlanmış qonaq və heyət yazıları üzrə hesablanır. Bir kartın təsdiqi bütün lentin uyğun olduğunu və ya reklam göstərildiyini bildirmir.
- Worker yalnız Google CMP-dən uğurlu yekun TCF cavabı alanda regionun tətbiq şərtini yoxlayır. GDPR tətbiq edilirsə, TC sətri, Google-un təchizatçı siyahısında göstərilməsi, ona verilmiş icazə və məqsəd seçimləri yoxlanır. 1, 3 və 4 üçün razılıq tələb edilir. 2, 7, 9 və 10 üçün razılıq və ya həm təchizatçı, həm də məqsəd üzrə qanuni maraq siqnalı tələb edilir. Yükləmə vaxtı seçim yenidən açılarsa reklam dayandırılır.

## A · Oxu nə vaxt ölçülür

İctimai və təsdiqlənmiş sənəd üçün əsas səhifə, mövzu, alt mövzu və etiraf ayrıca seçilir. Rəy forması HTML-də və JavaScript söndürüldükdə işləyir. Rəylərin sayı, rəy formasının açıq olması və davamların mövcudluğu adi ictimai oxunu istisna etmir. Müəllifin şəxsi əməliyyatları, heyət və etibarlı heyət cihazı, daxili axtarış, yazı, şikayət, DNT/GPC, bot, öncədən yükləmə, şəxsi parametrlər, uğursuz cavab və razılıqsız baxış kənarda qalır. Reklam, yerli sayım, unikal oxu və tarixçə öz şərtlərini saxlayır.

- `ads-check.tsx` qərarı səth, icazə və səbəblə qaytarır. `eligible` yerli icazədir. Xüsusi oxucu üzrə izləmə jurnalı yaradılmır. Şəbəkə, bloklayıcı və ya brauzer məhdudiyyəti nəticəsində hadisə çatmaya bilər.
- `public-analytics.tsx` yalnız görünən sənəddə ayar versiyası ilə eyni mənşəli, keşlənməyən yoxlama aparır. Sənəd üçün bir əl ilə göndərilən baxış var. 15 saniyəlik aktiv oxu və statistika sətrinin azı yarısının fasiləsiz iki saniyə görünməsi ayrıca siqnallardır. Klik yeni baxış sayılmır. Geri qayıtma, yenidən qoşulma, gecikmiş cavab və başqa tabdan imtina eyni sənədə ikinci baxış yaratmamalıdır.
- [LAV-188](https://github.com/fuadoglu/LavbeEtiraf/issues/387) üzrə `active_read_15s` yalnız analitika icazəsi təsdiqlənmiş ictimai etirafda bir dəfə göndərilir. Sürüşdürmə, ekrana toxunma və ya düymə basışından sonra ən çox 15 saniyə hesablanır. Səhifə fokusda, görünən və onlayn olmalıdır. Taymerin kiçik gecikmələri keçən vaxtı azaltmır. İki saniyədən uzun fasilə, saatın geri getməsi, fokus itkisi və ya icazənin təkrar yoxlanması zamanı sayım yeni hərəkət gözləyir. Əvvəlki aktiv müddət saxlanır. İmtinadan sonra həmin sənəddə sayım bitir. `next_confession` tövsiyəyə etibarlı kliki bildirir. Hədəf ünvanı və yazı identifikatoru ötürülmür.
- `measurement-frame.ts` hər iki rejimdə ayrıca sandbox CSP tətbiq edir. `credentialless` dəstəkli brauzerdə yalnız `https://www.lavbe.com/{dil}/external-consent/frame` ünvanında, adi sessiyadan təcrid olunmuş müvəqqəti sənəd işləyir. Bu hostda tətbiq açılmır. Çərçivənin valideyni dəqiq `https://lavbe.com` olmalıdır. Çərçivə öz mənşəyini və müvəqqəti rejimi yoxlayır. Kuki ilə gələn sorğu rədd edilir. Digər brauzerlərdə əsas hostda yalnız skript icazəli, qeyri-şəffaf mənşəli çərçivə qalır. Çərçivə valideynin mətnini, formalarını və kukilərini oxuya bilmir. Bir dəfə qurulan MessageChannel yalnız tanınmış səth, dil, məhdud hadisə və icazəli mənbəni daşıyır. Mənbə yoxdursa boş qalır. POST və yönləndirmədə itən mənbə bərpa edilmir. Reklam parametrlərindən üzvi trafik düzəldilmir.
- Visit analitikası üçün mövcud açıq razılıq tələb olunur. İzah 17 dildə yenilənib. Saxlama və ya razılıq məqsədi genişləndirilərsə əvvəlcə ayrıca operator qərarı lazımdır. Yalnız açıq razılıq yenidən yoxlandıqdan sonra müvəqqəti sənədin yaddaşında teqin iki analitika dəyəri yaşaya bilər. Brauzerin adi kukilərinə heç nə yazılmır. İmtina çərçivəni silir. Qeyri-şəffaf rejimdə bütün saxlama icazələri bağlı qalır. Bu rejimin anonim sorğuları Realtime-da görünməyə bilər. Hər iki rejimdə reklam icazələri bağlıdır. Teq razılıqdan əvvəl yüklənmir. Sənədlər arasında eyni oxucunu və ya sessiyanı birləşdirmək olmur. Yeni axının qəbulu və atribusiya sübut edilmədən sessiya müqayisəsi etmə.
- Könüllü yerli sayım ayrıca bayraq və seçimlə işləyir. Limit bütün dillər üzrə UTC günü üçün 10 000 uyğun HTML cavabıdır. Həddə çatmış sayım aşağı sərhəddir.
- [LAV-178](https://github.com/fuadoglu/LavbeEtiraf/issues/364) üzrə yazı rejimində Worker hər gün 00:01 UTC-də həm könüllü `reader_daily`, həm də server `delivery_daily` cəmlərini təmizləyir. Yalnız cari UTC günü və əvvəlki 89 gün saxlanır. Sayımın söndürülməsi bu müddəti uzatmır. Yalnız oxu rejimində planlayıcı məlumatı dəyişmir.

Yoxlamada əvvəlcə razılıqsız və heyət cihazında ötürmənin bağlı olduğunu təsdiqlə. Sonra təmiz oxucu pəncərəsində yalnız analitikaya razılıq ver, məqalə aç və GA4 Realtime hesabatında hadisəni yoxla. Test sonunda razılığı geri götür. Skriptin yüklənməsi, şəbəkə cavabı və Realtime nəticəsi ayrı sübutlardır.

Sintetik nümunədə `config.send_page_view=false` olur. İstinad yalnız dəqiq icazəli HTTPS kökü olduqda saxlanılır.

```json
{"name":"page_view","fields":{"content_locale":"az","page_type":"confession","page_location":"https://lavbe.com/az/confession","page_title":"Lavbe","page_referrer":"https://www.google.com/"}}
```

Bu yol yalnız analitika üçündür. Canonical və sitemap fərdi açıq URL-ləri saxlayır. [GA4 səhifə baxışları](https://developers.google.com/analytics/devguides/collection/ga4/views) və [DebugView](https://support.google.com/analytics/answer/7201382?hl=en) üzrə təsdiqlənmiş diaqnostika axınında təmiz profil, imtina, AZ lentindən giriş, açıq rəyli etiraf, birbaşa giriş, 15 saniyəlik aktiv oxu və növbəti yazını sına. Həqiqi rəy göndərmə. Şəbəkədə açılmış parametr, başlıq və paketləri yoxla. Xam HAR saxlama. Yerli icazə, tək sorğu, Realtime/DebugView qəbulu və emal edilmiş mənbənin hər birini ayrı tarixlə qeyd et. Diaqnostika rejimini bağla.

## B · Google saytı necə görür

[SEARCH_CONSOLE_ACCOUNT üçün mövcud təhlükəsiz yol](production.md#search-console-üçün-təhlükəsiz-qoşulma) qüvvədədir. GSC → GA4 bağlantısı ayrıca yoxlanır. [GA4 Admin → Product links → Search Console links](https://support.google.com/analytics/answer/10737381?hl=en) bölməsində düzgün veb axını və domeni saxla. Dəyişiklik tələb olunarsa GA4 Editor və GSC verified owner səlahiyyəti lazımdır. GA4-də `content_locale` və `page_type` üçün event-scoped xüsusi ölçüləri yoxla. GA4 Data API üçün Lavbe resursunun Viewer icazəsi ayrıca təsdiqlənib. [Qoşulma qaydası](production.md#ga4-realtime-üçün-məhdud-oxu) yalnız həmin xidmət hesabı ilə ayrılıqda `analytics.readonly` tokeni almağı nəzərdə tutur. Search Console tokeni analitika sorğusuna keçmir.

GA4 Realtime sabit axın üzrə son 30 dəqiqənin beş hadisə sayını qaytarır. Panel təzə nəticədə hər birini ayrıca göstərir. Boş cavab sıfırdır. Son müsbət müşahidənin UTC vaxtı hesabatın alındığı vaxtdır. Üst-üstə düşən pəncərələr toplanmır. Hesabatın filtrini paneldəki dil və ay seçimi dəyişmir. Parametrlər, ünvan, başlıq, istifadəçi və sessiya məlumatı soruşulmur. İcazə və kvota xətası zamanı köhnə saylar cari nəticə kimi göstərilmir. `tests/provider-monitor.test.ts` resurs, axın, icazə, təkrar icra, ayar dəyişməsi və boş nəticəni yoxlayır.

1. Google Cloud Console → APIs & Services bölməsində Search Console API-ni yoxla. IAM → Service Accounts altında yalnız bu inteqrasiya üçün ayrıca hesab seç. Search Console → Settings → Users and permissions bölməsində uyğun resurs üzrə minimum oxu icazəsi ver. Layihə idarəçiliyi vermə. Yalnız operatorun ayrıca təsdiqlədiyi prefiks sahibliyi üçün [istehsal təlimatındakı](production.md) FILE prosedurunu tətbiq et. Hesab JSON-u brauzerə, adi dəyişənə, çata, CI-yə və D1-ə düşməməlidir.
2. Domen artıq təsdiqlidirsə DNS-ə toxunma. Təsdiq həqiqətən yoxdursa Search Console → Add property → Domain bölməsində Google-un verdiyi TXT-ni yalnız səlahiyyətlə Cloudflare DNS → Records altında kök üçün ayrıca əlavə etmək olar. Mövcud qeydlər qalır. Prefix yalnız dəqiq HTTPS əsas hostu əhatə edir.
3. Worker planlayıcısı eyni 15 dəqiqəlik icazədən istifadə edir. Yalnız `sites.list` tərəfindən qaytarılmış uyğun resurs seçilir. `GOOGLE_SITE_FILE` qurulubsa yalnız HTTPS prefiksi qəbul olunur. Digər quraşdırmalarda domenə üstünlük verilir. İcazə, səhv sorğu, kvota, xidmət xətası və vaxt aşımı ayrıdır. Ayrı xidmətlərin son cəhdi, son uğuru və növbəti cəhdi UTC ilə göstərilir. Uğursuz çağırış sağlam nəticəni silmir. Xam Google cavabı yazılmır.
4. [Search Analytics](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) üzrə ən son müşahidə olunan yekun günü 35 günlük filtrsiz tarix sorğusu müəyyən edir. PT təqvimi ilə geriyə 28 gün yenilənir. İlk sorğu həmin dövrün başlanğıcını əhatə etmirsə eyni 28 gün üçün filtrsiz cəmlər ayrıca alınır. Hər uğurlu dövrdə bir dil işlənir. Fasiləsiz 17 dövr 4 saat 15 dəqiqədir. Əhatə real sətirlər üzrə göstərilir. Köhnə boşluq 28 günlük pəncərədən kənardadırsa mövcud təsdiqli CSV yolundan istifadə et.
5. Domen və ya prefix cəmi, əsas host və seçilmiş dilin səhifə filtri ayrıdır. Cihaz və ölkə sətirləri məhdud ola bilər. CTR cəmi klik / cəmi göstərim, mövqe göstərimlə çəkili ortadır. Sıfır göstərimdə hər ikisi naməlumdur. Detal üçün 1 000 sətirlik səhifələr, ən çox 3 000 sətir və tamlıq yoxlaması var. Həddi aşan cavab yazılmır. Gündəlik detal üçün əlavə 12 000 sətirlik tətbiq həddi var. Bu limit başqa xidmətlərin resurs istifadəsinə təminat vermir.
6. `search_daily` cəmləri, `search_devices` detalları saxlayır. Eyni gün, dil və ölkə üçün əvvəlki `growth_performance` açarı qorunur. API və CSV toplanmır. İş icazəsi dəyişibsə köhnə cavab yazılmır. [URL Inspection](https://developers.google.com/webmaster-tools/v1/urlInspection.index/inspect) yalnız mövcud ictimai versiyalara aiddir. KO, JA və EN prioritetləri 17 dil üzrə növbə ilə balanslaşır. 24, 72 və 168 saat müşahidə hədəfləridir. Yoxlanmış nümunədəki nəticəni bütün bazaya aid etmə.
7. GSC → Sitemaps bölməsində əsas XML artıq təqdim olunubsa yenidən göndərmə. Uğur əlaməti seçilmiş resurs, təzə `search_sync`, həqiqi dövr üçün cəmlər, xəritənin son oxunuşu və cari versiyadan yoxlanmış nümunədir. Hesabat olmayan günə sıfır yazma.

### LAV-195 · URL yoxlaması gecikəndə

[İş #401](https://github.com/fuadoglu/LavbeEtiraf/issues/401) üzrə yalnız [URL Inspection](https://developers.google.com/webmaster-tools/v1/urlInspection.index/inspect) xidmətinin tam uyğun ünvanına POST sorğusunu ən çox 15 saniyə gözləyirik. Bu, yerli seçimdir. Ən gec halda həmin dövrənin son yazısı 8 saniyə əlavə gözləyə bilər. OAuth, GA4, sayt xəritəsi, axtarış statistikası və digər sorğuların 7 saniyəlik həddi dəyişmir.

Vaxt bitərsə son uğurlu yoxlamanın tarixi və nəticəsi qalır. Digər hesabatlar müstəqil yazılır. Eyni dövrədə ikinci cəhd edilmir. İlk belə xətadan sonra növbəti uyğun 15 dəqiqəlik dövrəni gözlə. Təkrar xətalarda mövcud artan fasilə qüvvədədir. Gecikmə indeks statusunu dəyişmir.

### LAV-175 · Ölkə bölgüsünün yenilənməsi

Worker-də Search Console üzrə ölkə paneli, ölkə seçimi və cihaz bölgüsü eyni gün və dil üçün son uğurlu `search_devices` seçməsini oxuyur. `updated_at` idxal vaxtıdır. Ölkə növbəti bölgüdə yoxdursa, əvvəlki klikləri cari cəmə daxil edilmir. Dilin günlük yekunu ayrıca sorğudan alınır. Məhdud ölkə bölgüsünün cəmi yekundan fərqlənə bilər.

Daha yeni dil yekunu gəlib bölgü boş qalıbsa, əvvəlki cihaz sətirləri bazada qalır və cari hesabatdan çıxır. Panel məlumat olmadığını göstərir. Təkrar ölkə və cihaz açarı və ya yarımçıq səhifə xətası olduqda bütün əməliyyat əvvəlki uğurlu seçməni qoruyur.

### LAV-194 · Son Search Analytics sorğusunun əhatəsi

Cari hesabatda 28 günlük dövr üzrə Search Console resursu, əsas hostun səhifələri və həmin dəfə sorğulanan dil üçün cavab gələn günlərin sayı ayrıca göstərilir. Dil üzrə göstərim olan günlər ayrıca sayılır. Cihaz və ölkə bölgüsünün əhatəsi dil yekunu olan günlərdən neçəsi üçün ən azı bir bölgü sətrinin gəldiyini göstərir. Göstərim alıb bölgüsü gəlməyən günlərin sayı və həmin sorğunun bölgü sətirlərinin sayı da görünür. Bunlar aylıq filtrdən və gündəlik sətir büdcəsindən ayrıdır. Boş bölgü sıfır trafik demək deyil. Əvvəlki versiyanın hesablamadığı göstərici növbəti uğurlu cəhdədək naməlum qalır.

Dörd sorğunun hər səhifəsində JSON obyekti tələb olunur. Boş obyekt və ya boş `rows` siyahısı etibarlı boş cavabdır. Səhv formatlı nəticə boş cavab kimi işlənmir. Həmin cəhd natamam sayılır və əvvəlki uğurlu məlumat qorunur. Son uğurun vaxtı cari cəhdə və resursa uyğun gəlmirsə, onun göstəriciləri son cəhdin nəticəsi kimi göstərilmir. Əlavə provayder sorğusu və ya xam cavabın saxlanması tələb olunmur.

API ölkə sətirlərini CSV ilə ortaq `growth_performance` açarına yazmır. Əvvəlki qeydin mənbəyini tarix və rəqəm uyğunluğundan çıxarmaq olmaz. Həmin gün və dil üçün API bölgüsü və daha yeni dil yekunu yoxdursa, saxlanmış ölkə sətirləri ayrıca göstərilir. Mənbə dəqiq bilinməyəndə paneldə tire görünür. Yenilənmə vaxtı UTC ilə verilir.

## C · Köhnə yollar

[Tarixli HTTP inventarı](legacy-urls.csv) anonim ictimai yollardan ibarətdir. 48 GSC nümunəsi və 28 nəzarət yolu təkrarsızdır. `before_status`, `hops` və `final_status` canlı ilkin müşahidəni göstərir. `after_status` yalnız yayım sonrası doldurulur. CSV açıq marşrut siyahısıdır, yönləndirmə konfiqurasiyası kimi icra edilmir. Təkrar ixracda yeni query, istifadəçi mətni, gizli parametr və formula prefikslərini qəbul etmə.

Təsdiqlənmiş ictimai GET/HEAD aliası eyni dildə yoxlanmış son ünvana gedir. Müvafiq ekvivalenti təsdiqlənməyən köhnə yollar 404 qalır. Heç bir səhifənin daimi ləğvi sübut edilmədiyindən 410 tətbiq edilməyib. Mail hostu Worker-dən kənardadır. HTTP 530 məktubun çatdırılması barədə nəticə vermir. Poçt sahibi mövcud veb konfiqurasiyanı ayrıca araşdırmalıdır. E-poçt yönləndirməsini, MX, TXT, A, AAAA, CNAME, proxy, port və NS-i dəyişmə.

Gizli seçimlər və kuki, boş axtarış mesajları etibarlı [data-nosnippet örtüyündə](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag) qalır. Əsas mətn və əlçatanlıq elanları qorunur. [HTTP statusu](https://developers.google.com/search/docs/crawling-indexing/http-network-errors), son tarama, Google canonical və faktiki çıxarış ayrılıqda yoxlanır. Removals və toplu sorğu yoxdur. Yalnız yeni yayım və ayrıca səlahiyyətdən sonra sahib az sayda mühüm URL üçün URL Inspection üzərindən yenidən tarama istəyə bilər.

## Sınaq və geri dönüş

| Qrup | Təkrar sınaq | Geri dönüş və dayandırma |
| --- | --- | --- |
| GA-01–04 | `tests/production-entry.test.ts`, `tests/consent.test.ts`, `tests/parity.test.ts`. 17 dil üzrə dörd səthin markup-u, sintetik açıq və bağlı müzakirələr, Chromium daxilində təcrid, nümunə paket, iki tab, görünmə və versiya | Sızma və ya dublikat varsa admin ayarından yalnız GA4-ü söndür. Əvvəlki ölçmə koduna qayıtmazdan əvvəl təmiz profil və imtina sınağını təkrarla. |
| SC-01–04 | `tests/provider-monitor.test.ts`, `tests/staff-growth.test.ts`. PT, DST, prefiks, 1 001 sətir, natamam cavab, köhnəlmiş iş, 403 və 429, filtrlər, versiya. SC-04 üçün real xidmət hesabı ilə ayrıca icra tələb olunur. | Planlı oxunu həmin Worker-dən GSC secret əlaqəsini ayırmaqla saxla. Digər xidmətlərin və cədvəllərin məlumatını qoru. |
| SEO-01–02 | `tests/production-entry.test.ts`, `tests/sitemap.test.ts`, `tests/release-seo.test.ts`. Real ictimai inventarın lokal marşrutları, əks nümunələr, XML və 17 dildə brauzer DOM-u | Sağlam ünvan itərsə və ya 5xx artarsa C qrupunun marşrut dəyişikliyini geri al. Əvvəlki Worker-i bərpa etmək də mümkündür. DNS və poçta toxunma. |
| PERF-01 | Üç yol, iki ekran, üç təkrar. Yalnız LCP, CLS, TBT, JS ötürülməsi və xarici sorğu sayını saxla. İcazəli sınaqda real ölçmə kodunu lokal imitasiya ilə əvəz et. | Eyni cihaz, paket, model və profil şərtlərində təkrarla. Lokal simulyasiyanı faktiki istifadəçi sürəti kimi təqdim etmə. |

```bash
git diff --check
python3 -B scripts/check_docs.py
python3 -B -m unittest discover -s scripts
npm run build
npm run test:js
composer test
# Yalnız ayrıca, müvəqqəti MariaDB test bazası ilə
composer test:mysql
(
  cd cloudflare
  npm run build
  npm run inventory
  npm run typecheck
  LAVBE_FULL_CRAWL=1 npm run test:evidence
  python3 -B -m unittest discover -s scripts -p test_package_production.py
)
# Yalnız hazırda buraxılmış variant
python3 -B scripts/check_seo_release.py https://lavbe.com
```

### Buraxılışdan sonra

| Vaxt | Məsul və yoxlama |
| --- | --- |
| Yayım günü | Operator aktiv Worker, Git SHA, D1 bərpa nöqtəsi, miqrasiya, cron, 5xx, razılıq, tək hadisə, 17 dil və inventarın son HTTP cavablarını yoxlayır. GA4 üçün yalnız razılaşdırılmış test axını açılır. |
| 24–48 saat | Analitika məsulu DebugView, Realtime, emal edilmiş Session source / medium və kanal qrupunu, GSC son tam PT gününü, sitemap oxunuşunu və API icazəsini yoxlayır. Google üzvi klikinin əsas mənbəyi GSC-dir. |
| 7-ci gün | SEO məsulu eyni URL nümunələrində yeni tarama vaxtını, canonical fərqini və 404 qruplarını müqayisə edir. Yazı versiyası dəyişibsə əvvəlki müşahidə təzə sübut hesab edilmir. |
| 28-ci gün | Operator 17 dilin günlük əhatəsini, buraxılmış günləri, CTR, çəkili mövqe, cihaz/ölkə əhatəsi və xətaları əvvəlki uyğun dövrlə müqayisə edir. |

Google-un yenidən taraması gözlənilir. Axtarışdakı başlığın və ya nəticənin dəyişmə tarixi təmin edilmir. Bu plan əlavə planlayıcı yaratmır.

## LAV-169 · İctimai Worker üçün ayrıca sayğaclar

[ADV-11](../acceptance.md) ictimai Worker üçün A bölməsindəki razılıqdan əvvəl tam bloklama qaydasını yalnız aşağıdakı rejim açıldıqda dəyişir. Hər iki keçid ayrıca idarə olunur. Heç biri unikal oxunuşu, maraq tarixçəsini, reklamı, AI-ni və ya yeni ödənişli planı aktivləşdirmir.

1. Əvvəlcə D1-də `0035_delivery_daily.sql` tətbiq et. Mövcud cədvəlləri dəyişmir. `/ready` yeni cədvəl və ya tələb edilən sütun olmayanda 503, miqrasiyadan sonra 200 qaytarmalıdır. Sayğac bağlandıqda da əvvəlki cəmlər müddət bitəndə silinir. `APPROVED_DELIVERY_COUNTS=v1` ilə server 17 dildə uyğun 200 HTML cavablarını UTC günü, dil və dörd səhifə növü üzrə sayır. Sayım üçün identifikator və kuki yaradılmır. Təkrar yükləmə yenidən sayılır. Cihaz, heyət, bot, öncədən yükləmə, məxfilik siqnalı, şəxsi səhifə və səhifə statistikasından imtina sayımı dayandırır. Bu, botların hamısının süzüldüyü demək deyil. Yalnız bu gün və əvvəlki 89 gün saxlanır. Təmizləmə 00:01 UTC-də işləyir.
2. Gündəlik hədd sayt üzrə 10 000 artımdır. Hər cəhddə yalnız həmin günün ən çox 17 dil sətri cəmlənir. Həddən sonra yoxlama oxunuşları davam edir. 31 gündə ən çox 310 000 sayğac artımı mümkündür. Bu rəqəm bütün D1 əməliyyatları üçün xərc zəmanəti vermir. Paneldə ay və dil filtrini, gündəlik bölgünü və limit işarəsini yoxla. Könüllü `reader_daily` eyni cavabı əhatə edə bilər. Bu iki göstəricini toplama.
3. Operator hüquqi əsası və məlumatlandırmanı təsdiqlədikdən sonra `APPROVED_GA4_ADVANCED=v1` bütün dillərdə [Google Advanced Consent Mode](https://developers.google.com/tag-platform/security/guides/consent) tətbiq edir. Admin GA4 keçidi və etibarlı ölçmə ID-si yenə tələb olunur. Dörd ilkin dəyər `denied` olur. Seçim yoxdursa versiyalı təkrar yoxlamadan sonra ayrıca çərçivədə tətbiq yalnız bir ümumiləşdirilmiş `page_view` göndərir. Mənbə boş qalır. Google şəbəkə ünvanını görür. Çərçivə analitika kukisi saxlamır. İmtina, DNT/GPC, gizli ekran, heyət, yoxlama xətası və ya başqa versiya bu rejimi bağlayır. İcazə verildikdə növbəti uyğun sənəd A bölməsinin qaydası ilə işləyir. Reklamın üç dəyəri bağlı qalır. Kukisiz siqnal Realtime sətrinə və ya modelləşdirilən istifadəçiyə zəmanət vermir.
4. Yoxlama üçün sintetik Worker-də ADV-11 və GA-02/03/04 sınaqlarını, panelin 17 dilini və səhifə limitini işlə. Canlıda versiyanı, hər iki bayrağı, cari sayları, Google hesabatının vaxtını və imtina zamanı teqin olmamasını ayrıca yoxla. Geri dönüşdə müvafiq bayrağı sil və ya əvvəlki Worker-i bərpa et. Mövcud istifadəçi seçimlərini, D1 cədvəllərini və köhnə arxivi silmə.

### Operatorun əhatə seçimi

Hər üç xidmət ilkin vəziyyətdə bağlıdır. Regional məhdudiyyət üçün müvafiq keçiddə versiyadan sonra iki nöqtə və vergüllə ayrılmış ISO 3166-1 alpha-2 ölkə kodları verilir. Cədvəldəki ölkələr sintetik sınaq üçündür. Faktiki ölkə siyahısını hüquqi əsas, bildiriş və xidmət konfiqurasiyası təsdiqlənəndən sonra operator müəyyən edir.

| Keçid | Regional sınaq | Tətbiq sahəsi |
| --- | --- | --- |
| `APPROVED_DELIVERY_COUNTS` | `v1:JP` | Yalnız ümumi server cavabları. Adminin yerləşdiyi ölkə təsdiqlənmiş hesabatı gizlətmir. |
| `APPROVED_GA4_ADVANCED` | `v1:TR,GB` | Seçimdən əvvəl kukisiz ümumi səhifə siqnalı. Digər regionlarda əvvəlki açıq razılıq qaydası qüvvədədir. |
| `APPROVED_GOOGLE_ADS` | `certified-v1:GB` | Uyğun lentlərdə reklam üçün əlavə şərt. İstifadəçi icazəsi, Google CMP, dil, məzmun və sayt təsdiqini əvəz etmir. |

Siyahısız `v1` və `certified-v1` əvvəlki qlobal icazədir. Bu dəyərləri yalnız qlobal əhatə təsdiqlənibsə işlət. Siyahı ilə işləyən Worker sorğunun `cf.country` dəyərini yoxlayır. Dil, brauzer başlığı və istifadəçinin yazdığı ölkə məlumatı bu yoxlamaya təsir etmir. Təkrarlanan, boş, kiçik hərfli və ya tanınmayan kod bütöv siyahını bağlayır. Ölkə müəyyən edilmirsə regional icazə verilmir. Bu qərar üçün ölkə bazaya yazılmır. Adminin “Ölçmə mənbələri” bölməsində hər xidmət üçün təsdiqli ölkələrin kodları, bütün ölkələr və ya bağlı vəziyyət görünür. Bu məlumat yalnız təsdiqlənmiş konfiqurasiyadan gəlir. Ziyarətçinin olduğu ölkə bu panelə ötürülmür.

### İstifadəçi nəyi dəyişə bilir

- Açıq səhifə cavabları təsdiqlənmiş əhatədə standart olaraq sayılır. `/{dil}/legal/cookies#cookie-choices` bölməsində ayrıca imtina və bərpa var. Standart vəziyyət istifadəçi icazəsi kimi işarələnmir. “Aktiv et” və “Söndür” düymələrində yalnız istifadəçinin verdiyi qərar seçilmiş görünür. Seçim edilməyənədək bu sayğac ayrıca kuki yazmır. Seçimdən sonra yalnız aktiv və ya bağlı vəziyyət mövcud seçim müddətinə Secure, HttpOnly kukisində saxlanır.
- Əvvəlki səhifə statistikasından imtina ayrıca seçim verilənədək qorunur. Könüllü statistikanı yenidən açmaq həmin imtinanı ləğv etmir. Server sayğacının bərpası unikal oxu, tarixçə, GA4 və reklam icazələrini dəyişmir.
- Yeni avtomatik rejim üçün əvvəlki məlumatlandırma yaddaşı kifayət etmir. Yenilənmiş bildirişdə ayarlara keçid göstərilir. Bağlama və oxumağa davam etmə icazə vermir. Toplu imtina server sayğacını və seçimdən əvvəlki Google siqnalını da dayandırır. Açıq tablara yalnız dayandırma siqnalı verilir.
- Gizli və ya oflayn tabda başlanmış məhdud GA4 çərçivəsi silinir. Həmin sənədə qayıtmaq ikinci baxış göndərmir. Şəbəkə kəsilsə, köhnə reklam yoxlaması yenidən qoşulandan sonra yer açmır. İmtina əvvəlki anonim cəmləri silmir.

Canlı sınaq üçün eyni profil üzrə əvvəl seçim etmədən, sonra imtina və ayrıca bərpa ilə yoxla. Şəxsi parametrləri və məzmunu qeyd etmə. [Google-un razılıq siyasətinə](https://www.google.com/about/company/user-consent-policy/) və [AdSense CMP tələblərinə](https://support.google.com/adsense/answer/13554116?hl=en) uyğunluğu ayrıca təsdiqlə. Hazırkı sınaqlar Google tərəfindən reklam təsdiqi və ya [GA4-də modelləşdirmə](https://support.google.com/analytics/answer/11161109?hl=en) sübutu vermir.
