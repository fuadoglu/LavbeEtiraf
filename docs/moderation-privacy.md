# Moderasiya, təhlükəsizlik və məxfilik

Tam keçidlər və paralel əməliyyatlar üçün [sahiblik və yayım müqaviləsi](architecture/ownership-and-publication.md) əsas götürülür.

## Vəziyyət və moderator səlahiyyəti

| Əməliyyat | Nəticə |
|---|---|
| İlk göndəriş | Baxışda. Müəllif statusu özəl bölmədə görür. Açıq HTML, lent, sitemap və reklam yoxdur. |
| Yayımla | Cari versiya və kateqoriya açıq olur. AdSense statusu ayrıca qiymətləndirilir. |
| Düzəliş istə / rədd et | Məxfi səbəb. Yeni variant eyni işin yeni versiyasıdır. |
| Redaktəyə bax | Yalnız yeni versiyaya qərar ver. Əvvəlki açıq versiya müəllif geri çəkənədək və ya yeni versiya təsdiqlənənədək qalır. |
| Geri çək / təcili gizlət | Açıq versiya, preview, feed, sitemap və reklam çıxarılır. Müvəqqəti açıq ünvan 404. Yenidən açılma yalnız uyğun icazə və təsdiqlə. |
| Daimi sil | Admin hüquqi silmə tələbini yoxlayır və ayrıca təsdiqləyir. Moderator işi gizlədə və admin baxışına yönləndirə bilər. Əvvəllər açıq olmuş ünvan 410, açıq olmamış ünvan 404. Bərpa proseduru məzmunu yenidən göstərmir. |
| Rəyi gizlət | Hədəf rəy və aid müəllif cavabı çıxarılır. Etirafın öz görünürlüyü ayrıca qərardır. |
| Etiraz | Bir dəfə səbəbli yenidən baxış. Təhlükəsiz olduqda ilkin moderator xaricində səlahiyyətli baxış. |

Heyət panelində etiraf, rəy, şikayət və etiraz növbələri, fərdi və toplu yazı formaları, həmçinin AI baxışı var. Admin səlahiyyətləri, sayt inteqrasiyalarını və avtomatlaşdırmanı idarə edir. Rollar və dil səlahiyyəti serverdə yoxlanır. Admin və moderator girişdə MFA ilə kimliyini təsdiqləyir. Moderasiya qərarının səbəbi audit jurnalına yazılır. Lokal MFA istisnası yalnız `APP_ENV=local` və ayrıca açıq flag ilə mümkündür. Qərar kartında adi istifadəçinin IP və e-poçtu göstərilmir.

Moderator panelində TOTP əsaslı MFA və birdəfəlik bərpa kodları var. TOTP açarı `MODERATOR_MFA_KEY` ilə ayrıca şifrələnir. Bu açarı `APP_KEY`-dən fərqli və ehtiyat nüsxəsi qorunan sirr kimi saxla. [Heyətin dəvəti, ilk admin və şifrə bərpası](architecture/reader-retirement.md) yalnız səlahiyyətli operatorun başladığı şəxsi təsdiq kanalı ilə işləyir. Hesab və MFA sirri seed edilmir.

## Heyətin giriş təsdiqi

