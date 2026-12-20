# Lavbe · Workers sınaqları

[İctimai Worker üçün buraxılış qaydası](../docs/delivery/cloudflare/production.md) ayrıca tətbiq olunur. Standart yığım lokal sınaqlar üçündür.

[Qapalı dinamik iş mühiti](../docs/delivery/cloudflare/workspace.md) üçün ayrıca giriş nöqtəsi və yalnız lokal yığım üçün təhlükəsiz şablon var. İstehsal sirri və real sistem ünvanları repoya əlavə edilmir.

## Lokal sınaq

İstehsal tətbiqi Laravel olaraq qalır. Lokal sınaq yalnız sintetik məlumatla işləyir. Wrangler konfiqurasiyası real bazaya bağlanmır. Workers.dev və preview URL-ləri bağlıdır. HTTP sınağı loopback ünvanını, sınaq rejimini və sabit saatı birlikdə tələb edir. Miniflare xarici sorğuları rədd edir. Həqiqi sirr və dotenv faylı işlətmə.

PHP 8.4 və ya 8.5, PDO SQLite, intl, mbstring, Composer, Python 3.10+, Node 24, Chromium və WebKit lazımdır. Təmiz checkout-da kökdən icra et.

```sh
composer install --no-interaction --prefer-dist
npm ci --ignore-scripts --no-audit
npm run build
cd cloudflare
npm ci --ignore-scripts --no-audit
./node_modules/.bin/playwright install chromium webkit --only-shell
npm run check
```

- `npm run inventory` Artisan nəticəsi ilə saxlanmış inventarı qarşılaşdırır. İstinad versiyası dəyişdikdə `python3 -B scripts/inventory.py` ilə fərqi ayrıca nəzərdən keçir.
- `npm test` kataloqu Laravel tərcümələrindən çıxarır, Wrangler dry-run yığımını lokal workerd üzərində yoxlayır. Chromium və WebKit sorğularını həmin Worker cavablandırır. `npm run typecheck` strict rejimdə tətbiqi yoxlayır.
- `npm run bench` müvəqqəti SQLite bazasındakı Laravel sorğularını lokal D1 ilə müqayisə edir. `npm run load` adi və paralel sorğuları ölçür. Testlərdən sonra yalnız ümumi nəticələri olan `.generated/scale.json` və `.generated/load.json` saxlanıla bilər. Şəxsi cavabları artefakta yazma.
- `python3 -B scripts/costs.py` sənədlərdəki ölçü nümunələrini oxuyub ssenari cədvəlini yeniləyir. Tarifi və fərziyyələri [qərar sənədində](../docs/delivery/cloudflare/decision.md) yoxla.

Hazırkı əhatə və qalan təhvil şərtləri [vəziyyət hesabatındadır](../docs/delivery/cloudflare/status.md).

CF-03 üçün [məlumat keçidi sınağı](../docs/delivery/cloudflare/migration.md) ayrıca MariaDB prosesindən istifadə edir.

## Oflayn sınaq

Əvvəl kökdə npm run build, sonra bu qovluqda npm run build icra et. Yığım Vite manifestindən, mövcud ikonlardan, mövzu parametrlərindən və oflayn qabıqdan istifadə edir. Public qovluğunun özü yayımlanmır. Wrangler yalnız müvəqqəti statik qovluğu görür.

`node_modules/.bin/vitest run tests/pwa.test.ts --testTimeout=90000` lokal Chromium profilini açır, yalnız loopback üzərində sınaq serverinə qoşulur, keş versiyasını dəyişir, silinməni yoxlayır və bağlantını kəsir. Sonda köhnə versiya açarı ilə ümumi oflayn səhifə yenidən yoxlanır.

## Oxucu sınaqları

Yığım zamanı kataloq 17 dil üzrə açarları, parametr yerlərini, cəm formalarını və boş mətnləri yoxlayır. Playwright müvəqqəti profillərdən istifadə edir. Yerli D1 miqrasiyalarını tətbiq edən test qurğusu sınağın sonunda bazanı atır. Real domenə qoşulmur.

