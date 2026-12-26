# Məhsul spesifikasiyası

**İctimai Cloudflare Worker üçün [LAV-169 qaydası](delivery/cloudflare/measurement-search.md) aşağıdakı ilkin rejimdən üstündür.** Server uğurlu ictimai səhifə cavablarını ayrıca, identifikatorsuz saya bilər. Oxucu bu sayğacı ayrıca söndürə və yenidən aça bilər. Könüllü oxu statistikası ayrıca qalır. Təsdiqlənmiş Advanced rejimində seçimədək Google kukisiz ümumi səhifə siqnalı ala bilər. İmtina bunu dayandırır. Operator server sayğacını, məhdud GA4 rejimini və reklamı ölkə üzrə ayrıca məhdudlaşdıra bilər. Razılıqsız analitika yaddaşı, oxu hadisələri və reklam bağlıdır.

## Məqsəd və sərhəd

Lavbe anonim, mətn əsaslı etiraf və dəstək platformasıdır. Açılışda 17 dil, 12 kateqoriya, oxu lenti, iştirak, öz məzmununu idarəetmə, moderasiya və SEO infrastrukturu işləkdir; locale manifestli, həssas HTML-i offline saxlamayan PWA qabığı tətbiq olunur, cihazda quraşdırma sınağı isə buraxılış qapısıdır. Reklam inteqrasiyası xarici buraxılış qapısıdır. AdSense yeganə monetizasiyadır. Məhsula şəkil yükləmə, şəxsi mesaj, ictimai hesab profili, reytinqli istifadəçi cədvəli və ödənişli hesab daxil edilmir.

## Rollar

| Rol | Əməliyyatlar |
|---|---|
| Oxucu | Açıq lent və etiraf, mövzu seçimi, dəstək reaksiyası, paylaşma, şikayət |
| Qonaq müəllif və rəyçi | Qeydiyyatsız yazı, cihaz və ya məxfi bərpa vasitəsilə öz məzmununu idarə etmək |
| Keçmiş müəllif | Köhnə hesabın sahibliyini təsdiqlədikdən sonra hər yazı üçün ayrıca kod almaq və onu cari sessiyaya köçürmək |
| Moderator | Səlahiyyətli dillərdə məzmunu, şikayətləri və AI baxışına düşmüş işləri yoxlamaq, səbəbli qərar vermək və heyət kimi yazmaq |
| Admin | Moderatorun bütün imkanlarından istifadə etmək, dil icazələrini, inteqrasiyaları, AI planını, büdcələri və yayımı idarə etmək |

## Ekran xəritəsi və davranış

Header dil seçicisi desktop-da cari locale-in bayrağını və tam native adını göstərir, locale kodunu göstərmir; mobil ölçüdə yalnız bayraq görünür, native ad screen reader-lər üçün əlçatan qalır. Açılan menyuda native və ingiliscə adlar saxlanır.

Header-də istifadəçinin təqdim etdiyi tam vektor logo göstərilir. Sıralama seçilməmiş ana səhifə və ayrıca ikonu olmayan səhifələr lələk favicon-undan istifadə edir. Ana lentdə “Yeni”, “Bu həftə” və “Məşhur etiraflar” keçidləri seçildikdə tabda sıralama ikonu görünür. Qalan səhifələrdə brauzer tabı həmin bölmənin ikonunu göstərir. Logo rəngləri CSS dəyişənləri ilə idarə olunur.

