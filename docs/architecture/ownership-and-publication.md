# Sahiblik, moderasiya və yayım müqaviləsi

Bu sənəd əməliyyatların və paralel sorğuların istinadıdır. İcma qaydaları və məlumat siyasəti [moderasiya və məxfilik](../moderation-privacy.md), ekran davranışı [ekran spesifikasiyasında](../ui/screens-and-states.md) saxlanır.

## Sahiblik və səlahiyyət

| Əməliyyat | İcazə | Qəti şərt |
|---|---|---|
| Etiraf, rəy, reaksiya və şikayət göndər | Qonaq | Yazı və rəy üçün yaş siyasəti, spam limiti və CSRF. Rəy üçün etiraf açıq və rəylər aktivdir. |
| Etirafı və öz rəyini redaktə et, geri çək və sil | Hədəfin sahibi | Serverdə konkret hədəf üzrə yoxlama. Bir etirafda sahiblik başqa iştirakçının rəyinə şamil edilmir. |
| Davam yaz, müəllif cavabı ver, rəyləri açıb bağla | Etiraf sahibi | Açıq etiraf. Cavab yalnız görünən rəyə və bir səviyyə dərinliyində. |
| Yayımla, rədd et, düzəliş istə, təcili gizlət | Hədəfin dili üzrə moderator və ya aktiv `admin/*` | Hədəf, versiya, gözlənən vəziyyət, səbəb və audit. `admin/*` bütün 17 dildə səlahiyyətlidir; adi moderator yalnız verilmiş dillərdə işləyir. |
| Moderator icazəsini dəyiş | Admin | MFA, yenidən giriş təsdiqi, audit qeydi. |
| Təkrar baxış istə | Hədəfin sahibi | Qərar üzrə bir sorğu. Mümkündürsə əvvəlki qərarı verən moderatordan fərqli səlahiyyətli şəxs baxır. |

LAV-008 report qrupları confession/comment hədəfini və community/legal kanalını ayrı saxlayır. Eyni reporter həmin target+channel üzrə bir dəfə sayılır. Təcili prioritet threat səbəbindən serverdə yüksəlir; mass-report count visibility state-i dəyişmir. Report/appeal izahları şifrəli, reporter/owner bağları HMAC-dır. Hide və dismissal report auditini hədəf qərarı ilə eyni DB transaction-da yazır. Etiraz `hide_audit_id`-yə unikaldır və müəllif sahiblik sübutu tələb edir.

LAV-114 oxucu hesablarını, hesaba bağlamanı, izləmə və bildiriş göndərişini dayandırır. Əvvəllər hesaba bağlanmış etiraf və rəy yalnız həmin keçmiş sahibin şifrəsi, ayrıca yazı seçimi və yeni bərpa kodunun təkrar təsdiqi ilə qonaq idarəetməsinə keçirilir. Bu yol hesab sessiyası yaratmır. [Keçid və heyət dəvəti](reader-retirement.md) mövcud məlumatın qorunmasını və səlahiyyət sərhədlərini müəyyən edir.

Moderator əməliyyatında guard, authorization policy və service layer eyni qaydanı tətbiq edir: autentikasiya olunmuş aktiv hesab, resurs dilinə uyğun aktiv moderator grant-ı və ya aktiv `admin/*` grant-ı, sessiyada keçərli MFA freshness və aktiv hədəf/revision. `users` sətrində admin flag olması təkbaşına icazə vermir; səlahiyyət yalnız auditlənən aktiv grant-dan gəlir. Səlahiyyət dəyişməsi ayrıca admin əməliyyatıdır, təzə MFA, səbəb və audit tələb edir. Yalnız `APP_ENV=local` və ayrıca açıq `MODERATOR_LOCAL_SKIP_MFA=true` olduqda MFA addımı lokal inkişaf üçün ötürülə bilər; staging və production-da bu istisna işləmir. MFA TOTP sirri application key-dən ayrılmış key material ilə authenticated encryption formasında saxlanır; recovery kodları yalnız hash-lə saxlanır, göstərildikdən sonra təkrar qaytarılmır.

