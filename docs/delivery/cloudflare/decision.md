# Alternativ icra mühiti üzrə qərar

**Lokal qərar — CONDITIONAL.** CF-01 və CF-02 üzrə yoxlanmış nümunələr növbəti lokal model və məlumat sınaqlarına imkan verir. Tam axtarışla aylıq 500 min baxış ssenarisində pulsuz oxuma kvotası aşılır. Real CPU və disk sərfi ölçülməyib. **Canlı keçid — NO-GO.** Tam rol, redaksiya, brauzer və geriyə sinxronizasiya yoxlamaları açıqdır.

Təklif edilən istisna yalnız `cloudflare/` qovluğunda TypeScript strict, Hono, Workers, lokal D1 və Wrangler dry-run sınağına aiddir. İstehsal və mövcud CI üçün PHP, MySQL/MariaDB və Blade qaydaları saxlanır. Təcrübə istifadəçi qeydiyyatını qaytarmır. Faktiki xidmət dəyişmir. Test konfiqurasiyası ilə ictimai sorğuya icazə verilmir.

## Tariflər və tutum

20 dekabr 2026 tarixli sınaqda istifadə edilən rəsmi istinadlar aşağıdadır. Pulsuz limitlər hesab üzrə digər layihələrlə bölüşülür. Hesabın başqa istifadəçilərinin sərfi bu modelə daxil deyil.

