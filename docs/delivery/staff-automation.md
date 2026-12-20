# Heyət paneli və AI iş sahəsi

**İlkin vəziyyət** — Xarici sorğular bağlıdır. İcazə verilmiş dil və sınaq qrupu yoxdur. Büdcələr və ilkin hədəflər sıfırdır. Planı provaydersiz yoxlamaq mümkündür. Lokal avtomatik sınaqlar sintetik mətn və imitasiya edilmiş cavablardan istifadə edir. Canlı provayder, real məzmun ötürülməsi, dəqiqlik və xərc bu sınaqlarla təsdiqlənmir.

## İş bölgüsü

`/{locale}/moderation` ünvanında əvvəlcə təcili işi yoxla. Filtrlə seçdiyin siyahıdan etirafı aç, sonra eyni siyahıya qayıt və ya təsdiqdən sonra növbəti uyğun işə keç. Xülasəni açanda icazəli dillər üzrə təcili AI baxışına və təkrar yoxlamaya keçidlər görünür. Admin həmçinin cari gündə cavab müddəti keçmiş, hələ rezervdə olan sorğuları görür. Bunlar provayderdə uğursuz əməliyyatın sübutu deyil. Rəy, müəllif cavabı və davam üçün bir növ seç. Qərardan əvvəl ana yazını oxu. Hazır CSV idxalı, nümunə və səbəb qaydaları [moderasiya sənədində](../moderation-privacy.md) izah olunur.

`/{locale}/moderation/automation` ünvanında moderator yalnız öz dillərinin **AI baxışı** bölməsini görür. Təcili işlər hələ qərar gözləyir. Təkrar baxışdakı nümunələr artıq açıqdır. Uyğun nümunəni yoxlanmış kimi işarələ. Problemli yazını adi qərar ekranında əsaslandıraraq gizlət. Admin bütün dillərdə işləyir və plan, qaralamalar, idarəetmə bölmələrini də görür.

**SEO və gəlir** bölməsində gecikən və uğursuz işlər, son uğurlu icra vaxtı və təsirlənən dillər görünür. Dil keçidi son SEO ölçməsini açır. Planlayıcını və əlaqəni bərpa etdikdən sonra operator göstərilən dil üzrə SEO yoxlamasını icra edir. Bu yoxlama IndexNow göndərişini təkrarlamır. Mövzu həddinə yalnız insan yazıları daxildir.

## Mövzu seçimi və düzəliş

Müəllif istədikdə alt mövzunu seçir. Seçim mətnin versiyasında saxlanır. Moderator onu baxış ekranında görür. Əsas kateqoriya dəyişirsə əvvəlki alt mövzu yeni versiyaya köçürülmür. Birbaşa və planlı heyət yazılarında da seçim işləyir. Müəllif seçim etmədikdə dərc olunmuş yazıda yerli təsnifçi həmin kateqoriyanın dil nümunələrini müqayisə edir. Aydın üstünlük yoxdursa nəticə boş qalır. Dil üzrə səlahiyyətli moderator və ya admin cari açıq versiyada avtomatik rejimi, konkret alt mövzunu və ya boş seçimi saxlaya bilər. Düzəliş auditə düşür. Paralel düzəlişdə 409 alınarsa versiyanı yenidən aç. Açıq versiyada indeksin təkrar qurulması moderatorun seçimini saxlayır. Düzəlişin sıfırlanması əvvəlcə müəllifin seçimini bərpa edir. Gizlətmə indeks qeydini silir. Yenidən açılan versiyada müəllif seçimi saxlanır. Yeni versiya yenidən qiymətləndirilir.

`LAVBE_AI_REVIEW_SUBTOPICS=false` ilkin vəziyyətdir. Yalnız icazəli OpenAI baxışında bu parametr açıldıqda eyni sorğuya uyğun açarlar və boş seçim əlavə edilir. Avtomatik təsdiq üçün dəyişən qiymətləndirmə çərçivəsində müqayisə yenilənməlidir. Yalnız təsdiqlənən etirafın yerli seçimi boşdursa provayderin uyğun təklifi qəbul edilir. Xətalı cavab insan baxışında qalır. Ayrı xidmət çağırışı yoxdur. Mövcud sorğunun token sərfi dəyişə bilər.

