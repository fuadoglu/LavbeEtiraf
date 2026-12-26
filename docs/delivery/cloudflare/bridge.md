# CF-11 · Worker-də qəbul edilmiş yazıların lokal geri dönüş sınağı

[Əsas keçid məşqini](migration.md) tamamlayan bu sınaq yerli Miniflare mühitində HTTP vasitəsilə qəbul edilmiş sintetik yazıları yeni, şəbəkəsiz MariaDB-də Laravel sxeminə qaytarır. İstehsal məlumatı, host və ya ixrac faylı qəbul etmir. Bu sınağın keçməsi canlı keçidə icazə vermir.

## İşə salmaq

Təmiz checkout-da Laravel asılılıqlarını və saytın yığımını hazırla. PHP üçün `pdo_mysql`, MariaDB server və klienti, Node 24 və `cloudflare` qovluğunun lock asılılıqları lazımdır. Layihənin kökündə `.env` və ya `.env.testing` aşkar edildikdə sınaq dayanır.

```sh
cd cloudflare
npm run build
python3 -B scripts/bridge/drill.py
```

Sınaq Worker-ə yalnız lokal sorğular göndərir. Miniflare-dən xaricə bütün sorğular bloklanır. MariaDB üçün təsadüfi qovluqda yalnız prosesə aid soket açılır. Hər iki tərəfdə ortaq, müvəqqəti sınaq açarı istifadə olunur. Mətnlər, bərpa kodları və həşlər alt proseslər arasında anonim kanaldan keçir. Çıxışda yalnız sınaq mərhələsi, saylar və vaxtlar göstərilir.

## Yoxlanan davranış

1. MariaDB-də 17 dildə əvvəlki sintetik yazılar və əvvəlcədən səlahiyyət verilmiş bir baxışçı mövcuddur. Worker-də həmin sınaq baxışçısı şifrə və ikinci amillə daxil olur. Səlahiyyətlər bazadan götürülür.
2. İki qonaq formadan etiraf göndərir. Birinci mətn üçün moderator düzəliş istəyir. Başqa brauzer dəyişiklik edə bilmir. Sahibi yeni versiyanı göndərir, moderator onu təsdiqləyir. İlk göndəriş və təsdiq təkrarlananda ikinci yazı yaranmır. Digər etiraf və yeni bir rəy gözləmədə qalır.
3. Sınaq yazıları dayandırır. Ard-arda iki oxunuşda cədvəllərin tərkibi uyğun gəlməlidir. Xarici açarlar, aidiyyət, icazəli sütunlar və sətir sayları yoxlanır. Dəyişmiş, xəritələnməmiş cədvəl, sahiblik və ya təhvil verilmiş bildiriş aşkarlananda idxal dayandırılır.
4. Tək tranzaksiyada Laravel modelləri yazılır. Moderator qərarlarını `ModerationService` tətbiq edir. Axtarış sənədi, alt mövzu, audit və göndərilməmiş yayım hadisəsi Laravel-də yenidən yaranır. Sonda eyni əməliyyat təkrar icra edilir. Cari məzmun dəyişibsə əvvəlki vəziyyətin üstünə yazmaq qadağandır.
5. Orijinal açıq URL, təsdiqlənmiş versiyanın mətni, ilkin qeydlərin toxunulmazlığı və məxfi məzmunun görünməməsi yoxlanır. Hər üç sahibin sınaq qəbzindəki kod yalnız bir dəfə qəbul edilir. Kod dəyişəndən sonra köhnə məlumatı yenidən idxal etmək mümkün olmur.

| Worker mənbəyi | Laravel-də gözlənilən nəticə |
| --- | --- |
| `stories`, `write_revisions` | 2 yeni etiraf, 3 versiya, 1 açıq URL. Açıq identifikator və müəllif kodu qorunur. MariaDB rəqəmsal açarları yenidən ayırır. Böyük ID-lər JavaScript-ə ötürülmür. |
| `ownership`, `reader_comments` | 2 etiraf və 1 gözləyən rəy üzrə sahiblik. Rəyin mətni məxfi versiyada qalır. Orijinal bərpa həşləri və səlahiyyət versiyaları yoxlanır. |
| `staff_story_commands`, `staff_audit` | Yalnız əvvəlcədən bağlanmış moderatorun 2 qərarı. Yerli grant, reviziya açarları, idempotentlik və görünürlük versiyaları Laravel qaydalarına uyğun hesablanır. |
| `effects`, `discovery_outbox` | Eyni etiraf və versiyaya aid bir təsdiqlənməmiş çatdırılma Laravel-də 1 göndərilməmiş hadisə yaradır. Xarici xidmət çağırılmır. |
| FTS indeksləri, `sqlite_sequence`, `reader_limits` | Laravel axtarış indekslərini və yerli sıra nömrələrini özü yaradır. Lokal sorğu limitləri daşınmır. |

0037-dən sonra `write_revisions` və `reader_comments` cədvəllərindəki `ai_opt_in_since` yalnız boş olduqda bu sintetik keçidə uyğundur. Boş sütun ötürülmür. İcazə qeydinin qarşılığı olmayan köhnə sistemə ötürülməsi sınağı dayandırır. Hər iki cədvəl üçün bu hal ayrıca yoxlanılır.

MariaDB-nin müvəqqəti `synthetic_bridge` cədvəli eyni paketə aid yoxlama nəticəsini saxlayır. Təkrar icrada əlaqə yenilənir və əlavə olunan yazı sayı sıfır olmalıdır. Yeni rəyin açarı əvvəlki yazı ilə üst-üstə düşərsə, bütün tranzaksiya geri alınır. Əvvəlki sətirlər ayrıca yoxlanır.