| Xidmət | Pulsuz hədd | Ssenaridə yanaşma |
|---|---|---|
| [Workers](https://developers.cloudflare.com/workers/platform/pricing/) və [limitlər](https://developers.cloudflare.com/workers/platform/limits/) | Gündə 100 000 çağırış, hər çağırışa 10 ms CPU | 5 ms fərziyyəsi. Ödənişli alternativ ayda minimum 5 USD, 10 milyon sorğu və 30 milyon CPU-ms daxildir. Artıq hər milyon üçün 0,30 və 0,02 USD |
| [D1](https://developers.cloudflare.com/d1/platform/pricing/) və [limitlər](https://developers.cloudflare.com/d1/platform/limits/) | Gündə 5 milyon oxunan, 100 min yazılan sətir. Hər bazaya 500 MB, cəmi 5 GB, 10 baza, çağırışa 50 sorğu | Aylıq ödənişli hədlər 25 milyard oxuma, 50 milyon yazma və 5 GB. Artıq milyona 0,001 və 1 USD, GB-aya 0,75 USD |
| [Queues](https://developers.cloudflare.com/queues/platform/pricing/) | 10 000 əməliyyat/gün | Hər mətnə bir kiçik hadisənin yazılması, oxunması və silinməsi. Ödənişli planda ayda 1 milyon, əlavə milyona 0,40 USD |
| [R2](https://developers.cloudflare.com/r2/pricing/) | Standard üçün 10 GB-ay, 1 milyon A və 10 milyon B | İstifadə edilmir. Xarici backup, KV və log ixracı aktiv deyil |

[12 ssenari](costs.csv) 30 gün, 75 və 100 yeni yazı/gün, 25% əlavə bot trafiki, orta günün ikiqat piki, 200 admin əməliyyatı və dəqiqədə bir planlayıcı çağırışı qəbul edir. HTML üçün ortaq keş 0%, versiyalı statik fayl üçün Worker-dən kənar xidmət 100% götürülür. Baxışların 22%-i lent, 11%-i kateqoriya, 65%-i detal, 2%-i axtarışdır. İlk üçü [lokal sorğu profilindən](load.json), axtarış [100 minlik sınaqda](scale.json) ilk 12 nəticənin orta xərcindən gəlir. Bir baxışa 0,15 yazma, admin əməliyyatına 30 oxuma və bir yazma, cron-a iki oxuma, hər yeni mətnə 20 oxuma, indekslərlə birlikdə ölçülən səkkiz yazma, sürət həddi üçün üç yazma və fərziyyə üzrə əlavə 10 yazma nəzərdə tutulub. Disk üçün 100 min yazı üzərinə bir ayın artımı və qısa mətnlərə görə dördqat əmsal götürülüb. Faktiki məzmun və tam sxem bu fərziyyəni dəyişəcək.

Gündə 100 yeni yazı üçün hər göndərişə iki sorğu və hər axtarışa bir əlavə forma GET-i daxildir. 100 minlik bazada axtarışın dəqiq sayı və sırası üçün ilk səhifədə orta hesabla 7 336,55 sətir, sürət yoxlaması ilə 7 337,55 sətir oxunur. Hər axtarış üçün üç əlavə yazma da modelə daxildir.

Ayda 100 min baxışda əsas ssenari gündə 1 617 284 oxunuş, müzakirəsi sıx detal ssenarisi 5 208 821 oxunuş tələb edir. Ayda 500 min baxışda hətta əsas ssenari 8 041 919 oxunuşla pulsuz həddi keçir. Qərar **CONDITIONAL** olaraq qalır. İlk növbədə tam sayın və başlıq sıralamasının oxuma xərcini azaltmaq lazımdır. 100 minlik yükdə yalnız ID-ləri qaytaran sınağın xərci bu səhifə üçün yetərli ölçü deyil.

Ən böyük istifadə faizi və ona qalan ehtiyat cədvəldədir. Aylıq 1 milyon baxışda pik gündə 86 840 çağırış gözlənilir. 5 milyonda 426 840 çağırış və təxminən 80,32 milyon oxuma pulsuz həddi aşır. Həmin nöqtədə ödənişli alternativ aylıq təxminən 5,04 USD edir. Mövcud MochaHost müqaviləsinin məbləği məlum deyil. Faktiki müqayisə üçün faktura lazımdır. Gəlir hesabında baxışların yarısı monetizasiya olunur, RPM 0, 0,30, 0,80 və 2,50 USD-dir. Alternativ hosting çıxıldıqdan sonra qalan məbləğə domen, AI, e-poçt, xarici ehtiyat saxlama və əmək daxil deyil.

70%-də proqnozu yenilə, 85%-də planlayıcının qeyri-kritik tezliyini azalt, 95%-də AI və hesabatı saxla. Gündəlik hədd bitdikdə sorğu və yazma xətalarını nəzərə al. Kritik yazını yalnız təsdiqlənmiş tranzaksiyadan sonra qəbul edilmiş göstər. Növbənin uğursuz ötürülməsində hadisə yerli cədvəldə qalsın. Həcm limiti üçün silmə və ya bölmə ayrıca təsdiqli miqrasiya tələb edir. Avtomatik ödəniş və plan dəyişikliyi yoxdur.

## Statik faylların qiymətə təsiri

Lokal mühitdə təhlükəsizlik yoxlaması üçün statik fayllar da Worker-dən keçir. Xərc cədvəlində worker_first sütunları bu rejim saxlanarsa ayrıca həssaslıq hesabıdır. Hər insan baxışında 10 statik fayl, 80% brauzer keşi, əlavə qalan iki sorğu üçün hərəsinə 1 ms CPU və sıfır D1 fərz olunur. Botların statik fayl çağırışı daxil edilməyib. Bunlar sınaq fərziyyələridir.

Bu halda aylıq 500 min baxışda pik gün 111 007 çağırışa çatır. Statik faylların hamısı Worker-dən kənarda verilsə aylıq bir milyon baxışda pik gün 86 840 çağırışdır. Beş milyon baxışda iki variantın təxmini aylıq qiyməti 7,17 və 5,04 USD-dir. İlkin yerləşdirmədən əvvəl public fayllar üçün ayrı statik xidmətin giriş nəzarətini, keşinin versiyasını və faktiki çağırışlarını təsdiqləmək lazımdır. Heç bir ssenari avtomatik ödənişə keçmir.

CF-05 üzrə indeks əlavə olunandan sonra 100 min mətn və gündə 100 yeni yazı üçün 30 günlük proqnoz 268 118 262 baytdır. Bir göndəriş üçün hesablanan orta yazma sayı 21,97-dir. Qısa mətnlə aparılmış ölçü faktiki saxlanma həcmindən aşağı ola bilər. Pik oxuma həddi ilə bağlı qərar dəyişmir.

CF-06-dan sonra bərpa və rəy sahibliyi üçün əlavə cədvəl və indekslərlə eyni ssenaridə disk proqnozu 268 658 279 baytdır. Müzakirəsi sıx bir səhifədə 670 əvəzinə 706 sətir oxunur. Standart səhifədə 43 sətir qalır. 500 sintetik sessiya ilə limit və əvvəlki sessiyanın yoxlanması eyni D1 sorğusunda 1–3 oxunuş və 2–3 yazma tələb etdi. Hesab, rəy, etiraz və girişlərin real miqyası hələ məlum deyil.
