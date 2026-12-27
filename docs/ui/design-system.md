# Dizayn sistemi

Vahid Blade komponentləri ictimai sayt, hesab, admin, hüquqi və xəta səhifələrində tətbiq olunur. Mərkəzi CSS dəyişənləri rəng, boşluq, tipoqrafiya, toxunma sahəsi, fokus və keçid vaxtlarını idarə edir. Dil mətnləri komponentə parametr kimi gəlir.

## Lavbe wordmark-ı

Header-də istifadəçinin verdiyi lələk və “Lavbe” söz nişanı birlikdə tam vektor SVG kimi göstərilir. Əsas rəng `--brand-logo-color`, mərcan rəngli ürək vurğusu `--brand-accent-color` CSS dəyişənidir; gündüz/gecə rejimi uyğun rəng seçir və hər ikisi istənilən CSS rəngi ilə əvəz oluna bilər. Lələyin eyni konturu ayrıca `public/icons/lavbe-feather.svg` favicon-udur; raster ehtiyatı da həmin SVG-dən yaradılır. SVG-lərdə base64 və ya raster şəkil yoxdur.

## Rəng və rejim

| Rol | Gündüz | Gecə |
|---|---|---|
| Fon | `#FAF4E9` | `#24212D` |
| Səth | `#FFFBF3` | `#302C39` |
| Yuxarı səth | `#FFFDF7` | `#393442` |
| Əsas mətn | `#473842` | `#FFF2DE` |
| Köməkçi mətn | `#6F5C58` | `#D6C4BC` |
| Əsas düymə | `#9D404D` | `#FFB4A9` |
| Düymə yazısı | `#FFFFFF` | `#40232D` |
| Sahə sərhədi | `#937C76` | `#AB9495` |

Gündüz açıq krem rəngli kağız üzərində tünd mürəkkəb və gül qurusu vurğuları, gecə tünd bənövşəyi fonda açıq krem yazı və şaftalı rəngli vurğular görünür. Bu palitra, kağız səthi və 3 rem əsas idarə ölçüsü oxucu səhifələrinə aiddir. Heyət panelinin ayrıca palitrası və forma ölçüləri var.

