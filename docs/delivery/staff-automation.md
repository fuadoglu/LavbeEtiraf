# Heyət paneli və AI iş sahəsi

**İlkin vəziyyət** — Xarici sorğular bağlıdır. İcazə verilmiş dil və sınaq qrupu yoxdur. Büdcələr və ilkin hədəflər sıfırdır. Planı provaydersiz yoxlamaq mümkündür. Lokal avtomatik sınaqlar sintetik mətn və imitasiya edilmiş cavablardan istifadə edir. Canlı provayder, real məzmun ötürülməsi, dəqiqlik və xərc bu sınaqlarla təsdiqlənmir.

## İş bölgüsü

`/{locale}/moderation` ünvanında əvvəlcə təcili işi yoxla. Filtrlə seçdiyin siyahıdan etirafı aç, sonra eyni siyahıya qayıt və ya təsdiqdən sonra növbəti uyğun işə keç. Xülasəni açanda icazəli dillər üzrə təcili AI baxışına və təkrar yoxlamaya keçidlər görünür. Admin həmçinin cari gündə cavab müddəti keçmiş, hələ rezervdə olan sorğuları görür. Bunlar provayderdə uğursuz əməliyyatın sübutu deyil. Rəy, müəllif cavabı və davam üçün bir növ seç. Qərardan əvvəl ana yazını oxu. Hazır CSV idxalı, nümunə və səbəb qaydaları [moderasiya sənədində](../moderation-privacy.md) izah olunur.

`/{locale}/moderation/automation` ünvanında moderator yalnız öz dillərinin **AI baxışı** bölməsini görür. Təcili işlər hələ qərar gözləyir. Təkrar baxışdakı nümunələr artıq açıqdır. Uyğun nümunəni yoxlanmış kimi işarələ. Problemli yazını adi qərar ekranında əsaslandıraraq gizlət. Admin bütün dillərdə işləyir və plan, qaralamalar, idarəetmə bölmələrini də görür.

**SEO və gəlir** bölməsində gecikən və uğursuz işlər, son uğurlu icra vaxtı və təsirlənən dillər görünür. Dil keçidi son SEO ölçməsini açır. Planlayıcını və əlaqəni bərpa etdikdən sonra operator göstərilən dil üzrə SEO yoxlamasını icra edir. Bu yoxlama IndexNow göndərişini təkrarlamır. Mövzu həddinə yalnız insan yazıları daxildir.

## Gündəlik plan

1. Admin **Gündəlik plan** bölməsində dil, mövzu və növ seçir. Etiraf və rəy üçün ayrı qaydalar var. Əvvəlcə dil və mövzu cütünün qaydası, sonra dilin qaydası, sonda ümumi qayda tətbiq edilir. 17 dil və 12 mövzu üzrə cəmi 408 seçim var.
2. Minimumu, maksimumu və AI həddini daxil et. Hər seçim üçün maksimum 25-dir. Təsir edəcəyi seçimlərə baxıb təsdiqlə. Plan və ya gün dəyişibsə yenidən önbaxış et. Gündəlik təsadüfi hədəf eyni intervalda sabit qalır. Gün `LAVBE_FEED_WEEK_TIMEZONE` üzrə dəyişir, ilkin dəyər `Asia/Baku`dur.
3. Bu gün ilk dəfə yayımlanan qonaq və heyət yazıları hədəfdən çıxılır. Son 30 dəqiqədə baxışa verilmiş yazılar birlikdə həmin seçim üçün ən çox bir yer saxlayır. Qalıq AI həddi ilə məhdudlaşdırılır. Yayımlanmış AI yazıları və ayrılmış yerlər də çıxılır. Məsələn, hədəf 6, AI həddi 3, insan yazısı 4, gözləyən yazı 1, hazır AI qaralaması 1 olduqda boş yer qalmır.
4. Redaktə və bərpa yeni ilk yayım sayılmır. Geri çəkilmiş AI yazısının yerinə avtomatik yenisi əlavə olunmur. Köhnə məlumatlarda mövcud yayım tarixi başlanğıc götürülür. Təsdiqlənən CSV mənbəyi heyətə aid edilir, qalan naməlum mənbələr ayrıca göstərilir. Hər bazar ertəsi son dörd tam həftə üzrə gündəlik orta insan iştirakını hədəf aralığının orta qiymətindən çıxırıq. Qalığı yuxarı yuvarlaqlaşdırırıq. Nəticə sıfırdan aşağı düşmür. Mövcud AI həddini azaltmaq mümkündürsə, panel bunu təklif edir. Qayda yalnız admin təsdiqi ilə dəyişir.

## Aktivləşdirmədən əvvəl

Bu addımlar səlahiyyətli operator üçündür. Sayt AI olmadan işləyə bilir.