İctimai UUID bir resursu tapır. `Lavbe #XXXXXXXX` yalnız göstərilən addır. Etirafın mətni, URL-si, ictimai adı və şikayətin izahı sahiblik sübutu sayılmır. Hesaba bağlı heyət yazıları üçün aktiv səlahiyyət, təzə MFA və konkret yazıda həmin hesabın sahiblik qeydi tələb olunur.

Cihaz yaddaşı seçilməyibsə idarəetmə cari sessiya və bərpa vasitəsilə mümkündür. Hər qonaq etirafı və rəyi üçün ayrıca güclü təsadüfi bərpa sirri verilir. Bərpa `POST` ilə edilir, cəhd sayı limitlənir, uğursuz cavab ümumidir. Uğurlu bərpa həmin hədəfin köhnə açarlarını ləğv edir və yenilərini verir. Paralel bərpa cəhdlərindən yalnız biri uğur qazana bilər.

Qonaq göndərişinin mətni ilk mərhələdə yalnız dəyişməz `pending` versiyasında saxlanır. Açıq oxu sahələri boş, `status=unpublished`, `published_at=NULL` qalır. Sahiblik cədvəlində sessiya ID-si, cihaz açarı və bərpa sirri HMAC-SHA-256 heşləri ilə yoxlanılır. Bərpa tranzaksiyası valideyn etirafı, lazım gəldikdə rəyi və sahiblik sətrini kilidləyir. Sessiya yenilənəndə həmin sessiyanın başqa qonaq yazılarına çıxışı qorunur. Uğurlu bərpa hədəfin `credential_version` dəyərini artırır.

“Mənim” bölməsi `/{locale}/my` və əvvəlki `/{locale}/my/device` ünvanlarında şəxsi, `no-store/noindex` səhifədir. Etiraflar və rəylər ayrıca səhifələnir. Cari sessiyanın və ya könüllü seçilən `lavbe_device` cihaz kukisinin sübutu hər yazı üzrə yoxlanır. “Cihazı unut” müvafiq qonaq sahiblik açarlarını və keçid sessiyasını ləğv edir. Laravel cihaz kukisini və sorğuda olan köhnə sahiblik kukilərini silir. Serverdəki girişlərin sayı cavab başlıqlarının sayını artırmır. Bərpa heşləri saxlanır. Kod `POST /{locale}/my/recover` ilə daxil edilə bilər.

## Model və keçidlər

Etirafın məcmusu üç ayrı dəyər saxlayır: görünürlük, cari açıq versiya və aktiv baxış işi. Açıq versiya dəyişməyən mətn nüsxəsidir. Baxış versiyası öz açarına malikdir. Görünürlük dəyərləri `unpublished`, `public`, `withdrawn`, `hidden`, `deleted`-dir. Baxış dəyərləri `pending`, `changes_requested`, `rejected`, `approved`, `cancelled`-dır. Aşağıdakı qayda bütün başqa keçidlər üçün rədd cavabını nəzərdə tutur.