| Ekran | Əsas əməliyyat və nəticə |
|---|---|
| Dil lenti və kateqoriya | Dolu lentdə etiraflar erkən görünür; mövzunu açılan filtrdən seç, masaüstündə soldakı mövzu siyahısından keç. Kartda mövzu keçidini açanda sıralama saxlanır. Bir sütundakı 12 etiraflıq səhifələri nömrə ilə dəyiş, hər kateqoriyanın unikal ikonunu gör və seçilmiş dildə kəşf et |
| Etiraf | Tam mətn, anonim müəllif, unikal oxunuş sayı, təsdiqlənmiş davam və rəylər; səhifənin altında rəy yaz, rəylərə reaksiya ver və konkret rəyə birbaşa cavab yaz; eyni dildə, fərqli kateqoriyalardan ən çox üç etirafın başlığını mətn keçidi kimi göstər. Mövzuya yaxın kateqoriyalar öndə gəlir, imkan varsa bir yer fərqli mövzunun kəşfinə ayrılır; etirafı paylaş, dəstək ol, şikayət et; bu üç əməliyyat detail səhifəsində yan-yana düymələrdir; popup-da icma şikayəti və hüquqi bildiriş. Etiraf öz kateqoriyasının favicon-unu göstərir. |
| Yaz və redaktə | Əvvəlcə hekayə mətni üçün sahə görünür. Başlıq məcburidir; kateqoriya, cavab gözləntisi və yeni rəylərə icazə istəyə bağlıdır. Adsız paylaşma imkanı əvvəlcədən aydın bildirilir, müəllif istəsə açıq adını əlavə edir. Kateqoriya seçimi bütün 17 dildə mövzu adını verir və açıla bilən bələdçidə həmin mövzunun sərhədini izah edir. Yazı formasında məzmun dilinin ilkin seçimi interfeys dilini izləyir. İstifadəçi formadan başqa dil seçəndə onun seçimi qaralamada saxlanır. Moderator onu yalnız ilk yayım qərarında və hər iki dil üzrə səlahiyyəti varsa düzəldə bilər. İlk yayımdan sonra məzmun dili və ictimai URL sabitdir. Yaş təsdiqində paylaşım qaydaları formanı tərk etmədən açılır. |
| Göndəriş təsdiqi | Baxış statusu, cihaz yaddaşı seçimi, məxfi bərpa kodu. Yazı formasında baxış qaydası, təsdiqdən sonra açıq yayım və axtarış nəticələrində görünmə ehtimalı əvvəlcədən bildirilir. Paylaşım URL-si yayımdan sonra. |
| Mənim | Sessiya və könüllü yaddaşla idarə edilən etiraf və rəylər ayrı siyahılarda görünür. Müəllif kodla bərpa edə və cihaz girişini unuda bilir. Dəstəklər ayrıca səhifədədir. |
| Şikayət | Etiraf və ya rəy hədəfi, səbəb, istəyə bağlı izah, qəbul təsdiqi |
| Admin | Ortaq moderator iş sahəsində etiraflar, rəylər/davamlar, şikayətlər və etirazlar; dil və status filtri, kartdan qərar. Moderator və adminin etirafı auditli qərarla dərhal yayımlanır və daxil olmuş hesaba bağlanır. `admin/*` bütün dillərdə moderasiya və yazı icazəsidir. Heyət icazəli olduğu dillərdə önbaxışlı toplu CSV idxal edə və dil, kateqoriya, könüllü alt mövzular və sayla toplu yayım paketi planlaya bilər. Admin üçün səlahiyyət, əməliyyat jurnalı və sayt inteqrasiyaları idarəsi var. Admin Hesabım bölməsində öz adını, giriş e-poçtunu və şifrəsini idarə edir. Masaüstündə naviqasiya yığcam yan sütunda, mobil telefonda açılan menyudadır. |
| Kömək və hüquqi | Footer-dən istifadə şərtləri, icma qaydaları, məxfilik və kuki bildirişləri, qanunsuz məzmun bildirişi və məxfilik sorğusuna cari dildə keçid; operator məlumatı səhifəsi ayrıca URL ilə əlçatandır, footer-də göstərilmir |

## Əsas qaydalar