Yaradıcılıq planında alt mövzular dil və kateqoriyaya uyğun növbələşir. Hədəf, büdcə, insan yazılarına görə azalma və dərc səlahiyyətləri dəyişmir. Süni mətn alt mövzu siyahısına daxil edilmir və indeksləmə həddini doldurmur.

## Gündəlik plan

1. Admin **Gündəlik plan** bölməsində dil, mövzu və növ seçir. Etiraf və rəy üçün ayrı qaydalar var. Əvvəlcə dil və mövzu cütünün qaydası, sonra dilin qaydası, sonda ümumi qayda tətbiq edilir. 17 dil və 12 mövzu üzrə cəmi 408 seçim var.
2. Minimumu, maksimumu və AI həddini daxil et. Hər seçim üçün maksimum 25-dir. Təsir edəcəyi seçimlərə baxıb təsdiqlə. Plan və ya gün dəyişibsə yenidən önbaxış et. Gündəlik təsadüfi hədəf eyni intervalda sabit qalır. Gün `LAVBE_FEED_WEEK_TIMEZONE` üzrə dəyişir, ilkin dəyər `Asia/Baku`dur.
3. Bu gün ilk dəfə yayımlanan qonaq və heyət yazıları hədəfdən çıxılır. Son 30 dəqiqədə baxışa verilmiş yazılar birlikdə həmin seçim üçün ən çox bir yer saxlayır. Qalıq AI həddi ilə məhdudlaşdırılır. Yayımlanmış AI yazıları və ayrılmış yerlər də çıxılır. Məsələn, hədəf 6, AI həddi 3, insan yazısı 4, gözləyən yazı 1, hazır AI qaralaması 1 olduqda boş yer qalmır.
4. Redaktə və bərpa yeni ilk yayım sayılmır. Geri çəkilmiş AI yazısının yerinə avtomatik yenisi əlavə olunmur. Köhnə məlumatlarda mövcud yayım tarixi başlanğıc götürülür. Təsdiqlənən CSV mənbəyi heyətə aid edilir, qalan naməlum mənbələr ayrıca göstərilir. Hər bazar ertəsi son dörd tam həftə üzrə gündəlik orta insan iştirakını hədəf aralığının orta qiymətindən çıxırıq. Qalığı yuxarı yuvarlaqlaşdırırıq. Nəticə sıfırdan aşağı düşmür. Mövcud AI həddini azaltmaq mümkündürsə, panel bunu təklif edir. Qayda yalnız admin təsdiqi ilə dəyişir.

### Həftəlik hədəflər və növbə

Cədvəl bugündən başlayaraq yeddi yerli təqvim gününü göstərir. Hər gün üçün interval daxilində seçilən say həmin dil, mövzu və növ üzrə ümumi hədəfdir. Bərabər minimum və maksimum sabit say verir. Hədəflər dəyişməz qayda, server açarı və vaxt qurşağı ilə təkrar hesablananda eyni qalır. Həqiqi yayım sayı insan iştirakından, büdcədən, icazələrdən və keyfiyyət qərarından asılıdır. Ümumi limitin göstəricisi bütün dillərdə artıq yayılan və ayrılan yerləri birlikdə sayır. Günün ümumi hədəfi `LAVBE_AI_DAILY_LIMIT` həddinin `LAVBE_AI_DAILY_MIN_PERCENT` faizi ilə tam hədd arasında seçilir. Aşağı sərhəd yuxarı yuvarlaqlaşdırılır. İlkin 70% və 25 həddi ilə interval 18–25 olur. 100% sabit hədd verir. Bu hədd minimum yayım öhdəliyi yaratmır.