| Hadisə | Əvvəlki hal | Sonrakı hal və yan təsir |
|---|---|---|
| İlk göndəriş | Mətn hələ yaradılmayıb | `unpublished` və bir `pending` versiya. Açıq URL 404. |
| Redaktə göndər | `unpublished`, `public`, `withdrawn` | Yeni `pending` versiya açılır, əvvəlki aktiv iş ləğv edilir. `public` olduqda əvvəlki mətn açıq qalır. `withdrawn` vəziyyətində müəllif yenidən yayım istədiyini ayrıca təsdiqləyir. |
| Təsdiqlə | `pending` cari versiya, görünürlük `unpublished`, `public` və ya yenidən yayım istənmiş `withdrawn` | İş `approved`, açıq pointer həmin versiyaya keçir, görünürlük `public`. Sitemap, lent və reklam uyğunluğu yenilənir. |
| Düzəliş istə və ya rədd et | Cari `pending` | İş `changes_requested` və ya `rejected`. Varsa əvvəlki açıq pointer qalır. Müəllif səbəbi özəl görür. |
| Müəllif geri çəkir | `unpublished` və ya `public` | `withdrawn`, cari pending iş `cancelled`, açıq HTML və preview 404. Sitemap və açıq materiallarda görünmür. |
| Moderator gizlədir | `public` və ya `withdrawn` | `hidden`, aktiv baxış ləğv edilir, ictimai 404 və sitemap-dən çıxarılma. `public_before_hide` gizlətmədən dərhal əvvəl açıq olan yazıda doğru olur. |
| Moderator bərpa edir və ya etirazı qəbul edir | `hidden`, səlahiyyətli moderator | Yalnız əvvəldən açıq olduğu təsdiqlənmiş versiya ayrıca yoxlamadan sonra açıla bilər. Əvvəl geri çəkilmiş və ya əvvəlki vəziyyəti məlum olmayan yazı `withdrawn` qalır. Yenidən dərc üçün müəllif sorğusu və moderasiya tələb edilir. |
| Daimi silmə təsdiqlənir | `unpublished`, `public`, `withdrawn`, `hidden` | `deleted` terminaldır. Əvvəllər açıq olmuş URL 410, açıq olmamış ünvan 404. Açıq cavabları sil, zəruri məhdud audit metadatasını siyasət üzrə saxla. |

Rəy və davam öz canlı versiya göstəricisinə malikdir. Valideyn etiraf açıq olmayanda uşaq məzmunu ictimai oxunmur. Rəyi gizlətmək ona bağlı müəllif cavabını da gizlədir. Aydın yoxlama olmadan vaxtilə gizlədilmiş material yenidən açılmır. Rəy və davam ayrı canonical səhifə almır.

## Qonaq göndərişinin cavabı çatmadıqda

Laravel və Worker yazı forması üçün göndəriş açarının heşini, yeddi günlük bitmə vaxtını və həmin sessiyaya bağlı imzanı birləşdirən istinad verir. İstinad sahibliyi sübut etmir. Yalnız cihazda saxlamanı seçmiş qonağın qaralamasında göndəriş anından nəticə təsdiqlənənədək qalır. Xam forma açarı, sessiya dəyəri, bərpa sirri, açıq ad və yaş təsdiqi qaralamaya daxil edilmir. Qaralama yenidən saxlananda köhnə istinadın müddəti uzanmır.

Səhifəni açmaq, dili dəyişmək və ya şəbəkənin bərpası yazını göndərmir. Qonaq yenidən göndərəndə server əvvəlcə istinadın vaxtını və sessiyasını yoxlayır. Əvvəlki yazı tapıldıqda cari sahiblik və məzmunun yoxlama dəyəri uyğun olarsa 200 qaytarır. Bərpa sirri təkrar verilmir. Yazı tapılmadıqda ilk cəhdlə eyni unikal açar və tranzaksiya işləyir. Paralel cəhddə yalnız bir ilkin versiya və sahiblik qeydi yaranır.

Sahiblik, istinad və ya məzmun uyğun gəlmirsə, server 409 qaytarır. Qaralama silinmir. Açıq ad saxlanmadığı üçün qonaq eyni yazını təkrar yoxlamaq istəyirsə, həmin adı da özü yenidən yazmalıdır. Ayrıca yazı hazırlamaq seçildikdə brauzer mətni göndərmədən yeni forma alır. Yeni göndəriş üçün istifadəçi yaşını təsdiqləyib düyməni yenidən basmalıdır.

## Tranzaksiya və yarış qaydası