- Server `local` və `staging` mühitində xarici AI işlərini açmır. `testing` yalnız təcrid edilmiş bazada saxta HTTP cavabları ilə sınaq üçündür. Canlı iş üçün `production`, `LAVBE_AI_ENABLED`, qorunan `LAVBE_AI_API_KEY`, `LAVBE_AI_MODEL`, `LAVBE_AI_POLICY` və müsbət qiymətlər tələb olunur. Açarı panelə, sənədə və jurnala yazma.
- Operator [OpenAI Responses API](https://platform.openai.com/docs/api-reference/responses/create) və [məlumatların emalı qaydaları](https://developers.openai.com/api/docs/guides/your-data) ilə seçilən modelin sxem dəstəyini, tarifləri, sorğu hədlərini, məlumatın yerini və saxlanma müddətini tutuşdurur. Yoxlama tarixini UTC ilə qeyd edir. Sorğuda `store=false` göndərilir. Bu parametr provayderdə bütün saxlanma növlərinin söndürüldüyünü təsdiqləmir.
- `LAVBE_AI_INPUT_CENTS_PER_MILLION` və `LAVBE_AI_OUTPUT_CENTS_PER_MILLION` hər milyon token üçün ABŞ senti ilə verilir. **İdarəetmə** bölməsində məzmun və qonaq baxışı üçün iki ayrı gündəlik büdcə təyin edilir. `LAVBE_AI_MAX_DAILY_CENTS` hər birinə ayrıca yuxarı hədd qoyur. Keyfiyyət yoxlaması məzmun büdcəsindən çıxılır. Sorğudan əvvəl hesablanmış ehtiyat xətada da tutulur. Faktiki xərci provayder hesabı ilə tutuşdur.
- Qonaq baxışından əvvəl operator məlumat axınını, müqaviləni, hüquqi əsası, zəruri razılığı, bildirişləri və silinmə müddətlərini təsdiqləyir. `LAVBE_AI_PRIVACY_APPROVED` və `LAVBE_AI_NOTICE_SINCE` üçün yalnız faktiki təsdiqi və bildirişin qüvvəyə mindiyi UTC vaxtını (`YYYY-MM-DD HH:MM:SS`) istifadə et. Tarixi geriyə çəkmə. Etiraf, rəy və məxfilik səhifələrində bildirişi yoxla. Operator təsdiqi, 18+ seçimi və kuki seçimləri fərdi AI razılığını əvəz etmir. Ayrıca fərdi razılıq tələb edilirsə, həmin mexanizm tətbiq olunub yoxlanana qədər xarici baxışı bağlı saxla.

## Dörd ayrı icazə

| İcazə | İşləmə şərti və nəticə |
|---|---|
| Qaralama yarat | Aktiv dil, büdcə və boş yer tələb olunur. Eyni mətn, yaxın təkrar, risk, uzunluq və əlifba yoxlanır. Həmin günə aid şifrəli qaralamanı admin oxuyub yayımlaya və ya ötürə bilər. |
| Avtomatik yayımla | Yaratma açıq olmalıdır. Əlavə olaraq `LAVBE_AI_ALLOW_PUBLISH`, panel icazəsi, seçilmiş dil və növ üzrə sınaq qrupu, ikinci keyfiyyət yoxlamasının müsbət nəticəsi tələb olunur. |
| Qonaq mətninə bax | Aktiv dil, məxfilik təsdiqi, bildiriş və büdcə tələb olunur. İlkin müqayisə rejimi yazını açmır. Adi növbədə modelin tövsiyəsi göstərilmir. |
| Avtomatik təsdiqlə | Baxış açıq olmalıdır. Əlavə olaraq `LAVBE_AI_ALLOW_APPROVE`, panel icazəsi, sınaq qrupu və aşağıdakı müqayisə meyarları tələb olunur. |

Sınaq qruplarının siyahısı hər iki avtomatik əməliyyat üçün ortaqdır. İcazələri dəyişməzdən əvvəl seçilmiş bütün dil və növləri yoxla. Yayıma keçməzdən əvvəl hər dil üçün redaktor nümunələri oxumalıdır. Əlifba və oxşarlıq yoxlaması dilin təbiiliyini və orijinallığı sübut etmir.

**Yaratma.** Provayderə dil, mövzu təsviri, mətn hədləri və sual üçün yalnız uyğun AI hekayəsinin mətni verilir. Suallar ən çox bir dəfə, açıq və rəy qəbul edən, gözləyən şikayəti, açıq və ya gözləyən rəyi olmayan AI hekayəsinə əlavə edilir. Yayımdan əvvəl yer və ana yazının vəziyyəti yenidən yoxlanır. Mənşə lentdə, hekayədə və strukturlaşdırılmış məlumatda göstərilir. AI sualı populyarlıq xalına daxil edilmir.

**Oxucu lenti.** “Yeni”, “Bu həftə” və “Məşhur” sıralamaları və mövzu lentləri AI hekayələrini göstərmir. Həmin dildə və seçilmiş mövzuda təsdiqlənmiş açıq AI yazısı varsa, lentdən `/{locale}/fiction` və ya `/{locale}/fiction/{category}` ünvanına keçid görünür. Bu bölmədə hər səhifədə ən çox 12 işarələnmiş hekayə var. Bütün açıq hekayələrin fərdi ünvanları sayt xəritəsində qalır. Mövzu səhifəsinin indekslənmə həddi hesablananda AI yazıları sayılmır. `lavbe:seo-audit` hər iki lentin daxili keçidlərini ayrıca yoxlayır.

**Qonağa baxış.** Bildiriş qüvvəyə mindikdən sonra göndərilmiş, ən çox 30 dəqiqəlik, ilk versiyası gözləyən qonaq etirafı və ya əsas rəy nəzərdən keçirilir. Təyinat, açıq şikayət, etiraz, təkrar yayım və versiya dəyişikliyi avtomatik işi dayandırır. Açıq müəllif adı və yerli risk siqnalları olan mətn heyətə qalır. Modelə dil, növ və yazının öz mətni, varsa başlıq göndərilir. Rəyin aid olduğu etiraf, IP, e-poçt, bərpa kodu və şikayət izahı ayrıca ötürülmür. Mətnin özündə şəxsi məlumat qala bilər. Yerli filtr tam anonimləşdirmə təmin etmir.

**Sınaq həddi.** Dil, növ, model və siyasət versiyası üzrə son 90 gündə ən son 1 000 tamamlanmış müşahidəyə baxılır. Ən azı 300 təhlükəsiz qiymətləndirmə heyətin qərarı ilə müqayisə edilməli, heç biri rədd və ya düzəlişlə nəticələnməməlidir. Dili və ya mövzusu dəyişdirilən iş müsbət müqayisə sayılmır. Yoxlanmamış açıq nümunələrin sayı 10-dan az olmalıdır. Uyğun yeni təhlükəsiz yazılar 5% ehtimalla avtomatik təsdiqə seçilir. Təsdiqlənənlərin hər biri 25% ehtimalla təkrar baxışa düşür. Köhnə müşahidələr sonradan yayımlanmır. Hədləri `config/review.php` faylında yoxla. Bunlar dəqiqlik zəmanəti vermir.

## Planlayıcı, nasazlıq və dayandırma

[Hostinq planlayıcısı](operations.md) hər dəqiqə işləyir. İcazələr olduqda `lavbe:review` hər dəqiqə ən çox dörd işə baxır. `lavbe:produce` hər 15 dəqiqədə işləri günə bölür. Standart paket üç, bütün dillər və növlər üçün ortaq gündəlik hədd 25-dir. `LAVBE_AI_BATCH` və `LAVBE_AI_DAILY_LIMIT` bu hədləri idarə edir. Eyni gündə yeni insan yazısı gələndə artıq rezervlər növbəti hesablamada buraxılır. Ötən günün çatışmayan sayı bu günə keçmir. Planlayıcı saat 00:05-də köhnə qaralama və rezervlər üçün `lavbe:produce --limit=0` işini çağırır. Bu təmizləmə xarici sorğular bağlı olanda da işləyir.

- Büdcə bitdikdə, cavab etibarsız olduqda, vaxt aşımında və ya versiya dəyişəndə avtomatik yayım baş vermir. Qonaq yazısı heyətə qalır. Eyni versiya avtomatik təkrar göndərilmir. İşin nəticəsini və ayrılmış büdcəni ayrıca yoxla.
- Modelin təhlükəsiz saydığı yazı rədd edilərsə, düzəlişə göndərilərsə və ya gizlədilərsə, həmin sınaq dayanır. Təsirlənən açıq təsdiqlər təkrar baxışa qaytarılır. Səbəbi araşdır, düzəlişi sənədləşdir və dəyişmiş model və ya siyasət üçün yenidən sübut topla.
- Təcili halda admin **İdarəetmə → Avtomatlaşdırmanı dayandır** seçir. Dörd icazə bağlanır. Operator lazım gəlsə server açarını da söndürür və konfiqurasiya keşini yeniləyir. Artıq getmiş sorğu geri çağırılmır. Son əməliyyatları, açıq nümunələri və gözləyən işləri yoxla. AI yazısını və ya paketini **Qaralamalar** bölməsindən geri çək. Paket bir neçə dili əhatə edə bilər. Qonaq yazısının gizlədilməsi ayrıca moderator qərarıdır.
- Yenidən aktivləşdirmədən əvvəl hadisənin UTC vaxtını, versiyanı, təsir dairəsini, görülən tədbiri və məsul şəxsi qorunan əməliyyat qeydində saxla. Real mətn, açar və şəxsiyyəti müəyyən edən məlumatı sınağa və açıq repoya köçürmə.