- `tests/parity.test.ts` Laravel və Worker cavablarını tutuşdurur. `tests/browser.test.ts` JavaScript söndürülmüş 131 görünüşü, `tests/interaction.test.ts` klaviaturanı, gecə rejimini, fokusun qaytarılmasını və paylaşmanı sınayır.
- `tests/reader.test.ts` iki cihazı, göndərişin təkrarını, gizlədilməni və gündəlik təmizləməni sınayır. Qalan qəbul sübutları və məhdudiyyətlər [hesabatdadır](../docs/delivery/cloudflare/status.md).
- `30 3 * * *` yalnız lokal sınağın UTC təmizləmə cədvəlidir. Laravel konfiqurasiyası ilə uyğunluğu yığımda yoxlanır. Sınaq vaxtı keçmiş oxucu heşlərini, sürət həddi qeydlərini və formaların müvəqqəti şifrəli məlumatını məhdud sayda silir. Aktiv Cloudflare işi yaradılmır.

## CF-05 · Texniki SEO

`npm test` 1 939 Laravel sorğusunu müqayisə edir. Tam sintetik kataloq üçün yığımdan sonra bu əmri işə sal.

```sh
LAVBE_FULL_CRAWL=1 ./node_modules/.bin/vitest run tests/parity.test.ts --maxWorkers=1 --testTimeout=90000 --hookTimeout=90000
```

`tests/release-seo.test.ts` mövcud PHP buraxılış yoxlayıcısını lokal Worker qarşısında işlədir. 50 100 açıq ünvanlı ssenari ayrıca lokal D1 bazasında yaradılır. Sınaqda `0011_sitemap.sql` qismən indeksini də tətbiq et. Köhnə vəziyyətə qayıtmaq üçün yalnız sintetik bazanı əvvəlki commit-in miqrasiyaları ilə yenidən qur. Lövbər kimi real domen və ya hesab istifadə etmə. `INDEX_HEADER_MODE=compare` yalnız test sürücüsünün yerli sorğularına aiddir. Yayımlama, DNS, IndexNow göndərişi və kənar xidmətlər bağlıdır.

## CF-06 · Etiraz və əvvəlki sahiblik

`npm run build` tamamlandıqdan sonra `./node_modules/.bin/vitest run tests/appeal.test.ts tests/transfer.test.ts tests/transfer-compat.test.ts tests/reader.test.ts --maxWorkers=1 --testTimeout=90000 --hookTimeout=90000` ilə seçilmiş axınları işə sal. 0012–0014 miqrasiyalarını birlikdə tətbiq et. D1 sınağı Laravel-in yerli PHP bcrypt yoxlamasına uyğunluğu təsdiqləyir. Yeni asılılıq yalnız cloudflare qovluğuna aiddir.

Müqayisə üçün yalnız yaddaşdakı sintetik hesab, qərar, etiraf və rəy işlədilir. scripts/transfer-compat.php ayrıca operator giriş nöqtəsi deyil. Testin ötürdüyü məlumatı fayla, jurnala və CI artefaktına çıxarma. Sessiyaları və bərpa kodlarını saxlamadan yekun nəticəni qeyd et. Geri dönüş üçün əvvəlki lokal versiyanı və onun boş sxemini yenidən qur. İstehsal bazasının dəyişdirilməsi nəzərdə tutulmur.

### Sintetik heyət

Dəvət üçün `issueStaffInvitation` yalnız lokal test operatorundan çağırılır. Yalnız `@example.invalid` ünvanı keçərlidir. Yeni hesabın aktivləşməsi rol yaratmır. Giriş sessiyası, MFA təsdiqi və səlahiyyətlər ayrıca yoxlanır. Məktub simulyasiyası `staff_mail` cədvəlində qısa müddətli şifrəli məzmun saxlayır. Açarlar hər sınaqda yaddaşda yaranır. Dəvət, MFA, profil və səlahiyyət ssenariləri üçün `npm run build` ardından `./node_modules/.bin/vitest run tests/staff-*.test.ts --maxWorkers=2 --testTimeout=90000 --hookTimeout=90000` işlət. Bu sınaqda real hesab, parol, e-poçt və MFA sirri istifadə etmə.

## CF-10 · Təcrid olunmuş tutum sınağı