Seçilmiş dillərdə AI həddi müsbət olan hər mövzu və növ üzrə insan yazılarının həmin günün hədəfinə çatan hissəsi ümumi saydan da çıxılır. Məsələn, ümumi hədəf 21, həmin seçimlərdə hədəflərə daxil olan 6 yeni insan yazısı varsa, AI həmin gün ən çox 15 yer istifadə edə bilər. Artıq yayılanlar geri çəkilmir. İnsan iştirakı artanda əvvəl ayrılmış, hələ istifadə olunmamış artıq yerlər buraxılır. Növbəyə düşməzdən və dərcdən əvvəl ümumi və fərdi hədlər ayrıca yoxlanılır.

Dil və ya mövzu üçün xüsusi həddi götürmək istədikdə **Ümumi qaydaya qayıt** seçimini işarələ. Önbaxışa baxıb təsdiqlə. Mövzu dilin qaydasına, dil ümumi qaydaya qayıdır. Ümumi qayda silinmir. Bu dəyişiklik də jurnala düşür.

Növbə əvvəl həmin gün edilən cəhdləri, sonra yeddi tamamlanmış gündəki cəhdləri nəzərə alır. Hər dilin daxilində az işlənmiş mövzu və məzmun növü önə çıxır. Bərabərlikdə sıra gün üzrə qarışdırılır. Ayrılmış vaxt, günlük hədd, uğursuz cəhd sayı, icazə və sual üçün uyğun hekayənin mövcudluğu ayrıca yoxlanır.

### Yazı və yoxlama planı

**Alt mövzu təqvimi** seçilmiş dildə bugündən başlayan 72 günü həftələrə ayırır. Gündə 0–2 yer planlanır. Hər 12 günlük dövrdə iki gün boşdur, iki gündə iki fərqli mövzu var. Dillərin başlanğıcı fərqlidir. Sevgi və münasibətlər üçün 7, dostluq üçün 5, qalan on kateqoriyanın hər biri üçün 6 yer var. Alt mövzuların 1 224 dil variantı hər dövrdə bir dəfə planlanır. Tarix layihənin saat qurşağına əsaslanır. Plan üzrə buraxılan gün sonradan toplu şəkildə doldurulmur.

Mövzuya həmin gün ilk dəfə dərc edilmiş oxucu və ya heyət yazısı düşdükdə həmin dilin müvafiq yeri bağlanır. Baxış gözləyən yazı 30 dəqiqəlik üstünlük alır. Hər yerə bir yaratma cəhdi verilir. Köhnə qaydaların limitləri, həmçinin ümumi büdcə və gündəlik say yuxarı hədd olaraq qalır. Təqvim bu limitləri artırmır. Müzakirə suallarının ayrıca planı var.

**Keyfiyyətə baxış.** İlkin mərhələdə bütün ödənişli işləri bağlı saxla. Ödənişə ayrıca qərar veriləndə əvvəlcə yalnız redaktorun yoxladığı qaralamalarla başla. Dili bilən redaktor mətnin danışıq dilinə, seçilmiş alt mövzuya, orijinal süjetə və təhlükəsizliyə uyğunluğunu ayrıca yoxlayır. Uyğunsuz yazını ötür, səbəbini qeyd et. Hər həftə hər dildə qəbul edilən hekayələri, təkrarları, xərci və oxucu töhfələrini müqayisə et. Oxucu axını hədəfi dolduranda həmin dilin və ya mövzunun AI limitini sıfırla. Avtomatik yayım ayrıca qərardır.

