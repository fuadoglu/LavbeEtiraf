# Keçid və geri dönüş

[LAV-158 üzrə açıq xidmət](production.md) üçün ayrıca giriş nöqtəsindən və eyni anda yalnız bir aktiv yazı mühitindən istifadə et.

[Dinamik mühitin](workspace.md) öz giriş nəzarəti var. Bu sınaq aşağıdakı Access və bərpa tələblərini bağlamır.

Qapalı oxu xidmətinin ayrıca sintetik sınağı ilə canlı buraxılışın nəticələri ayrı qiymətləndirilir. Aşağıdakı keçid addımları canlı sistem üçündür.

1. Mövcud DNS zonası, DNSSEC zənciri, MX, SPF, DKIM, DMARC, TLS sertifikatı və origin qaydalarını qeydə al. Domen qeydiyyatçısı dəyişmir. DNS TTL və köhnə origin üçün qorunan bərpa marşrutunu əvvəlcədən yoxla.
2. Staging üçün ayrıca hesab əhatəsi, Access, noindex, ayrıca D1, növbə və keş prefiksi tələb et. Yalnız həmin mühitin ehtiyacı olan API icazələrini ver. Production açarlarını CI-yə çıxarma. Xarici e-poçt, AI, ölçmə, reklam və indeks göndərişlərini imitasiya et. Test identifikatoru real tətbiqə daşınmır.
3. Şifrəli ehtiyat nüsxənin bərpasını təcrid olunmuş sistemdə sına. ID, versiya, vaxt, əlaqə, hash, rol, bərpa hüququ, status və təsdiq saylarını tutuşdur. Köhnə və yeni brauzer, PWA, HTML, XML və bütün açıq URL-ləri eyni məlumat snapshot-ı ilə yoxla.
4. Yazmaları qısa müddətə bağla. Köhnə scheduler-i dayandır, növbədəki işləri və son ardıcıllıq nömrəsini qeyd et. Son fərqi köçür, təkrar hadisəni yoxla. Aktiv yazı mənbəyi və planlayıcı hər zaman bir ədəd qalmalıdır.
5. Yeni origin-i əvvəlcə yalnız oxuma rejimində yoxla. Əks sinxronizasiya ilə yeni yazını itkisiz qaytarma sınağı və ölçülmüş bərpa müddəti olmadıqda yazmaları açma. Ayrıca qərar tələb olunur. Məxfi keş, icazəsiz sahiblik, SEO fərqi, itkin URL, təkrar dərc və məlumat itkisi keçidi dayandırır.
6. Geri dönüşdə yeni yazmaları və scheduler-i bağla. Təsdiqlənmiş son ardıcıllıqdan sonrakı hadisələri köhnə bazaya bir dəfə tətbiq et. Say, məzmun və əlaqələri yoxla. Sonra trafiki köhnə origin-ə qaytar, yalnız köhnə scheduler-i işə sal və keşləri təhlükəsiz yenilə. Əks tətbiq sübut edilməyibsə yeni yazı qəbul etmədən əvvəl köhnə origin-ə qayıt.
7. İlk 15 dəqiqədə giriş, 5xx, canonical və 404/410, bir saatda növbə, gecikmə və təkrar əməliyyatları yoxla. 24 saatda xərc, sitemap, robot və reklam razılığını yoxla. 7 və 28 gündə indeks, görünmə, klik, gəlir, Core Web Vitals p75 və kvota dəyişikliklərini əvvəlki dövrlə müqayisə et.

MariaDB bərpa sınağı yalnız mövcud Laravel üçündür. D1-dən geriyə real məlumat qaytarılması yoxlanmayıb.

## Sınaq, icazələr və keçid məsuliyyəti

Yerli konfiqurasiya yalnız `localhost` və `127.0.0.1` üçün sintetik girişləri qəbul edir. Nümunə profillərdə real identifikator, hostname, route və vaxt trigger-i yoxdur. `workers.dev` və preview URL bağlıdır. D1 adları, potensial növbələr, uğursuz hadisə növbələri və keş prefiksləri ayrıdır. Hazırda Worker ortaq HTML keşi istifadə etmir. PWA keşini brauzer origin üzrə ayırır. Yeni server keşi əlavə olunarsa mühit prefiksi, buraxılış versiyası, dil və normal URL tələb olunur. Şəxsi HTML, POST, sessiya və Set-Cookie olan cavablar heç vaxt ortaq keşə keçmir.