- Wilms və Oberfeld 62 iştirakçı ilə rəngin tonu, doyumluluğu və parlaqlığını ayrı ölçüblər. Daha doymuş və parlaq stimullar daha yüksək emosional oyanıqlıqla əlaqələnib. Sayt üçün buradan çıxarılan dizayn qərarı böyük oxu səthlərində rəngi yumşaq, əsas əməliyyatlarda isə daha aydın saxlamaqdır. [Təcrübə](https://doi.org/10.1007/s00426-017-0880-8)
- 30 ölkədə 4 598 iştirakçı ilə aparılan tədqiqat ortaq rəng assosiasiyaları və dilə, coğrafiyaya görə fərqlər tapıb. 128 illik ədəbiyyatın sistematik icmalı assosiasiyanın konkret mühitdə hiss edilən emosiyaya birbaşa çevrilməsinin açıq sual olduğunu göstərir. İsti palitranın Lavbe oxucularında rahatlıq hissini artırması bu mənbələrlə ölçülməyib. [Ölkələrarası tədqiqat](https://www.psychologicalscience.org/journals/psychological-science/0956797620948810/) · [Sistematik icmal](https://doi.org/10.3758/s13423-024-02615-z)
- Mətn kontrastı ayrıca ölçülür. Mətn üzərində xəta tapma təcrübələrində tünd mətnin açıq fonda oxunması daha yaxşı nəticə verib. Gündüz rejimi bu düzülüşdən, gecə isə tünd fonda yüksək kontrastlı açıq mətndən istifadə edir. [Buchner və Baumgartner](https://pubmed.ncbi.nlm.nih.gov/17510822/)

`ThemeContrastTest` hər iki rejimin əsas rənglərini yoxlayır. Üç əsas səth üzrə minimum kontrast gündüz və gecə rejimlərində əsas mətn üçün 10.03:1 və 10.90:1, köməkçi mətn üçün 5.73:1 və 7.16:1, sahə sərhədi üçün 3.56:1 və 4.24:1-dir. Əsas düymənin yazısı gündüz 6.41:1, gecə 8.26:1-dir. [WCAG 2.2 kontrast meyarları](https://www.w3.org/TR/WCAG22/#contrast-minimum)

Sistem rejimi ilkin seçimdir. Gündüz və Gecə brauzerdə yadda qalır. İlk görüntüdə uyğun rəng tətbiq edilir. Fokus göstəricisi və statusun yazısı rəngdən ayrıca görünür. Əsas toxunma sahələri üçün 44 × 44 CSS px dizayn hədəfi, reflow üçün 320 CSS px sınaq eni tətbiq olunur. [WCAG 2.2](https://www.w3.org/TR/WCAG22/) · [Reflow meyarı](https://www.w3.org/WAI/WCAG22/Understanding/reflow)

## Oxu təcrübəsi

- Ana səhifədə başlıq dəftər və məktub rəsmlərinin arasında yerləşir. 760 px-dək ekranlarda yalnız başlıq görünür. Böyük ekranda onun altında qısa izah da var. Masaüstündə mövzular solda, etiraflar bir oxu sütunundadır. 961 px-dən başlayaraq yazı düyməsi sağ yuxarı küncdədir. 601–960 px aralığında yuxarı menyuda, daha dar ekranda aşağı menyunun ortasında yerləşir.
- Səhifə və etiraf başlıqları, oxu menyusu və tablar üçün yerli [Caveat](https://fonts.google.com/specimen/Caveat) işlənir. Azərbaycan əlifbası və kiril yazısı dəstəklənir. Forma sahələri, mövzu adları və köməkçi məlumat [Onest](https://fonts.google.com/specimen/Onest), etirafın qısa və tam mətnləri, eləcə də redaktor [Source Serif 4](https://adobe-fonts.github.io/source-serif/) ilə göstərilir. SIL OFL lisenziyaları `resources/fonts` qovluğundadır. Yapon və Koreya mətnində sistem şriftləri və uyğun ölçülər işlənir.
- Kartın yuxarısında mənzərə nişanı, müəllif kodu və tarix var. Ayrı mövzu keçidi cari sıralamanı saxlayır. Cari mövzuya təkrar keçid göstərilmir. Kartın qalan sahəsi başlıq keçidini genişləndirir. Etirafın tam mətnində abzaslar ilkin HTML-də gəlir. Rəy sayı müzakirəni açır.
- İlk razılıq bildirişi sənədin axınındadır. Dolu lentdə ilk iki etirafdan sonra, formada isə göndəriş düyməsinin altında görünür. Klaviatura açılanda və ekran çevriləndə sahələrin üzərinə çıxmır. JS ilə seçim etmədən bağlanır. Mətn oxu statistikasını, Google Analytics və Google reklamlarını izah edir. “Hamısına icazə ver” və “Hamısından imtina et” düymələri eyni ölçü və üslubdadır. “Seçimləri idarə et” keçidi cari dildə kuki ayarlarını açır. Axtarış nəticələrində qəbul və ya imtina etdikdə sorğu, mövzu, alt mövzu və səhifə saxlanır.
- JavaScript olmadan bildiriş lentdə ikinci etirafdan sonra, bir kart və ya boş vəziyyət olduqda onun ardınca görünür. Digər uyğun oxucu səhifələrində əsas məzmunla alt hissə arasındadır. Kuki ayarlarında, heyət ekranlarında və birdəfəlik göndəriş nəticələrində bildiriş göstərilmir. [İlk seçim və təkrar giriş](../architecture/traffic-and-privacy.md)
- Yazı formasında moderator baxışı, açıq dərc və axtarışda görünmə ehtimalı mətn sahəsindən əvvəl izah olunur. [Şəffaflıq və seçim prinsipləri](https://www.samhsa.gov/mental-health/trauma-informed-approaches-programs)

## Dəftərin daxili səhifələri

Hesab, bərpa, yazı və müraciət formalarında yuxarıdakı lent və karandaş xətti dekorativdir. Təlimatlar, təsdiq kodları, formaların etiketləri və qərar düymələri aydın şriftlə qalır. Mövzu və dil seçimi üçün cihazın öz seçim siyahısı işləyir. Xüsusi ox işarəsi toxunuşa mane olmur. Məcburi sistem rənglərində standart seçim işarəsi görünür. Rəy və cavab sahələrindəki sətir xətləri mətnin sətir hündürlüyünə uyğunlaşdırılır.

Hüquqi mətndə qısa bölmə başlıqları, rahat oxu eni və sadə abzaslar işlədilir. Səhifələmədə cari səhifəni qələm dairəsi və `aria-current` bildirir. Dialoqlarda başlıq və bağlama düyməsi görünür, uzun forma pəncərənin içində sürüşür. Kiçik ekranda düymə mətni ikinci sətrə keçə bilər.

## İllüstrasiyalar

[Yerli WebP faylları və yaradılma təlimatları](illustrations.md) dekorativ şəkilləri təsvir edir. 760 CSS px-dək ana səhifə 740 px enli, daha geniş ekranda 1480 px enli şəffaf rəsm yükləyir. Şəkillərin, xətlərin və rəngli lentlərin üzərində mətn və interaktiv idarə yoxdur. Yazı və hüquqi səhifələrin kiçik rəsmləri dar ekranda başlıqla yanaşı qalır. Oflayn səhifə eyni palitranı, CSS lentini və cihazdakı şriftləri istifadə edir. Etiraf nişanı doqquz kiçik rəsmdən biridir. Seçim yalnız etirafın açıq UUID-sinə əsaslanır, istifadəçi və cihaz məlumatı tələb etmir. Eyni nişan bir neçə yazıda görünə bilər. Yazı müəllifinin ictimai profili yaradılmır.

## Komponentlər

Sabit başlıq və mobil alt naviqasiya klaviatura fokusu üçün görünən sahəni müəyyən edir. Link və forma idarəsi fokus alanda görünən sahəyə gətirilir. Ayrıca sürüşən dialoqlar öz fokus qaydasını istifadə edir. 601–760 px enində başlıqdakı üç naviqasiya keçidi bərabər en alır və ikon mətndən yuxarıda görünür.

Cari dil ayrıca sərhədlə seçilir və fokus sətir daxilində görünür. Fokus paneldən çıxanda panel bağlanır. Dar ekranda etiraf əməliyyatlarının ikonları mətndən yuxarıda, dəstək sayı isə ürəyin yanında göstərilir. Əl ilə kopyalanan paylaşım linki əməliyyat sırasının altındakı tam enli sahədə görünür. Rəy bölməsinin başlığı digər oxu bölmələri ilə eyni serif pillədən istifadə edir. Mobil yazı formasında mətn sahəsinin ilkin hündürlüyü viewport-a uyğunlaşdırılır. İstifadəçi sahəni böyüdə və tam mətn həddinə qədər yaza bilər.

## Admin və moderator paneli

Bütün iş səhifələri `moderation-shell` komponentindən istifadə edir. Çərçivənin maksimum eni 86 rem-dir. 900 CSS px-dən geniş ekranlarda solda sabit menyu, sağda iş sahəsi yerləşir. 900 px və daha dar ekranlarda həmin menyu yuxarıda açılır. İlkin HTML-də admin üçün 13, moderator üçün 8 menyu keçidi var. Paneldə yerli Onest şrifti işlənir. Oxucu razılığı bildirişi və oxucu alt menyusu göstərilmir.

“Yayımlanmış etiraflar” hər iki rolda ayrıca menyu keçididir. Baxış gözləyən işlərin göstəriciləri bu səhifədə yer tutmur. Nəticənin başlığı açıq etirafa, yanındakı düymə isə heyətin baxış ekranına aparır. Hər sətirdə məzmunun dili, mövzusu, varsa alt mövzusu, yayım tarixi və saatı göstərilir.

`moderation-heading` cari bölmənin ikonunu menyu ilə eyni mənbədən alır. Uzun başlıqların ilk sətri qısa başlıqlarla eyni səviyyədə başlayır. Geri keçid və səhifənin əsas əməliyyatları başlığın sağında yerləşir. İş sahəsi 44 rem və daha dar olanda bu idarələr başlığın altına keçir. Giriş, dəvət və MFA səhifələri də həmin başlıq komponentindən istifadə edir. Bu mərhələdə hesab məlumatı və iş menyusu göstərilmir.

Başlıqdan sonrakı sahədə status, filtr və məzmun eyni kənarlara düzülür. Etiraf yazısı və CSV forması da bu eni tutur. Profil, səlahiyyət və sayt ayarları geniş iş sahəsində iki bərabər sütuna, dar sahədə bir sütuna yerləşir. Qərar ekranında mətnə daha çox yer ayrılır. `moderation-filters` filtr idarələrini, `moderation-results` nəticə başlığını və sayını eyni qaydada göstərir.

Toplu yayımda paket planı və hazır CSV idxalı eyni önbaxış formasından açılır. Planlayıcı çoxseçimli dil və kateqoriya siyahıları, seçilmiş hər kateqoriya üçün alt mövzu xanaları, sərbəst say xanası, bölgü cədvəlləri, köçürülə bilən prompt və CSV nümunəsi göstərir. Say və seçimlər dəyişəndə nəticələr dərhal yenilənir. İlkin plan, nümunə və prompt JavaScript olmadan oxuna bilir. “Planı yenilə” düyməsi yeni seçimləri serverdə hesablayır. Bu halda açıq mobil heyət menyusu forma sahələrinin üzərini örtmədən səhifənin axınında qalır. Xətalı paketin sətrə və ya cütə aid səbəbləri göstərilir. Önbaxışda gözlənilən və faktiki bölgü birlikdə görünür. Təkrar mətnlər sətir üzrə işarələnir. Əvvəlki paketdən təkrar yayıma icazə verilən hallarda admin ayrıca təsdiq və səbəb sahələrini görür.

Heyət növbəsində gözləyən etiraf, təcili şikayət, bütün açıq şikayətlər, etiraz, rəy, müəllif cavabı və davam üçün ayrı keçidlər var. Admin reklam baxışı gözləyən yazıları da görür. Hər bölmədə say və ən köhnə işin vaxtı görünür. Təcili işlər ayrıca vurğulanır. Başlıqda dil seçimi və aktiv təyinat filtri görünür. Saylar və keçidlər yalnız icazəli dilləri əhatə edir. İş təyinatı etiraf, şikayət və etirazlara tətbiq olunur. Hamı öz üzərinə götürdüyü və təyinatsız işləri, admin isə ayrı-ayrı heyət üzvlərinin işlərini də süzə bilir. Rəy, müəllif cavabı, davam və reklam baxışı keçidləri seçilmiş dili saxlayır.

Başlıq axtarışı POST gövdəsində qalır. Dil, mövzu, vəziyyət və iş təyinatı ortaq formadadır. Dar ekranda növbə siyahısının tez görünməsi üçün forma yığılır. Admin jurnalı obyekt növü, iş, qərar, heyət üzvü və tarix aralığı üzrə süzülür. Masthead yerli dil və tema idarəsini, menyu isə baxış, yayım və admin ayarlarını saxlayır.

Başlıqda heyət üzvünün adı və rolu, sol menyuda qrup ayırıcıları, ikonlu keçidlər və cari bölmənin ayrıca nişanı var. Hündürlüyü məhdud masaüstü pəncərədə menyunun keçid hissəsi sürüşür və çıxış düyməsi görünür. Masaüstü və mobil eyni HTML naviqasiyasından istifadə edir. Mobil menyu brauzerin native idarəsi ilə açılır. Escape menyunu bağlayıb fokusu açan idarəyə qaytarır. Hover, klik və fokus animasiya gecikməsi yaratmır. Növbə, şikayət və etiraz kartları ortaq Blade komponentindən gəlir. Əməliyyat kartın sonunda, aid məlumatlar başlığın üstündədir. Baxış detalında geri keçid, qərar kartında aydın bölmə başlığı, giriş və MFA ekranlarında isə ortaq başlıq bloku var.

Heyət paneli, dəvət və giriş səhifələri `resources/css/staff.css` faylını yükləyir. Oxucu səhifələri üçün ayrıca `resources/css/lavbe.css` yığılır. `config/staff-theme.php` gündüz açıq boz fon, ağ səth və tünd göy mətn, gecə isə tünd göy səth və açıq mətn təyin edir. Aktiv keçid, fokus və əsas əməliyyat eyni firuzəyi vurğunu alır. Gündüz və gecə seçimi oxucu və heyət ekranları arasında qorunur. Avtomatlaşdırma bölməsində dörd keçid geniş iş sahəsində bir sırada, iş sahəsi 44 rem və daha dar olduqda iki bərabər sütunda yerləşir.

Siçanla işləyən masaüstü görünüşdə yan menyunun keçidləri pəncərənin hündürlüyünə görə 2.125–2.5 rem minimum hündürlük alır. Toxunma ekranında menyu keçidləri, bütün ekranlarda isə çıxış düyməsi ən azı 2.75 rem-dir. Menyu, qrup ayırıcıları və çıxış hissəsinin boşluqları eyni sıxlığa uyğundur. Bölmə başlıqları və menyu keçidləri eyni şrift ölçüsündən istifadə edir. Başlıqlar qalın, keçidlər isə adi çəkidədir. Aktiv keçidi fon, rəng və `aria-current` göstərir. Mobil menyu və iri toxunma hədəfləri eyni quruluşu saxlayır. Hesabım bölməsində ad, e-poçt və şifrə üçün ayrı formalar var. Şifrə və kod validasiyası aid sahədə görünür.

Etiraf yazma bölməsi oxucu formasının eyni Blade hissəsini iş sahəsində göstərir. Form panelin eninə uyğunlaşır və mətn sahəsi başlanğıcda görünür. Səlahiyyətli heyətin göndərişi audit və outbox ilə birbaşa yayımlanır. Moderatora ayrıca mətn limitləri tətbiq olunmur.

## Oxucu səhifələrinin idarələri

760 px-dək mövzu seçimi tam enli ayrıca cərgədədir. Açıq siyahı səhifə ilə birlikdə sürüşür və Escape fokusu seçiciyə qaytarır. Sıralama üç bərabər sütunda görünür. Uzun kateqoriya adı və tarix kartın yuxarısında eyni sətirdən başlayır.

- Başlıq, mobil Oxu/Yaz/Mənim naviqasiyası, masaüstü naviqasiya, düymə, sahə, dialoq, mövzu seçimi, status, bildiriş, kart, skelet, səhifələmə və oflayn ekran.
- Kart hiyerarxiyası: mövzu, unikallaşdırılmış başlıq, təsdiqlənmiş mətndən qısa parça, lazım olduqda Davamı gəldi. Skeleton eyni kart komponentinin geometriyasından istifadə edir.
- 12 kateqoriyanın hər birinin mövzuya uyğun, ayrıca çəkilmiş yerli SVG-si var. İkon adın yanında həm kateqoriya naviqasiyasında, həm lent kartlarında göstərilir; ikon dekorativdir və mətn etiketi linkin əlçatan adını təmin edir. Yazı formasındakı açıla bilən mövzu bələdçisi adla yanaşı sərhəd izahını göstərir. Kateqoriyanın sabit açarları və ikon xəritəsi [lokalizasiya xəritəsində](../localization.md#kateqoriyaların-sabit-xəritəsi) saxlanır.
- Sıralama parametrsiz ana lent və ayrıca ikonu olmayan səhifələr Lavbe lələyindən istifadə edir. Ana lentdə sıralama birbaşa seçildikdə brauzer tabında həmin seçimin ikonu görünür. Kateqoriya və etiraf səhifələri kateqoriya ikonunu paylaşır. Axtarış, yazı, dəstək, hesabın ayrıca bölmələri və moderasiya ekranlarında favicon mövcud bölmə ikonudur. Brauzerə yerli SVG və həmin vektordan alınmış 32 × 32 px PNG verilir. Ana ekrana əlavə etmə ikonu Lavbe lələyidir.
- Kateqoriya adları lentdə, seçicidə və kateqoriya başlığında normal şrift qalınlığındadır. Mövzu seçicisində “Hamısı” qalın yazılır. Yazı formasındakı mövzu bələdçisində kateqoriya adı qalın, izah adi şriftlə göstərilir. Cari seçim fon və rənglə göstərilir.
- Əl işi üslubunda 41 SVG konturu əvvəlki URL-ləri saxlamaq üçün `public/icons/lucide` yolundadır. Səhifədə ikon rəngi CSS maskası ilə təyin olunur. `npm run build` zamanı `scripts/sync_lucide.py` vektorları və 28 PNG-ni yoxlayır. Favicon dəyişəndə PNG-ləri ImageMagick 7 ilə `python3 scripts/sync_lucide.py --render-png` əmri yaradır. Yığım üçün ImageMagick tələb olunmur. Etiketli ikonlar dekorativ sayılır, tək ikonlu düymənin əlçatan adı var. Bayraqlar eyni ölçüdə yerli yumru SVG-lərdir, dil etiketi yanında qalır.
- Dialoqlar fokusun geri qaytarılmasını, Escape ilə bağlanmanı və klaviatura idarəsini dəstəkləyir. Yazı formasındakı paylaşım qaydaları dialoqu ayrıca icma səhifəsi ilə eyni mətni göstərir və uzun mətn pəncərənin içində sürüşür. Təbii düymə və link semantikası qorunur. Azaldılmış hərəkətdə skelet və keçidlər sabitdir.
- Görünüş və hərəkət istifadəçini həssas detal yazmağa sövq etmir. Reklam sahəsi heç bir sistem düyməsinə bənzəmir.

Performans büdcəsi ilkin mobil oxu səhifəsi üçün sıxılmış birinci tərəf CSS ≤35 KB, JS ≤25 KB. Reklam və razılıq skriptləri ayrıca ölçülür.

İstinadlar: [Lucide lisenziyası](https://lucide.dev/license) · [WCAG 2.2](https://www.w3.org/TR/WCAG22/) · [rəng və mədəniyyət araşdırması](https://doi.org/10.1177/0956797620948810)

Oxu lentində axtarış başlığın yanında, mövzular və sıralama isə kartlardan əvvəl yerləşir. Boş lentdən yazı formasına birbaşa keçid var. Dil paneli açılarkən fokus axtarışa keçir. Escape paneli bağlayır və fokusu dil seçiminə qaytarır.

Ortaq naviqasiya etiketləri, dil axtarışı, əsas məzmuna keçid və rejim düyməsinin əlçatan adları 17 dildə navigation.php mənbəyindən alınır. Rejim dəyişəndə JavaScript əlçatan adı həmin dildə yeniləyir.

Lokal məzmun baxışı üçün `php artisan db:seed --class=AzerbaijaniDemoConfessionSeeder` əmri sabit 12 kateqoriyanın hərəsinə ən azı iki Azərbaycan dilində uydurma etiraf əlavə edir. Köhnə yas hekayələri yeni `life-changes` mövzusunda qalır; həmin kateqoriyada dörd uyğun nümunə olur. Valideynlik üçün iki yeni hekayə əlavə edilir. Əmr yalnız local mühitdə işləyir, təkrar icra dublikat yaratmır. Hər nümunənin açıq pointer-i öz approved revision-ına bağlanır. Seeder ayrıca çağırılır və `DatabaseSeeder`-ə qoşulmur.

Kartın alt sağ küncündə müsbət oxunuş, əsas rəy və dəstək sayları görünür. Etirafın tam mətnindən sonra hər üç göstərici göstərilir. Etirafın şikayət düyməsindən icma şikayəti və hüquqi bildirişə keçmək olur.

Dil seçiminin hər sətrində flag-icons dəstindən yerli SVG bayraq, native ad və onun altında ingiliscə ad göstərilir. Seçilmiş dil işarələnir. Dəstin mənbə commit-i və MIT lisenziyası public/icons/flags qovluğunda saxlanır.

Hesab formalarında hər etiket konkret input ID-sinə bağlıdır. Validasiya xətası sahənin altında göstərilir və aria-describedby ilə həmin sahəyə bağlanır. Checkbox elementləri adi mətn inputunun tam en və minimum hündürlük qaydasından ayrıca ölçülənir.

Eyni etiket və xəta əlaqələri yazı, şikayət, etiraz, bərpa və moderasiya formalarında da tətbiq olunur. Moderator icazələrinin ləğvində hər səbəb sahəsinin ID-si grant ID-sinə görə unikaldır. HTML sınaqları ictimai formalarda etiket hədəflərini, təkrarlanan ID-ləri və aria-describedby istinadlarını yoxlayır.

Admin və moderator iş sahəsində formalar, giriş və MFA eyni ölçü qaydasından istifadə edir. Standart mətn və seçim sahələri, düymələr və səhifələmə idarələrinin ortaq hündürlüyü 2.75 rem-dir (standart şrift ölçüsündə 44 CSS px). Növbə filtrində masaüstündə bütün idarələr eyni en və alt xəttdən istifadə edir. Mobil görünüşdə axtarış tam enli cərgədədir, seçimlər və filtr düyməsi isə bərabər sütunlara yerləşir. Başlığın iki yayım düyməsi bərabər ölçüdədir. Düymələr üçün qısa yerli etiketlər işlədilir, bölmənin tam adı səhifə başlığında saxlanır. Etiketlər, kənar radiusu, üfüqi boşluq və panelin daxili boşluğu ortaq CSS dəyişənlərindən gəlir. Uzun düymə mətnləri sətirə bölünür, qərar cütləri dar ekranda alt-alta düzülür. Xətalı sahə qırmızı kənarı saxlayır, klaviatura fokusu ayrıca konturla görünür. Adi, əsas və təhlükəli əməliyyatlar ortaq palitranın status rəngləri ilə seçilir.

404, dialoq, yüklənmə və footer mətnləri də cari locale ilə render olunur. Bu UI mətnləri 17 dilin cari runtime paketlərindən götürülüb. Məhsul sahibinin yekun dil baxışı 22 noyabr 2026-da tamamlanıb.

Yazı formasında cihazda qaralama saxlama seçimi və “Qaralamanı sil” düyməsi yanaşıdır. Ortaq cihaz barədə qeyd onların altında göstərilir. Uzun etiketlər dar ekranda öz xanasında sətirə keçir.

Alt menyu Lavbe loqosunu və cari dildə doqquz altxətli keçidi göstərir. Əvvəlcə Haqqımızda, Əlaqə və Redaksiya siyasəti, sonra altı hüquqi keçid əvvəlki ardıcıllıqda gəlir. 64rem-dən başlayaraq üç naşir keçidi birinci, altı hüquqi keçid ikinci sıradadır. 600 px-dən geniş aralıq ölçülərdə şəbəkə üç sütun və üç sıraya bölünür. 600 px və aşağıda loqonun altında iki sütun var. Redaksiya siyasəti bir tam sətir tutur. Uzun tərcümələr öz xanalarında sətirə keçir. 0.75rem şrift, ən azı 44 px hündürlük, görünən fokus, oxunaqlı naviqasiya adı, cari səhifədə `aria-current="page"` və mobil naviqasiya üçün alt boşluq saxlanır. Xidmət operatoru səhifəsinə Haqqımızda və Əlaqə bölmələrindən keçilir.

Saytın vahid görünüşü başlıq, mətn, forma, kart və düymələr üçün ortaq ölçü pilləsindən istifadə edir. Etiraf, tövsiyə, rəy və forma səthlərində fokus eyni gül qurusu və şaftalı vurğularını alır. Kiçik ekran, klaviatura, gündüz/gecə və `prefers-reduced-motion` bütün oxucu axınlarında nəzərə alınır.

Rəy və cavab sahəsinin altında ən azı 18 yaş tələbi verilir. İstifadə şərtləri və icma qaydaları həmin dildə yeni vərəqdə açılır. Keçidlər dar ekranda növbəti sətrə keçir. Klaviatura ilə hər ikisini açmaq mümkündür. Sahənin `aria-describedby` atributu yalnız öz yaş bildirişinə və varsa ondan əvvəl öz xətasına istinad edir. Cihazı yadda saxlamaq seçimi ayrıca qalır.

“Etiraf yaz”, hesabın “Mənim” səhifəsi, cihazdakı etiraflar və ayrıca şikayət forması eyni `page-heading` quruluşundan istifadə edir. Başlıq və izah mətni eyni tipoqrafiya və sətir aralığına malikdir. Yazı səhifəsinin anonimlik ikonu izahın ilk sətrinə düzülür. “Mənim”də yazı və çıxış əməliyyatları izahın altındadır. Dörd keçid cari siyahını açır. Dar ekranda keçidlər iki sütuna düzülür. Oxunmamış bildiriş sayı naviqasiyada görünür. Bildiriş ayarları bildiriş siyahısından açılır.

Mobil lentdə kateqoriyalar ayrıca “Mövzular” seçicisindədir. Masaüstündə kateqoriyalar sol sütundadır. Etirafın başlığı və ox işarəsi bir keçiddir. Klaviatura fokusu kartın ətrafında görünür. Tam oxu səhifəsində rəy statistikası birbaşa müzakirə bölməsini açır.

Əsas lentdə hər mövzu keçidinin sonunda say var. Keçidin əlçatan adı mövzunu və etiraf sayını birlikdə bildirir. Uzun ad yeni sətrə keçir. Kateqoriyada ümumi say giriş mətninin altındadır. 1–4 etiraf olduqda eyni hissədə geniş lentə keçid görünür. Nəticəsiz axtarışda uyğun mövzu keçidi və varsa alternativ sözü sınamaq üçün düymə ümumi mövzu siyahısından əvvəldir. Dar ekranda bu seçimlər alt-alta düzülür və JavaScript olmadan işləyir.

Feed sıralaması üç bərabər sütunlu tabdır: Yeni üçün sparkles, Bu həftə üçün calendar, Məşhur etiraflar üçün flame ikonu. İkonlar dekorativdir; tabın tərcümə olunmuş mətn etiketi və `aria-current` semantikası əsasdır.


## 2026-11 · Məzmunu önə çəkən UI qərarları

Dolu mobil lentdə yığcam başlıqdan sonra mövzu seçimi və sıralama ayrıca sətirlərdə görünür. İlk etirafın başlığı və mətni əsas vizual çəkini alır. Masaüstündə mövzular sol sütundadır. Yazıda məxfilik və moderasiya izahı redaktorun üstündədir. Kart parçası üç sətirdən sonra kəsilir. Yazı formasında ilk fokus sırası hekayə mətni, məcburi başlıq, dil, mövzu, sonra daimi açıq paylaşım seçimləridir. Anonimlik barədə izah görünür, istəyə bağlı ad sahəsində autocomplete söndürülüb. Etiraf səhifəsində naviqasiya cığırı kateqoriyanı bir dəfə göstərir. Oxunuş sayğacı hekayədən sonra, dərc olunmuş müəllif davamı əməliyyatlar və rəylərdən qabaq görünür. Bütün dəyişikliklər server HTML və mövcud komponent dəyişənləri ilə işləyir.

### Redaktə və mobil oxu

- 430 CSS px və daha dar ekranda alt menyunun mərkəzi nişanı mətnin üstündədir. Tərcümə öz təbii söz sərhədində bölünür. Mobil idarələrin hədəfi ən azı 44 × 44 CSS px-dir.
- Sayğacın adi dəyişməsi hər düymə basılışında elan edilmir. Limit aşılarkən artıq say sahə ilə əlaqələndirilmiş xətada görünür. Həddə qayıdanda sayğac bərpa olunur. Mətnin özü, kursor və redaktorun geri qaytarma tarixçəsi dəyişmir.
- 390 × 844 ölçüsündə ilkin AZ forması üçün redaktorun yuxarı sərhədi 250 px, göndəriş düyməsininki 1 450 px daxilində qalmalıdır. Böyütmə, açıq bələdçi, əlavə xəta və uzun tərcümə olduqda təbii hündürlük saxlanır. Ad, gözlənti, rəylər və paylaşım qaydaları görünür.
- Eyni ölçülü üç əməliyyatda dəstəyin fonu tünd, paylaşmanın fonu açıq, şikayət düyməsinin fonu şəffafdır. Müzakirə açıqdırsa “Rəy yaz” keçidi tövsiyələrdən əvvəl eyni səhifədəki yeganə əsas rəy sahəsinə aparır.

### Etirafın mənbə qeydi

UI-48 üçün kartda müəllif və tarixdən sonra `story-submission` mətni göstərilir. 760 CSS px və daha dar ekranda mənbə qeydi müəllif, tarix və kateqoriyanın altında ayrıca sətirdə ortalanır. Uzun tərcümələr bir neçə sətrə keçə bilir. Etiraf səhifəsində imza və tarix birlikdə ortalanır. Mənbə qeydi bu blokun altında altıxətli keçiddir. Mobil görünüşdə onun toxunma sahəsi ən azı 44 CSS px hündürlükdədir. Keçidin əlçatan adı görünən ifadə və həmin dildə redaksiya siyasətinin adından ibarətdir. Mənbə qeydi `data-nosnippet` ilə mətn fraqmentindən kənarda saxlanılır.