**Model seçimi.** [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) yalnız etiraf mətninin yaradılmasına ayrıca təyin edilə bilir. Standart tarif hər milyon giriş və çıxış tokeni üçün müvafiq olaraq 800 və 4 000 ABŞ sentidir. Yoxlama, müzakirə sualları və keyfiyyət təhlili ikinci modellə aparılır. Ayrı yazı modeli seçilmədikdə eyni model istifadə olunur. Modelin silinməsi səssiz keçidi bloklayır. [GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini) və [GPT-5.4 nano](https://developers.openai.com/api/docs/models/gpt-5.4-nano) üçün standart mətn tarifləri `config/automation.php` faylında hər milyon giriş və çıxış tokeninə ABŞ senti ilə verilir. Tarifləri aktivləşdirmədən əvvəl yenidən yoxla. Server seçimi mövcud `LAVBE_AI_MODEL` və server tariflərinə qayıdır. Siyahıdan çıxan seçim sorğuları bloklayır. Sorğu zamanı model dəyişərsə, cavab qəbul edilmir və token hesabı ilkin tariflə aparılır.

**Xərci bağlı saxlamaq üçün** server icazəsini söndür, serverin aylıq həddini, panelin aylıq və hər iki gündəlik büdcəsini sıfırla. Bütün əməliyyatları və sınaq seçimlərini bağlı saxla. Model seçimini saxlamaq provayderə sorğu göndərmir. Gündəlik planın önbaxışı yerli hesablanır.

**İdarəetmə** səhifəsi server icazəsini, açarın mövcudluğunu, model və siyasət formatını, token qiymətlərinin daxil edilməsini göstərir. Bu yerli yoxlama provayderlə bağlantını təsdiqləmir. Provayderin bildirdiyi giriş və çıxış tokenləri gün üzrə toplanır. Məlumat yoxdursa xətt görünür. Büdcədən ayrılan məbləğ ehtiyatlı yuxarı hesablamadır. Hesablaşmanı provayderin hesabatından yoxla. Nasazlıq üçün yalnız əlaqə vəziyyəti, HTTP kodu, etibarsız cavab və ya dayandırılma saxlanır.

## Aktivləşdirmədən əvvəl

AI müştərisi yalnız `production` mühitində `APP_DEBUG=false` olduqda provayderə qoşula bilər. `testing` rejimində HTTP müştərisi ancaq imitasiya edilmiş cavabları qəbul edir. Sınaq və aralıq mühitlərinə istehsal açarı vermə.

Bu addımlar səlahiyyətli operator üçündür. Sayt AI olmadan işləyə bilir.

- Server `local` və `staging` mühitində xarici AI işlərini açmır. `testing` yalnız təcrid edilmiş bazada saxta HTTP cavabları ilə sınaq üçündür. Canlı iş üçün `production`, `LAVBE_AI_ENABLED`, qorunan `LAVBE_AI_API_KEY`, `LAVBE_AI_POLICY` və müsbət tarifli model tələb olunur. Açarı panelə, sənədə və jurnala yazma. `production` mühitində sazlama rejimi açıqdırsa və ya bazada məlum lokal nümunə açarları varsa, sistem AI sorğusuna büdcə ayırmır və məlumat göndərmir.
- Operator [OpenAI Responses API](https://platform.openai.com/docs/api-reference/responses/create) və [məlumatların emalı qaydaları](https://developers.openai.com/api/docs/guides/your-data) ilə seçilən modelin sxem dəstəyini, tarifləri, sorğu hədlərini, məlumatın yerini və saxlanma müddətini tutuşdurur. Yoxlama tarixini UTC ilə qeyd edir. Sorğuda `store=false` göndərilir. Bu parametr provayderdə bütün saxlanma növlərinin söndürüldüyünü təsdiqləmir.
- `LAVBE_AI_INPUT_CENTS_PER_MILLION` və `LAVBE_AI_OUTPUT_CENTS_PER_MILLION` hər milyon token üçün ABŞ senti ilə verilir. **İdarəetmə** bölməsində məzmun və qonaq baxışı üçün iki ayrı gündəlik büdcə təyin edilir. `LAVBE_AI_MAX_DAILY_CENTS` hər birinə ayrıca yuxarı hədd qoyur. Keyfiyyət yoxlaması məzmun büdcəsindən çıxılır. Sorğudan əvvəl hesablanmış ehtiyat xətada da tutulur. Faktiki xərci provayder hesabı ilə tutuşdur.
- Qonaq baxışından əvvəl operator məlumat axınını, müqaviləni, hüquqi əsası, zəruri razılığı, bildirişləri və silinmə müddətlərini təsdiqləyir. `LAVBE_AI_PRIVACY_APPROVED` və `LAVBE_AI_NOTICE_SINCE` üçün yalnız faktiki təsdiqi və bildirişin qüvvəyə mindiyi UTC vaxtını (`YYYY-MM-DD HH:MM:SS`) istifadə et. Tarixi geriyə çəkmə. Etiraf, rəy və məxfilik səhifələrində bildirişi yoxla. Operator təsdiqi, 18+ seçimi və kuki seçimləri fərdi AI razılığını əvəz etmir. Ayrıca fərdi razılıq tələb edilirsə, həmin mexanizm tətbiq olunub yoxlanana qədər xarici baxışı bağlı saxla.

## Aylıq limit və redaktorun qiymətləndirməsi

`LAVBE_AI_MAX_MONTHLY_CENTS` bütün AI sorğuları üçün ortaq aylıq yuxarı həddir. Dəyəri ABŞ senti ilə daxil et. Sıfır, boş və ya etibarsız dəyər yeni sorğuları dayandırır. Admin **İdarəetmə** bölməsində server həddini azalda bilər. İndiyədək ayrıca aylıq büdcə təyin edilməyibsə server həddi tətbiq olunur. Gün və ay planlayıcının vaxt qurşağında dəyişir.

Hər sorğudan əvvəl sistem bir tranzaksiyada idarəetmə sətrini kilidləyir, həmin kanalın gündəlik və bütün kanalların aylıq qalıqlarını yoxlayır. Hər iki həddə yer varsa, sorğu üçün tam sentə yuxarı yuvarlaqlaşdırılmış məbləğ ayırır. Sorğu sonradan uğursuz olsa da həmin məbləğ ayrılmış qalır. 50%, 80% və 100% hədlərindən ən son keçilən hədd paneldə görünür. Qalıq növbəti sorğu üçün kifayət etməsə, son həddə çatmadan da sorğu dayana bilər. Xidmət hesabında ayrıca limit qur.

Cari ayın hesabatı dili, məzmun növünü, sorğunun məqsədini, texniki nəticəsini, qaralamanın cari vəziyyətini və varsa redaktor rəyini ayırır. Sorğu zamanı provayderin qaytardığı giriş və çıxış tokenlərinin standart qiymətlərlə təxmini xərci saxlanır. Keş endirimi və əlavə xidmət haqqı nəzərə alınmır. Məlumatı çatışmayan sətir və ondan asılı yekunlar üçün xətt göstərilir. Hesablaşmanı provayderin fakturası ilə tutuşdur. Hekayənin orta xərcinə həmin dildə uğursuz cəhdlər də daxil olmaqla hekayə yaratmaq və keyfiyyət yoxlamaq üçün çəkilən xərclər daxildir. Bölən həmin ayın işləri arasında hazırda yayımlanmış vəziyyətdə olan hekayələrin sayıdır. Müzakirə sualları və qonaq baxışı ayrıca qalır.

**Qaralamalar** bölməsində admin redaktor rəyini seçə bilər. Müsbət qiymətləndirmə yalnız təsdiqlə, dil, yerli detal, təkrar və təhlükəsizlik iradları isə yalnız qaralamanı ötürməklə saxlanır. Boş seçim redaktor təsdiqi sayılmır. Rəy mətn şəklində yazılmır. Qərar və qiymətləndirmə eyni əməliyyatda qeydə alınır. Hər dildə redaktor müxtəlif mövzulardan nümunələr oxumalı, danışığın təbiiliyini, yerli faktı, təkrarı və təhlükəsizliyi yoxlamalıdır. Bu işi real nümunələrlə tamamlamadan avtomatik yayımı açma.

## Dörd ayrı icazə

| İcazə | İşləmə şərti və nəticə |
|---|---|
| Qaralama yarat | Aktiv dil, büdcə və boş yer tələb olunur. Eyni mətn, yaxın təkrar, risk, uzunluq və əlifba yoxlanır. Həmin günə aid şifrəli qaralamanı admin oxuyub yayımlaya və ya ötürə bilər. |
| Avtomatik yayımla | Yaratma açıq olmalıdır. Əlavə olaraq `LAVBE_AI_ALLOW_PUBLISH`, panel icazəsi, seçilmiş dil və növ üzrə sınaq qrupu, ikinci keyfiyyət yoxlamasının müsbət nəticəsi tələb olunur. |
| Qonaq mətninə bax | Aktiv dil, məxfilik təsdiqi, bildiriş və büdcə tələb olunur. İlkin müqayisə rejimi yazını açmır. Adi növbədə modelin tövsiyəsi göstərilmir. |
| Avtomatik təsdiqlə | Baxış açıq olmalıdır. Əlavə olaraq `LAVBE_AI_ALLOW_APPROVE`, panel icazəsi, sınaq qrupu və aşağıdakı müqayisə meyarları tələb olunur. |

Sınaq qruplarının siyahısı hər iki avtomatik əməliyyat üçün ortaqdır. İcazələri dəyişməzdən əvvəl seçilmiş bütün dil və növləri yoxla. Yayıma keçməzdən əvvəl hər dil üçün redaktor nümunələri oxumalıdır. Əlifba və oxşarlıq yoxlaması dilin təbiiliyini və orijinallığı sübut etmir.

**Yaratma.** Provayderə dil, mövzu təsviri, yazı planı, mətn hədləri və sual üçün yalnız uyğun AI hekayəsinin mətni verilir. Suallar ən çox bir dəfə, açıq və rəy qəbul edən, gözləyən şikayəti, açıq və ya gözləyən rəyi olmayan AI hekayəsinə əlavə edilir. Yayımdan əvvəl yer və ana yazının vəziyyəti yenidən yoxlanır. Mənşə lentdə, hekayədə və strukturlaşdırılmış məlumatda göstərilir. AI sualı populyarlıq xalına daxil edilmir.

**Oxucu lenti.** “Yeni”, “Bu həftə” və “Məşhur” sıralamaları və mövzu lentləri AI hekayələrini göstərmir. Həmin dildə və seçilmiş mövzuda təsdiqlənmiş açıq AI yazısı varsa, lentdən `/{locale}/fiction` və ya `/{locale}/fiction/{category}` ünvanına keçid görünür. Bu bölmədə hər səhifədə ən çox 12 işarələnmiş hekayə var. Bütün açıq hekayələrin fərdi ünvanları sayt xəritəsində qalır. Mövzu səhifəsinin indekslənmə həddi hesablananda AI yazıları sayılmır. `lavbe:seo-audit` hər iki lentin daxili keçidlərini ayrıca yoxlayır.

**Qonağa baxış.** Bildiriş qüvvəyə mindikdən sonra göndərilmiş, ən çox 30 dəqiqəlik, ilk versiyası gözləyən qonaq etirafı və ya əsas rəy nəzərdən keçirilir. Təyinat, açıq şikayət, etiraz, təkrar yayım və versiya dəyişikliyi avtomatik işi dayandırır. Açıq müəllif adı və yerli risk siqnalları olan mətn heyətə qalır. Modelə dil, növ və yazının öz mətni, varsa başlıq göndərilir. Rəyin aid olduğu etiraf, IP, e-poçt, bərpa kodu və şikayət izahı ayrıca ötürülmür. Mətnin özündə şəxsi məlumat qala bilər. Yerli filtr tam anonimləşdirmə təmin etmir.

**Sınaq həddi.** Dil, növ, model və siyasət versiyası üzrə son 90 gündə ən son 1 000 tamamlanmış müşahidəyə baxılır. Ən azı 300 təhlükəsiz qiymətləndirmə heyətin qərarı ilə müqayisə edilməli, heç biri rədd və ya düzəlişlə nəticələnməməlidir. Dili və ya mövzusu dəyişdirilən iş müsbət müqayisə sayılmır. Yoxlanmamış açıq nümunələrin sayı 10-dan az olmalıdır. Uyğun yeni təhlükəsiz yazılar 5% ehtimalla avtomatik təsdiqə seçilir. Təsdiqlənənlərin hər biri 25% ehtimalla təkrar baxışa düşür. Köhnə müşahidələr sonradan yayımlanmır. Hədləri `config/review.php` faylında yoxla. Bunlar dəqiqlik zəmanəti vermir.

## Planlayıcı, nasazlıq və dayandırma

[Hostinq planlayıcısı](operations.md) hər dəqiqə işləyir. İcazələr olduqda `lavbe:review` hər dəqiqə ən çox dörd işə baxır. `lavbe:produce` hər 15 dəqiqədə işləri günə bölür. Standart paket üç, bütün dillər və növlər üçün ortaq gündəlik hədd 25-dir. `LAVBE_AI_BATCH` və `LAVBE_AI_DAILY_LIMIT` bu hədləri idarə edir. Eyni gündə yeni insan yazısı gələndə artıq rezervlər növbəti hesablamada buraxılır. Ötən günün çatışmayan sayı bu günə keçmir. Planlayıcı saat 00:05-də köhnə qaralama və rezervlər üçün `lavbe:produce --limit=0` işini çağırır. Bu təmizləmə xarici sorğular bağlı olanda da işləyir.

- Büdcə bitdikdə, cavab etibarsız olduqda, vaxt aşımında və ya versiya dəyişəndə avtomatik yayım baş vermir. Qonaq yazısı heyətə qalır. Eyni versiya avtomatik təkrar göndərilmir. İşin nəticəsini və ayrılmış büdcəni ayrıca yoxla.
- Modelin təhlükəsiz saydığı yazı rədd edilərsə, düzəlişə göndərilərsə və ya gizlədilərsə, həmin sınaq dayanır. Təsirlənən açıq təsdiqlər təkrar baxışa qaytarılır. Səbəbi araşdır, düzəlişi sənədləşdir və dəyişmiş model və ya siyasət üçün yenidən sübut topla.
- Təcili halda admin **İdarəetmə → Avtomatlaşdırmanı dayandır** seçir. Dörd icazə bağlanır. Operator lazım gəlsə server açarını da söndürür və konfiqurasiya keşini yeniləyir. Artıq getmiş sorğu geri çağırılmır. Son əməliyyatları, açıq nümunələri və gözləyən işləri yoxla. AI yazısını və ya paketini **Qaralamalar** bölməsindən geri çək. Paket bir neçə dili əhatə edə bilər. Qonaq yazısının gizlədilməsi ayrıca moderator qərarıdır.
- Yenidən aktivləşdirmədən əvvəl hadisənin UTC vaxtını, versiyanı, təsir dairəsini, görülən tədbiri və məsul şəxsi qorunan əməliyyat qeydində saxla. Real mətn, açar və şəxsiyyəti müəyyən edən məlumatı sınağa və açıq repoya köçürmə.

## AI-05 · Hekayənin dili, mühiti və təkrarların yoxlanması

Açıq imza mətni bədii hekayə kimi təqdim edir. Mənbə və model heyət üçün saxlanır. Sayt xəritəsi və hekayənin JSON-LD məlumatı texniki müəllif və ya model adı daşımır. Təbii danışıq üçün sistem dil və mövzu üzrə kataloqdakı adı, təsviri və həmin dilə aid danışıq nümunələrini əsas götürür. Hər gün eyni dil və mövzu üzrə ilk altı cəhddə altı ayrı təhkiyə tərzi, forma, başlanğıc, sonluq, mühit və uzunluq aralığı seçilir. Eyni cəhdin planı sabit qalır. Mətnin uzunluğu boşluqlar daxil olmaqla Unicode simvolları ilə ölçülür. Yapon və Koreya dillərinin aralıqları ayrıca hesablanır. Sual üçün yalnız uyğun AI hekayəsi əsas götürülür. Sualda şəxsi təcrübə iddiası və uydurma davam olmamalıdır.

`config/editorial.php` faylında 17 dilin hər biri üçün iki qrupda on gündəlik səhnə, dialoq qaydası və mənbəli iki detal var. Beləliklə, 34 mənbə istifadə edilir. Dil və mövzu üzrə hər altı hekayəlik qrupda beş gündəlik səhnə və bir mənbəli detal seçilir. İlk 12 cəhddə mühit təkrarlanmır. [ASAN xidmətə mobil növbə](https://asan.gov.az/media/press-releases/asan-xidmet-mobil-tetbiqi-istifadeye-verilib) və [London avtobusunda kartla ödəniş](https://tfl.gov.uk/fares/touching-in-and-out) yalnız mühiti təsvir etmək üçündür. Hekayədəki adam və hadisələr uydurmadır. Dilə görə insanın milliyyəti, yaşadığı şəhər və inancları təxmin edilmir. Mənbə keçidi heyətin baxışı üçün saxlanır. Provayderə URL ötürülmür və generator canlı internet axtarışı aparmır. Redaktor yerli detalı, müraciət formasını və dialoqu yoxlamalıdır. Köhnəlmiş məlumatı dəyişərkən profildəki mənbəni də yenilə.

Yeni hekayənin adı və mətni normallaşdırılır. Süjetin əsasını model dörd–səkkiz fərqli ingilis açar sözü ilə ifadə edir. Sıralanmış dəstin və sözlərin yalnız açarlı həşləri saxlanır. Bütün dillər üzrə son 120 uyğun süjetlə müqayisədə bir söz əlavə olunubsa, silinibsə və ya dəyişibsə də təkrar sayılır. Eyni mətn, eyni başlıq və ya eyni açar sözlər dəsti təkrar qəbul edilmir. Əvvəlki qaralamalar üçün çatışmayan həşlər sonradan yaradılmır. Eyni dildə və eyni növdə son 120 müqayisə edilə bilən mətn üzrə oxşarlıq, başlanğıc və sonluq da yoxlanılır. Uzun cümləni təkrarlayaraq həcm dolduran mətn saxlanmır. Avtomatik yayım üçün ayrıca keyfiyyət yoxlaması mövzuya uyğunluğu, dilin təbiiliyini və yerli detalların inandırıcılığını qiymətləndirir. Hər dil üçün real model nümunələrinin redaktor baxışı yenə vacibdir.

Əlavə yoxlamada `config/premise.php` daxilindəki yaxınmənalı sözlər ortaq anlayışlara çevrilir. Yeni və köhnə açarlı həşlər yaddaşda müqayisə edilir. Eyni anlayış bir dəfə sayılır. İki siyahıda ən azı üç ortaq anlayış varsa və Sørensen–Dice oxşarlığı ən azı 80%-dirsə, süjet təkrar sayılır. Hesablamada ortaq anlayışların sayı ikiyə vurulur və hər iki siyahıdakı anlayış saylarının cəminə bölünür. Bu lokal qayda əlavə API sorğusu tələb etmir. Lüğətdən kənar parafrazlar nəzərdən qaça bilər, yaxın mövzuda fərqli hekayə isə səhvən dayandırıla bilər.

## Heyətin aylıq qərarları

**SEO və gəlir** səhifəsində yalnız admin heyətin qərarlarına baxa bilər. Nəticələr seçilmiş UTC ayı üzrə bütün dilləri əhatə edir və əməkdaşın nömrəsinə görə qruplaşdırılır. Hesabat ad, e-poçt, mətn və şikayət izahı oxumur. Qonaq etirafı və rəyi, müəllif cavabı və davamı üzrə baxılmış versiyalar sayılır. Orta gözləmə versiyanın yaradılmasından qərara qədər hesablanır. Bu müddət əməkdaşın fərdi iş vaxtını göstərmir. Avtomatik qərarlar, heyətin öz yazıları və sonrakı görünürlük dəyişiklikləri bu saya daxil deyil.

Şikayətin hər bağlanma qərarı ayrıca sayılır. Etirazın nəticəsi onu həll edən əməkdaşa aid edilir. Qərarın qüvvədə qalması, məzmunun bərpası və sonrakı qərar səbəbindən baxılmadan bağlanması ayrıca göstərilir. Gecikmiş şikayətlər həmişə cari növbəni əks etdirir. Vaxt həddi təkrar açılmış şikayətin son baxış dövrünün başlanğıcına və `moderation.review_hours` qaydalarına əsaslanır. Təyin edilməmiş işlər ayrıca göstərilir.