1. Etiraf və ya rəy üzrə əməliyyatı səlahiyyət yoxlamasından sonra tranzaksiyada apar. Ana etirafı və sonra uşaq qeydlərini sabit sıra ilə kilidlə. Moderator əmri hədəf ID-si, aktiv versiya ID-si və gözlənən dəyişiklik sayğacı daşıyır.
2. Köhnə əməliyyat `409` qaytarır və heç bir ictimai yan təsir doğurmur. Səlahiyyətsiz şəxsin hədəfi yoxlaması neytral `404` alır. Formada etibarsız məlumat `422`, rate limit `429` alır. Təkrar idempotency açarı eyni aktor və eyni yük olduqda eyni nəticəni qaytarır, fərqli yükdə `409` olur.
3. Görünürlük, açıq versiya, reklam üçün cari uyğunluq, keş nəsli, sitemap mənbə vəziyyəti və outbox eyni tranzaksiyada dəyişir. İctimai oxu cari committed görünürlük və keş nəslini yoxlayır. Köhnəlmiş keş ictimai cavabı bərpa edə bilməz. Yanlış purge ehtimalı olan hostda açıq etiraf HTML-i kənar keşə verilmir.
4. IndexNow hadisələri ayrıca təkrar icra edilə bilən outbox işləridir. Yalnız cari görünürlüyə uyğun hadisə işlənir. Oxucuya e-poçt və Web Push göndərişi yoxdur.
5. Geri çəkmə ilə təsdiq yarışında təsdiq birinci bitərsə sahibin monotonic geriçəkməsi köhnə lock version-la da son vəziyyəti bağlayır. Geri çəkmə birinci bitərsə köhnə moderator təsdiqi `409` alır. Başqa moderator qərarlarında köhnə lock version həmişə `409` alır. Rəy təsdiqi ilə etirafın gizlədilməsi yarışında açıq rəy görünmür.
6. Daimi silmənin bərpa izi mətnsiz opaque ID və zaman saxlayır. Ehtiyat nüsxədən ayrı qorunur. İctimai trafik açılmadan gizlətmə və silmə jurnalı tətbiq edilir. İz tamlığı yoxlanmayıbsa bərpa mühiti qapalı qalır.
7. Laravel-də [görünürlük jurnalı](../delivery/operations.md) etirafı, rəyi, birbaşa cavabı, müəllif cavabını və davamı ayrı hədəflər kimi yoxlayır. Müəllif cavabı aid olduğu rəyin sabit identifikatoru ilə tanınır. Hər hədəfin öz görünürlük versiyası əsasdır. Eyni və ya daha yeni qərar qorunur. Əsas rəyin bərpası gizli cavabı açmır.

Müəllif yeni versiyanı yalnız özəl sahiblik təsdiqindən sonra yaradır. Moderasiya səbəbi status ekranında sahibə göstərilir. Etiraf açıqdırsa köhnə təsdiqlənmiş mətn yeni qəraradək qalır. Moderator təsdiq zamanı mövzu dəyişərsə əvvəlki revision mətninə toxunmadan yeni təsdiqlənmiş revision yaranır. İlk yayım tarixi yeni versiya ilə dəyişmir. İlkin dərcə çıxmış geri çəkilən etiraf üçün sahibin yeni sorğusu yenidən baxış növbəsinə daxil olur.

### Moderator qərar müqaviləsi (LAV-005)