- Etiraf və rəy göndərişi 18+ məhsul siyasətidir. Etiraf formasında istifadəçi ayrıca təsdiq verir; rəy və cavab formaları yaş təsdiqi checkbox-u tələb etmir. Checkbox yaşın faktiki yoxlanması sayılmır. Açıq oxu saxlanır. Bazar üzrə tətbiq üsulunu [buraxılış](delivery/operations.md) müəyyən edir.
- Etiraf mövzusu boşdursa moderator təyin edir. Bir əsas kateqoriya seçilir. Cavab gözləntisi istəyə bağlıdır: sadəcə bölüşmək, bənzər təcrübə eşitmək və ya fikir almaq.
- Kateqoriya adları və izahları [12 mövzulu xəritəyə](localization.md#kateqoriyaların-sabit-xəritəsi) əsaslanır. Valideynlik `grief` tarixi açarında, yas və yeni başlanğıclar isə `life-changes` açarında saxlanır; köhnə `grief` etirafları data migration ilə yeni uyğun kateqoriyaya keçir.
- Mətn sadə Unicode mətnidir. Mətn limitlərinin işlək mənbəyi `config/lavbe.php`-dəki `limits` bölməsidir; forma və server yoxlamaları eyni dəyərləri oxuyur. Başlanğıc maksimumları etiraf və davam üçün 6 000, rəy üçün 1 200, başlıq üçün 120 simvoldur. UTF-8 və emoji qəbul olunur. Limit Unicode kod nöqtələri ilə ölçülür. Artıq mətn redaktorda qalır, göndəriş həddə qayıdana qədər dayanır və son düzgün qaralamanın üzərinə yazılmır. Sintetik SEO söz minimumu yoxdur. Xarici URL mətn kimi görünür.
- İstəyə bağlı müəllif ad-soyadı ayrıca revision sahəsində saxlanır və yalnız həmin revision təsdiqlənəndə açıq görünür. İstifadəçi ad yazmasa etiraf çərçivəsində sabit və bütün etiraflar üzrə unikal `Lavbe #XXXXXXXX` kodu göstərilir. Eyni hesabın müxtəlif etirafları daxildə ona bağlı olsa da ayrıca açıq kod alır. Müəllifə Müəllif nişanı verilir. İctimai profil və müəllifin digər etirafları siyahısı yaradılmır.
- Rəy yazma sahəsi etiraf səhifəsinin altında görünür. Qonaq rəyi və birbaşa cavab yalnız təsdiqdən sonra görünür. Hər ikisi eyni sahiblik və bərpa qaydalarına tabedir. Birbaşa cavaba həmişə moderator baxır. Cavaba yenidən cavab yazmaq olmur. Qonaq hər açıq rəyə sessiya üzrə bir reaksiya verib geri götürə bilər. Əsas rəy gizlədiləndə ona verilən cavablar da gizlənir; əsas rəy bərpa olunsa belə cavablar ayrıca moderasiya qərarı olmadan açılmır. Yeni rəyləri bağlamaq əvvəlki təsdiqlənmiş rəyləri gizlətmir. Şikayət ayrı işləyir. Müəllifin davamı eyni etiraf URL-sində tarixlə göstərilir.
- Lentdə Yeni, Bu həftə və Məşhur etiraflar seçimləri var. Bu həftə cari təqvim həftəsində yayımlanmış açıq etirafları yenidən köhnəyə göstərir. Standart həftə Bakı vaxtı ilə bazar ertəsi saat 00:00-da başlayır. Məşhur sırası bütün müddət üzrə aktiv dəstəyə 1, təsdiqlənmiş unikal açıq rəyçiyə 2 xal verir. AI sualı bu hesaba daxil edilmir. Xal bərabərliyində yayım vaxtı və ID ardıcıllığı sabitləyir. Etirafın davamları ayrıca detail səhifəsində qalır.
- Dəstək reaksiyası etiraf üzrə sessiya iştirakçısının bir aktiv seçimidir və geri götürülə bilər. Yalnız təsdiqlənmiş, canlı etirafda işləyir; say birbaşa SQL artım/azalması ilə qorunur. Oxucu qeydiyyatı, hesab girişi, izləmə və bildiriş yoxdur. Hesab yalnız admin və moderator üçündür.
- Rəylər ayrıca dəyişməz revision-da saxlanır, moderasiya təsdiq edənədək açıq səthlərdən gizlidir. Müəllif rəyə yalnız bir cavab verə bilər; cavabın özü də təsdiq tələb edir. Rəy sahibi onu cihaz sessiyası, istəyə bağlı HttpOnly cookie və ya birdəfəlik rotasiya olunan bərpa kodu ilə idarə edir. Bərpa kodunun yalnız HMAC heşi saxlanır. Müəllifin davamı əsas etiraf sahiblik sübutu ilə göndərilir və moderasiya təsdiq edənədək açıq deyil.
- İctimai detail səhifəsi iştirakçı sessiyasına görə formaları və dəstək vəziyyətini dəyişdirdiyindən `private, no-store` qaytarır. Açıq etiraf məzmunu yenə ilkin HTML-də mövcuddur; sitemap və indekslənmə göstərişi ayrıca qalır.
- Tövsiyələr əməliyyatlardan sonra və rəylərdən əvvəl göstərilir. Oxu sessiyası daxilində yaxınlarda açılmış etiraflar və onların tövsiyə ID-ləri məhdud sayda saxlanır. Oxunmamış seçimlər eyni ardıcıllıqla qalır və boş yerlərdə əvvəlcə oxunmamış namizəd seçilir. Bu vəziyyət oxunuş statistikasından ayrıdır, yeni kuki yaratmır və ayrıca oxucu profili qurmur. Başlığın ortaq sözləri eyni kateqoriyadakı namizədləri sıralamağa kömək edir.

- İlk girişdə qısa kuki bildirişi görünür. Oxucu istəsə, seçimləri açıb oxu statistikası, Google Analytics və Google reklamlarının hamısına icazə verə, hamısından imtina edə və ya hər birini ayrıca seçə bilər. Seçim etmədən də oxumaq mümkündür. Sonradan “Kuki bildirişi” səhifəsindən hər seçim ayrıca dəyişdirilir. [Razılıq və yaddaş qaydaları](architecture/traffic-and-privacy.md)
- Unikal oxunuş sayğacı yalnız oxucu buna icazə verdikdən sonra açıq, təsdiqlənmiş etiraf detail-inə gələn GET sorğusunda işləyir. Razılıqdan əvvəl və ya imtinadan sonra oxucu ID-si, heş və sayğac artımı yaranmır. Prefetch/prerender və tanınan crawler/preview user-agent sorğuları sayılmır. Bu, unikal səhifə açılışını ölçür, mətni sona qədər oxumağı təsdiqləmir. Razılıqdan sonra təsadüfi birinci tərəf HttpOnly cookie brauzer profilini tanıyır. Hər etiraf üçün ayrıca HMAC heşi və unikal DB məhdudiyyəti eyni profili bir dəfə sayır. Cookie 365 gün qüvvədədir və uyğun detail oxunuşunda yenilənir. Razılıq geri götürüləndə oxucu cookie-si silinir və yeni ölçmə dayanır. IP, user-agent, referer və etiraf mətni sayğac üçün saxlanmır. Cookie-ni silmək, bir ildən çox istifadə etməmək, başqa brauzer profili və ya cihaz yeni oxucu kimi görünə bilər. APP_KEY rotasiyası əvvəlki cookie heşləri ilə uyğunluğu bitirə bilər. Fiziki cihazı invasiv fingerprinting etmədən müəyyən etmək mümkün deyil.
- Artan hər istifadəçi siyahısı məhdud ölçülü, nömrəli səhifələrə bölünür. Əvvəlki/növbəti və yaxın səhifə nömrələri adi HTML linki və ya POST formu kimi işləyir; eyni ekrandakı siyahıların səhifələri bir-birindən asılı deyil. Axtarış sözü POST gövdəsində qalır, şəxsi yazılar və dəstəklənənlər siyahısı private/no-store olur. Tövsiyə və cavab önbaxışı kimi sabit saylı bloklar ayrıca səhifələnmir.
- Yeni etirafın başlığı, mətni, dili, mövzusu, rəy icazəsi və cavab gözləntisi yalnız istifadəçi cihazda saxlama seçimini açanda bu brauzerdə qaralama kimi saxlanır. Açıq ad, yaş razılığı və bərpa sirri qaralamaya daxil edilmir. Cihazı tanımaq, yazını saxlamaq və statistika üçün razılıq ayrı seçimlərdir. Qonaq və heyət formaları ayrı qaralama açarlarından istifadə edir. Hesaba aid qaralama həmin hesabın uyğun formasında bərpa olunur. Qaralama 7 gündən sonra silinir, əl ilə istənilən vaxt silinə bilər və saxlama aktivdirsə yeniləmə və dil keçidində bərpa olunur. Redaktə təsdiqlənənədək əvvəlki açıq versiya yaşayır. Geri çəkmə dərhal gizlədir. Daimi silinmə ayrıca təsdiqlənir.

## Heyətin gündəlik planı və AI baxışı

Heyətin girişi, növbəsi, yazı və idarəetmə ekranları ayrıca gündüz və gecə üslubundadır. Oxucu səhifələrində pastel xatirə dəftəri üslubu saxlanır. Moderator icazəli dillərində baxış aparır. OpenAI planı, avtomatlaşdırma, xarici xidmətlər və gəlir ayarları admin üçündür.

“Yayımlanmış etiraflar” bölməsindən admin bütün dillərdə, moderator isə öz dillərində oxuculara açıq olan yazıları görür. Ən son yayımlanmış yazı birinci gəlir. Heyət üzvü siyahıdan etirafın açıq səhifəsinə və ya moderasiya ekranına keçə bilər.

Admin hər dil və mövzu üçün etiraf və rəy hədəflərini ayrıca müəyyən edir. Hədəf həmin gün yayımlanan bütün yeni oxucu və heyət yazılarını nəzərə alır. İnsanlar yazdıqca AI üçün boş yer azalır. Hədəfi doldurmaq məcburi deyil. Həqiqi yazıları qəbul etmək üçün say məhdudiyyəti bu plandan asılı deyil.

Yeddi günlük cədvəl seçilmiş dil, mövzu və məzmun növü üzrə ümumi hədəfi göstərir. Hər seçim üzrə hədəf və ortaq gündəlik hədd öz intervallarında dəyişə bilər. Seçilmiş dillərdə planı dolduran insan yazıları ortaq AI həddini də azaldır. Mühərrik son yeddi gündə daha az cəhd edilən dillərə və mövzulara üstünlük verir. Yerli danışıq, təhkiyə, uzunluq, məkan və süjet növbələşir. Mənbəli detal hekayənin mühiti üçün istifadə olunur.

Admin etiraf yazısını yoxlamadan ayrı modellə planlaya bilər. Alt mövzu təqvimi ardıcıl 72 gündə hər dil üçün 72 fərqli namizəd mövzu göstərir. Faktiki iş üçün ayrıca server icazəsi, dil, əməliyyat, büdcə və mövzu həddi tələb olunur.

İnsanların son 7 və 30 gündə paylaşdığı etiraflar növbəti yazılara ehtiyacı azaldır. Məhdud yer üçün bərabər namizədlərdə mövzu üzrə məzmun çatışmazlığı, ümumi trafik və mövcud axtarış tələbi nəzərə alınır. Avtomatik yayım üçün dil və növ üzrə redaktor təsdiqləri də tələb olunur. Redaktorun qiymətləndirməsi xarici xidmətlərə icazə vermir.

Bütün açıq etiraflar eyni lentə daxildir. Kartda etirafın anonim kodu, fərdi səhifədə açıq ad və ya həmin kod göstərilir. Mənşə və model heyətin auditində qalır. AI yalnız öz hekayəsinin altında “Müzakirə sualı” imzası ilə bir sual verə bilər. Mühərrik oxucunun yerinə təcrübə danışmır, ona cavab yazmır və reaksiya vermir. Heyətin hazır CSV idxalı ayrıca iş axınıdır.

Qonağın hər yeni etirafı və əsas rəyi əvvəlcə baxışa düşür. Avtomatlaşdırma yalnız ilk versiyaya tətbiq oluna bilər. İcazəli müqayisə rejimində AI qiymətləndirməsi heyətin qərarı ilə tutuşdurulur. Yalnız ayrıca icazəli və nəticələri ölçülmüş məhdud sınaqda aşağı riskli yazı avtomatik təsdiqlənə bilər. Redaktəyə, birbaşa cavaba, müəllif davamına, şikayətə və etiraza heyət baxır. AI qonaq məzmununu rədd etmir, gizlətmir və silmir.

[İdarəetmə və dayandırma qaydaları](delivery/staff-automation.md) qüvvədədir. Xarici xidmətlər ilkin olaraq bağlıdır. Planı yoxlamaq və öz CSV-ni idxal etmək üçün AI bağlantısı tələb olunmur.

Aktiv administrator üçün ayrıca yayım təqvimi var. Planlaşdırılmış yazı növbədə şifrələnir. Vaxtı çatana qədər oxucuya, axtarışa və reklam xidmətinə açılmır. Admin ləğv edə bilər. Səlahiyyətin geri alınması əvvəlki planı birdəfəlik dayandırır. Avtomatik icra zamanı müəllifin hesabı və hüquqları yenidən yoxlanır. Təsdiqlənmiş heyət yayımı eyni audit, indeks və görünmə qaydalarından keçir.

Admin hesabatı heyətin qərar və gözləmə göstəricilərini, açıq şikayətləri, aylıq xərc həddini və redaktor rəylərini ayırır. Xərclər əvvəlcədən ayrılmış məbləğ, token hesablaması və ayrıca alınan provayder hesabatı kimi göstərilir.

## Axtarışdan gələn oxucular

Oxucu lenti boş olan dilin ana səhifəsi əlçatan qalır və indeksə təklif edilmir. Məzmun görünən kimi kəşf keçidləri avtomatik yenilənir. Təsdiqlənmiş etirafın bir orijinal dil ünvanı var. Ölkə hesabatı həmin dilin müxtəlif bazarlarda necə tapıldığını göstərir. Hər ölkə üçün süni nüsxə yaradılmır. Təsdiq, reklam uyğunluğu, xarici axtarış motorunun səhifəni tapması, indeksə salması və istifadəçinin klik etməsi ayrı hadisələrdir. Şəxsi səhifələr kəşf mexanizmlərinə daxil edilmir. [İnteqrasiya və ölçmə qaydaları](delivery/search-automation.md) buraxılışdan əvvəl operator tərəfindən yoxlanır.

[Açar söz araşdırması](delivery/keyword-research.md) əsasında 12 kateqoriyanın altında 72 alt mövzu var. Kateqoriya və etiraf URL-ləri dəyişmir. Menyu adı qısa qalır, HTML başlığı mövzunu daha konkret təsvir edir. Müəllif istəsə əsas mövzunun altında alt mövzu seçə bilər. Seçim yoxdursa təsnifat avtomatik aparılır. Qonağın yazısına baxış qaydası dəyişmir. Hər kateqoriyada həmin dilin bütün alt mövzuları görünür. İlk uyğun açıq yazıdan mövzunu oxumaq mümkündür. Yazısı olmayan mövzular ayrıca yazı ideyaları kimi göstərilir. İdeya keçidi yazı formasında həm kateqoriyanı, həm də alt mövzunu seçir. Müəllif istənilən seçimi dəyişə bilər. Axtarışda da hər iki seçim var. Söz yazmadan seçilmiş mövzuda bütün uyğun açıq yazıları tapmaq mümkündür. Beş fərqli təsdiqlənmiş açıq mətn olduqda alt mövzu indekslənməyə təklif olunur. Mövzunun doluluğu bütün təsdiqlənmiş açıq mətnlər üzrə hesablanır. Təsnifat yazının dərc, reklam və ya sahiblik qərarına təsir etmir.

## Ölçmə və reklam

Saytın reklam modeli AdSense-dir. Etiraf səhifəsində uyğunluq ayrıca təsdiqlənəndə və rəy forması bağlı olanda bir reklam yeri ayrıla bilər. Ana və mövzu lentləri üçün ayrıca seçimlər var. Ən az altı kart olduqda və hamısı uyğunluq yoxlamasından keçdikdə beşinci kartdan sonra bir yer ayrıla bilər. Mobil ID eyni yerdə əsas ID-ni əvəz edə bilər. Yer əvvəlcədən ayrılır. Reklam görünüşə yaxınlaşanda server razılığı və uyğunluğu yenidən yoxlayır. Admin mülkiyyəti təsdiqlədikdən sonra birbaşa satıcı qeydini ayrıca aça bilər.

Oxucu analitika və reklam üçün ayrı seçim edir. Google rejimində server analitika icazəsini yenidən yoxladıqdan sonra GA4 reklamdan asılı olmadan işləyə bilər. Cookiebot rejimində oxucu orada da statistika seçimini təsdiqləyir. Hər iki rejimdə reklam göstərmək üçün Lavbe-də reklam icazəsi və razılıq idarəetmə platformasının (CMP) uyğun cavabı tələb olunur. [Ölçmə və reklam qaydaları](seo-ads-analytics.md) bu seçimləri və gəlir hesabatını izah edir.

### İctimai oxu və axtarış sübutu

Worker ictimai etirafın oxunmasını rəy yazmaqdan və reklamdan ayrı qiymətləndirir. Rəyin sayı və ya açıq rəy forması özlüyündə oxunu istisna etmir. İcazəli ölçmə yalnız valideyn səhifəni oxuya bilməyən təcrid olunmuş çərçivədə işləyir. Etirafın mətni, başlığı, formalar, adlar, konkret URL və parametrlər ölçmə xidmətinə ötürülmür. Oxucunun şəxsi ekranları və heyət cihazları istisnadır. Tarixçə, reklam, GA4 və yerli sayım ayrı seçimlərdir.

Axtarış klikinin mənbəyi Search Console-dur. GA4 ziyarətləri, könüllü yerli HTML cavabları və oxu siqnalları müstəqil göstəricilərdir. Panel indeks nəticəsini yalnız yoxlanmış cari versiyalar üçün göstərir. [Qəbul və geri dönüş qaydaları](delivery/cloudflare/measurement-search.md) məlumatın əhatəsini müəyyən edir.
