# Ekranlar, ortaq lent və yükləmə

## Ortaq lent şablonu

| Sıra | Mobil | Masaüstü |
|---|---|---|
| 1 | Lavbe, cari dilin yumru bayrağı, dil menyusu | Eyni başlıq, mətnli naviqasiya |
| 2 | Yığcam “Mövzular” açılan seçimi, içində bütün 12 kateqoriya | Sol sütunda 12 mövzulu siyahı, sağda oxu lenti |
| 3 | Yeni, Bu həftə və Məşhur etiraflar — fərqli ikonlu, bərabər ölçülü tablar; mobil lentdə tam enli mövzu seçiminin altında ayrıca cərgədə görünür | Eyni tablar oxu lentinin üstündə |
| 4 | Bir sütun etiraf kartları | Geniş ekranda və planşetdə bir oxu sütunu |
| 5 | Nömrəli səhifələmə və mobil alt naviqasiya | Eyni səhifələmə və ümumi alt hissə |

Ana lent Hamısı seçimi ilə açılır. Kateqoriya səhifəsi həmin lentin kateqoriya filtrli görünüşüdür. Dil seçimi, kateqoriya, sıralama və səhifələmə serverdə etibarlı qiymətlər üzrə tətbiq edilir. İlk sorğu hazır HTML qaytarır. İlk renderdə skeletlə mətnin üstü örtülmür.

600 px və aşağıda əsas naviqasiya ekranın altındadır. 600 px-dən geniş və 840 px-dək ekranlarda Oxu/Yaz/Mənim etiketləri yuxarıda qalır, dil seçimində bayraq göstərilir. 840 px-dən geniş ekranda bayraqla yanaşı dilin tam adı görünür. Masaüstü mövzu sütunu 761 px-dən başlayır.

Kateqoriya səhifəsinin başlığı altında seçilmiş mövzunun həmin dildə izahı görünür. Etiraf yazı formasındakı mövzu bələdçisi açıla bilən siyahıdır; JavaScript olmadan da 12 mövzunun adını və sərhədini oxumaq mümkündür.

Hər səhifədə ən çox 12 kart olur. Nömrəli pagination adi HTML linklərindən ibarətdir və JavaScript olmadan işləyir. Geri düyməsi dil, mövzu və sıralamanı saxlayır; oxu mövqeyi brauzerin standart scroll bərpası ilə idarə olunur. [Lent müqaviləsi](../architecture/feed-contract.md) canonical URL, sort və public visibility qaydalarını müəyyən edir.

Yeniləmə cari lent URL-sindəki kateqoriya, sıralama və səhifə nömrəsini saxlayır. Dil seçimi 303 ilə GET səhifəsinə keçir. Yeni dildə lent eyni mövzu və sıralama ilə birinci səhifədən başlayır. Yazı, hüquqi səhifə, axtarış və əsas hesab ekranlarında həmin ekranın seçilmiş dil variantı açılır. Etirafın orijinal dil URL-si sabit qalır və dil seçimi həmin dildəki ana lentə aparır. Axtarış sorğusu POST gövdəsində qalır, dillər arasında ötürülmür.

Başlıq və mətn cihazda saxlama seçimi açıldıqda bu brauzerdə 7 gün saxlanır. Yeniləmə, dil keçidi və formaya sonradan qayıtma zamanı qaralama bərpa olunur. Müddət bitəndə, istifadəçi qaralamanı siləndə, hər iki sahə boşaldılanda və ya uyğun göndəriş tamamlananda qeyd təmizlənir. Sahibi müəyyən edilməyən köhnə qaralama bərpa edilmir. Saxlama xətası, limit aşımı və başqa tabın dəyişiklikləri zamanı son düzgün nüsxə qorunur. Eyni formaya qayıdan keçid redaktora fokus verir. Çıxış dialoqunda təhlükəsiz seçim “Yazmağa davam et”dir. Brauzer geri qayıdanda forma yenidən doldurulmur.

[Wireframe atlası](wireframes.html) mobil və masaüstü ekranların təsdiq edilə bilən düzülüşünü, gözləmə, boş, xəta və oflayn vəziyyətlərini göstərir.