1. PR iş axınında yalnız oxuma hüququ olan GitHub tokeni işləyir. Action-lar SHA ilə sabitdir. Wrangler yalnız lokal dry-run edir. Sintetik HTTP cavabları, kukilər, SQL parametrləri və açarlar artefakt kimi saxlanmır. Heç bir PR yayım və ya hesab dəyişikliyi başlatmır.
2. Staging üçün operator icazəsindən sonra ayrıca hesab və ya ayrıca məhdudlaşdırılmış tokenlə işləmək lazımdır. Eyni hesabda resurs səviyyəsində məhdudiyyət mümkün deyilsə ayrıca hesab tələb olunur. Mövcud Worker versiyasına baxış üçün yalnız Workers Scripts Read, yeni versiya üçün həmin hesabda Workers Scripts Write verilir. SQL dəyişiklikləri üçün ayrıca D1 Write, növbə yaradılması üçün ayrıca Queues Write tələb oluna bilər. Yalnız ölçmə üçün müvafiq oxuma səlahiyyəti verilir. DNS, marşrutlar, Access, billing və digər hesabların idarəsi bu tokenə verilmir. Mühit sirlərini qısaömürlü, ayrıca, audit olunan etibarlı saxlayıcıda qorumaq, yoxlama bitəndə girişləri ləğv etmək lazımdır. Mənbələr [API icazələri](https://developers.cloudflare.com/fundamentals/api/reference/permissions/) və [Workers sirləri](https://developers.cloudflare.com/workers/configuration/secrets/).
3. Nümunə faylı real hesab üçün hazır deyil. Canlı xidmətlər bağlı qalır. Staging üçün ayrıca yoxlanılmış host icazəsi, Access ilə giriş, şəbəkə çıxışının məhdudlaşdırılması, noindex və sintetik saat tələb olunur. Xaricdən giriş 403, daxildən öz hostname-i, xarici göndəriş sayı 0 olmalıdır. Lokal qorumanı silməklə test keçərli sayılmır. Xarici xidmət ünvanına yönləndirmə, ictimai redirekt və real istifadəçi məlumatı yerləşdirməni dayandırır.
4. Təsdiqlənmiş staging-də 1k, 10k və 100k sintetik məlumatla təkrar yük testinə başlamazdan qabaq boş kvota və proqnozu tutuşdur. Kiçik ölçüdən başla. Yazma və disk büdcəsi çatmırsa böyük sınağı dayandır. Hesab üzrə CPU, limit xətaları, D1 vaxtı, sətirlər, baza ölçüsü, növbənin yaşı, deduplikasiya və 429/5xx nəticələrini yaz. Hədləri [xərc qərarı](decision.md) ilə tutuşdur. Mövcud ödənişsiz hesabda 100 minlik yazını tək gündə təkrarlamaq olmaz.

## Yazıların dondurulması və bərpa

- Təsdiqdən əvvəl məsul operator cari trafik, DNS TTL, TLS, MX və DKIM nəticələrini, vaxt möhürü olan şifrəli backup-ı, versiya ID-lərini və bərpa testini qeyd edir. Origin yönünü dəyişməklə poçt və DNSSEC qeydləri dəyişməməlidir. DNS dəyişikliyi ayrıca icazə tələb edir.
- Laravel yeganə aktiv yazı və planlayıcı sahibi olaraq qalır. Keçid anında yeni yazılara aydın 503 və Retry-After ver, başlanan tranzaksiyaların tamamlanmasını gözlə. Hər iki tərəfdə scheduler və xarici adapterlər bağlıykən son dəyişikliyin sərhədini qeydə al. Son deltaya yeni yazılarla yanaşı redaktə, silinmə, reaksiya, sahiblik, şikayət və auditlər daxildir. Cədvəl sayları, kanonik həşlər, FK, böyük ID, status, UTC vaxtı, hüquqlar və sitemap üzrə sıfır fərq tələb et. Son sərhədi təsdiqləməmiş importu bitmiş sayma.
- İlk keçid yalnız oxuma rejimindədir. Müxtəlif dillərdə şəxsi və açıq səhifələri, silinmiş materialı, ads.txt, robots, redirect və sitemap-ları sına. İcazəli dəyişikliklərin tam əks sinxronizasiyası sübut edilmədən yazma açılmır. [Əks istiqamətdə sınağın](bridge.md) dəstəkləmədiyi dəyişikliklər hazırda bu mərhələni bloklayır. Yeganə aktiv sistem və planlayıcı eyni vaxtda əl dəyişir. Hər hansı şübhədə hər iki planlayıcı bağlı qalır.
- Geri dönüşdə əvvəl Worker yazılarını və fon ötürmələrini dondur. Son uğurlu sərhəddən sonrakı dəyişiklikləri qorunan nüsxəyə çıxar, bazanın bərpa olunmuş müstəqil klonunda əks sinxronizasiya et. Dəyişiklik toqquşması, naməlum delta və ya sahiblik itkisi olduqda hər iki tərəf oxuma rejimində qalır. Hədəf qəbul edilmiş yazı itkisi 0-dır. Bərpa olunmuş tətbiqin versiyası, hər cədvəlin koordinatı, açıq URL və icazələr yenidən yoxlanıldıqdan sonra köhnə origin və yalnız Laravel planlayıcısı bərpa oluna bilər. Tam bərpa müddəti ilk dayanmadan xidmətin yenidən yazı qəbuluna qədər ölçülür.

## Yayım müşahidəsi

| Vaxt | Yoxlama və cavab |
|---|---|
| 15 dəq | 5xx, qonaq yazması, heyət girişi, MFA, şəxsi keş, 404/410, canonical, noindex, TLS və poçt qeydlərini müqayisə et. Məxfilik pozuntusu, itmiş URL, səhv indekslənmə və ya təkrar yayımda dərhal dondur. |
| 1 saat | D1 vaxtı, CPU, oxuma/yazma, heartbeat, növbənin ən köhnə hadisəsi, retry və uğursuz hadisələri yoxla. Bir neçə icraçı eyni hadisəni işləyirsə planlayıcıları saxla. |
| 24 saat | 17 dilin sitemap-ları və son tarixləri, Google və IndexNow nəticələri, reklam razılığı, xərc proqnozu, backup bərpası və məlumat saylarını tutuşdur. Qəbul cavabı indeks sübutu sayılmır. |
| 7 gün | Dil üzrə real indeks sübutları, tarama xətaları, klik, reklam doluluğu, gəlir, kvota və istifadəçi təcrübəsinin ilk tendensiyasını əvvəlki həftə ilə müqayisə et. |
| 28 gün | Yetərli nümunə olan cihaz və URL qruplarında sahə p75 üçün LCP ≤2,5 s, INP ≤200 ms, CLS ≤0,1 hədəflərini, indeks, gəlir və faktura fərqini yoxla. Nümunə çatmırsa nəticəni açıq saxla. |

## Özəl oxu xidməti

LAV-155 üçün [lokal məşq](../../../cloudflare/README.md) iki ayrı profildən ibarətdir. Yalnız oxu xidməti D1-ə çıxış alır. Birbaşa HTTP sorğusu ilə məzmun almaq mümkün deyil. Lokal pəncərə tətbiqin SSR cavabını xidmət bağlantısı ilə alır. Hər iki profildə açıq ünvan, preview və cron bağlı qalır. Yerli paneli şəbəkəyə və ya tunelə açma.

Hesab sınağından əvvəl hesabın uyğunluğunu, planı və qalan kvotanı yoxla. Yalnız təsdiqlənmiş boş sınaq bazası və ayrıca konfiqurasiya istifadə et. Hər hansı əvvəlki cədvəl və ya istifadəçi məlumatı varsa dayan. Real identifikatoru repoya yazma. Xidmət üçün 30 miqrasiya və tam sintetik nümunə tələb olunur. Başqa bazaya qoşulma, çatışmayan marker, yarımçıq idxal, kənar sorğu və ya açıq marşrut aşkar edilərsə sınağı dayandır. Heç bir ictimai DNS qeydi tələb olunmur.

Sınaq bitəndə əvvəlcə lokal pəncərəni bağla. Bu addım Laravel trafikinə, aktiv yazılara və planlayıcıya təsir etməməlidir. Canlı keçid üçün ayrıca giriş nəzarəti, real limit ölçmələri, tam məlumat uyğunluğu və geri dönüş sübutları tələb olunur.
