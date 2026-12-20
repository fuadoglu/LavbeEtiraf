# Keçid və geri dönüş

Hazırkı icazə lokal və sintetik sınaqla məhdudlaşır. Aşağıdakı addımlar gələcək təsdiqli buraxılışa aiddir.

1. Mövcud DNS zonası, DNSSEC zənciri, MX, SPF, DKIM, DMARC, TLS sertifikatı və origin qaydalarını qeydə al. Domen qeydiyyatçısı dəyişmir. DNS TTL və köhnə origin üçün qorunan bərpa marşrutunu əvvəlcədən yoxla.
2. Staging üçün ayrıca hesab əhatəsi, Access, noindex, ayrıca D1, növbə və keş prefiksi tələb et. Yalnız həmin mühitin ehtiyacı olan API icazələrini ver. Production açarlarını CI-yə çıxarma. Xarici e-poçt, AI, ölçmə, reklam və indeks göndərişlərini imitasiya et. Test identifikatoru real tətbiqə daşınmır.
3. Şifrəli ehtiyat nüsxənin bərpasını təcrid olunmuş sistemdə sına. ID, versiya, vaxt, əlaqə, hash, rol, bərpa hüququ, status və təsdiq saylarını tutuşdur. Köhnə və yeni brauzer, PWA, HTML, XML və bütün açıq URL-ləri eyni məlumat snapshot-ı ilə yoxla.
4. Yazmaları qısa müddətə bağla. Köhnə scheduler-i dayandır, növbədəki işləri və son ardıcıllıq nömrəsini qeyd et. Son fərqi köçür, təkrar hadisəni yoxla. Aktiv yazı mənbəyi və planlayıcı hər zaman bir ədəd qalmalıdır.
5. Yeni origin-i əvvəlcə yalnız oxuma rejimində yoxla. Əks sinxronizasiya ilə yeni yazını itkisiz qaytarma sınağı və ölçülmüş bərpa müddəti olmadıqda yazmaları açma. Ayrıca qərar tələb olunur. Məxfi keş, icazəsiz sahiblik, SEO fərqi, itkin URL, təkrar dərc və məlumat itkisi keçidi dayandırır.
6. Geri dönüşdə yeni yazmaları və scheduler-i bağla. Təsdiqlənmiş son ardıcıllıqdan sonrakı hadisələri köhnə bazaya bir dəfə tətbiq et. Say, məzmun və əlaqələri yoxla. Sonra trafiki köhnə origin-ə qaytar, yalnız köhnə scheduler-i işə sal və keşləri təhlükəsiz yenilə. Əks tətbiq sübut edilməyibsə yeni yazı qəbul etmədən əvvəl köhnə origin-ə qayıt.
7. İlk 15 dəqiqədə giriş, 5xx, canonical və 404/410, bir saatda növbə, gecikmə və təkrar əməliyyatları yoxla. 24 saatda xərc, sitemap, robot və reklam razılığını yoxla. 7 və 28 gündə indeks, görünmə, klik, gəlir, Core Web Vitals p75 və kvota dəyişikliklərini əvvəlki dövrlə müqayisə et.

MariaDB bərpa sınağı yalnız mövcud Laravel üçündür. D1-dən geriyə real məlumat qaytarılması yoxlanmayıb.