## Vəziyyətlər

| Vəziyyət | Davranış |
|---|---|
| İlk açılış | Tam HTML, real kartlar və daxili linklər |
| Mövzu keçidi | Yeni mövzu adi HTML keçidi ilə açılır. |
| Səhifə keçidi | Nömrəli linklər eyni dil, mövzu və sıralama ilə bütöv HTML səhifəsinə keçir. Atlas kart və skelet ölçüsünü ayrıca nümayiş etdirir. |
| Boş | Cari dildə səbəb və uyğun hərəkət. Başqa dildən etiraf köçürülmür. |
| Xəta | Mövcud kartlar qalır. Yenidən cəhd et, lokal mesaj və status. |
| Oflayn | Mövcud açıq səhifə işlək qaldığı qədər görünür. Yeni naviqasiyada lokallaşdırılmış oflayn görünüş verilir. |
| Son səhifə | Növbəti səhifə idarəsi passiv göstərilir. |

## Digər ekranların quruluşu

- **Ana lent** — Dolu mobil lentdə yığcam başlıqdan sonra mövzu seçimi və sıralama ayrıca cərgələrdədir. Masaüstündə mövzu siyahısı soldadır. Etiraflar hər en üzrə bir sütunda göstərilir. [İlk razılıq bildirişi](design-system.md) oxumağa mane olmadan toplu və fərdi seçim təklif edir.
- **Etiraf:** mövzu, başlıq, müəllif adı, tam mətn, Sonra nə oldu və oxu hərəkətləri. Rəylərə bir səviyyədə cavab vermək və səhifənin altında rəy yazmaq mümkündür. İcma şikayəti və hüquqi bildiriş konkret etiraf və ya rəy hədəfinə bağlanır. Sahibin gizlətməyə etirazı yalnız özəl status səhifəsində görünür. Sonra eyni dildən etiraf təklif olunur.
- **Yaz və rəy:** Etiraf formasında moderator baxışı və açıq dərc qaydası mətn sahəsindən əvvəl izah edilir. Mətn sahəsindən sonra məcburi başlıq və mövzu seçimi gəlir. Paylaşım seçimləri və istəyə bağlı açıq ad sahəsi birbaşa görünür. Forma xətası müvafiq sahənin yanında göstərilir.
- **Göndəriş və bərpa:** bərpa kodunun ayrıca görünüşü, kopyalama və Mənim bölməsinə keçid. URL-də və açıq keşdə kod yoxdur.
- **Mənim:** Sessiyaya və ya yadda saxlanmış cihaza aid etiraflar, rəylər, mövcud qaralamaya keçid, kodla bərpa və cihazı unutma. Əvvəlki hesab sahibinin yazısı qalıbsa ayrıca [keçid](../architecture/reader-retirement.md) göstərilir. Oxucu qeydiyyatı və giriş yoxdur.
- **Bu cihazdakı etiraflar:** Qonaq boş siyahıdan birbaşa yeni etiraf yaza bilər. Saxlanmış etirafın başlığı onun vəziyyət səhifəsinə aparır və cari status kartda göstərilir. Hesab keçidləri siyahıdan ayrıdır. “Bu cihazı unut” əməliyyatından əvvəl onun izahı açıla bilir.
- **Dil seçici:** header-də seçilmiş dilin bayrağı və native adı tam yazılır; qısa locale kodu göstərilmir. Mobil enlərdə yalnız bayraq görünür, native ad screen reader üçün əlçatan qalır. Açılan menyuda axtarış, yumru bayraq, native adın altında ingiliscə ad və seçilmiş dil işarəsi var. Mənbə [dil reyestri](../localization.md). JavaScript olmadan dil linkləri açılır.
- **Heyət paneli** — Etiraflar, rəylər, şikayətlər və etirazlar üçün ayrı növbələr var. Hüquqi və təcili qruplar önə çıxır. Qalanlar ən köhnə gözləyənlə başlayır. “Yayımlanmış etiraflar” siyahısında ən son dərc olunan yazı birinci görünür. Hər siyahı yalnız icazəli dillərdəki yazıları göstərir.
- **Hüquqi, 404/410, oflayn:** ortaq başlıq və tipoqrafiya, lokallaşdırılmış mesaj, əsas dil lentinə link.