## Cihaz yaddaşı ilə ayrıca sınaq

İkinci, müstəqil sınaqda Laravel etiraf qəbul edir və `lavbe_device` kukisini şifrələyir. Sintetik köhnə sessiya və ayrıca mətn kukisi səlahiyyəti ləğv edilir. Yalnız əvvəldən mövcud olan cihaz seçicisi və bərpa həşi qalır. Müvəqqəti sınaq brauzeri şifrəli kukini lokal kanal vasitəsilə alır. Heç bir cihaz sirri açıq şəkildə köçürülmür. Kukinin özü geri qaytarılan məlumat paketinə düşmür.

- Laravel-in tanıdığı eyni kuki ilə Worker-də gözləyən etirafı oxumaq və yeni versiyasını göndərmək mümkündür. Yad brauzer həmin mətnə baxa və dəyişiklik edə bilmir.
- İki sabit oxunuşdan sonra yalnız əvvəlki versiyanın ləğvi və növbəti gözləyən versiya qəbul edilir. MariaDB-də əvvəlki yazı, versiya, sahiblik və cihaz seçicisi üst-üstə düşməlidir. İdxal cihaz səlahiyyəti yaratmır və seçicini dəyişmir.
- Geri dönüşdən sonra eyni kuki Laravel-də ikinci versiyanı açır. Yazı açıq səhifədə görünmür. Təkrar idxal əlavə sətir yaratmır. Cihaz unudulduqdan sonra əvvəlki kuki işləmir və köhnə paketlə icazəni qaytarmaq olmur.
- Worker-in yaratdığı yeni yadda saxlanmış cihaz üçün ayrıca etiraf və rəy göndərilir. Yalnız `__Host-lavbe-device` kukisini saxlayan brauzer öz mətnlərini aça bilir. Əvvəlki Laravel kukisi bu yazılara icazə vermir. Worker ixracı və Laravel idxalı belə yeni cihaz bağlarını rədd edir.

Sonuncu fərq vacibdir. Laravel şifrəli `lavbe_device` dəyərini tətbiq açarı ilə hesablanan HMAC vasitəsilə yoxlayır. Worker yeni `__Host-lavbe-device` dəyərini `device:` prefiksli SHA-256 seçicisi ilə yoxlayır. Təkcə saxlanmış seçicini köçürmək Laravel-də yeni cihazı tanıtmayacaq. Bu halda səlahiyyəti itkisiz qaytarmaq üçün ayrıca təsdiqli uyğunluq mexanizmi lazımdır.

### Oxucunun bərpa kodu ilə cihazı yenidən bağlaması

Ayrıca sınaq müvəqqəti tranzaksiyada yeni Worker etirafı və rəyinin sintetik surətlərini sahibsiz giriş vəziyyətində yaradır. Bu ssenari ümumi idxaldakı cihaz qadağasını dəyişmir. Yalnız qəbzdəki cari bərpa kodu sahiblik sübutu olaraq qəbul edilir. Laravel-in test zamanı adətən buraxdığı CSRF yoxlaması burada icbaridir. Token olmadan sorğu 419, yanlış və təkrar kodla 404 cavabı almalıdır.

Hər mətnin sahibi öz qəbzindəki kodu müvafiq bərpa formasına yazır və cihaz yaddaşını seçir. Eyni brauzerdə hər iki təsdiqdən sonra Laravel-in verdiyi yeni şifrəli cihaz kukisi sessiyasız həmin etirafa və rəyə giriş verir. Cihazı unutmaq hər iki icazəni ləğv edir. Tranzaksiya hər halda geri alınır. Bu yol kodu saxlamayan oxucuya avtomatik giriş vermir.

## Açıq qalan keçid şərtləri

- İcazəli ssenari yalnız bu kiçik, əvvəlcədən müəyyən olunmuş sintetik paketdir. Yazılar dayandırıldıqdan sonra ixracın və bərpa yoxlamalarının vaxtı ayrıca ölçülür. Bu göstəricilər real Cloudflare və ya canlı bərpa müddətini göstərmir.
- Bərpa kodu əvvəlcədən saxlanmalıdır. Brauzer sessiyaları köçürülmür. Yeni Worker cihazı, köhnə hesab, dəyişmiş sahiblik və ya ayrıca sahib kukisi varsa paket rədd edilir. Yoxlanmış istisna əvvəldən Laravel-də saxlanmış və dəyişməmiş cihaz seçicisi ilə gözləyən bir etirafın düzəlişidir. Ortaq açarın uyğunluğu, cihazın təhlükəsiz yenidən bağlanması və bərpa kodunu saxlamayan oxucular üçün yol ayrıca həll edilməlidir.
- Mövcud yazılara digər dəyişikliklər, silinmə, cavab və davam, rəy təsdiqi, reaksiya, statistika, şikayət, etiraz, reklam, AI, hesab və səlahiyyət dəyişiklikləri, planlı işlər və artıq emal edilmiş hadisələr üçün geri dönüş sübutu tələb olunur. Xarici xidmətdə göndərilmiş hadisələri ikinci dəfə göndərmək olmaz.
- Canlı keçiddən əvvəl təsdiqlənmiş staging-də dondurma, vahid yazıçı və planlayıcı, açar və identifikator uyğunluğu, tam məlumat həcmi, saxlanma qaydaları, e-poçt, keş və DNS ayrıca yoxlanmalıdır. Qalan məlumatlar itkisiz bərpa olunmadan yeni yazılara icazə verilməməlidir.
