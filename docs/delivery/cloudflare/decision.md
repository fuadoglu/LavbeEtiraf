# Alternativ icra mühiti üzrə qərar

## LAV-186 · Axtarış sorğusunun hədləri

Cloudflare-də ən az üç simvoldan ibarət sorğu əvvəlcə mövcud FTS indeksindən bir səhifə və bir əlavə namizəd yoxlayır. Siyahı bütövdürsə yalnız həmin namizədlər yoxlanılır. Daha çox namizəd, qısa sorğu və ya indeks olmayan köçürmə görünüşü üçün dil və mövzu üzrə tam seçim qalır. İstifadəçinin mətni yalnız bağlı SQL parametridir. Dəqiq say və sıralama bir SQL sorğusunda hesablanır. Qısa və ümumi sözlərdə oxuma sayı seçilmiş hissə ilə xətti artır. Əlavə indeks, miqrasiya və məlumat yazılması yoxdur.

`npm run bench:d1` mövcud 11 yoxlamaya əlavə olaraq iki dildə hərəsinə 100, 1 000 və 10 000 sintetik yazıda 6 halı ölçür. Bu nümunədə nadir və nəticəsiz sözlər üçün 40, digər hallarda 5 × uyğun yazı sayı + 120 sətir və hər sorğu üçün 3 saniyə yuxarı həddi CI-də yoxlanılır. Sıralama və say dəqiq olmalıdır. Hədlər bu test üçündür. Bunlar canlı sürət və xərc proqnozu deyil.

Hər dildə 10 000 yazı və hər yazı üçün təsdiqlənmiş versiya olduqda alınan sətir sayları aşağıdadır. Geniş axtarışda indeksdən ilk namizədlərin alınması əlavə 50 sətirə başa gələ bilər. Görünürlük bir dəfə yoxlanılır və yalnız sıralama üçün lazım olan sahələr aralıq seçimdə saxlanılır.

| Hal | Əvvəl | İndi |
|---|---:|---:|
| Nəticəsiz | 10 004 | 5 |
| Nadir | 10 010 | 18 |
| Ümumi | 50 050 | 50 100 |
| Qısa | 50 050 | 50 049 |
| Alt mövzu | 25 050 | 25 100 |
| Son səhifə | 50 018 | 50 068 |

## Əvvəlki mərhələlər

**LAV-167.** Sahib Workers Paid planına keçib. Cari [ölçmə və xərc qaydası](production.md) aylıq hesab limitlərinə əsaslanır. İlkin Free ssenariləri tarixi müqayisə üçün qalır. Plan və ödəniş ayarlarına müdaxilə bu işə daxil deyil.

**LAV-158.** Sahib ayrıca D1 miqrasiyası və pulsuz ictimai keçid tapşırıb. [Keçid qaydası](production.md) bu işə aiddir. Aşağıdakı əvvəlki qərarlar lokal sınaqların tarixçəsidir. Kodun hazırlanması domenin dəyişdiyini təsdiqləmir.

**Lokal qərar — CONDITIONAL.** CF-01 və CF-02 üzrə yoxlanmış nümunələr növbəti lokal model və məlumat sınaqlarına imkan verir. Tam axtarışla aylıq 500 min baxış ssenarisində pulsuz oxuma kvotası aşılır. Real CPU və disk sərfi ölçülməyib. **Canlı keçid — NO-GO.** Tam rol, redaksiya, brauzer və geriyə sinxronizasiya yoxlamaları açıqdır.

[LAV-156](workspace.md) sahibin icazəsi ilə ödənişsiz, qapalı dinamik sınağı əlavə edir. Ona iki yeni D1 və ayrıca Workers ünvanları ayrılır. İstehsalın ünvanı, bazası və hesabları dəyişmir. Bu qərar canlı keçid üçün təsdiq vermir.

İlkin lokal istisna yalnız `cloudflare/` qovluğunda TypeScript strict, Hono, Workers, lokal D1 və Wrangler dry-run sınağına aiddir. İstehsal və mövcud CI üçün PHP, MySQL/MariaDB və Blade qaydaları saxlanır. Təcrübə istifadəçi qeydiyyatını qaytarmır. Faktiki xidmət dəyişmir. Test konfiqurasiyası ilə ictimai sorğuya icazə verilmir.

## Tariflər və tutum

20 dekabr 2026 tarixli sınaqda istifadə edilən rəsmi istinadlar aşağıdadır. Pulsuz limitlər hesab üzrə digər layihələrlə bölüşülür. Hesabın başqa istifadəçilərinin sərfi bu modelə daxil deyil.

