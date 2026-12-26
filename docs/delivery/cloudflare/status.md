# Lokal Cloudflare sınağının vəziyyəti

## CF-04 · LAV-185

Hər iki cihaz ünvanında tək, müsbət tam ədəd tələb olunur. Açıq müzakirəsi olmayan cavab səhifəsi 404 qaytarır. Səhifə seçilməyibsə ilkin görünüş qalır.

## CF-11 · LAV-156

[Qapalı iş mühitinin nəticələri və hədləri](workspace.md). Oxucu və heyət eyni Worker-də işləyir. Yoxlama məlumatı ayrıdır. İstehsala keçid qərarı dəyişməyib.

## CF-11 · LAV-154 üzrə qərar

[LAV-154](https://github.com/fuadoglu/LavbeEtiraf/issues/318) · [#317](https://github.com/fuadoglu/LavbeEtiraf/pull/317) 8f3768b əsasında. Lokal pilot **CONDITIONAL**. Canlı keçid **NO-GO**. [Əhatə](coverage.md), [mühit və keçid qaydası](runbook.md), [geri dönüş məşqi](bridge.md), [tutum](decision.md).

| Nə yoxlandı | Nəticə |
|---|---|
| Təmiz lokal nüsxədə asılılıqlar və mövcud tətbiq | PASS · Composer install, npm ci, Vite, Pint, schedule:list, 545 PHP sınağı və 100 782 yoxlama, 61 JS sınağı. |
| İzolyasiya, mobil və SEO | PASS · Worker lock faylından npm ci, Wrangler dry-run, TypeScript, Chromium, WebKit. Geniş dəstdə 43 fayl üzrə 3 408 Vitest sınağı keçdi. Buraya 4 əlavə paralellik sınağı daxildir. İmzalar, rəyin bərpası və mühit nümunələri üzrə 22 hədəf sınağı da həmin geniş dəstdədir. |
| Marşrutların sübutu | PASS · [119 marşrut üçün seçilmiş ssenarilər](scenarios.json). 21 HTTP müqayisəsi olan marşrut, 98 Worker axını. Kodun mövcudluğundan avtomatik PASS çıxarılmır. Ssenari hesabatının üç mənfi və müsbət sınağı keçdi. |
| Əsas bərpa məşqi | PASS · 61 cədvəl, 614 sütun, 200 DDL əmri, 140 sintetik qeyd. Kəsilmiş idxal, davam, təkrar, FK, MFA və dəyişikliklər. Lokal geri dönüş 39,0 ms, əks sinxronizasiya və yoxlama 202,4 ms. |
| HTTP ilə qəbul edilmiş dəyişikliklər | PASS · Üç müstəqil məşqdə yazı itkisi və təkrar idxalda yeni sətir sayı 0. İxrac, idxal və ayrıca cihaz sınağı ms ilə 446/112/3903, 464/110/3187, 476/109/3190. Bu müddətə infrastrukturun tam bərpası daxil deyil. |
| İstehsalda resurs və xərc | FAIL · Bir neçə ssenaridə Free limitləri aşılır. BLOCKED · İcazəli staging, real CPU, D1 sərfi və hesab qalığı ölçülməyib. |
| İstehsalda eynilik | NOT RUN · Canlı məlumat, bütün rolların hər dəyişiklik üzrə eyniliyi, real adapterlər, faktiki indeks və sahə p75-i. Canlı yayım, köhnə origin-in dayandırılması və DNS dəyişikliyi yoxdur. |

İlk genişləndirilmiş cihaz sınağı saxlanmış rəy mərhələsində imtina etdi. Həmin cəhddə dəqiq səbəb qeydə alınmadı. Qəbzlər indi növbəti sorğudan əvvəl dərhal oxunur və xətanın hansı yoxlamadan gəldiyi şəxsi dəyər çıxarmadan ayrılır. Üç təmiz təkrarda problem baş vermədi. Laravel-də tanınan cihaz qorunur. Yeni cihaz yalnız ilkin bərpa kodu ilə ayrıca təsdiqlənə bilir. Kod yoxdursa ümumi idxal bu ssenaridə bloklanır.

Yerli HTTP-də 17 dil üzrə check_seo_release.py və lavbe:seo-audit keçdi. İzolyasiya olunmuş MariaDB-də 14 sınaq, 147 yoxlama, 36 GET, 2 göndəriş, cron, nüsxədən bərpa və miqrasiyanın yenidən tətbiqi keçdi. [#319](https://github.com/fuadoglu/LavbeEtiraf/pull/319) üzrə ilkin 35cec35 commit-ində CI sonradan əlavə edilmiş cihaz sınağının bir sətrində Pint boşluq xətası aşkarladı. Sətir düzəldildi və tam yerli Pint yoxlaması keçdi.

D1 sxeminə bu mərhələdə əlavə yoxdur. Mühit nümunəsi marşrut açmır. İki planlayıcı eyni işi paralel icra etmir. Yeganə real yazı sistemi Laravel olaraq qalır. Sınaq versiyasından imtina edilərsə lokal eksperiment ayrılıqda dayandırılır. Gələcək keçidə qədər aktiv xidmət dəyişmir.

## LAV-150 üzrə əvvəlki nəticələr

[Mənbə inventarı](inventory.json) 119 HTTP əməliyyatı, 12 planlı əmr, heartbeat və 186 tranzaksiya və ya kilid çağırışı göstərir. [Marşrut cədvəlində](parity.csv) hər metod və yol üçün ən azı bir lokal sınaq var. Sütunlarda istinad tətbiqinin boş sorğuya cavabı saxlanılıb. İlkin PASS (flow subset) yalnız sınağın nəzərdə tutulduğunu göstərirdi. LAV-154 nəticələri ayrıca yoxlayır. Bu, bütün mümkün rolların, mətnlərin və dəyişikliklərin eyniliyi barədə zəmanət vermir.

Lokal qərar **CONDITIONAL** qalır. [İşlərin cədvəli və bərpası](jobs.md) yalnız sintetik mühit üçündür. Xarici hesab, real məlumat, CPU, kənar ehtiyat nüsxə və şəbəkə qəbulu BLOCKED. Keçidə icazə verilmir. Aşağıdakı mərhələ qeydləri həmin tarixdəki sxem və sınaq əhatəsini göstərir.


İstinad [831d3c3](https://github.com/fuadoglu/LavbeEtiraf/commit/831d3c36c6d1958c5db7763af5af0c1f55901ce6). İş [#275](https://github.com/fuadoglu/LavbeEtiraf/issues/275). [Qərar](decision.md), [test təlimatı](../../../cloudflare/README.md), [ölçülər](seo-performance.md), [geri dönüş](runbook.md).

| Yoxlama | Vəziyyət | Sübut və sərhəd |
|---|---|---|
| CF-01 | PASS | [İnventar](inventory.json) 54 GET, 55 POST, bir qarışıq tərif, 115 Artisan marşrutu, 117 Blade, 62 miqrasiya, 12 planlı iş və heartbeat |
| İstinad tətbiqi | PASS | composer test ilə SQLite 486 test, 90 666 təsdiq. python3 scripts/check_local_release.py ilə MariaDB 12 test, 138 təsdiq, paralel 36 GET, iki göndəriş, cron, bərpa və yenidən tətbiq |
| CF-02 lokal funksiyalar | PASS | 1 996 Vitest testi, o cümlədən 1 939 HTTP müqayisəsi, giriş sərhədi, 131 JS-siz görünüş, hədd, müəlliflik və paralellik |
| Axtarış | PASS | npm run bench ilə 1 071 sorğu və 11 781 fraqment, tam sıra və ilk səhifə |
| Müəlliflik | PASS | Laravel formatlı sintetik cihaz və müəllif kukiləri, iki sessiya, Origin, CSRF, beş rəqabətli bərpa, köhnə icazələrin ləğvi, geri çəkmə |
| Paralellik | PASS | Lokal D1 üzərində 10 dövr, 6 qrup, hərəsində 20 çağırış. Təsdiq, planlı yayım, reaksiya, eyni və fərqli rezervlər, təkrar hadisə. Uğursuz batch bütöv geri qaytarılır |
| Tutum | CONDITIONAL | 100 minlik sintetik kataloqda tam axtarış xərci ölçüldü. 500 min aylıq baxışda pik oxumalar pulsuz həddi keçir. [Hesablama](decision.md) |
| Cloudflare staging, real CPU və disk | BLOCKED | Resurs yaratmağa ayrıca icazə verilməyib |
| Tam keçid | NOT RUN | Real məlumat, DNS, yayımlama, xarici xidmət və ödəniş dəyişdirilməyib |

[Paritet matrisi](parity.csv) 116 metod və yol göstərir. GET üçün HEAD ayrıca sayılmır. Status, yönləndirmə, cookie adları, keş və DB təsiri Laravel-də boş qonaq sorğusunun müşahidəsidir. Rol sütunu tələb olunan girişi bildirir. 20 HTTP və 35 istifadəçi axını sətrinin yalnız göstərilən hissəsi sınaqdan keçib. Manifestin 17 cavabı tam müqayisə edilib. 56/116 sətirdə yoxlama var. 60 sətirdə NOT RUN qalır. Bu nisbət məhsulun tamamlanma faizi deyil.

Əsas müqayisə sintetik kataloqla aparılıb. LAV-140 çoxhissəli XML üçün ayrıca 50 100 mətn və 85 açılış ünvanı işlədir. Uzun mətn, real MFA və sessiya keçidi ayrıca sınaq tələb edir. Staging və production bağlıdır.

## SEO ilə birlikdə yoxlama

[İnteqrasiya #282](https://github.com/fuadoglu/LavbeEtiraf/issues/282) üçün [LAV-132 f9b9b4c](https://github.com/fuadoglu/LavbeEtiraf/pull/276), [LAV-135 98a6333](https://github.com/fuadoglu/LavbeEtiraf/pull/281) və [LAV-134 fcf1dd3](https://github.com/fuadoglu/LavbeEtiraf/pull/279) bir iş ağacında sınaqdan keçir. İstinad versiyasına bir miqrasiya, dörd sütun, bir tranzaksiya və bir sətir kilidi əlavə edilib. 17 dildə hərəsi doqquz əlavə sorğu ilə yoxlanan lent yenilikləri həftəlik və populyar sıralamanı da əhatə edir.

## CF-03

[İlkin versiya ef9b932](https://github.com/fuadoglu/LavbeEtiraf/pull/277) təmiz checkout-da və altı CI yoxlamasında keçdi. [Lokal keçid məşqi](migration.md) üzrə təcrid olunmuş sxem, checkpoint, təkrar idxal, delta və yeni yazının geriyə tətbiqi yoxlandı. İctimai keçid və real məlumat ixracı bağlıdır. İdxal sxemindən 95 SSR, axtarış və XML sorğusu keçdi. Növbəti addım CF-04 oxucu interfeysi və PWA-dır.

İnteqrasiya yoxlamasında composer test ilə 496 test və 95 017 təsdiq, MariaDB-də 13 test və 144 təsdiq, 61 JavaScript və 14 sənəd testi keçdi. Tətbiqin yığımı, Pint, sənəd yoxlaması, geri dönüş və təkrar tətbiq də keçdi. Qarışıq sınağın ilk keçidində boş kateqoriya üçün 404 gözləntisi səhv idi. Laravel-də həmin səhifənin 200 və noindex saxladığı ayrıca yoxlanıldı. Boş alt mövzu üçün 404 tələbi qüvvədədir.

## CF-04 üzrə ilk mərhələ

[Birgə yoxlamanın 322ca95 versiyası](https://github.com/fuadoglu/LavbeEtiraf/pull/283) GitHub-da altı yoxlamadan keçdi. [Oflayn rejim #284](https://github.com/fuadoglu/LavbeEtiraf/issues/284) üçün 17 manifest, 85 JS-siz görünüş və Chromium-da xidmət işçisinin yenilənməsi və geri dönüşü yoxlanır. Digər tətbiqin keşi qalır. Köhnə versiya üçün sintetik versiya açarı və eyni statik qabıq işlədilir. Müqayisə tarixi production versiyasının tam surəti ilə aparılmayıb.

- PASS — Laravel ilə JSON, HTTP statusu, keş müddəti, kukisiz cavab, icon və manifest ünvanları. Mənbə aktivlərin ötürülməsi, silinmiş yazı üçün lokal mətnlə 410, oflayn rejimdə yalnız ümumi səhifə. Şəxsi ekranları və formaları lokal test serveri simulyasiya edir. İlk sınaqda boş 410 Chromium-un daxili xəta səhifəsini göstərirdi. İkinci sınaqda aktivləşmə tamamlanmadan keş yoxlanırdı. Hər iki düzəlişdən sonra sınaq üç ardıcıl dəfə keçdi.
- NOT RUN — bütün Blade komponentlərinin vizual uyğunluğu, mobil Safari, hesabdan asılı olmayan cihaz idarəsi, qaralama və real formalar. Mövzu naviqasiyasının növbəti sınağı aşağıdadır.
- BLOCKED — real staging və provayder sərfi. Mövcud xərc cədvəlində statik faylların Worker çağırışı yaratmadığı fərz edilir. Yerli təhlükəsizlik sınağında bütün fayllar Worker-dən keçir. Bu qaydanı staging-də saxlayarkən statik sorğular ayrıca ölçülüb modelə daxil edilməlidir.

## CF-04 üzrə oxucu lenti

[7426e34](https://github.com/fuadoglu/LavbeEtiraf/pull/285) GitHub-da altı yoxlamadan keçdi. [LAV-138](https://github.com/fuadoglu/LavbeEtiraf/issues/286) tərkibində naviqasiya, 24 illüstrasiya, klaviatura, mövzu və rejim seçimi üzrə [131 brauzer görünüşü](seo-performance.md) yoxlanıb. Əlavə SQL sorğusu və statik fayllar üçün iki fərqli [xərc ssenarisi](decision.md) qeyd olunub. Əhatə 12 marşrut daxilində genişləndiyi üçün metod və yol sayı dəyişmir.

## LAV-139 üzrə oxucu axınları

[LAV-139](https://github.com/fuadoglu/LavbeEtiraf/issues/288) əvvəlki lentin üzərinə dil seçimi, axtarış filtrləri, 119 hüquqi səhifə, mövzu təklifləri, səhifələnən müzakirə, dəstək, tövsiyə, yazı, etiraf sahibliyi və kuki seçimləri əlavə edir. D1 və brauzer sınaqları sintetikdir.

| Sınaq | Nəticə və sərhəd |
|---|---|
| Laravel müqayisəsi | 382 əvvəlki HTTP nümunəsi və 238 yeni GET cavabı. /my, /my/device və /write səhifələrində Worker mövcud HTTP məxfilik başlığına robots meta da əlavə edir. Köhnə /fiction yönləndirmələri no-store alır. Qayda pəncərəsi ayrıca müqayisə olunur. |
| Brauzer | Chromium 320 və 1440 px, WebKit 390 px. Dil axtarışı, Enter, Escape, fokus, gecə rejimi, paylaşma, şikayət pəncərəsi və üfüqi daşma. WebKit sınağı fiziki iPhone-u əhatə etmir. |
| Qonaq | Sessiya, könüllü cihaz yaddaşı, kodun tək istifadəsi, unudulma və köhnə Laravel kukiləri. Yeni yazı, redaktə, rəy, birbaşa cavab və davam ictimai dərc edilmədən qəbul edilir. Geri çəkilmiş yazı yalnız yenidən baxışa göndərilir. |
| Məxfilik | Origin, Sec-Fetch-Site və CSRF uyğunluğu. HTML forması no-referrer ilə null origin göndərirsə same-origin və etibarlı kod birlikdə tələb edilir. Şəxsi səhifələr no-store alır. Səhv göndərişin müvəqqəti mətni və şikayətin izahı şifrələnir. |
| Ölçmə | Razılıq, geri götürmə, bot və prefetch istisnası, bir cihazın paralel oxunuşları. Gündəlik təmizləmə lokal vaxt hadisəsi ilə sınanıb. GA4, reklam, e-poçt, AI və indeksləmə göndərişi bağlıdır. |
| Saxlama | 0001–0010 sınaq sxemi oxucu əməliyyatlarını yazır. MariaDB köçürmə məşqində ayrıca lv_ cədvəlləri və yalnız oxunan görünüşlər var. Bu iki sxemin bütün yazma və əks sinxronizasiya əməliyyatları üzrə birləşdirilməsi açıqdır. |

### Qalan iş

- CF-04 üçün fiziki Safari və Android, uzun mətnlər, bütün vəziyyətlərin vizual yoxlaması və ilkin Laravel sessiyasının tam daşınması açıqdır.
- CF-05 üçün canlı tarixi ünvanlar, fərdi domen qaydaları, real CPU və disk sərfiyyatı, paylaşılmış keş və paralel yayım vaxtı uzun XML cavablarının yoxlanması açıqdır.
- CF-06 üzrə köhnə sistemin bütün sessiyalarının, əlaqəli rəy və etirafların real köçürülməsi, bütün xəta cavablarının Laravel yönləndirmələri ilə müqayisəsi açıqdır.
- CF-07–CF-09 üzrə heyət, moderasiya, planlayıcı, inteqrasiyalar, reklam və Lighthouse sınaqları bağlanmayıb. CF-10 və CF-11 üzrə xərc modeli və məşq var. Xidmət hesablarında real ölçü, staging və canlı keçid ayrıca səlahiyyət tələb edir.

## CF-05 · Yerli yoxlama nəticəsi

[LAV-140](https://github.com/fuadoglu/LavbeEtiraf/issues/290) lokal texniki müqayisədən keçib. 18 fayl üzrə 1 996 test, əlavə geniş müqayisədə 3 129 HTTP cavabı və mühitin giriş nəzarəti yoxlanıb. Eyni buraxılış yoxlayıcısı tam və bir dili boş sintetik kataloqda işlədilib. [Çoxhissəli xəritə və xərc](seo-performance.md) ayrıca ölçülüb. 59 cədvəl, 589 sütun, 194 DDL əmri və 136 sintetik sətrin MariaDB məşqi bərpa və geriyə sinxronlaşma ilə keçib. Axtarış xidmətlərində canlı indekslənmə və xarici hesablar bu sınağa daxil deyil.

## CF-06 · Qonaq, etiraz və əvvəlki hesab

[LAV-142](https://github.com/fuadoglu/LavbeEtiraf/issues/293) üçün əsas dəst 20 faylda 2 021 sınaqdan keçib. Ayrı diferensial sınaq Laravel → D1 → Laravel istiqamətində seçilən etirafı və rəyi qaytarır. Üçüncü yazı və keçmiş moderator köçürülmür. Böyük tam ədəd identifikatorları onluq sətir kimi saxlanılır. Uyğunsuzluq bütün dəyişikliyi geri alır. Eyni nəticənin təkrar tətbiqi vəziyyəti dəyişmir. PHP-yə qayıdışda keçid üçün saxlanmış kodlar lazımdır.

- 17 dildə etiraz formasında son gizlətmə qərarı, hazırkı versiya, sahiblik, ana mətnin vəziyyəti və dil serverdə yenidən yoxlanır. Səbəb şifrəli saxlanır. Eyni açar və fərqli məzmun rədd edilir. İkinci gizlətmə əvvəlki müraciətlə qarışmır.
- Köhnə oxucu hesabı üçün yalnız uyğun yazı seçildikdə və kod təsdiqləndikdə sahiblik köçürülür. Dəyişmiş parol, keçmiş heyət səlahiyyəti, vaxtı bitmiş sübut və paralel təsdiqlər ayrıca sınaqdan keçir. Real Worker CPU-da parol yoxlamasının tutumu təsdiqlənməyib.
- Bərpa uğurla bitəndə sessiya dəyişir. Digər etibarlı sahibliyi, dəstək və reaksiyaları eyni tranzaksiyada daşıyır. Köhnə sessiyanın müəllif adı ilə yeni əməliyyat qəbul olunmur. Uğursuz bərpada yeni kuki verilmir. Eyni brauzerin iki tabı və ayrı cihazlar yoxlanıb.
- Sınaqda 0012–0014 lokal sxemi və sintetik qərarlar var. Real qərar tarixçəsi, şəxsi məlumatların tam miqrasiyası, paylaşılmış autentifikasiya və istehsalda ehtiyat nüsxədən qayıdış ayrıca təsdiq tələb edir. Əsas köçürmə məşqindəki ictimai görünüşlərdən sessiya və şəxsi bərpa məlumatı alınmır.

## CF-07 · Heyət girişinin birinci mərhələsi

LAV-144, [#297](https://github.com/fuadoglu/LavbeEtiraf/issues/297), baza [fcedbf5](https://github.com/fuadoglu/LavbeEtiraf/commit/fcedbf5). Lokal sintetik heyət üçün dəvət və parol yeniləmə, giriş, QR ilə MFA qurulması, təkrar təsdiq, bərpa kodları, çıxış, dil icazələri, profil, audit və səlahiyyətlə məhdud siyahı. 116 marşrutdan 76-da ən az bir yoxlanılan davranış var (65,5%). 40 marşrut NOT RUN. Bu rəqəm bütün qəbul şərtlərinin icrası demək deyil.

- PASS · Sintetik operator vasitəsilə yalnız test domeninə şifrələnmiş çatdırılma. Eyni dəvət və bərpa kodunun təkrar qəbulu, paralel icazə ləğvi, MFA vaxtı, profil versiyası, dil sərhədi, 17 dildə şəxsi başlıqlar və keş qadağası sınaqla yoxlanır.
- Yeni heyət cədvəlləri yalnız laboratoriyadadır. TEST_MFA_KEY ayrıca yaradılır. Dəvət alanın özünə səlahiyyət vermək, kodu HTTP ilə əldə etmək və real e-poçt göndərmək mümkün deyil. Geri dönüş üçün bu sintetik D1 nüsxəsini ayır və əvvəlki lokal Worker-i əvvəlki sxemlə sına.
- NOT RUN · Bütün redaksiya qərarları, təqvim, kütləvi yayım, inteqrasiya idarəetməsi, tam audit filtrləri, real heyət sxemi ilə qarşılıqlı köçürmə. Əvvəlki geri dönüş məşqi bu yeni cədvəlləri əhatə etmir. Staging, real identifikatorlar, real e-poçt və canlı keçid BLOCKED.

## CF-07 · İş növbəsi və etiraf qərarları

LAV-145, [#298](https://github.com/fuadoglu/LavbeEtiraf/issues/298), baza [efddf48](https://github.com/fuadoglu/LavbeEtiraf/commit/efddf48). Əhatə 82/116 marşrutda ən az bir yoxlanmış davranışa çatdı (70,7%). 34 marşrut NOT RUN.

- PASS · Lokal D1-də növbə, şifrəli axtarış, təyinat, redaktə və yayım versiyaları, reklam qərarının ayrıca qüvvədən düşməsi, müəllif cavabının məxfiliyi, audit filtrləri və geri qaytarılmayan qərarın təkrar təsdiqi. Üç Vitest faylında 20 sınaq keçdi.
- Sınaqda çoxsaylı UNION operatorlarını birləşdirən sorğu yerli D1 həddini aşdı. Göstəricilər bir atomik paketdə iki kiçik sorğu ilə alınır. Qərarın təsdiqlənməsi hələ real indeksləmə və reklam sorğusu yaratmır.
- 0019–0020 yalnız laboratoriya üçündür. Əvvəlki Worker üçün əvvəlki sintetik nüsxəni saxla. Əlaqəli şikayət, etiraz, iştirak qərarları, redaksiya alətləri, yeni sütunların tam ixracı və staging yoxlaması açıq qalır.

## CF-07 · Müzakirə və etiraz axını

LAV-146, [#301](https://github.com/fuadoglu/LavbeEtiraf/issues/301), baza [c0862d9](https://github.com/fuadoglu/LavbeEtiraf/commit/c0862d9). 116 marşrutdan 90-da ən azı bir sınaq var (77,6%). 26 marşrut NOT RUN.

- PASS · İştirak üzrə səkkiz və şikayət üzrə altı lokal sınaq. Qonağın məxfi müraciəti, gizlədilmə, sahibin etirazı və ilk qərarı verməyən moderatorun bərpası birlikdə yoxlanır. Paralel qərar, dəyişmiş əsas yazı, eyni şikayətin yenidən açılması, əvvəlki təsdiqli cavab və səhifələmə ayrılıqda sınaqdan keçir.
- Qaytarılma üçün əvvəlki sintetik nüsxəni əvvəlki Worker ilə işə sal. 0021–0022 miqrasiyalarının real hesablarda və ya köhnə PHP bazasında işlədilməsi nəzərdə tutulmur.
- NOT RUN · Redaksiya, kütləvi idxal, inteqrasiya və nəticə hesabatları, faktiki istehsal məlumatı ilə uyğunluq. Bunlar ayrıca yoxlamalardır.

### CF-07 · Yayım

LAV-147, [#303](https://github.com/fuadoglu/LavbeEtiraf/issues/303). Baza [1642b35](https://github.com/fuadoglu/LavbeEtiraf/commit/1642b35). 116 marşrutdan 98-də sınaq var (84,5%). 18 marşrut NOT RUN.

- PASS · Lokal sintetik mühitdə birbaşa yazı və təqvim üzrə 4, toplu idxal üzrə 12 sınaq. 25 sətirlik dərc üçün tranzaksiyada 29 SQL əmri. 17 dil, alt mövzu, şifrəli önbaxış, təkrar məzmun, MFA və dil icazəsi yoxlanır. Vitest faylları staff-write.test.ts və staff-bulk.test.ts.
- [#300](https://github.com/fuadoglu/LavbeEtiraf/pull/300) və [#302](https://github.com/fuadoglu/LavbeEtiraf/pull/302) üçün əvvəlki FAIL aradan qaldırıldı. Silinmiş materialın sahiblik icazəsi də silinir. Köçürmə yoxlamasına müstəqil material ayrıldı. Vitest transfer.test.ts və staff-stories.test.ts üzrə 19 sınaq və Pint PASS.
- Geri dönüş üçün 0023–0024 tətbiqindən əvvəlki sintetik DB nüsxəsi və əvvəlki Worker birlikdə bərpa edilir. Yeni qeydlər olduqda əvvəlcə yazıları dondurub fərqi çıxarmaq lazımdır. Real keçid BLOCKED. Təqvim funksiyası birbaşa çağırılıb, planlayıcı ilə yoxlama CF-08-dədir.

### CF-07 və CF-09 · Hesabat və razılıq

[LAV-148](https://github.com/fuadoglu/LavbeEtiraf/issues/305) · [#304](https://github.com/fuadoglu/LavbeEtiraf/pull/304) və [#306](https://github.com/fuadoglu/LavbeEtiraf/pull/306) əsasında [b514e22](https://github.com/fuadoglu/LavbeEtiraf/commit/b514e22). A8 sonrası inventar 119 marşrutdan ibarətdir. Yeni üç əməliyyat CSV ixracı, önbaxışı və təsdiqidir. 107 marşrutda ən azı bir sınaq var (89,9%), 12-si NOT RUN. Bu göstərici tam qəbul faizi deyil.

- PASS · Lokal Wrangler dry-run, TypeScript, Vitest staff-growth.test.ts (12), staff-settings, staff-stories, staff-queue, consent, reader və detail (51). 17 dil, 250 sətirlik hədd, atomik idxal, rədd edilmiş razılıq, reklam yeri, ləğv edilmiş icazə, versiya dəyişikliyi, bot və sahib istisnaları yoxlanıb. Hesabatdakı naməlum statusun əvəzinə sıfır qəbul edilmir.
- PASS · Sxem məlumat çıxarmadan müvəqqəti bazada yenidən yaradıldı. 61 cədvəl, 614 sütun, 200 DDL əmri. 66 tranzaksiya, 118 sətir kilidi və 2 keş kilidinin inventarı var. Ayrı çağırışların tam ekvivalentlik yoxlaması açıqdır.
- BLOCKED · Real xidmət hesabları, statistik müşahidələr, provayderin reklam göstərməsi, xarici sorğu və ödəniş. Lokal işdə reklam skripti yoxdur. 0025–0026 üçün geri dönüş yalnız uyğun sınaq nüsxəsi və əvvəlki Worker birlikdə bərpa ediləndə tətbiq olunur. Yeni yazıları köçürmədən ictimai sistem dəyişdirilə bilməz.

### CF-07 və CF-08 · Avtomatlaşdırma

[LAV-149](https://github.com/fuadoglu/LavbeEtiraf/issues/308), baza [#307](https://github.com/fuadoglu/LavbeEtiraf/pull/307). 119 marşrutdan 112-də sınaq var (94,1%). Qalan 7 marşrut NOT RUN.

- PASS · Wrangler dry-run, TypeScript, 10 avtomatlaşdırma və 4 heyət interfeysi sınağı. İdarəetmə və təsdiqləmə səlahiyyətləri ayrıdır. 17 dildə 12 kateqoriya, 72 alt mövzunun növbələşməsi, insan paylaşımlarına uyğun gündəlik limit, ehtiyat büdcə, uğursuz cavab, təkrar sorğu, şifrəli qaralama, geri götürmə və dərhal dayandırma yoxlanıb. Uyğun olmayan sınaq mətninin və versiyası artırılmamış materialın aşkarlanmasından sonra test nümunələri düzəldildi.
- İkonların hamısı yerli asset siyahısı ilə yoxlanır. İdarəetmə və hesabat üçün çatışmayan iki keçid Laravel-dəki ikonlara düzəldildi.
- Standart sınaq büdcəsi sıfırdır. Testdə ayrıca verilən rəqəmlər saxta hesablamadır. Real API, model və xarici göndəriş yoxdur. Keçid və yeni yazmalar BLOCKED. 0027 üçün bərpa yalnız əvəz edilə bilən sınaq nüsxəsində mümkündür. Xüsusilə yaxın mətnləri tutuşduran imza PHP-dən fərqlənir. Eyni sahəyə qarışıq idxal etmək olmaz. Fon işlərinin vaxtla işə salınması ayrıca sınaqdır.

### CF-08 · Planlayıcı, yenidən çatdırılma və sağlamlıq

[LAV-150](https://github.com/fuadoglu/LavbeEtiraf/issues/310) · baza [#309](https://github.com/fuadoglu/LavbeEtiraf/pull/309) · [işlərin vaxtı və bərpası](jobs.md).

- PASS · 0028–0029 tətbiq edilən lokal D1-də 21 axtarış adapteri sınağı. Qismən qəbul, 429, itmiş təsdiq və eyni qəbzin yenidən oxunması, sayta bağlı kvota, arxiv, vaxtın dəyişməsi, təkrar hadisə və provayder nasazlığı yoxlanıb. İndekslənmə statusunun boş qalması ilə sorğunun çatdırılması ayrıdır.
- PASS · Son yığımda Vitest scheduler, reader, automation-similarity və staff-automation üzrə 71 sınaq, TypeScript, Prettier və Wrangler dry-run. Daha əvvəl tətbiq olunan 17 sınaq bu sayla üst-üstə düşür. İmza alqoritmi 17 dildə PHP ilə tutuşduruldu. Əvvəlki 64 simvolluq sınaq imzalarını 16 simvolluq nəticələrlə qarışdırmaq olmaz. Boş sınaq bazasından başla. Kodda BSD bildirişi saxlanılır.
- Düzəlişlər · Gecikmiş saat hadisələri, köhnə cəhdin yeni icarəni kilidləməsi, boş işin xəta sayğacını sıfırlaması, təkrar hesabatın növbəni irəli aparması, tamamlanmış işlərin yığılması və keçmiş günün gələcək qaralamanı silməsi sınaqlarla bağlanıb.
- PASS · npm run typecheck, yerli wrangler deploy --dry-run, python3 -B scripts/inventory.py, python3 scripts/check_docs.py. Şifrəli arayışlar, admin ayarları və real xidmət hesablarının köçürülməsi üzrə qəbul açıqdır. Real nəticə, staging limiti və istehsal planlayıcısının dəyişməsi BLOCKED. Əvvəlki işlək nüsxəyə yalnız saxlanmış hadisə qəbzləri və uyğun DB ilə qayıt.

### CF-09 · Ölçmə və nəzarət

[LAV-151](https://github.com/fuadoglu/LavbeEtiraf/issues/312), [#311](https://github.com/fuadoglu/LavbeEtiraf/pull/311) və [#306](https://github.com/fuadoglu/LavbeEtiraf/pull/306) əsasında. [Mobil hesabat](seo-performance.md).

- PASS · 15 qrupun hər birində median performans, əlçatanlıq və SEO 100, median CLS 0. Vite və Wrangler dry-run, TypeScript, PWA və şrift sınaqları, inteqrasiya olunmuş quruluşda 180 sintetik material ilə 15 səhifə.
- FAIL · Ən zəif ayrı ölçmələrdə 4 qrupda hədd pozuldu. Bu qrupların əlavə 12 sınağında problem təkrarlanmadı. Fiziki cihazlar və real reklamla sahə ölçmələri NOT RUN.
- LAV-150 üzrə əlavə düzəliş · Wrangler üçün yoxlama bir dəqiqəlik ümumi trigger ilə daxili təmizlik saatını ayrı tutmalıdır. Kataloq yoxlamasında bu fərq aradan qaldırıldı. Saxlama müddəti bitən rədd mətninin şərti təmizlənməsinə 0030 icazə verir. İcazəsiz mətn dəyişikliyi yenə bloklanır. Son yığım, TypeScript, staff-stories, scheduler və write üzrə 31 sınaq PASS.

### CF-05 və CF-06 · İctimai versiya və cihazın unudulması

[LAV-152](https://github.com/fuadoglu/LavbeEtiraf/issues/314) · [#313](https://github.com/fuadoglu/LavbeEtiraf/pull/313) əsasında. LAV-150 sənəd sınağında istinad verilən iki fayl müvəqqəti qovluğa köçürülmürdü. Sınaq bazası düzəldildi, 17 sınaq keçdi. LAV-150 son commit 726e26b, LAV-151 son commit c21afd6.

- PASS · npm run build və npm run typecheck. Vitest ilə public-visibility, sitemap və eligibility üzrə 9, device-privacy və reader üzrə 13 sınaq. Sintetik SQLite idxalında böyük mətn ID-ləri, səhv, itmiş və gözləyən versiyalar yoxlanıb. Hazırkı yoxlama açıq etirafı müvafiq təsdiqlənmiş versiyanın aidiyyəti, mətn və görünən adla tutuşdurur. Əvvəlki tarixçəsiz açıq nüsxələr üçün məhdud uyğunluq saxlanılır. Sonradan təsdiqli versiyanın göstəricisi itibsə geri keçid bağlanır.
- PASS · Köhnə sessiyanın təkrar istifadəsi şəxsi siyahı, rəy və yazı əməliyyatlarını, eləcə də səhv formanın mətnini qaytarmır. İkinci cihazın hüququ və ümumi say qalır. Süni tranzaksiya xətası qismən çıxış yaratmır. Təkrar girişə mane olmaq üçün sessiyanın ləğvi üzrə heş saxlanılır.
- NOT RUN · Real bazanın uyğunluq hesabatı və fiziki cihazlar. Bu dəyişikliklər köhnə tətbiqi və canlı məlumatı dəyişmir. Yeni cədvəl tələb edilmir. Səhv uyğunsuzluqda yayımı dayandırıb etibarlı mənbə ilə tutuşdurmaq lazımdır.

### CF-10 · Təkrar ölçmə və tutum həddi

[LAV-153](https://github.com/fuadoglu/LavbeEtiraf/issues/316) · [LAV-152](https://github.com/fuadoglu/LavbeEtiraf/pull/315) d54838a əsasında. [Xərc qərarı](decision.md), [12 ssenari](costs.csv), [növbə](queue-sample.json) və [indeks](index-options.json) əvvəlki mərhələlərin xərc proqnozunu yeniləyir.

- PASS · python3 -B scripts/bench.py, tsx bench/scale.ts, npm run load, tsx bench/index-options.ts 100000, tsx bench/queue-sample.ts, python3 -B scripts/costs.py. Hər üç həcmdə 1 071 axtarış. Bağlı versiyalarla 357 sorğu, 4 növbəti sıralama səhifəsi və gizlədilmiş nəticələr. İki ayrıca 1 440 dəqiqəlik növbə, 12 təkrarlana bilən xərc sətri. Uzun mətn və böyük aralıq siyahı risklərinə görə indeks təcrübə olaraq qalır.
- FAIL · Dördqat disk ehtiyatı, 100 min baxışda sıx müzakirə və 500 min baxışda əsas ssenari Free həddini aşır. İcra üçün hesab və plan dəyişmir.
- NOT RUN · Real host, CPU, provayder backup-ı və tam hesab kvotası. Növbəti mərhələ CF-11-dir. İlkin yerli npm run check zamanı 40 faylda 2 247 test keçdi, lakin iki müvəqqəti test də avtomatik seçildi və uğursuz oldu. CF-11-də yoxlama yalnız repoda saxlanılan testlərlə təkrar edilir.

### LAV-155 · Qapalı oxu xidmətinin sınağı

[#320](https://github.com/fuadoglu/LavbeEtiraf/issues/320) · [#319](https://github.com/fuadoglu/LavbeEtiraf/pull/319) əsasında. Əhatə CF-04, CF-05 və CF-11.

- PASS · Lokal D1-də 30 miqrasiya, 221 sintetik etiraf, 17 lent və 17 etiraf səhifəsi. Yazı, şəxsi səhifə, kənar ünvan, birbaşa xidmət sorğusu və natamam idxal bağlıdır. Dörd idxal və altı oxu sınağı, iki Wrangler sınaq yığımı və TypeScript yoxlaması keçib.
- PASS · Qapalı məşq üçün ayrıca uzaq D1 bazasında 30 miqrasiya, 17 dilin hər birində 13 sintetik etiraf və xarici açarların bütövlüyü yoxlanıb. Heyət və planlayıcı cədvəlləri boşdur. İcazəli yol və lokal ünvan qaydası həm sorğudan əvvəl, həm xidmət daxilində işləyir.
- NOT RUN · Real oxucu yükündə CPU və hesab üzrə kvota. Lokal məşq canlı keçid üçün yetərli deyil. Əsas sistem və planlayıcı Laravel üzərində qalır.
