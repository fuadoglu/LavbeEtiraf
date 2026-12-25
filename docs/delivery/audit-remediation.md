# Layihə auditləri və buraxılış yoxlamaları

## 26 dekabr 2026 · Yoxlamaların əhatəsi

[LAV-029, iş #64](https://github.com/fuadoglu/LavbeEtiraf/issues/64) · [Qəbul matrisi](acceptance.md) · OPS-03, LOC-03, BAS-01, BAS-02, CF-10, CF-11.

Müqayisə bazası `main` üzərində `2cc8225` olub. Lokal sınaqlar [#349](https://github.com/fuadoglu/LavbeEtiraf/pull/349) üçün `dff9545` nüsxəsində, ayrıca bazalar və sintetik məlumatlarla aparılıb. Aktiv domenin və bazanın bu versiya ilə eyniliyi yoxlanılmayıb. Əvvəlki audit qeydləri öz tarixlərindəki davranışı təsvir edir.

| Sahə | Alınan nəticə | Açıq qalan yoxlama |
|---|---|---|
| PHP və verilənlər bazası | PHP 8.4 ilə 546 SQLite, müvəqqəti MariaDB ilə 14 test keçdi. Paralel sınaqda 36 GET sorğusu, iki göndəriş, cron, etirafın görünürlük jurnalının təkrar tətbiqi və miqrasiyaların geri qaytarılması sınaqdan keçdi. [CI matrisi](https://github.com/fuadoglu/LavbeEtiraf/actions/runs/51757583751) dörd mühitdə uğurludur. | Bərpa zamanı etiraflar, rəylər, cavablar və davamlar üzrə son qərarları ayrı-ayrılıqda müqayisə et. Müstəqil nüsxənin tarixini və bərpa vaxtını operator qeydə alır. |
| Worker və D1 | [Cloudflare CI](https://github.com/fuadoglu/LavbeEtiraf/actions/runs/51757583863) üzrə 54 faylda 2 342 test keçdi. Lokal tip yoxlaması və 11 D1 ssenarisi keçdi. Lokal paralel icrada GA-02/03/04 vaxt həddini aşdı. Tam gediş dayandırıldı, həmin sınaq ayrıca keçdi. | Sınaqlar provayderin faktiki xərcini, trafik altında tutumu və canlı bazadan itkisiz geri dönüşü təsdiqləmir. Axtarışın sətir sərfini 11 ssenaridən ayrıca ölç. |
| Dil və interfeys | 17 dil, 12 kateqoriya, hər dildə 72 alt mövzu, 64 JavaScript testi və Chromium-da atlasın 270 kombinasiyası yoxlanıldı. | Son mətni məhsul sahibi, dillər üzrə moderasiya təminatını operator yoxlayır. Fiziki iOS və Android cihazlarında quraşdırma, klaviatura, oflayn rejim və bərpa ayrıca sınanır. |
| Asılılıqlar | Composer, kök npm və Worker-in istehsal asılılıqları üzrə audit bildiriş vermədi. Worker-in tam npm ağacında inkişaf asılılıqları üzrə xəbərdarlıq var. | Hər iki npm kilid faylını ayrıca yoxla. Gündəlik [asılılıq yoxlaması](https://github.com/fuadoglu/LavbeEtiraf/blob/2cc822526d7ff72b64646177409397ec89556b54/.github/workflows/dependency-audit.yml) yalnız kök qovluqda npm auditini işlədir. |
| Ölçmə və yayım | Razılıq və hesabat sınaqları təcrid olunmuş mühitdə aparıldı. | Ölçmənin əhatəsi, real provayder qəbulu, reklam, hüquqi məlumatlar, aktiv host və ehtiyat nüsxə ayrıca operator sübutu tələb edir. |

Əlavə ssenarilərdə aşkarlanmış uyğunsuzluqların düzəlişi və təkrar yoxlanması açıq qalır. Bu qeyd ictimai yayım və xidmət aktivləşdirilməsi üçün icazə vermir. [Əməliyyat qaydaları](operations.md), [Worker girişi](cloudflare/production.md) və [geri dönüş ardıcıllığı](cloudflare/runbook.md) tətbiq olunan mühitə görə seçilir.

## 20 noyabr auditinin düzəlişləri

### Birinci paket — istifadəçi yolları (LAV-020)

Qəbul: LOC-01, SEO-01, SEO-04, UI-02. 17 dildə faktiki lent linki detail 200, doğru HTML dili və canonical verir; həmin URL sitemap-da olur. PT-BR başlığı fallback-sizdir. Şikayət forması da həmin məzmun dilində açılır. Axtarış iki səhifə arasında POST ilə sorğunu qoruyur, URL/sessiyaya yazmır. Robots üçün tək runtime mənbə və slash-sız sitemap ana URL-i var.

Yerli sübut: composer test — 78 test, 1029 assertion keçdi. AuditUserPathsTest real kart linklərini DOM-dan götürür. Test APP_URL-i localhost-a bağlanıb ki, lokal development domeni nəticəni dəyişməsin. Apache/staging xarici HTTP yoxlaması hələ edilməyib; hosting istifadəçi qərarı ilə təxirə salınıb.

### Sonrakı paketlər

- 17 dilin hesab, iştirak, şikayət və bərpa ekranlarına hazırlanmış mətnlərin inteqrasiyası. Sahibin yekun dil baxışı 22 noyabr 2026-da tamamlandığı təsdiqlənib.
- Lent snapshot xərci, rəylərin səhifələnməsi və sitemap sorğu/yaddaş yükünün məhdudlaşdırılması; sintetik yük ölçmələri.
- Ayrı reklamsız rəy forması, hüquqi səhifələrin əlçatanlığı və sessiya məxfiliyi.
- Real cihazlar, hüquqi operator məlumatları, backup bərpası və xarici reklam/hostinq yoxlamaları buraxılış qapıları olaraq qalır.

### Sitemap yükü — LAV-022

SEO-01/SEO-02: kateqoriya alternativləri üçün dil+mövzu üzrə tək qruplaşdırılmış COUNT istifadə edilir. İlk sitemap hissəsində cəmi iki say sorğusu var: hissələrin sayı və kateqoriya sayları. Sonrakı hissələr kateqoriya saymır. XML etirafları config/seo.php sitemap_read_batch ilə 500-lük paketlərdə oxuyur; ilk offset-dən sonra ID keyset davamı işləyir. 49 000 sətrin hamısı PHP yaddaşına götürülmür. Hər paket cari public/approved scope-dan gəlir. SitemapScaleTest kiçik batch konfiqurasiyası ilə sorğu limitini, kateqoriya hreflang-larını və hissələr arasında təkrarsız tam bölgünü yoxlayır. Real hosting pik yaddaş və p95 ölçməsi hələ keçirilməyib.
### İkinci paket — runtime dil inteqrasiyası (LAV-021)

LAV-010 native-copy branch-ində hazırlanmış runtime PHP və mail JSON mətnləri cari main-ə daşınıb. Hesab, iştirak, şikayət, moderasiya, validasiya və status paketləri 17 dildə fallback-siz yoxlanır. Yazı hintində konfiqurasiya limiti göstərilir; boş error hint mətnini gizlətmir. Naməlum route-un 404 ekranı URL dilini saxlayır. Native/English ad və SVG bayraqlar saxlanır, sabit dil axtarış placeholder-i çıxarılır. Sahibin yekun dil baxışı tamamlanıb; faktiki hüquqi məzmun və operator təsdiqi ayrıca qalır.

LAV-021 yerli sübut: composer test — 80 test / 19 117 assertion keçdi. LocaleCopyTest hər runtime açarı, placeholder və mail JSON açarını fallback olmadan yoxlayır; 17 dildə yazı, giriş, şikayət, bərpa və 404 ekranları render edilir. Sənəd validatoru da qovluq üçün URL seqmenti əvəzinə kataloqdakı content code istifadə edir.

### Rəy səhifələməsi — LAV-023

MOD-03 və UI-02: etiraf detalında rəylər konfiqurasiyadakı 20-lik HTML səhifələrlə göstərilir. Növbəti/Geri keçidləri JavaScript tələb etmir və rəylər başlığına qayıdır. Yalnız həmin səhifənin təsdiqli revision, müəllif cavabı və sahiblik məlumatı yüklənir. Cari public scope və private/no-store qorunur. CommentPaginationTest görünmə limiti, səhifələrarası keçid, gizlədilmiş rəyin çıxması və valideyn gizlədilməsini yoxlayır. Müəllif davamlarının yüklənməsi və lent snapshot optimallaşdırması hələ ayrıca qalır.

### Lent snapshot həcmi — LAV-025

LAV-071 ilə bağlı audit tapıntısı: əsas lent artıq nömrəli HTML pagination-dan istifadə edirdi, lakin UI-də olmayan cursor/fragment endpoint-i ayrıca snapshot query, cache, schema və recovery JavaScript saxlayırdı. LAV-071 bu ikinci yolu çıxarır və ümumi cache expiry cleanup-ını saxlayır. Nömrəli HTML hər sorğuda cari public scope-u yoxlayır və JavaScript-siz işləyir. COUNT sorğusunun və real host cavab vaxtının sintetik illik kataloq üzrə ölçülməsi hələ buraxılış qapısıdır.

### Başlıqda axtarış — LAV-024

UI-01/UI-04: axtarış yeganə ikon kimi başlıqda dil və rejim idarələrinin yanındadır. Lent başlığından təkrarlanan axtarış düyməsi çıxarılıb. Axtarışın öz POST forması və no-store davranışı saxlanır. UiFoundationTest ana, mövzu və axtarış ekranlarında tək başlıq ikonunu yoxlayır.

### Ayrıca reklamsız rəy ekranı — LAV-027

ADV-03/MOD-03: LAV-027 mərhələsində ayrıca `/{locale}/confession/{id}/comment` ekranı əlavə edilmişdi. Sonrakı LAV-035 qərarı ilə əsas rəy forması etirafın altına keçirildi; ayrıca ekran JavaScript-siz və birbaşa URL fallback-u kimi qalır. Hər iki forma private/no-store və reklamsızdır; ayrıca ekran noindex/no-referrer-dir. POST endpoint-i və pending-only moderasiya dəyişmir. Bağlı rəylərdə forma gizlənir; gizli valideyn 404-dür. SeparateCommentFormTest həm inline formu, həm fallback-u yoxlayır.

### Sessiya məxfiliyi — LAV-026

Database sessiyalarında flash edilən uğursuz yazı mətni şifrəli saxlanır: config/session.php və nümunə mühitdə SESSION_ENCRYPT default true-dur. SessionPrivacyTest sintetik qaralamanın xam sessiya payload-unda olmadığını və açarla bərpa olunduğunu yoxlayır. Lokal ignored mühitdə də ayar true edilib. İstehsal açarı, backup retention və real sessiya TTL operator baxışı olaraq qalır.

### Hüquqi draftların əlçatanlığı — LAV-028

LOC-02/OPS-03: 17 dilin mövcud LAV-010 hüquqi draftlarından terms, community, privacy, cookies, illegal_content, data_request və operator mətnləri runtime paketlərə götürülüb. Hazırkı footer altı oxucu səhifəsinə yol verir; operator səhifəsi ayrıca URL ilə qalır. Səhifələr noindex/no-store qalır və draft mətninin özündə yayımdan əvvəl operator, yerli tələb və məlumat təcrübəsi təsdiqinin vacibliyi görünür. Tərcümələrin sahib baxışı tamamlanıb; hüquqi faktların və operator məlumatlarının yekun təsdiqi ayrıca açıq buraxılış qapısıdır.