| Xidmət | Pulsuz hədd | Ssenaridə yanaşma |
|---|---|---|
| [Workers](https://developers.cloudflare.com/workers/platform/pricing/) və [limitlər](https://developers.cloudflare.com/workers/platform/limits/) | Gündə 100 000 çağırış, hər çağırışa 10 ms CPU | 5 ms fərziyyəsi. Ödənişli alternativ ayda minimum 5 USD, 10 milyon sorğu və 30 milyon CPU-ms daxildir. Artıq hər milyon üçün 0,30 və 0,02 USD |
| [D1](https://developers.cloudflare.com/d1/platform/pricing/) və [limitlər](https://developers.cloudflare.com/d1/platform/limits/) | Gündə 5 milyon oxunan, 100 min yazılan sətir. Hər bazaya 500 MB, cəmi 5 GB, 10 baza, çağırışa 50 sorğu | Aylıq ödənişli hədlər 25 milyard oxuma, 50 milyon yazma və 5 GB. Artıq milyona 0,001 və 1 USD, GB-aya 0,75 USD |
| [Queues](https://developers.cloudflare.com/queues/platform/pricing/) | 10 000 əməliyyat/gün | Yerli D1 növbəsində Queues əməliyyatı sıfırdır. Alternativdə kiçik hadisənin yazılması, oxunması və silinməsi üç əməliyyatdır. Ödənişli planda ayda 1 milyon, əlavə milyona 0,40 USD |
| [R2](https://developers.cloudflare.com/r2/pricing/) | Standard üçün 10 GB-ay, 1 milyon A və 10 milyon B | İstifadə edilmir. Xarici backup, KV və log ixracı aktiv deyil |

### CF-10 · Cari model

[12 ssenari](costs.csv) 30 gün, 75 və 100 yeni yazı/gün, 25% əlavə bot trafiki, orta günün ikiqat piki, gündə 200 admin əməliyyatı və dəqiqədə bir planlayıcı çağırışı qəbul edir. HTML üçün ortaq keş 0%, versiyalı statik fayl üçün Worker-dən kənar xidmət 100% fərz olunur. Hazırkı qorunan variantda statik fayllar da Worker-dən keçir. Hər insan baxışında 10 fayl və 80% brauzer keşi ilə bunun əlavə xərcini worker_first sütunları göstərir. Hər əlavə sorğu üçün 1 ms CPU, 0 D1 fərz edilir.

Lent 22%, kateqoriya 11%, detal 65%, axtarış 2% təşkil edir. [Yerli profil](load.json) üzrə az müzakirəli detal 43, sıx müzakirəli detal 706 sətirdir. Profil kiçik nümunə ilə ölçülüb, real mətnlərin, rolların və böyük arxivdə səhifələmənin payı məlum deyil. [Əsas sınaqda](scale.json) 17 dildə 1 000, 10 000 və 100 000 mətn üzərində 1 071 axtarış yoxlanıb. 100 minlik köhnə nüsxə ssenarisində 7 336,55, [təsdiqlənmiş versiyalar bağlandıqda](index-options.json) isə 7 927,51 sətir/sorğu alınır. İkinci göstərici, əlavə forma GET-i, sürət yoxlamasının bir oxuma və üç yazması hesablanır.

[Bir sutkalıq ölçmədə](queue-sample.json) iki ayrıca boş sınaq bazasında 1 440 dəqiqə icra edilib. Xarici axtarış təqlidi bağlı olanda 8 648 D1 çağırışı, 17 441 oxuma və 2 904 yazma var. Təqlid açıq olanda 20 264 çağırış, 102 128 oxuma, 35 046 yazma və bir dəqiqədə ən çox 23 D1 çağırışı qeydə alınıb. Əsas model ikinci variantı seçir. Məzmun dolu iş növbəsi, qəza və yüksək təkrar cəhd dərəcəsi bu ölçüdən baha ola bilər. D1 növbəsi üçün ayrıca Queues ödənişi yoxdur. Əlavə variantda bir uğurlu kiçik mesaj 3, bir təkrar oxuma ilə 4 əməliyyat götürülür. Toplu, iri və uğursuz mesajlar bu fərziyyəni dəyişir.

Hər baxışa əlavə 0,15 yazma, admin əməliyyatına 30 oxuma və 1 yazma, yeni mətnə 20 oxuma, 10 əlavə yazma, sürət yoxlaması və ölçülən indeks, versiya, yayım hadisələri daxildir. Bir yeni mətnə təxminən 37,68 yazma düşür. Mətnlərlə birlikdə münasibətləri olan qısa nümunədə əlavə FTS sahəsi çıxıldıqdan sonra təxminən 131,91 MB alınır. Bu fərq nümunədir, tam real bazanın ölçüsü açıqdır. Diskin 30 günlük artımla qısa mətn və əlavə dördqat yük hesabı ayrıdır. Gündə 100 mətnlə müvafiq olaraq 135,87 və 543,48 MB alınır. İkinci halda tək bazanın limiti 8,70% aşılır. Ayrı lokal nüsxənin disk tələbi göstərilir. KV, R2, log ixracı və xarici backup xidməti hazırda sıfırdır. Lokal nüsxə istehsal ehtiyatı tələbinə cavab vermir.

| Baxış/ay | Pik sorğu/gün | Pik oxuma/gün | Pik yazma/gün | Sıx müzakirədə oxuma/gün | Alternativ aylıq USD, statik fayllar ayrı / Worker üzərindən |
|---|---|---|---|---|---|
| 10 min | 2 690 | 280 832 | 39 189 | 640 244 | 5,00 / 5,00 |
| 100 min | 10 340 | 1 815 034 | 40 764 | 5 406 571 | 5,00 / 5,00 |
| 500 min | 44 340 | 8 633 641 | 47 764 | 26 590 034 | 5,00 / 5,00 |
| 1 milyon | 86 840 | 17 157 053 | 56 514 | 53 069 840 | 5,00 / 5,00 |
| 5 milyon | 426 840 | 85 343 735 | 126 514 | 264 906 379 | 5,04 / 7,17 |
| 10 milyon | 851 840 | 170 577 242 | 214 014 | 529 702 529 | 6,52 / 12,92 |

Cədvəldə gündə 100 yeni yazı götürülüb. Hər iki gündəlik həcm, kvota üzrə qalan faiz və mənfi ehtiyat, 0, 0,30, 0,80 və 2,50 USD RPM üzrə aylıq gəlir CSV-dədir. Monetizasiya olunan baxışlar ümumi insan baxışının yarısı fərz olunur. Alternativ hostinq çıxıldıqdan sonra domen, e-poçt, AI, əmək və vergilər ayrıca qalır. Domen, hostinq və əməyin real xərcini fakturasız hesablamaq olmur. AI və poçt yalnız təqlid olunub, onların bu sınaqda kənar xərci 0-dır.

### İndeks seçimi və risk

357 sorğu, nəticələrin ümumi sayı, tam uyğunluq həşi, 4 səhifəlik başlıq üstünlüyü, gizlənən, silinən, təsdiqi itən və gələcək tarixə keçirilən nümunələr yoxlanıb. Əlavə FTS namizəd indeksi ilə sətir sayı orta 3 602,57, ID-lərin qruplaşdırılması ilə birlikdə 2 432,64 olub. Sonuncu halda 69,3% azalma var. Ayda 500 min baxışda 8 633 641 əvəzinə 5 029 492 və 4 054 545 pik oxuma alınır. Bu ssenarilərdə modelləşdirilən ödənişli aylıq fərq 0 USD-dir. Əlavə yazma, disk və statik çağırış hədləri qalır.

Qısa nümunədə əlavə 96 774 yazma və 5 115 904 bayt lazımdır. Müxtəlif işarələrlə 600 və 6 000 simvolluq 20 nümunənin hər birinə orta hesabla 5 939 və 24 781 əlavə bayt düşür. ID siyahısının yığılması da böyük dildə sərhədsiz aralıq nəticə yarada bilər. Bunlar yalnız ölçmə prototipləridir. Həcm məhdudiyyəti, tam mətn ölçüsü və bütün dəyişikliklər üzrə atomik indeks yeniləməsi sübut edilmədən oxucu axtarışına qoşulmur.

### Müdaxilə

70%-də proqnozu yenilə, 85%-də planlayıcının qeyri-kritik tezliyini azalt, 95%-də AI və hesabatı saxla. Gündəlik hədd bitdikdə sorğu və yazma xətalarını nəzərə al. Kritik yazını yalnız təsdiqlənmiş tranzaksiyadan sonra qəbul edilmiş göstər. Növbənin uğursuz ötürülməsində hadisə yerli cədvəldə qalsın. Həcm limiti üçün silmə və ya bölmə ayrıca təsdiqli miqrasiya tələb edir. Avtomatik ödəniş və plan dəyişikliyi yoxdur.

Pulsuz hesabın digər tətbiqləri üçün istifadə payını da nəzərə al. D1 oxuma/yazma limiti sorğunu, disk limiti yeni məlumatı, Worker limiti icranı dayandıra bilər. Kvota sıfırlandıqdan sonra əməliyyatı təkrarlamazdan əvvəl əvvəlki nəticəni idempotentlik açarı ilə yoxla. Real CPU, hesab qalığı, uzun mətnlər və saxlanma yükü ölçülməyənədək qərar **CONDITIONAL**, canlı keçid **NO-GO** olaraq qalır.