Etiraf detail-də breadcrumb kateqoriyanı göstərdiyi üçün başlıq sahəsində kateqoriya təkrarlanmır. Müəllif və oxunaqlı yerli tarix yığcam meta sətrindədir; oxunuş göstəricisi hekayədən sonra qalır. Təsdiqlənmiş müəllif davamı mövcud olduqda, dəstək və şərhlərdən əvvəl verilir.

## Vahid görünüş

Başlıq, mətn, forma, düymə və kart ölçüləri vahid dizayn sisteminə tabedir. Gündüz krem rəngli kağız və gül qurusu, gecə tünd bənövşəyi və şaftalı çalarları tətbiq edilir. Lentdə və etiraf başlığında kağız lent, səhifə başlıqlarında əlyazma, seçilmiş mövzuda karandaş izi var. Uzun mətnlər oxunaqlı kitab şrifti ilə verilir.

Seçilmiş sıralama alt xətlə vurğulanır. Müəllif kodu, tarix, mənzərə nişanı və mövzu keçidi kartın yuxarısında, oxu keçidinin oxu və fəaliyyət sayı isə aşağısındadır. Etiraf səhifəsində oxunuş sayı mətnin altında oxu istiqamətinin son kənarına düzülür, əməliyyatlar bərabər ölçülü qalır. Yazı formasında simvol sayğacı sabit enli rəqəmlərdən istifadə edir və açıq paylaşım seçimləri ayrıca səthdə qruplaşır.

Lent, axtarış nəticələri və dəstəklənən etiraflar eyni kartı istifadə edir. Başlıqla ox işarəsi eyni keçiddir. Kartın mövzu keçidi ayrıca işləyir. Klaviatura ilə keçdikdə fokus halqası görünür.

### İkinci dərəcəli ekranlar

Etiraf formasında mətn sahələri və seçimlər eyni səth, künc və sərhəddən istifadə edir. Açılan seçim siyahısı brauzerin və cihazın öz idarəsi ilə işləyir. Checkbox sətirləri bütövlükdə toxunula bilir və seçili vəziyyəti göstərir.

Yaş təsdiqində paylaşım qaydaları cari dildə dialoqda açılır. JavaScript söndürüləndə keçid icma qaydaları səhifəsinə aparır.

Axtarış sahəsi və düymə yan-yana yerləşir. İlk açılışda axtarış nümunələri və mövzu keçidləri görünür. Göndərişdən sonra sorğu və mövzu seçimi formada qalır, nəticə sayı göstərilir və başlıq uyğunluğu əvvəl gəlir. Uyğun ifadə etirafın mətnindədirsə, həmin hissə kontekstlə göstərilir və ifadə vurğulanır. Uyğun etiraf yoxdursa sorğunu dəyişmək üçün qısa ipucu və mövzu keçidləri görünür. JavaScript ilə nəticələr cari səhifədə yenilənir, geri düyməsi POST cavabını təkrar tələb etmir. Brauzer əvvəlki görünüşü saxlamayıbsa geri qayıdanda yeni axtarış forması açılır. Sorğu brauzerin URL və ya ayrıca yaddaşına yazılmır. Hesab, cihaz və moderasiya qeydləri eyni kart ölçüləri və başlıq üslubundan istifadə edir. Moderasiya filtrləri dar ekranda yeni sətrə keçir və cari filtr seçilir. Forma xətası sahə izahında, status isə ikon və mətnlə görünür. Dialoq başlıqları, hüquqi mətn, 404 və oflayn görünüş eyni başlıq ritmini izləyir. Səhifələmə idarələrinin hündürlüyü ən az 44 CSS piksel qalır.

