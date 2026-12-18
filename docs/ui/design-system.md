# Dizayn sistemi

Vahid Blade komponentləri ictimai sayt, hesab, admin, hüquqi və xəta səhifələrində tətbiq olunur. Mərkəzi CSS dəyişənləri rəng, boşluq, tipoqrafiya, toxunma sahəsi, fokus və keçid vaxtlarını idarə edir. Dil mətnləri komponentə parametr kimi gəlir.

## Lavbe wordmark-ı

Header-də istifadəçinin verdiyi lələk və “Lavbe” söz nişanı birlikdə tam vektor SVG kimi göstərilir. Əsas rəng `--brand-logo-color`, çəhrayı ürək vurğusu `--brand-accent-color` CSS dəyişənidir; gündüz/gecə rejimi uyğun rəng seçir və hər ikisi istənilən CSS rəngi ilə əvəz oluna bilər. Lələyin eyni konturu ayrıca `public/icons/lavbe-feather.svg` favicon-udur; raster ehtiyatı da həmin SVG-dən yaradılır. SVG-lərdə base64 və ya raster şəkil yoxdur.

## Rəng və rejim

| Rol | Gündüz | Gecə |
|---|---|---|
| Fon | `#F4E8DA` | `#211917` |
| Səth | `#FFF5E9` | `#2D221F` |
| Yuxarı səth | `#FFFBF5` | `#382A27` |
| Əsas mətn | `#322321` | `#FFF0E2` |
| Köməkçi mətn | `#6C514A` | `#D6BCB1` |
| Əsas düymə | `#813D4B` | `#F4B598` |
| Düymə yazısı | `#FFF9F6` | `#402723` |
| Sahə sərhədi | `#95706B` | `#A48073` |

Gündüz oxu səthi isti fil sümüyü, fon açıq qum, başlıq isə gavalı mürəkkəbi rəngindədir. Gecədə şabalıdı fonu, açıq mətn və şaftalı vurğusu işlənir. Oxucu və heyət səhifələri ortaq palitra, 3 rem əsas idarə ölçüsü, sahə radiusu və kağız səthindən istifadə edir.

