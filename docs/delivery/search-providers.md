# Axtarış sistemlərindən URL məlumatlarının alınması

Rəsmi sənədlərə son baxış 20 dekabr 2026-cı ildə aparılıb. Sınaqlarda yalnız sintetik cavablardan istifadə edilib. Real hesabların giriş hüquqları, kvotaları və canlı cavabları ayrıca təsdiqlənməlidir.

## İcazə və işə salma

Hər iki inteqrasiya ilkin vəziyyətdə bağlıdır. Onları yalnız saytın təsdiqlənmiş sahibi xidmət şərtlərini və verilmiş icazələri yoxladıqdan sonra, ayrı-ayrılıqda aktivləşdirə bilər. Açarları qorunan server mühitində saxla. Giriş tokenini əmr sətrinə, URL-ə, jurnala, repoya və ya ekran şəklinə salma. Müddəti bitən tokeni həmin mühitdə yenilə. Konfiqurasiya keşi varsa, onu da yenilə.

- **Bing** üçün [OAuth 2.0](https://learn.microsoft.com/en-us/bingwebmaster/oauth2) vasitəsilə təsdiqlənmiş sayt üzrə `Webmaster.read` icazəsi al. `BING_WEBMASTER_TOKEN` giriş tokenidir. `BING_WEBMASTER_ENABLED=true` olduqda sorğu Bearer başlığı ilə göndərilir.
- **Yandex** üçün [istifadə şərtlərini](https://yandex.com/dev/webmaster/doc/ru/) və [OAuth qaydasını](https://yandex.com/dev/webmaster/doc/ru/tasks/how-to-get-oauth) yoxla. Qeydiyyat təlimatında `webmaster:hostinfo` və `webmaster:verify` göstərilir. Lavbe yalnız oxu sorğuları edir. `YANDEX_WEBMASTER_TOKEN` OAuth başlığında istifadə olunur. `YANDEX_WEBMASTER_USER_ID` üçün `GET /v4/user`, `YANDEX_WEBMASTER_HOST_ID` üçün `GET /v4/user/{user-id}/hosts` cavabından istifadə et. Təsdiqlənmiş saytın ID-si `https:lavbe.example:443` formasında olmalı və `APP_URL` domeni ilə dəqiq uyğun gəlməlidir. Yalnız bundan sonra `YANDEX_WEBMASTER_ENABLED=true` təyin et.

Əmrlər yalnız `production` mühitində, `APP_DEBUG=false`, etibarlı HTTPS kök ünvanı və demosuz baza ilə işləyir. Paneli açmaq sorğu yaratmır. Avtomatik cədvəl, token yeniləmə və ödənişli xidmət yoxdur.

```sh
php artisan lavbe:webmaster-evidence bing --limit=5 --after-id=0
php artisan lavbe:webmaster-evidence yandex
php artisan lavbe:webmaster-evidence yandex --sample-offset=0
```

1. Bing üçün bir icrada ən çox beş açıq etiraf yoxlanır. Bir səhifədən başlamaq üçün `--limit=1` seç. Sonrakı icrada çıxışdakı `--after-id` dəyərindən istifadə et. Bu hədd Lavbe-yə aiddir. Rəsmi oxu kvotasının rəqəmi təsdiqlənməyib.
2. Yandex-in adi əmri [izlənən səhifələri](https://yandex.com/support/webmaster/en/service/tracking-url) alır. Sayt üzrə ən çox 100 səhifə izlənə bilər. Nümunə seçimi ayrıca bir sorğuda ən çox 100 sətir alır. Növbəti səhifə varsa, əmr `--sample-offset` göstərir. İcazəli başlanğıc aralığı 0–49 999-dur.
3. `checked` yoxlanılan sətrlərin, `recorded` yeni müşahidələrin, `duplicate` təkrarların, `skipped` isə saxlanma zamanı qəbul edilməyən müşahidələrin sayıdır. Bir URL bir neçə müşahidə verə bilər. Kənar ünvanlar və sübutsuz sətrlər müşahidə yaratmır.
4. Çıxış kodu 2 olan icrada parametrləri və konfiqurasiyanı yoxla. Kod 1 olduqda paket saxlanmayıb. 401, 403 və 404 üçün giriş hüququnu, tokeni və təsdiqlənmiş saytı yoxla. 429 zamanı [provayder kvotasının](https://yandex.com/dev/webmaster/doc/ru/reference/errors) yenilənməsini gözlə. Avtomatik təkrar cəhd və yönləndirmə yoxdur. Bir cavabın həcmi 1 MiB ilə məhdudlaşır.
5. Dayandırmaq üçün müvafiq `*_ENABLED` parametrini `false` et və konfiqurasiya keşini yenilə. Giriş artıq lazım deyilsə, tokeni provayderdə ləğv et.

## Nəyi təsdiqləyə bilərik?

| Mənbə | Qəbul edilən sübut | Məhdudiyyət |
| --- | --- | --- |
| Bing [GetUrlInfo](https://learn.microsoft.com/en-us/dotnet/api/microsoft.bing.webmaster.api.interfaces.iwebmasterapi.geturlinfo?view=bing-webmaster-dotnet) | [JSON API](https://learn.microsoft.com/en-us/bingwebmaster/api-protocols) vasitəsilə `GET https://ssl.bing.com/webmaster/api.svc/json/GetUrlInfo` çağırılır. `siteUrl` saytın kökü, `url` JSON sətri kimi kodlanmış açıq ünvandır. `d.Url` dəqiq uyğun, `d.IsPage=true` və `d.LastCrawledDate` etibarlı olduqda UTC vaxtı ilə `crawled` yazılır. | HTTP 200 və aşkarlanma tarixi indeks statusunu təsdiqləmir. [GetUrlTrafficInfo](https://learn.microsoft.com/en-us/dotnet/api/microsoft.bing.webmaster.api.interfaces.iwebmasterapi.geturltrafficinfo?view=bing-webmaster-dotnet) cavabında cari versiyaya aid edilə bilən ölçmə dövrü göstərilmir. İndeks üçün [URL Inspection](https://blogs.bing.com/webmaster/2020/9/Introducing-the-Bing-Webmaster-Tools-URL-Inspection-Tool/) nəticəsini, klik və göstərim üçün tarixli hesabatı operator yoxlamalıdır. |
| Yandex [important-urls](https://yandex.com/dev/webmaster/doc/en/reference/host-id-important-urls) | `indexing_status.status` HTTP 2xx–5xx olduqda `access_date` üzrə `crawled` yazılır. `search_status.searchable` açıq şəkildə doğru olduqda `indexed`, yanlış olduqda `excluded` yazılır. `last_access` cari versiyaya aid olmalıdır. Müşahidə üçün `update_date`, yoxdursa `last_access` götürülür. | `OTHER`, çatışmayan axtarış statusu və izlənməyən ünvanlar əsasında indeks qərarı çıxarılmır. |
| Yandex [search-urls/in-search/samples](https://yandex.com/dev/webmaster/doc/en/reference/hosts-indexing-insearch-samples) | Ən çox 50 000 nümunə arasından dəqiq uyğun `url` üçün `last_access` vaxtı ilə `indexed` yazılır. | Siyahıda olmayan URL-in statusu naməlum qalır. |
| Naver [URL Inspection](https://searchadvisor.naver.com/guide/url-inspection) | Operator dəqiq ünvanı, vaxtı və nəticəni yoxlayır. `수집` skan, `색인` indeks sübutudur. | `미수집` skanın təsdiqlənmədiyini göstərir. Açıq indeks yoxlama API-si təsdiqlənməyib. [Tərəfdaş sorğusu](https://searchadvisor.naver.com/guide/crawl-request-api) və [IndexNow](https://searchadvisor.naver.com/guide/indexnow-faq) nəticələri indeks sübutu vermir. |

Yandex sorğularının sabit ünvanı `https://api.webmaster.yandex.net/v4/user/{user-id}/hosts/{host-id}/` ilə başlayır. Cavabdakı keçidlərə sorğu göndərilmir. Yalnız həmin saytda hazırda dərc olunan, təsdiqlənmiş versiyanın dəqiq kanonik URL-i uyğun sayılır. Saxlama zamanı dərc vəziyyəti və versiya yenidən yoxlanır. Mətn, başlıq, açar və xam API cavabı müşahidə cədvəlinə düşmür.

Paneldə rəsmi API ölçmələri və operatorun təsdiqlədiyi CSV qeydləri ayrıca göstərilir. Eyni URL-in başqa axtarış sistemindəki statusunu, Yahoo! Japan və DuckDuckGo daxil olmaqla, müstəqil sübut olmadan təyin etmə. Sayt xəritəsi, çatdırılmış bildiriş, `site:` sorğusu və GA4 sessiyası indeks sayına çevrilmir. Ölçmə vaxtı ilk indekslənmə anını və ya mətnin son redaktəsinin axtarışda olmasını zəmanətlə göstərmir.

## Admin paneli

`/{locale}/moderation/growth` icmalı üçün Cloudflare panelində aktiv admin səlahiyyəti və təsdiqlənmiş sessiya kifayətdir. URL üzrə təfərrüatlar, şəxsi idxal nümunələri, fayl yükləməsi, təsdiq və ixrac üçün təzə MFA lazımdır. Laravel istinad versiyasında icmala da həmin tələb tətbiq edilir. Müddət `moderation.mfa_fresh_seconds` ilə tənzimlənir. Gecikmiş POST zamanı yalnız təhlükəsiz GET ünvanına qayıdılır. Yükləmə, təsdiq və ixrac özbaşına təkrarlanmır. Panel, əvvəlcədən baxış və ixrac şəxsi cavablardır.

Cari açıq versiyalar üzrə seçilən tarix aralığının ən son müşahidələri göstərilir. Başlanğıc və son gün UTC ilə daxildir. Eyni mühərrik, mənbə, versiya və ünvan üçün son indeks qərarı əvvəlkini əvəz edir. Klik və skan ayrıca ölçülür. Eyni ünvan bir neçə qrupda ola bilər. Sətri və ya mənbələri toplamaq saytın indeks sayını vermir. Həssas mətn, ləqəb və daxili hesab nömrəsi çıxarılmır. Yalnız detal görünüşü və ixracda cari ünvanlar var.

Google-un cari yoxlaması mövcud search_url_checks cədvəlindədir. Dəyişdirilən real ölçmə həmin property üçün search_evidence tarixçəsinə keçir. Keçmişdə üzərinə yazılmış ölçmələr bərpa edilmir. Yeni tarixçə üçün də köhnə versiya filtrə düşmür. Əvvəlki skan son redaktənin sübutu sayılmır. IndexNow üçün 200 və 202 cavabları yeni təsdiqlərdə göndərilən domenlə bağlanır. Saytı müəyyən edilməyən köhnə təsdiqlər siyahıya daxil edilmir və yenidən göndərilmir. Sitemap üçün uyğunluq kataloqdan hesablanır. XML-də faktiki fərqlər SEO yoxlamasından gəlir.

Problemlər bölməsinin filtri yalnız düzəliş siyahısına aiddir. Məxfilik, 5xx, əlçatmazlıq, noindex, canonical, sitemap, daxili keçid, dayanmış iş, kvota və mövzu çatışmazlıqlarını bu ardıcıllıqla yoxla. Son dil yoxlamasındakı ilk nümunə yalnız eyni açıq versiyadadırsa keçid kimi görünür. Məxfi ünvanlar gizli qalır. Əsas 204 və 1 224 alt mövzunun həddi ayrı ölçülür. İki çatışmazlığı toplama. Bu panel mətn yaratmır.

## CSV müqaviləsi

UTF-8, vergül ayırıcı və sabit başlıq tələb olunur. Aşağıdakı sətir yalnız formatı izah edir. Həqiqi idxalda cari saytın tam HTTPS ünvanı, cari versiya, saniyə dəqiqliyi ilə RFC 3339 vaxtı və mütləq saat qurşağı yazılır.

```csv
engine,locale,url,signal,observed_at,value
naver,pt-BR,https://example.invalid/pt-br/confession/00000000-0000-4000-8000-000000000001,crawled,2026-12-10T14:00:00Z,
```

Mühərriklər `google`, `bing`, `yandex`, `naver`, `yahoo_japan`, `duckduckgo` ola bilər. Rəsmi indeks hesabatı üçün `indexed` və ya `excluded`, skan üçün `crawled`, sadəcə nəticədə görünmə üçün `observed`, klik üçün `clicks` yaz. `value` yalnız son iki halda müsbət tam ədəd ola bilər. Mənbə barədə şübhə varsa təsdiqləmə. İdxal olunan ünvan çağırılmır. Təkrar ölçmə yeni qeyd yaratmır. Ziddiyyət və ya versiya dəyişməsi bütün əməliyyatı geri qaytarır. İdxalda 128 KiB və 250 sətir, önbaxışda 10 dəqiqə, ixracda 5 000 sətir həddi var. Hədlər config/seo.php daxilindədir. İxracda mənbə və etibarlılıq sütunları da olduğuna görə ixracı olduğu kimi yenidən idxal etmə.

## Günlük ölçmə və geri dönüş

[Rəsmi Search Analytics sorğusu](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) üzrə `--daily` açıq seçilərsə hər dil üçün bir əlavə sorğu göndərilir. Əllə ölçmə nümunəsi `php artisan lavbe:search-console 2026-11 --locale=az --daily`. Planlı rejim üçün `SEARCH_CONSOLE_DAILY=false` ilə başla. Tarixlər Pacific vaxtıdır. Aylıq yekunlar və günlərin cəmi ayrıca göstərilir. CTR cəmi kliklərin cəmi göstərimlərə nisbətidir. Mövqe göstərimlərin çəkisi ilə hesablanır. Çatışmayan gün, dil və natamam nəticə sıfır kimi doldurulmur. GA4 sessiyası bu hesablamaya qatılmır.

İşə salmazdan əvvəl miqrasiyaları ayrılmış bazada yoxla. 000002–000005 dəyişikliyi yeni sübutları, günləri, yoxlama nümunəsini və IndexNow domenini saxlayır. Dayandırmaq üçün inteqrasiyaları və gündəlik seçimi bağla, əvvəlki kodu və keşini bərpa et. Geriyə uyğun əlavələri saxla. Fiziki rollback lazım olsa əvvəlcə bazanın ehtiyat nüsxəsini və bərpanı yoxla. Yeni cədvəllər və sütunlar silinəndə həmin ölçmələr də itir. Bu əməliyyatlar real hesabda yerinə yetirilməyib.