İlk girişdə server eyni gözləyən TOTP açarını [Google Authenticator ünvan formatında](https://github.com/google/google-authenticator/wiki/Key-Uri-Format) kodlayır. QR kod həmin məxfi HTML cavabında SVG kimi çəkilir. Xarici QR xidməti, ayrıca şəkil ünvanı və diskdə saxlanan şəkil yoxdur. Google Authenticator tətbiqində **+** düyməsindən QR skanını seç. Eyni telefondan daxil olursansa, əl ilə giriş bölməsini açıb açarı vaxt əsaslı hesab kimi əlavə et. Altırəqəmli kodu təsdiqlə və birdəfəlik bərpa kodlarını təhlükəsiz yerdə saxla. Ekranın şəklini paylaşma. Təsdiqlənmiş hesab quraşdırma ünvanına qayıdanda yalnız doğrulama forması açılır.

Standart aktiv sessiyada növbələrə baxmaq, etiraf yazmaq və gündəlik moderasiya qərarları vermək üçün son uğurlu MFA təsdiqi 8 saat qüvvədə qalır (`moderation.mfa_session_hours`). Müddət tamam olan kimi növbəti qorunan sorğu üçün yenidən kod tələb olunur. Səhifəni yeniləmək və ya paneldə işləmək müddəti uzatmır. Çıxış və ya fəaliyyətsizlik üzündən sessiyanın bitməsi bu müddəti daha tez başa çatdıra bilər. Bitmə vaxtı yazılmamış köhnə sessiyalarda əvvəlki 5 dəqiqəlik hədd qalır. Tətbiqdə altırəqəmli kod hər 30 saniyədə dəyişir. Server istifadə edilmiş kodu eyni vaxt aralığında ikinci dəfə qəbul etmir.

Cloudflare panelində şəxsi brauzeri yadda saxlamaq seçimi ilkin olaraq bağlıdır. Şifrə və tətbiqin cari kodu ilə onu seçəndə təsdiq 30 gün qüvvədə qalır (`moderation.staff_trusted_browser_days`). İlkin MFA quraşdırması və bərpa kodu ilə etibar yaradılmır. Ortaq cihazda bu seçimi etmə. Brauzer üçün ayrıca imzalı `__Host-lavbe-staff-trust` kukisi Secure, HttpOnly, SameSite=Strict və Path=/ atributları ilə yazılır. Sayt IP ünvanı, cihaz izi və ya brauzerin adı ilə etibar vermir.

Brauzer bağlandıqda adi sessiya itibsə yenidən şifrə tələb olunur. Server həmin hesaba, aktiv səlahiyyətə və qüvvədə olan MFA qeydinə bağlı brauzer təsdiqini bir dəfə istifadə edir. Yeni sessiya və kuki əvvəlki bitmə vaxtını saxlayır. Adi sorğu və şifrə ilə yenidən giriş son MFA vaxtını dəyişmir. Həssas əməliyyatda tətbiq kodu yenidən təsdiqlənərsə seçim saxlanıldığı müddətdə 30 gün həmin təsdiqdən hesablanır. Çıxış, cihazı unutma, hesab məlumatlarının dəyişməsi, MFA-nın sıfırlanması və son səlahiyyətin ləğvi əvvəlki icazəni dayandırır. Kukiləri təmizləyəndə və yeni brauzerdə kod yenidən istənir. Oxucu sessiyasının müddəti dəyişmir.

Son təsdiqdən 5 dəqiqədən çox keçibsə, aşağıdakı əməliyyatlar üçün yenidən kod tələb olunur.

- Cloudflare panelində SEO hesabatının URL təfərrüatlarını açmaq, idxal və ixrac etmək. Adi icmal üçün aktiv admin sessiyası kifayətdir.

- Profil adını, şifrəni və ya e-poçtu dəyişmək, yeni e-poçtu təsdiqləmək.
- Səlahiyyət vermək və ya geri almaq.
- Saytın inteqrasiya ayarlarını, avtomatlaşdırma qaydalarını, büdcəsini və ya digər ayarlarını dəyişmək.
- Etirafı daimi silmək (`terminal_delete`).

Admin avtomatlaşdırmanı dayandırmaq (`action=stop`) üçün adi sessiya təsdiqindən istifadə edə bilər. Kod soruşulanda göndərilən əməliyyat icra olunmur. Təsdiqdən sonra panel uyğun səhifəni açır və istifadəçi əməliyyatı yenidən göndərir. Rol və dil icazələri hər sorğuda yoxlanır.

“Hesabım” bölməsini yalnız aktiv admin aça bilər. Ad dəyişəndə hesabın kimliyi və aid səlahiyyətləri eyni qalır. Şifrəni dəyişmək və e-poçt təsdiqini tamamlamaq üçün cari şifrə yoxlanır. Yeni ünvana qısaömürlü kod göndərilir və əməliyyat başladılan brauzer sessiyasında yalnız kodun heşi saxlanır. Adres kod təsdiqinədək dəyişmir. Jurnala yazan mailer bu kodun çatdırılması üçün istifadə edilmir. E-poçt və şifrə dəyişikliyindən sonra giriş yenilənir, verilənlər bazasındakı köhnə sessiyalar bağlanır və moderator marşrutları sessiyadakı şifrə nişanını yenidən yoxlayır. Əməliyyat jurnalına ad, e-poçt, şifrə və kod daxil edilmir.

## Oxucu statistikası və məxfilik

İctimai etirafın unikal oxunuşu yalnız oxucunun ayrıca razılığından sonra ölçülür. Razılıqdan əvvəl və ya imtinada oxucu cookie-si/heşi yaradılmır, sayğac artmır; geri götürmə cookie-ni silir və yeni ölçməni dayandırır. Razılıqdan sonra təsadüfi 256-bit dəyər birinci tərəf HttpOnly, SameSite=Lax cookie-də 365 gün saxlanır və uyğun detail oxunuşunda müddəti yenilənir. DB-də xam cookie yox, hər etiraf üçün ayrıca açarla bağlı HMAC heşi saxlanır; `(confession_id, reader_hash)` unikal məhdudiyyəti paralel sorğularda təkrar sayımı dayandırır. APP_KEY rotasiyası əvvəlki cookie heşlərini yeni oxucu kimi göstərə bilər. Prefetch/prerender və tanınan crawler/preview user-agent-ləri sayılmır; user-agent yalnız həmin filtri seçmək üçün soruşulur, saxlanmır. IP, referer və etiraf mətni də bu sayğac üçün qeyd edilmir. Cookie profili silinərsə, bir ildən artıq fəaliyyətsiz qalarsa və ya brauzer/cihaz dəyişərsə həmin istifadəçi yeni oxunuş kimi sayılacaq. Etiraf daimi silinərkən ona bağlı oxucu heşləri silinir və həmin etirafın sayğacı məzmunla birlikdə silinir. Bu, fiziki cihaz identifikatoru deyil. Məqsəd və müddət 17 dilin kuki/məxfilik bildirişində izah olunur; faktiki region hüquqi baxışı buraxılış qapısıdır.

Giriş, ilk şifrə təyini, MFA qurulması və kod yoxlaması zamanı xəta baş verərsə, tətbiq müvafiq formanı cari dildə yenidən açır. Geri dönüş ünvanı brauzerin tarixçəsindən asılı deyil. Brauzerin arxa planda aldığı `manifest.webmanifest` faylı sessiyanı açmır və formanın xəta mesajını silmir.

Panel və bütün moderator POST cavabları `private, no-store`, noindex və no-referrer başlıqları daşıyır. Moderatorun hər dili ayrıca aktiv grant tələb edir; aktiv `admin/*` bütün 17 dildə moderasiya və yazı icazəsi verir. Heyətin yeni etirafı mövcud approve audit və outbox yolu ilə birbaşa yayımlanır; qonaq yazısı təsdiqədək baxışda qalır. İlkin MFA təsdiqi və sonrakı doğrulama eyni cəhd limitindən keçir. Dərc, gizlətmə, bərpa və terminal silmə eyni tranzaksiyada versiya, audit və outbox qeydi yaradır. Outbox istehlakçısı görünürlük nəsilini yoxlamalıdır.

## Növbədə iş

Etiraf siyahısında saylar və filtrlər yığıla bilir. Təcili şikayətə birbaşa keçid var. Təsdiqdən sonra növbəti uyğun etirafı açmaq və ya əvvəlki süzgəc və səhifəyə qayıtmaq olur. Masaüstündə etirafın yanında cari süzgəcə uyğun ən çox beş iş görünür. Telefonda mətn və qərar bütün eni tutur. Qayıdanda klaviatura fokusu siyahının uyğun sətrinə, həmin sətir çıxıbsa ən yaxın mövcud sətrə keçir. Son səhifə boşalıbsa, növbə mövcud səhifəyə qayıdır. Axtarış mətni POST sorğusunda gəlir. Keşdə 20 dəqiqə şifrəli saxlanır. URL-də yalnız istifadəçi və sessiya ilə məhdudlaşdırılmış təsadüfi istinad olur. Vaxtı keçmiş istinadda axtarışı yenilə.

İştirak növbəsində rəy, müəllif cavabı və davamdan biri seçilir. Ana etirafı və varsa aid rəyi yoxla. Gizli ana rəyin cavabını ayrıca açmaq olmur. İcazə dəyişəndə rol və dil cütü serverdə yoxlanır.

Ana rəyi birbaşa və ya şikayət əsasında gizlətdikdə açıq cavablar da gizlənir. Həmin rəyə və onun altındakı rəylərə verilmiş, təsdiq gözləyən müəllif cavabları ləğv edilir. Ana rəyin bərpası əvvəlki təsdiqləri avtomatik yayımlamır. Hər cavab üçün ayrıca bərpa qərarı lazımdır. Ləğv edilmiş versiya növbəyə qayıtmır.

Cavab yalnız ana rəyə görə gizlənibsə, sahibi öz status səhifəsində səbəbi görür. Ana rəyin qərarı və cavabın əvvəlki versiyasına aid qərar ayrıca etiraz hüququ yaratmır. Etiraz keçidi, forması və göndərişi üçün etiraf və ana rəy açıq olmalı, gizlətmə qərarı həmin cavabın cari versiyasına aid olmalıdır. Hər qərara yalnız sahib bir dəfə etiraz edə bilər.

“Yayımlanmış etiraflar” keçidi `/{locale}/moderation?state=public` ünvanını açır. Aktiv admin bütün dilləri, moderator yalnız səlahiyyətli olduğu dilləri görür. Siyahı hazırda oxuna bilən təsdiqli versiyaya əsaslanır. Redaktə baxışda qaldıqca əvvəlki açıq versiya görünür. Sıra `published_at DESC, id DESC` qaydası ilə sabitdir. Başlıq, daxili ID və açıq ID üzrə axtarış mətni POST gövdəsində qalır. Səhifələmə və baxış ekranından qayıdış seçilmiş filtrləri saxlayır. Bu siyahıya düşmək reklam uyğunluğu vermir.

## İş təyinatı

Dil üzrə icazəli heyət gözləyən etirafı, şikayəti və etirazı öz üzərinə götürür və ya buraxır. Aktiv admin uyğun halda başqa heyət üzvünün təyinatını boşalda bilir. İş təyinatı koordinasiya üçündür və dil üzrə səlahiyyət yaratmır. Paralel götürmə ana etiraf və iş sətri üzrə kilidlə bir təyinata gətirir. Qərar veriləndə təyinat boşalır. Təyinat dəyişikliklərində iştirakçının ID-si audit olunur; yazı mətni, e-poçt və IP jurnala əlavə edilmir.

## Məzmunun və əlaqəli işlərin yoxlanması

Hər versiyanın baxışında oxucuya görünəcək imza göstərilir. Müəllif açıq ad verməyibsə, həmin etirafın anonim kodu görünür. Qonaq mövzunu boş buraxa bilər. Moderator təsdiq zamanı mövzunun 12 mövzu açarından biri olmasını təmin edir. Mövzu yoxdursa, forma seçim sahəsində xəbərdarlıq verir və yazı baxışda qalır. Heyətin birbaşa yayımında da mövzu məcburidir.

İcma və hüquqi şikayətləri eyni məzmuna aid olsalar da ayrı-ayrılıqda araşdır. Şikayət və etiraz səhifələrində məzmunun cari vəziyyəti və varsa, son görünürlük qərarının səbəbi və vaxtı göstərilir. Şikayəti rədd etmək üçün yalnız “Pozuntu yoxdur” səbəbi qəbul olunur. Gizlətmə qərarı uyğun pozuntu səbəbi tələb edir. Hədəf artıq gizlədilibsə, ikinci işi ayrıca əsaslandıraraq bağlamaq mümkündür. Əvvəlki gizlətmə qərarı ləğv olunubsa və ya onu yeni qərar əvəz edibsə, köhnə etirazı bağlamaq cari məzmunu dəyişmir. Hər yekun qərar jurnalda qalır. Baxış zamanı dəyişmiş işi yenidən açmaq lazımdır.

### Hədəfi silinmiş işlər

İşlərə baxmazdan əvvəl [Laravel](../scripts/count_unavailable_cases.sql) və ya [Worker](../cloudflare/scripts/count_unavailable_cases.sql) üçün uyğun say sorğusunu səlahiyyətli mühitdə yalnız oxu rejimində icra et. Nəticə əlçatan olmayan hədəfə aid açıq şikayət qruplarının və etirazların sayını ayrı göstərir. Sorğu mətn və identifikator qaytarmır. İşləri toplu bağlama.

Etiraf silinəndə və ya rəy geri çəkiləndə qalan şikayət və etirazlar öz növbəsində qalır. Moderator həmin dil üçün icazə və qüvvədə olan MFA ilə mətnsiz iş kartını açır. Kartda hədəfin mətni, müəllif adı və müraciət izahı göstərilmir. Yalnız səbəblə bağlamaq mümkündür. Hədəf yoxdursa, forma versiya və reviziya üçün sıfır göndərir. Server qərar zamanı işin və əsas yazının versiyasını, hədəfin hələ də əlçatan olmadığını və etiraz üçün müstəqil baxış şərtini yenidən yoxlayır. Köhnə forma ilə qərar verilmir.

Bağlama qərarı auditdə bir dəfə qeydə alınır. Nə əsas yazının, nə də rəyin görünməsi dəyişir. Hər kanal və etiraz üçün ayrıca qərar tələb olunur. Açıq iş, saxlama qərarı və ya müddət məzmunun təmizlənməsinə mane olursa, planlayıcı həmin məzmunu saxlayır. Sonuncu maneə aradan qalxdıqdan sonra təmizləməni və qalan sayları yoxla.

Cloudflare-də şikayət qrupu bağlandıqdan [90 gün sonra](delivery/cloudflare/production.md) planlayıcı izahın şifrəli mətnini silir. Etiraf üzrə gözləyən şikayət, etiraz və ya saxlama qərarı varsa, mətn qorunur. Moderator tarixçədə silinmiş izahın yerində müddətin bitdiyini, yanında isə səbəb və göndəriş tarixini görür. Əvvəldən boş izaha bu bildiriş əlavə edilmir. Eyni göndəriş qrupun sayını artırmır. Yeni faktla açılan qrupda moderator yeni izahı oxuyub qərar verə bilir.

Silinmə işarəsi hər göndərişə ayrıca imzalanır. Şifrəli mətn, göndərişin yoxlama dəyəri və ya silinmə işarəsi uyğun gəlməzsə, baxış dayandırılır. Köhnə qeyddə mətn yoxdursa və yoxlama dəyəri boş izaha uyğun gəlmirsə, planlı silinməni təsdiqləmək olmur. Belə qeydi avtomatik silinmiş sayma.

Etiraf və iştirak qərarlarında forma və xidmət eyni səbəb qaydasını tətbiq edir. Təsdiq üçün yalnız “Pozuntu yoxdur” seçilir. Rədd, düzəliş istəyi və gizlətmə üçün məxfilik, təqib, təhdid, spam, uyğun olmayan açıq məzmun, hüquqi pozuntu və ya digər əsas seçilməlidir. Bərpa zamanı həll olunmuş səbəbi göstərmək mümkündür. Daimi silməni yalnız admin hüquqi səbəb və ayrıca təsdiqlə həyata keçirir. Uyğunsuz qərar və səbəb məzmunu dəyişmir, qərar jurnalı və yayım hadisəsi yaratmır.

## AI ilə baxış və məxfilik

[AI iş sahəsinin qaydaları](delivery/staff-automation.md) qonaq yazısının qiymətləndirilməsini uydurma məzmun yaradılmasından ayırır. Hər iki xidmət ilkin olaraq bağlıdır. AI yaratma üçün qonağın mətni nümunə kimi ötürülmür. AI qaralaması şifrələnir. Yayım, ötürmə və vaxtı keçmiş işi təmizləmə zamanı qaralama nüsxəsi silinir. Təkrar yoxlaması üçün müqayisə izləri qalır.

Xarici baxışa yalnız operatorun məxfilik təsdiqindən və qüvvədə olan bildirişdən sonra icazə verilə bilər. Operator ayrıca razılıq tələbini yoxlamalıdır. Qonaq yazısı risk baxımından əvvəlcə yerli yoxlanır. Aşkarlanmış təhdid, azyaşlı riski, özünə zərər və məxfilik riski təcili insan baxışına yönəlir. Yerli yoxlamadan keçən uyğun ilk versiya üçün OpenAI xidmətinə dil, məzmun növü və etirafın başlığı ilə mətni və ya əsas rəyin mətni ötürülə bilər. Mətndə aşkarlanmayan şəxsi məlumat qala bilər. Rəyin ana hekayəsi provayderə əlavə edilmir.

Baxış cədvəli versiya istinadını, model və qayda versiyasını, nəticə və səbəb kodunu, ölçmə məlumatlarını saxlayır. Orada qonaq mətninin ikinci nüsxəsi yaradılmır. Avtomatik təsdiq sistem qərarı kimi qeydə alınır. Şikayət, etiraz, düzəliş və gizlətmə heyətin səlahiyyətində qalır. Əlavə cədvəllərin, ehtiyat nüsxələrinin və provayder məlumatlarının saxlanma müddətlərini canlı istifadədən əvvəl ayrıca təsdiqlə.

## Toplu heyət yayımı

`/{locale}/moderation/bulk-write` aktiv heyət üçündür. Admin bütün dəstəklənən dillərdə, moderator isə yalnız ona verilmiş dillərdə CSV yükləyə və ya mətni yapışdıra bilər. UTF-8 faylında birinci sətir `locale,category,title,body` və ya `locale,category,subtopic,title,body` olur. Hazır CSV idxalında açıq müəllif adı üçün hər iki formata son sütun kimi `author` əlavə etmək olar. Planlı yayım müəllif adı qəbul etmir. Mövzu üçün sabit açar, dil üçün reyestrdəki dil kodu və ya URL seqmenti yazılır. Vergül və sətirsonu olan mətn CSV qaydasına uyğun dırnaq içində verilir.

```csv
locale,category,title,body
az,family,"Köhnə məktub","Bu nümunə yalnız formatı göstərir."
pt-br,friends,"Uma lembrança","Este exemplo serve apenas para mostrar o formato."
```

Planın hər hansı hissəsində alt mövzu seçiləndə bütün fayl üçün `subtopic` sütunu tələb olunur. Əsas kateqoriyaya aid olmayan alt mövzu rədd edilir. Boş xana avtomatik təsnifat deməkdir. Bir etirafın ən çox bir alt mövzusu ola bilər. Seçim ilkin versiyada saxlanır. Mövcud mətnlər təkrar təsnif edilmir.

```csv
locale,category,subtopic,title,body
az,family,mother,"Anamın məktubu","Bu sətir alt mövzu ilə idxal formasını göstərir."
az,work,,"İlk iş günüm","Bu sətirdə seçim avtomatikdir."
```

Moderasiya növbəsində əsas və alt mövzu seçimi axtarışda, səhifələmədə və geri qayıdanda qorunur. Gözləyən yazı müəllif seçimi ilə, dərc edilmiş yazı isə cari təyinatla görünür. İlk təsdiqdə moderator seçimə düzəliş edə bilər. Əl ilə düzəliş ayrıca jurnala yazılır. Digər qərarlar bu sahəni dəyişmir. Təqvimdə seçilmiş alt mövzu və AI planında təklif edilən mövzu görünür. Alt mövzu indeksi bütün təsdiqli açıq etiraflar üçün eyni görünmə və redaktə qaydalarını tətbiq edir.

Hədlər və önbaxışın vaxtı `config/moderation.php`-dədir. Cari hədd 25 etirafdır. Önbaxışda mətn hələ dərc edilmir. MFA yenilənəndə əvvəl yoxlanmış önbaxış ilkin vaxt həddi ilə bərpa olunur. Keş şifrəli önbaxışı, sessiya isə yalnız onun istinadını saxlayır. Heyət bərpa olunan önbaxışdan ayrıca yayım təsdiqi verir. Təsdiqdə hər sətir üçün aktiv dil icazəsi yenidən yoxlanır, sonra bütün toplu yayım eyni tranzaksiyada tamamlanır. Hər etiraf ayrıca sabit URL, açıq müəllif kodu, heyət hesabının sahibliyi, yayım auditi və discovery outbox qeydi alır. Eyni önbaxışın təkrar təsdiqi yeni yazı yaratmır. CSV faylı repoda və daimi yaddaşda saxlanmır. Admin jurnalında əməliyyat və toplu istinad saxlanır. Cari dil və backend qaydalarına uyğun olmayan sətirlər nömrə ilə göstərilir.

Promptla paket hazırlayanda hər seçilmiş dil seçilmiş kateqoriyaların hər alt mövzusu ilə cütləşir. Alt mövzu seçilməyən kateqoriya üçün bir avtomatik yer ayrılır. Məsələn, iki dil, ailə üzrə iki alt mövzu və iş üzrə avtomatik seçim ən azı altı sətir tələb edir. Ümumi say ən azı cütlərin sayı qədər olmalıdır. Qalıq sətirlər dil reyestri və kateqoriya kataloqunun sırası ilə ilk cütlərə verilir. Mətn uzunluğu bölgüsü bütün paket üçün redaksiya göstərişidir. Dörd və daha çox etirafda əvvəlcə hər aralığa bir sətir ayrılır, sonra qalan sətirlər çəkilərə və ən böyük qalığa görə bölünür. CSV nümunəsi bütün planın sayını və bölgüsünü göstərir. Nümunənin mətnini saxlayan sətrin olması hər iki rejimdə yayımı dayandırır. Qarışıq paketdə həmin sətirlər ayrıca işarələnir. Öz hazır CSV faylını plansız idxal etmək mümkündür. Tam paket üçün server say və bölgünü yoxlayır, eyni mətnə aid sətir nömrələrini göstərir və redaktədən sonra planı saxlayır. Kodların uyğunluğu avtomatik yoxlanır. Faktiki dil, hekayə və mövzu uyğunluğunu heyət önbaxışda oxuyur. Planlı paketdə eyni dildə təkrarlanan mətnləri önbaxışdan əvvəl düzəltmək lazımdır.

Hazır CSV-də təkrarlar önbaxışda işarələnir. Sətirləri ayrıca düzəltmək və ya çıxarmaq mümkündür. Qalan sətirlər hazır CSV kimi yenidən yoxlanır və yeni önbaxış təsdiq tələb edir. Hər iki idxal üsulunda əvvəlki paketlər də yoxlanır. Müqayisə dil və mətndəki ardıcıl boşluqların bir boşluğa endirilməsi ilə aparılır. Başlığın, mövzunun və ya müəllifin dəyişməsi təkrarın aşkar edilməsinə mane olmur. Server yayım anında uyğunluğu yenidən yoxlayır, təkrarları buraxır və qalan sətirləri dərc edir. Yalnız admin əvvəlki paketdən hələ də açıq olan cari versiyanı ayrıca təsdiq və səbəb göstərməklə təkrar dərc edə bilər. Eyni faylda təkrarlanan sətirlər bu istisnaya daxil deyil. Jurnalda dərc edilmiş, ötürülmüş və təkrar dərc edilmiş sətirlərin sayı və istisnanın səbəbi saxlanır.

`bulk_import_rows` cədvəli dil və mətn üzrə `APP_KEY` ilə hesablanan HMAC və versiya istinadını saxlayır. Miqrasiya əvvəlki toplu yayımları jurnaldakı paket və təsdiq qeydləri ilə əlaqələndirir. Adi qonaq yazıları bu müqayisəyə daxil edilmir. Versiya silindikdə ona aid iz də silinir. `APP_KEY` dəyişdiriləndə əvvəlki paketlər üzrə uyğunluğu qorumaq üçün bu indeksi yeni açarla yenidən hesablamaq lazımdır.

## Məzmun və spam

Dərc qaydası şəxsi məlumatın ifşası, müəyyən edilə bilən şəxsə qarşı ittiham və təqib, təhdid, istismar, qrafik seksual məzmun və spamı əhatə edir. Kontekst qərarın əsas hissəsidir. Öz hissini ifadə edən və başqasına hücum edən mətn ayrıca qiymətləndirilir. Məxfilik pozuntusu mümkün olduqda qərarın kənar mediaya, metadata və şikayət detallarına təsirini yoxla. Yayıma uyğun, reklama uyğun olmayan mətn açıq və reklamsız qala bilər.

Etiraf və rəy şikayətinin düyməsi, hədəfi və təsdiqi ayrıdır. Səbəblər spam/reklam, məxfilik, təqib/təhqir, təhdid/təhlükə, uyğunsuz məzmun və digər. İzah istəyə bağlıdır. Eyni hədəf üzrə şikayətlər bir moderator işində toplanır. Hesab və ya qonaq üzrə təkrar siqnal kəsilir. Limitlər fəaliyyət üzrə fərqlidir. IP təkbaşına blok qərarı deyil. Bot yoxlaması riskdə işə düşür. İstismar siqnalları yalnız moderasiya üçündür. Kütləvi şikayət sayı təkbaşına silmə əmri vermir.

LAV-008 icrasında icma və hüquqi bildirişlər ayrı kanal və növbələrdir; prioritet serverdə təyin edilir. Şikayət izahı DB-də tətbiq şifrələməsi ilə saxlanır. Reporter HMAC-si təkrar yoxlaması üçündür; xam IP, sessiya ID-si, email və token saxlanmır. Hədəf+kanal üçün eyni reporterdən eyni fakt bir dəfə sayılır; fərqli səbəb və ya izah yeni fakt kimi saxlanır, bağlanmış qrup yenidən açılır. İcma növbəsində məxfilik və təhdid təcili sayılır. Cari baxışda adi siqnal bu üstünlüyü azaltmır. Bağlanmış qrupa yeni fakt gələndə ilk müraciətin tarixi saxlanır, cari müddət və prioritet yenidən hesablanır. Moderator növbəsi yalnız həmin dil üçün aktiv səlahiyyət və qüvvədə olan MFA təsdiqi ilə açılır. Dismiss hədəfin statusuna toxunmur; hide, hədəfin mövcud qərarı, şikayət qrupu və audit eyni tranzaksiyada commit olunur. Gizlətmə qərarının sahibi gizlədilən məzmun üzrə hide auditinə bir dəfə izahlı etiraz göndərə bilər. Etiraz detalları da şifrələnir və yalnız grantlı moderator görür; mövcud olduqda başqa təsdiqlənmiş moderator baxır. Bərpa yalnız gizlətmədən əvvəl açıq olan təsdiqlənmiş versiyanı qaytarır. Geri çəkilmiş və ya əvvəlki vəziyyəti məlum olmayan yazı açılmır. Hüquqi SLA və operatorun faktiki cavab imkanını ayrıca əməliyyat sübutu olmadan vəd etmək olmaz.

İlkin baxış üçün daxili hədəf adi və hüquqi işlərdə 24 saat, təcili ifşa və təhdiddə 4 saatdır. İctimai vəd yalnız əməliyyat bunu təmin etdikdə göstərilir. Hər dil üçün cavabdeh və əvəzləyici təyin olunur. Mətn üçün üçüncü tərəf tərcümə və ya moderasiya servisinə göndəriş ayrıca məlumat axını və operator qərarı tələb edir.

## Məlumat və hüquqi hazırlıq

- Təsdiqlənən açıq etiraf ictimai və axtarışa açıq ola bilər. Forma bunu göndərişdən əvvəl bildirir. Giriş e-poçtu, təhlükəsizlik siqnalları və sahiblik məlumatı ayrıdır.
- Etiraf başlığı, mətni, seçilmiş mövzu və cavab gözləntisi yalnız istifadəçi cihazda saxlama seçimini açanda brauzerin yerli yaddaşında saxlanır. Qaralama qonaq və heyət sahəsi üzrə ayrılır. Seçim açıqdırsa uyğun formaya qayıdanda bərpa olunur. Saxlandıqdan 7 gün sonra, əl ilə silinəndə, hər iki sahə boşaldılanda və ya göndəriş təsdiqlənəndə silinir. Sahibi müəyyən edilə bilməyən əvvəlki ortaq açar tətbiq yenilənəndə brauzerdə təmizlənir. Bu yaddaşın özünə cihazı idarə edən şəxs daxil ola bilər.
- Sirləri, forma yükünü, təsdiqlənməmiş mətni, etiraf önizləməsini və email-i loglara ötürmə. Verilənlər bazası xətasının jurnalı sabit mesaj və SQLSTATE saxlayır. Moderator bildirişində və ekran görüntüsü fixture-larında sintetik mətn istifadə et. Şəxsi ekranlarda üçüncü tərəf analitikası və reklam yoxdur.
- LAV-004 yazı, bərpa və sahiblik cavabları `private, no-store`, noindex və no-referrer başlıqları daşıyır. Etiraf mətni yalnız pending revision-da saxlanır; feed və axtarış yalnız public read-model qeydlərini oxuyur. Bərpa sirri və session owner tokeni URL, HTML form action, analytics, public response və tətbiq loguna daxil edilmir; bərpa sirri yalnız bir uğurlu cavabda göstərilir.
- Yazı və bərpa limitləri 60 saniyəlik, əməliyyat üzrə HMAC edilmiş IP bucket-indən istifadə edir. Xam IP limiter açarında və tətbiq logunda saxlanmır; bu qısa rate limit moderator qadağası və ya IP üzrə blok qərarı deyil.
- Oxucu qeydiyyatı, hesaba giriş, hesaba bağlama, izləmə və bildirişlər bağlıdır. “Mənim” bölməsi cari sessiya və könüllü cihaz yaddaşı ilə işləyir. Əvvəlki sahiblik üçün məhdud [keçid qaydası](architecture/reader-retirement.md) tətbiq olunur. Heyət hesabı yalnız dəvət və ayrıca səlahiyyət təsdiqi ilə işləyir. Şəxsi səhifələr `no-store`, `noindex` və `no-referrer` ilə qorunur.
- Səhifələr: İstifadə şərtləri, İcma və yayım qaydaları, Məxfilik bildirişi, Kuki/reklam seçimləri, Qanunsuz məzmunu bildir, Məlumat sorğusu/silmə və Operator/əlaqə. Hüquqi bildiriş adi şikayət formasından ayrıdır. Faktiki operator, məlumat təminatçıları, ötürmələr, hüquqi əsaslar, xüsusi kateqoriyalar, saxlanma, DPIA və bazar üzrə yaş/uşaq təhlükəsizliyi hüquqi baxışa daxil edilir.
- 18+ paylaşım məhsul qərarıdır. Bazar üzrə faktiki tətbiqi və açıq oxu riskini təsdiqlə. Müəllif məxfi kodu itiribsə, məlumat/silmə sorğusu mümkün olur. Qərar müəllifə redaktə hüququ vermir.

İstinadlar: [GDPR](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng) · [DSA](https://eur-lex.europa.eu/eli/reg/2022/2065/oj/eng) · [OWASP sessiya idarəetməsi](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