Axtarış, şikayət, hesab, moderasiya və 404 başlıqları eyni tipoqrafik qaydaya tabedir. Hüquqi səhifələrdə abzaslar aralıdır. Şikayət və etiraz qərarlarında uzun düymələr dar ekranda yeni sətrə keçir. Köməkçi mətni olan səhv sahənin sərhədi xəbərdarlıq rəngini saxlayır. İlk mobil ziyarətdə oxunuş ölçümünün hər iki seçimi eyni enli sahələrə yerləşir.

## Şəxsi səhifələr və nəticələr

- Hesaba giriş, parol və bərpa ekranlarında “Mənim” bölməsi aktivdir. Rəyin ayrıca yazı səhifəsi oxu bölməsinə aiddir. Rəyin gözləyən və ya rədd edilmiş versiyasının vəziyyəti cari dildə göstərilir. Geri çəkilə bilməyən rəy üçün bu əməl təklif edilmir.
- Şikayət forması rəy üçün rəyçinin açıq kodunu, etiraf üçün başlığı göstərir. Formanı dialoqda və ayrıca səhifədə yoxla. Şikayət göndərdikdən sonra keçid müvafiq etirafa, rəy göndərdikdən sonra müzakirəyə qaytarır. Təsdiq səhifəsində kuki seçimi göndərişi təkrarlamamalıdır. Parol keçidinin tokeni geri dönüş sahəsinə yazılmır.
- 4xx ekranı nömrəni, qısa izahı və etiraflara qayıdışı göstərir. Silinmiş etiraf 410 cavabını saxlayır. 5xx səhifəsi sessiyadan, bazadan və frontend yığımından asılı olmadan açılır. Hər iki halda istisnanın daxili mətni göstərilmir və səhifə indekslənmir. Oflayn görünüş lokal mətnlə, lələk nişanı və yenidən cəhd düyməsi ilə işləyir.

## Heyət paneli

Hesab və rol başlıqda görünür. Masaüstündə bölmə qrupları sol sütunda, iş sahəsi sağda qalır. Dar ekranda eyni HTML keçidləri “Heyət menyusu” vasitəsilə açılır. Seçilmiş bölmənin ikonu səhifənin başlığında həmişə görünür. Menyu klik və fokus üçün animasiya gözlətmir. Panel gündüz və gecə seçimini qoruyur. Rənglər, başlıqlar və idarələr heyət üçün ayrıca hazırlanıb. Növbə, şikayət və etiraz kartları eyni metadata, başlıq və əməliyyat sırasından istifadə edir. Açıq işdə geri keçid başlığın əməliyyat hissəsindədir. Siyahıya qayıdanda filtr və səhifə, növbədə isə əvvəlki sətrin fokusu da qorunur. Qərar ayrıca paneldə verilir. Bağlı şikayət və etirazda yekun status görünür. Filtr və yazı formalarının ölçü qaydası [dizayn sistemində](design-system.md) müəyyən edilir.

### Redaktə zamanı çıxış və şəbəkə xətası

Cari “Yaz” keçidi yeni sorğu yaratmır. Daxili keçid və dil seçimi zamanı uğurla saxlanmış vəziyyətlə fərq, saxlanmayan ad, planlama vaxtı və ya saxlama xətası varsa bir dəfə seçim verilir. Yeni tab, səhifədaxili keçid, qayda dialoqu və rəng rejimi xəbərdarlıq yaratmır. JS söndürüləndə daxili keçid işləyir, fərdi çıxış dialoqu və avtomatik saxlama mövcud deyil. Mobil brauzeri bağlayanda sistem xəbərdarlığına zəmanət yoxdur.

Qonağın JS ilə göndərişində şəbəkə kəsiləndə, cavab tanınmayanda və ya server xətasında mətn formada qalır. Təkrar cəhd eyni göndəriş açarını istifadə edir. Serverdən gələn uyğun qəbul nişanı və həmin tabın gözləyən qeydi üst-üstə düşəndə yalnız həmin qaralama silinir. Saxlama seçimi söndürüldükdə redaktordakı yazı qalır. Rəy, cavab və davam üçün düzəldilə bilən 422 xətasında şəxsi forma yalnız həmin sorğunun mətnini və aidiyyəti seçimləri qaytarır.
