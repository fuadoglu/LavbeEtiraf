# LAV-114 · Oxucu hesablarından cihazla idarəetməyə keçid

## Keçidi hazırlamaq

1. Ehtiyat nüsxəni və bərpa sınağını yoxla. Köhnə tətbiq nüsxələrini və oxucu bildirişlərini göndərən cron işlərini dayandır. Yeni versiyada oxucu qeydiyyatı, girişi, şifrə bərpası, hesab təsdiqi, hesaba bağlama, izləmə və bildiriş marşrutları bağlıdır. Əvvəlki sessiya oxucu hesabına səlahiyyət vermir.
2. Sxemi yenilə. Mövcud heyət grant-ları və MFA məlumatları saxlanır. Yeni dəvətləri fərqləndirən `users.staff_enrolled_at` əvvəlki hesabları avtomatik heyətə çevirmir. Köhnə istifadəçi, sahiblik, izləmə və bildiriş sətirlərini kütləvi silmə. Silinmə müddəti və ayrıca təmizləmə qərarı operatorun təsdiqini tələb edir.
3. `php artisan lavbe:readers:status` yalnız sayları qaytarır. Aktiv heyət, keçmiş oxucular, keçid edə bilən sahiblər, hesaba bağlı etiraf və rəylər, açıq şikayətlər, etirazlar və köhnə e-poçt növbəsi müqayisə edilir. Nəticədə ünvan, ID, mətn və ya sirr yoxdur. Köhnə növbədən məktub göndərilmir.
4. Geri dönüş tələb olunarsa trafiki bağla. Son keçidləri və rotasiya edilmiş bərpa heşlərini itirmədən sahiblik əlaqələrini yoxla. Köhnə hesab girişini, bildiriş göndərişini və ya köhnəlmiş bərpa kodlarını avtomatik bərpa etmə.

## Əvvəlki yazının müəllifi

- Oxucunun əsas səhifəsi `/{locale}/my` ünvanıdır. Köhnə hesaba bağlı etiraf və ya rəy qaldıqda `/{locale}/my/transfer` keçidi açılır. Əvvəllər də olsa heyət səlahiyyəti verilmiş istifadəçi bu yoldan istifadə edə bilməz.
- Keçmiş e-poçt və şifrə 10 dəqiqəlik keçid icazəsi verir. Bu yoxlama hesab sessiyası yaratmır. Eyni mənbədən dəqiqədə beş cəhd mümkündür. Şifrə yoxdursa məxfilik sorğusu kanalı mövcuddur. Açıq URL, başlıq, ad və ya mətn mülkiyyət sübutu sayılmır.
- Müəllif yazını bir-bir seçir, göstərilən ünvanı və məxfi kodu ayrıca saxlayır, kodu yenidən daxil edir. Yalnız bundan sonra tranzaksiyada sahiblik təkrar yoxlanır, seçilmiş yazı hesabdan ayrılır, cari sessiyaya bağlanır, əvvəlki açarlar ləğv edilir. Digər yazıların sahiblik məlumatları saxlanır. Yarımçıq keçid yazını hesabdan ayırmır. Kodun özü sessiya və verilənlər bazasında saxlanmır.
- Bərpa kodu birbaşa “Mənim” səhifəsində `POST /{locale}/my/recover` ilə işləyir. Cihazı yadda saxlamaq könüllüdür. “Cihazı unut” keçid icazəsini də ləğv edir. Saxlanmış bərpa kodu işlək qalır. Şəxsi səhifələr keşlənmir və indekslənmir.

## Heyətin dəvəti və bərpası

Əmrləri yalnız səlahiyyətli operator qorunan interaktiv terminalda işlədir. CLI və HTTP eyni keşə, tətbiq açarına və verilənlər bazasına çıxmalıdır. Canlı mühit üçün düzgün HTTPS `APP_URL`, işlək məxfi poçt kanalı və ayrılıqda qorunan `MODERATOR_MFA_KEY` tələb olunur. Məktubları jurnala yazan poçt kanalı dəvət göndərmir. Ünvanı əmr sətrinə yazma.

1. `php artisan lavbe:staff:invite --locale=az` yeni, başqa heç bir hesabda istifadə edilməmiş ünvanı gizli soruşur və görünən adı tələb edir. Dil üçün saytın uyğun URL seqmentini seç. Təsdiq məktubundakı 30 dəqiqəlik birdəfəlik kod URL-ə əlavə olunmur. Alıcı `/az/moderation/setup` səhifəsində ünvanını, kodu və yeni şifrəni daxil edir.
2. Təsdiqlənmiş dəvət özlüyündə panel səlahiyyəti vermir. Mövcud admin MFA ilə daxil olub uyğun dil və rol üzrə icazə verir. Adi oxucu hesabı icazə seçimində görünmür.
3. Yalnız ilk admin üçün `LAVBE_ALLOW_ADMIN_BOOTSTRAP=true` parametrini müvəqqəti aç, konfiqurasiyanı yenilə. `php artisan lavbe:moderator:bootstrap-admin --reason="Initial authorized provisioning" --confirm` əmri ünvanı gizli soruşur. Əməliyyatdan sonra parametri dərhal söndür və konfiqurasiyanı yenilə. Əvvəldən admin icazəsi varsa əmr ikinci admin yaratmır.
4. `php artisan lavbe:staff:invite --reset --locale=az` yalnız aktiv heyət üçün eyni təsdiq kanalı ilə yeni şifrə təyin edir. Əvvəlki sessiyalar ləğv edilir. MFA saxlanır. İtirilmiş ikinci amil üçün ayrıca birdəfəlik MFA bərpa kodundan istifadə edilir.

[Əsas sahiblik qaydaları](ownership-and-publication.md) və [qəbul meyarları](../delivery/acceptance.md) qüvvədədir. Avtomatik əhatəni `AccountWorkflowTest`, `ModeratorProfileTest`, `ModerationWorkflowTest` və paralel keçid üçün ayrıca `MySqlSmokeTest` yoxlayır. Faktiki poçt çatdırılması və real hesabların sayları yalnız operator mühitində təsdiqlənir.