- Wilms və Oberfeld 62 iştirakçı ilə rəngin tonu, doyumluluğu və parlaqlığını ayrı ölçüblər. Daha doymuş və parlaq stimullar daha yüksək emosional oyanıqlıqla əlaqələnib. Sayt üçün buradan çıxarılan dizayn qərarı böyük oxu səthlərində rəngi yumşaq, əsas əməliyyatlarda isə daha aydın saxlamaqdır. [Təcrübə](https://doi.org/10.1007/s00426-017-0880-8)
- 30 ölkədə 4 598 iştirakçı ilə aparılan tədqiqat ortaq rəng assosiasiyaları və dilə, coğrafiyaya görə fərqlər tapıb. 128 illik ədəbiyyatın sistematik icmalı assosiasiyanın konkret mühitdə hiss edilən emosiyaya birbaşa çevrilməsinin açıq sual olduğunu göstərir. İsti palitranın Lavbe oxucularında rahatlıq hissini artırması bu mənbələrlə ölçülməyib. [Ölkələrarası tədqiqat](https://www.psychologicalscience.org/journals/psychological-science/0956797620948810/) · [Sistematik icmal](https://doi.org/10.3758/s13423-024-02615-z)
- Mətn kontrastı ayrıca ölçülür. Mətn üzərində xəta tapma təcrübələrində tünd mətnin açıq fonda oxunması daha yaxşı nəticə verib. Gündüz rejimi bu düzülüşdən, gecə isə tünd fonda yüksək kontrastlı açıq mətndən istifadə edir. [Buchner və Baumgartner](https://pubmed.ncbi.nlm.nih.gov/17510822/)

Üç əsas səth üzrə minimum kontrast gündüz və gecə rejimlərində əsas mətn üçün 12.45:1 və 12.31:1, köməkçi mətn üçün 5.97:1 və 7.65:1, sahə sərhədi üçün 3.62:1 və 3.87:1-dir. Əsas düymənin yazısı gündüz 7.45:1, gecə 7.77:1-dir. [WCAG 2.2 kontrast meyarları](https://www.w3.org/TR/WCAG22/#contrast-minimum)

Sistem rejimi ilkin seçimdir. Gündüz və Gecə brauzerdə yadda qalır. İlk görüntüdə uyğun rəng tətbiq edilir. Fokus göstəricisi və statusun yazısı rəngdən ayrıca görünür. Əsas toxunma sahələri üçün 44 × 44 CSS px dizayn hədəfi, reflow üçün 320 CSS px sınaq eni tətbiq olunur. [WCAG 2.2](https://www.w3.org/TR/WCAG22/) · [Reflow meyarı](https://www.w3.org/WAI/WCAG22/Understanding/reflow)

## Oxu təcrübəsi

- Ana səhifədə başlıq və yerli dəftər fotosu bütün lentin enində yan-yana yerləşir. Geniş ekranda kartlar solda iki sütun, mövzu naviqasiyası sağda bir sütundur. İlkin vizual təəssürat araşdırmasında həm vizual mürəkkəblik, həm də səhifə quruluşunun gözləntilərə uyğunluğu nəticəyə təsir edib. [Tuch və həmmüəllifləri](https://research.google/pubs/the-role-of-visual-complexity-and-prototypicality-regarding-first-impression-of-websites-working-towards-understanding-aesthetic-judgments/)
- Dar ekranda etiraflar incə xətlə ayrılan eyni oxu səthindədir. Mövzu və tarix başlığın üstündə, müəllif və statistika kartın sonunda yerləşir. Başlıqlar və tam hekayə mətni Source Serif 4, lentin qısa parçaları və idarələr sistem sans-serif şriftindən istifadə edir. Tam mətn maksimum 65 `ch` enində və serverin yaratdığı abzaslarla göstərilir. Yapon və koreya işarələri üçün uyğun yerli şriftlər işlənir. [Başlıqlar üzrə göz izləmə araşdırması](https://www.nngroup.com/articles/layer-cake-pattern-scanning/) · [Source Serif 4](https://adobe-fonts.github.io/source-serif/)
- İlk razılıq bildirişi lentdə ikinci etirafdan sonra, lent boşdursa boş vəziyyətdən sonra görünür. Bir etiraf varsa bildiriş həmin kartın ardınca gəlir. Digər oxucu səhifələrində səhifənin məzmunu ilə footer arasındadır. İki seçim eyni ölçü və üslubdadır, mətn məlumatın məqsədini və müddətini deyir, kuki bildirişini cari dildə açır. Yazı formasında moderator baxışı, açıq dərc və axtarışda görünmə ehtimalı mətn sahəsindən əvvəl izah olunur. [Şəffaflıq və seçim prinsipləri](https://www.samhsa.gov/mental-health/trauma-violence/trauma-informed-approaches-programs)

## Ana səhifə fotosu

`resources/images/lavbe-notebook.webp` daxili ImageGen aləti ilə yaradılıb. Vite faylı versiyalayır. Foto dekorativdir, əsas başlıq və alt mətn server HTML-dədir.

```text
Photorealistic natural editorial still life for Lavbe, an anonymous literary reading website. Landscape composition, intended to be cropped as a shallow banner with the subject on the right and a quiet left edge. Late-afternoon sunlight falls diagonally across a deep warm terracotta-plum desk. On the right, an opened cream notebook with blank slightly uneven pages and a single dark fountain pen rest near a translucent curtain edge. Close, tactile, intimate, art-directed literary magazine photography with true materials, muted chestnut, apricot and warm ivory, deep soft shadows and fine analog grain. Strong simple silhouette at thumbnail size. A quiet domestic moment. No person or hands, no visible writing, no typography, no logo, no watermark, no extra decor.
```

## Komponentlər

Sabit başlıq və mobil alt naviqasiya klaviatura fokusu üçün görünən sahəni müəyyən edir. Link və forma idarəsi fokus alanda görünən sahəyə gətirilir. Ayrıca sürüşən dialoqlar öz fokus qaydasını istifadə edir. 601–760 px enində başlıqdakı üç naviqasiya keçidi bərabər en alır və ikon mətndən yuxarıda görünür.

Cari dil ayrıca sərhədlə seçilir və fokus sətir daxilində görünür. Fokus paneldən çıxanda panel bağlanır. Dar ekranda etiraf əməliyyatlarının ikonları mətndən yuxarıda, dəstək sayı isə ürəyin yanında göstərilir. Əl ilə kopyalanan paylaşım linki əməliyyat sırasının altındakı tam enli sahədə görünür. Rəy bölməsinin başlığı digər oxu bölmələri ilə eyni serif pillədən istifadə edir. Mobil yazı formasında mətn sahəsinin ilkin hündürlüyü viewport-a uyğunlaşdırılır. İstifadəçi sahəni böyüdə və tam mətn həddinə qədər yaza bilər.

Moderator iş sahəsi ictimai yazı formasının dar sütunundan ayrılır. Desktop-da solda sabit bölmə naviqasiyası, sağda geniş növbə və iki sütunlu məzmun/qərar sahəsi var; telefonda cari bölməni göstərən native açılan menyu və alt-alta formalar işləyir. Səlahiyyətlər axtarış və mövcud grant siyahısına ayrılır. Eyni rəng tokenləri, serif başlıq, sans-serif idarə, fokus konturu və 44 px toxunma sahəsi saxlanır. Şəxsi moderator səthində oxucu razılığı banner-i və oxucu footer-i göstərilmir.

Toplu yayımda paket planı və hazır CSV idxalı eyni önbaxış formasından açılır. Planlayıcı çoxseçimli dil və kateqoriya siyahıları, sərbəst say xanası, bölgü cədvəlləri, köçürülə bilən prompt və CSV nümunəsi göstərir. Say və seçimlər dəyişəndə nəticələr dərhal yenilənir. İlkin plan, nümunə və prompt JavaScript olmadan oxuna bilir. “Planı yenilə” düyməsi yeni seçimləri serverdə hesablayır. Bu halda açıq mobil heyət menyusu forma sahələrinin üzərini örtmədən səhifənin axınında qalır. Xətalı paketin sətrə və ya cütə aid səbəbləri göstərilir. Önbaxışda gözlənilən və faktiki bölgü birlikdə görünür.

Heyət iş sahəsinin növbə səhifəsində təsdiq gözləyən etiraf, təcili şikayət, bütün açıq şikayət və etiraz sayı görünür. Göstəricilər yalnız hesabın icazəli dillərini əhatə edir. Başlıq axtarışı POST gövdəsində qalır. Dil, vəziyyət və iş təyinatı ortaq formadadır; dar ekranda forma açılan sahədədir ki, növbə siyahısı daha tez görünsün. Masthead yerli dil və tema idarəsini, menyu isə baxış, yayım və admin ayarlarını saxlayır.

Sol menyuda hesab və rol kartı, qrup ayırıcıları, ikonlu keçidlər və cari bölmənin ayrıca nişanı var. Hündürlüyü məhdud masaüstü pəncərədə menyunun keçid hissəsi sürüşür və çıxış düyməsi görünür. Masaüstü və mobil eyni HTML naviqasiyasından istifadə edir. Mobil menyu brauzerin native idarəsi ilə açılır. Escape menyunu bağlayıb fokusu açan idarəyə qaytarır. Hover, klik və fokus animasiya gecikməsi yaratmır. Növbə, şikayət və etiraz kartları ortaq Blade komponentindən gəlir. Əməliyyat kartın sonunda, aid məlumatlar başlığın üstündədir. Baxış detalında geri keçid, qərar kartında aydın bölmə başlığı, giriş və MFA ekranlarında isə ortaq başlıq bloku var.

Heyət panelində səhifə fonu və üst başlığın səthi oxucu saytı ilə eynidir. Yan menyu, kartlar, formalar və açılan mobil menyu gündüz krem, gecə şabalıdı səthləri üçün ortaq rəng dəyişənlərini istifadə edir. Aktiv keçid saytın seçili vəziyyət fonunu, fokus isə ortaq vurğu rəngini alır.

Masaüstündə siçanla idarə olunan görünüşdə yan menyunun keçidləri 2.35 rem hündürlükdədir. Hesab kartı, qrup ayırıcıları və çıxış hissəsinin boşluqları eyni sıxlığa uyğundur. Bölmə başlıqları və menyu keçidləri eyni şrift ölçüsündən istifadə edir. Başlıqlar qalın, keçidlər isə adi çəkidədir. Aktiv keçidi fon, sərhəd və ikon göstərir. Mobil menyu və iri toxunma hədəfləri eyni quruluşu saxlayır. Hesabım bölməsində ad, e-poçt və şifrə üçün ayrı formalar var; şifrə və kod validasiyası aid sahədə görünür.

Etiraf yazma bölməsi oxucu formasının eyni Blade hissəsini iş sahəsində göstərir. Form panelin eninə uyğunlaşır və mətn sahəsi başlanğıcda görünür; səlahiyyətli heyətin göndərişi audit və outbox ilə birbaşa yayımlanır. Moderatora ayrıca mətn limitləri tətbiq olunmur.

760 px-dək mövzu seçimi tam enli ayrıca cərgədədir. Açıq siyahı səhifə ilə birlikdə sürüşür və Escape fokusu seçiciyə qaytarır. Sıralama üç bərabər sütunda görünür. Uzun kateqoriya adı və tarix kartın yuxarısında eyni sətirdən başlayır.

- Başlıq, mobil Oxu/Yaz/Mənim naviqasiyası, masaüstü naviqasiya, düymə, sahə, dialoq, mövzu seçimi, status, bildiriş, kart, skelet, səhifələmə və oflayn ekran.
- Kart hiyerarxiyası: mövzu, unikallaşdırılmış başlıq, təsdiqlənmiş mətndən qısa parça, lazım olduqda Davamı gəldi. Skeleton eyni kart komponentinin geometriyasından istifadə edir.
- 12 kateqoriyanın hər birinin mövzuya uyğun, unikal Lucide SVG-si var. İkon adın yanında həm kateqoriya naviqasiyasında, həm lent kartlarında göstərilir; ikon dekorativdir və mətn etiketi linkin əlçatan adını təmin edir. Yazı formasındakı açıla bilən mövzu bələdçisi adla yanaşı sərhəd izahını göstərir. Kateqoriyanın sabit açarları və ikon xəritəsi [lokalizasiya xəritəsində](../localization.md#kateqoriyaların-sabit-xəritəsi) saxlanır.
- Sıralama parametrsiz ana lent və ayrıca ikonu olmayan səhifələr Lavbe lələyindən istifadə edir. Ana lentdə sıralama birbaşa seçildikdə brauzer tabında həmin seçimin ikonu görünür. Kateqoriya və etiraf səhifələri kateqoriya ikonunu paylaşır. Axtarış, yazı, dəstək, hesabın ayrıca bölmələri və moderasiya ekranlarında favicon mövcud bölmə ikonudur. Brauzerə yerli Lucide SVG-si və həmin vektordan alınmış 32 × 32 px PNG verilir. Ana ekrana əlavə etmə ikonu Lavbe lələyidir.
- Kateqoriya adları lentdə, seçicidə və kateqoriya başlığında normal şrift qalınlığındadır. Mövzu seçicisində “Hamısı” qalın yazılır. Yazı formasındakı mövzu bələdçisində kateqoriya adı qalın, izah adi şriftlə göstərilir. Cari seçim fon və rənglə göstərilir.
- Lucide ikonları yerli SVG dəsti kimi verilir. Yalnız istifadə olunan ikonları saxla, dəstin lisenziya bildirişlərini əlavə et. Etiketli ikonlar dekorativ sayılır, tək ikonlu düymənin əlçatan adı var. Bayraqlar eyni ölçüdə yerli yumru SVG-lərdir, dil etiketi yanında qalır.
- Dialoqlar fokusun geri qaytarılmasını, Escape ilə bağlanmanı və klaviatura idarəsini dəstəkləyir. Yazı formasındakı paylaşım qaydaları dialoqu ayrıca icma səhifəsi ilə eyni mətni göstərir və uzun mətn pəncərənin içində sürüşür. Təbii düymə və link semantikası qorunur. Azaldılmış hərəkətdə skelet və keçidlər sabitdir.
- Görünüş və hərəkət istifadəçini həssas detal yazmağa sövq etmir. Reklam sahəsi heç bir sistem düyməsinə bənzəmir.

Performans büdcəsi ilkin mobil oxu səhifəsi üçün sıxılmış birinci tərəf CSS ≤35 KB, JS ≤25 KB. Reklam və razılıq skriptləri ayrıca ölçülür.

İstinadlar: [Lucide lisenziyası](https://lucide.dev/license) · [WCAG 2.2](https://www.w3.org/TR/WCAG22/) · [rəng və mədəniyyət araşdırması](https://doi.org/10.1177/0956797620948810)

Oxu lentində axtarış başlığın yanında, mövzular və sıralama isə kartlardan əvvəl yerləşir. Boş lentdən yazı formasına birbaşa keçid var. Dil paneli açılarkən fokus axtarışa keçir. Escape paneli bağlayır və fokusu dil seçiminə qaytarır.

Ortaq naviqasiya etiketləri, dil axtarışı, əsas məzmuna keçid və rejim düyməsinin əlçatan adları 17 dildə navigation.php mənbəyindən alınır. Rejim dəyişəndə JavaScript əlçatan adı həmin dildə yeniləyir.

Lokal məzmun baxışı üçün `php artisan db:seed --class=AzerbaijaniDemoConfessionSeeder` əmri sabit 12 kateqoriyanın hərəsinə ən azı iki Azərbaycan dilində uydurma etiraf əlavə edir. Köhnə yas hekayələri yeni `life-changes` mövzusunda qalır; həmin kateqoriyada dörd uyğun nümunə olur. Valideynlik üçün iki yeni hekayə əlavə edilir. Əmr yalnız local mühitdə işləyir, təkrar icra dublikat yaratmır. Hər nümunənin açıq pointer-i öz approved revision-ına bağlanır. Seeder ayrıca çağırılır və `DatabaseSeeder`-ə qoşulmur.

Lent kartında unikal oxunuş göstəricisi müəllif adının qarşısında, alt footer-in sağ kənarında yerləşir; dar ekranda footer sətirə keçir. Etiraf detail-ində müəllif, tarix və unikal oxunuş sayı köməkçi metadata sətrindədir. Oxunuş göstəricisi ayrıca göz ikonu daşıyır. Şikayət keçidləri mətn kartının sonunda, dəstək və izləmə əməliyyatları aşağıdakı ortaq sırada yerləşir. Rəy və davam formaları ortaq sahə, checkbox və düymə üslubundan istifadə edir.

Ortaq palitra isti krem səthi ilə gavalı vurğusunu, gecə rejimində şabalıdı fon və şaftalı vurğusunu birləşdirir. İnterfeys idarələri sans-serif, lent və detail hekayə başlıqları editorial serif tipoqrafiyasındadır. Lent kartında kateqoriya və tarix yuxarıda, müəllif və unikal oxunuş isə alt footer-in sol və sağında görünür.

Dil seçiminin hər sətrində flag-icons dəstindən yerli SVG bayraq, native ad və onun altında ingiliscə ad göstərilir. Seçilmiş dil işarələnir. Dəstin mənbə commit-i və MIT lisenziyası public/icons/flags qovluğunda saxlanır.

Hesab formalarında hər etiket konkret input ID-sinə bağlıdır. Validasiya xətası sahənin altında göstərilir və aria-describedby ilə həmin sahəyə bağlanır. Checkbox elementləri adi mətn inputunun tam en və minimum hündürlük qaydasından ayrıca ölçülənir.

Eyni etiket və xəta əlaqələri yazı, şikayət, etiraz, bərpa və moderasiya formalarında da tətbiq olunur. Moderator icazələrinin ləğvində hər səbəb sahəsinin ID-si grant ID-sinə görə unikaldır. HTML sınaqları ictimai formalarda etiket hədəflərini, təkrarlanan ID-ləri və aria-describedby istinadlarını yoxlayır.

Admin və moderator iş sahəsində formalar, giriş və MFA eyni ölçü qaydasından istifadə edir. Standart mətn və seçim sahələri, düymələr və səhifələmə idarələrinin ortaq hündürlüyü 3 rem-dir (standart şrift ölçüsündə 48 CSS px). Növbə filtrində masaüstündə bütün idarələr eyni en və alt xəttdən istifadə edir. Mobil görünüşdə axtarış tam enli cərgədədir, seçimlər və filtr düyməsi isə bərabər sütunlara yerləşir. Başlığın iki yayım düyməsi bərabər ölçüdədir. Düymələr üçün qısa yerli etiketlər işlədilir, bölmənin tam adı səhifə başlığında saxlanır. Etiketlər, kənar radiusu, üfüqi boşluq və panelin daxili boşluğu ortaq CSS dəyişənlərindən gəlir. Uzun düymə mətnləri sətirə bölünür, qərar cütləri dar ekranda alt-alta düzülür. Xətalı sahə qırmızı kənarı saxlayır, klaviatura fokusu ayrıca konturla görünür. Adi, əsas və təhlükəli əməliyyatlar ortaq palitranın status rəngləri ilə seçilir.

404, dialoq, yüklənmə və footer mətnləri də cari locale ilə render olunur. Bu UI mətnləri 17 dilin cari runtime paketlərindən götürülüb. Məhsul sahibinin yekun dil baxışı 22 noyabr 2026-da tamamlanıb.

Yazı formasında cihazda qaralama saxlama seçimi və “Qaralamanı sil” düyməsi yanaşıdır. Ortaq cihaz barədə qeyd onların altında göstərilir. Uzun etiketlər dar ekranda öz xanasında sətirə keçir.

Saytın footer-i solda ürək vurğulu Lavbe wordmark-ını, sağda isə altı hüquqi/məlumat keçidini göstərir. 64rem-dən başlayaraq altı keçid eyni şəbəkə sırasındadır. 600 px-dən geniş aralıq ölçülərdə keçidlər üç sütun və iki sıraya bölünür. Operator məlumatı səhifəsi ayrıca URL-dən əlçatandır, footer-də göstərilmir. Əlçatan adlı naviqasiya, altxətli keçidlər, 44 px hündürlük, görünən fokus və cari səhifə üçün `aria-current="page"` saxlanır. Link mətnləri yığcam 0.75rem ölçüdədir. 600 px və aşağıda keçidlər wordmark-ın altında iki sütun və üç sıraya bölünür. Uzun tərcümə yalnız öz xanasında sətirə keçir; sabit mobil naviqasiya üçün alt boşluq qalır. Footer-də ayrıca slogan/signature sətri yoxdur.

Saytın vahid görünüşü başlıq, mətn, forma, kart və düymələr üçün ortaq ölçü pilləsindən istifadə edir. Etiraf, tövsiyə, rəy və forma səthlərində fokus eyni gavalı və şaftalı vurğularını alır. Kiçik ekran, klaviatura, gündüz/gecə və `prefers-reduced-motion` bütün oxucu axınlarında nəzərə alınır.

“Etiraf yaz”, hesabın “Mənim” səhifəsi, cihazdakı etiraflar və ayrıca şikayət forması eyni `page-heading` quruluşundan istifadə edir. Başlıq və izah mətni eyni tipoqrafiya və sətir aralığına malikdir. Yazı səhifəsinin anonimlik ikonu izahın ilk sətrinə düzülür. “Mənim”də yazı və çıxış əməliyyatları izahın altındadır. Dörd keçid cari siyahını açır. Dar ekranda keçidlər iki sütuna düzülür. Oxunmamış bildiriş sayı naviqasiyada görünür. Bildiriş ayarları bildiriş siyahısından açılır.

Mobil lentdə kateqoriyalar ayrıca “Mövzular” seçicisindədir. Masaüstündə kateqoriyalar yığcam sağ sütundadır. Etirafın başlığı və ox işarəsi bir keçiddir. Keçid hover və fokusda altxətt alır. Tam oxu səhifəsində rəy statistikası birbaşa müzakirə bölməsini açır.

Feed sıralaması üç bərabər sütunlu tabdır: Yeni üçün sparkles, Bu həftə üçün calendar, Məşhur etiraflar üçün flame ikonu. İkonlar dekorativdir; tabın tərcümə olunmuş mətn etiketi və `aria-current` semantikası əsasdır.


## 2026-11 · Məzmunu önə çəkən UI qərarları

Dolu mobil lentdə yığcam başlıqdan sonra mövzu seçimi və sıralama ayrıca sətirlərdə görünür. İlk etirafın başlığı və mətni əsas vizual çəkini alır. Masaüstündə mövzular sağ sütundadır. Yazıda məxfilik və moderasiya izahı solda, mətn sahəsi sağdadır. Kart parçası üç sətirdən sonra kəsilir. Yazı formasında ilk fokus sırası hekayə mətni, məcburi başlıq, mövzu, sonra daimi açıq paylaşım seçimləridir. Anonimlik barədə izah görünür, istəyə bağlı ad sahəsində autocomplete söndürülüb. Etiraf səhifəsində naviqasiya cığırı kateqoriyanı bir dəfə göstərir. Oxunuş sayğacı hekayədən sonra, dərc olunmuş müəllif davamı əməliyyatlar və rəylərdən qabaq görünür. Bütün dəyişikliklər server HTML və mövcud komponent dəyişənləri ilə işləyir.