`npm run build` ardınca bu qovluqda, real xidmət və ya hesab olmadan icra et.

```sh
npm run bench
npm run load
node_modules/.bin/tsx bench/index-options.ts 100000
node_modules/.bin/tsx bench/queue-sample.ts
python3 -B scripts/costs.py
git diff --exit-code ../docs/delivery/cloudflare/costs.csv
```

Son iki əmr Git-dəki ümumi göstəricilərdən hesabı yenidən qurur. Yeni məlumatla müqayisə üçün əvvəl `.generated/` altındakı scale.json, load.json, index-options-100000.json və queue-sample.json fayllarını nəzərdən keçir. Ancaq sintetik məcmu nəticələri sənəd qovluğuna köçür. Üçüncü fayl orada index-options.json adlanır. Hostun sürət göstəricilərinin dəyişməsi gözlənilir. Tranzaksiya yoxlaması, sıralama, uyğunluq və aşkar limit pozuntuları ayrıca qiymətləndirilir. Təcrübə indeksləri istifadəçi axtarışına qoşulmur.

## CF-11 · Qəbul və geri dönüş

Lokal tətbiq standart halda şəxsi rejimdədir. [Mühit nümunəsi](wrangler.environments.example.json) məlumat bazalarını, potensial növbələri və keş prefikslərini ayırır. Nümunə üçün resurs yaradılmır, marşrut qoşulmur, uzaq giriş açılmır. Həqiqi açarları Wrangler fayllarına və test qovluqlarına yazma.

`npm run check` inventarı, yığımı, Vitest və brauzer sınaqlarını, ssenari əhatəsini, TypeScript, miqyas və yükü yoxlayır. Bütün sintetik HTTP variantları üçün `LAVBE_FULL_CRAWL=1 npm run check` işlət. `npm run test:evidence` yalnız sınaq və ssenari yoxlaması üçündür. Müvəqqəti results.json faylı lokaldır. Yalnız məhdudlaşdırılmış statistik scenarios.json sənədləşdirilə bilər.

MariaDB quraşdırılmış təmiz checkout-da `npm run rehearse -- --check`, sonra `python3 -B scripts/bridge/drill.py` işlət. Məşq şəbəkəyə açılmamış müvəqqəti bazalardan istifadə edir. [Sınaq sərhədləri](../docs/delivery/cloudflare/bridge.md), [əhatə](../docs/delivery/cloudflare/coverage.md) və [keçid planı](../docs/delivery/cloudflare/runbook.md) ayrıdır.

### Qapalı oxu sınağı

LAV-155 üzrə yalnız oxu rejimində 17 dili sınamaq üçün yuxarıdakı asılılıqları quraşdırdıqdan sonra `cloudflare/` qovluğunda aşağıdakı əmrləri icra et. Wrangler üçün hər dəfə boş, ayrıca qovluq seç. Generator 221 uydurma nümunə yaradır. Yarımçıq və ya əvvəlki bazanı yenidən istifadə etmir.

```sh
set -eu
export WRANGLER_SEND_METRICS=false
npm run test:private
state=$(mktemp -d)
w=node_modules/.bin/wrangler
"$w" d1 migrations apply REHEARSAL_DB --config wrangler.private-reader.jsonc --local --persist-to "$state"
"$w" d1 execute REHEARSAL_DB --config wrangler.private-reader.jsonc --local --persist-to "$state" --file .generated/private-reader.sql
"$w" dev --config wrangler.reader-window.jsonc --config wrangler.private-reader.jsonc --ip 127.0.0.1 --port 8796 --local --persist-to "$state"
```

Brauzerdə [yerli oxu pəncərəsini](http://127.0.0.1:8796/az) aç. Lokal pəncərə CSS, şrift və şəkilləri verir. Daxili [service binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/) yalnız icazəli oxu marşrutunu və lokal ünvanı ötürür. Brauzerin kukiləri, başlıqları və formaları xidmətə ötürülmür. Skriptlər, hesab, dərc, reklam, indeks göndərişi və planlayıcı bağlıdır. Ətraflı şərtlər [keçid sənədindədir](../docs/delivery/cloudflare/runbook.md).