- Hər komanda POST olur və `target_id`, `revision_id`, `expected_lock_version`, qərar, tələb olunan səbəb və unikal idempotency key daşıyır. Bu sahələrdən heç biri səlahiyyət sübutu deyil. İctimai ID/opaque URL yalnız hədəfi seçir.
- Server transaction-da moderator grant-ını və MFA freshness-i, sonra parent confession-i `FOR UPDATE` kilidləyir; active review/revision və lock version-u yenidən oxuyur. Rəy target-i varsa child bundan sonra sabit ID sırası ilə kilidlənir. Gözlənən hal dəyişibsə `409`, səlahiyyət və ya MFA yoxdursa neytral `404`/`403` policy cavabı qaytarılır; dəyişiklik, audit və outbox yazılmır.
- Revision mətninin özünü dəyişmək olmaz. Müəllif düzəlişi yeni revision yaradır; moderator isə baxdığı revision-ın yalnız review statusunu dəyişir. `approved` yalnız `public_revision_id` pointer-ını həmin revision-a keçirə bilər. Başqa qərarlar əvvəlki public pointer-ı saxlayır və pending mətni public read model-ə köçürmür.
- İlk təsdiq əmri istəyə bağlı məzmun dili daşıya bilər. Etiraf heç vaxt ictimai olmayıbsa, moderatorun cari və seçilən dil üzrə aktiv qrantları tranzaksiyada yoxlanır. Audit əvvəlki və yeni dili, discovery outbox isə dərc olunmuş dili göstərir. İlk dərcdən sonra məzmun dilini dəyişmək mümkün deyil.
- Tək transaction-da revision/review statusu, confession visibility və `visibility_version`, current public revision pointer, append-only audit event və idempotent discovery outbox event commit edilir. Outbox event target ID, event type, visibility version, public revision ID/hash, locale/category və event timestamp-dan ibarət olur; confession text, actor secret, recovery/session token, email, raw IP daxil deyil. `hide`/`withdraw` event əvvəlki `publish` event-dən yüksək visibility version daşıyır və consumer köhnəsini tətbiq etməz.
- Audit event-də actor user ID-si, o vaxtkı rol/dil grant snapshot-ı, target/revision, previous/new state, reason code, sanitizasiya olunmuş daxili və müəllifə görünən səbəblər (ayrıca sahələr), request/idempotency fingerprint, expected/resulting lock version, əvvəlki/yeni public revision hash və timestamp saxlanır. Heç bir sərbəst request payload-ı və ya confession body auditə kopyalanmır. Şəxsi müəllif cavabı ayrıca privacy policy ilə qorunur.
- Qərarlar: `approve`, `request_changes`, `reject`, `hide`, `restore`, `terminal_delete`. `restore` yalnız gizlətmədən dərhal əvvəl açıq olan təsdiqlənmiş versiyanı, grant + MFA + fresh review yoxlandıqdan sonra aça bilər; `terminal_delete` heç vaxt public pointer-ı yenidən qura bilməz. Öz səlahiyyət grant-ını dəyişən moderator üçün əməliyyat qadağandır.
- İnteqrasiya testində köhnə moderator formu, eyni revision-a iki approve, approve ilə owner withdraw, approve ilə moderator hide, hide ilə outbox publish, terminal delete ilə köhnə event yarışı MySQL-də yoxlanır. Eyni expected version üzrə yalnız bir qərar keçir; son committed owner withdrawal/hide/delete ictimai oxuda qalibdir. Outbox-ın publish edilməsi üçün xarici HTTP çağırışı DB transaction-dan sonra baş verir.

[Sınaqlar: OWN-01, OWN-02, OWN-03, MOD-01, MOD-02, MOD-03, MOD-04 və OPS-02](../delivery/acceptance.md)

## LAV-204 · İlk cavab itəndə cihaz girişi

Yeni göndərişdə cihaz yaddaşı seçilibsə və brauzerdə əvvəlki cihaz kukisi yoxdursa, Laravel sabit göndəriş heşindən, Worker cari sessiyadan cihaz açarı yaradır. Hər iki halda server yalnız heşi saxlayır. İlk cavab tam itəndə qonaq qaralamanı bərpa edib cihaz seçimini yenidən təsdiqləyir. İlkin sessiya, məzmun, aktiv sahiblik və ilkin cihaz heşi uyğun gələndə cavab eyni kukini yenidən çatdırır. Yeni icazə yazılmır, bərpa sirri təkrarlanmır. Mövcud cihaz kukisi əvəz edilmir.

İlk və ya ikinci cəhddə seçim olmayan, geri alınmış və dəyişdirilmiş icazə üçün kuki yaradılmır. Yeniləmədən əvvəlki Laravel göndərişinin itmiş kukisini yalnız dəyişməmiş ilkin forma açarı ilə yenidən çatdırmaq mümkündür. Saxlanmış köhnə kukilər qüvvədə qalır.
