# Lavbe · Lokal Workers sınağı

İstehsal tətbiqi Laravel olaraq qalır. Bu qovluq yalnız sintetik məlumatla işləyir. Wrangler konfiqurasiyası real bazaya bağlanmır. Workers.dev və preview URL-ləri bağlıdır. HTTP sınağı loopback ünvanını, sınaq rejimini və sabit saatı birlikdə tələb edir. Miniflare xarici sorğuları rədd edir. Həqiqi sirr və dotenv faylı işlətmə.

PHP 8.4 və ya 8.5, PDO SQLite, intl, mbstring, Composer, Python 3.10+, Node 24 və Chromium lazımdır. Təmiz checkout-da kökdən icra et.

```sh
composer install --no-interaction --prefer-dist
npm ci --ignore-scripts --no-audit
npm run build
cd cloudflare
npm ci --ignore-scripts --no-audit
# Sistemdə macOS Google Chrome yoxdursa
./node_modules/.bin/playwright install chromium --only-shell
npm run check
```

- `npm run inventory` Artisan nəticəsi ilə saxlanmış inventarı qarşılaşdırır. İstinad versiyası dəyişdikdə `python3 -B scripts/inventory.py` ilə fərqi ayrıca nəzərdən keçir.
- `npm test` kataloqu Laravel tərcümələrindən çıxarır, Wrangler dry-run yığımını lokal workerd üzərində yoxlayır. Chromium sorğularını həmin Worker cavablandırır. `npm run typecheck` strict rejimdə tətbiqi yoxlayır.
- `npm run bench` müvəqqəti SQLite bazasındakı Laravel sorğularını lokal D1 ilə müqayisə edir. `npm run load` adi və paralel sorğuları ölçür. Testlərdən sonra yalnız ümumi nəticələri olan `.generated/scale.json` və `.generated/load.json` saxlanıla bilər. Şəxsi cavabları artefakta yazma.
- `python3 -B scripts/costs.py` sənədlərdəki ölçü nümunələrini oxuyub ssenari cədvəlini yeniləyir. Tarifi və fərziyyələri [qərar sənədində](../docs/delivery/cloudflare/decision.md) yoxla.

Hazırkı əhatə və qalan təhvil şərtləri [vəziyyət hesabatındadır](../docs/delivery/cloudflare/status.md).

CF-03 üçün [məlumat keçidi sınağı](../docs/delivery/cloudflare/migration.md) ayrıca MariaDB prosesindən istifadə edir.

## Oflayn sınaq

Əvvəl kökdə npm run build, sonra bu qovluqda npm run build icra et. Yığım Vite manifestindən, mövcud ikonlardan, mövzu parametrlərindən və oflayn qabıqdan istifadə edir. Public qovluğunun özü yayımlanmır. Wrangler yalnız müvəqqəti statik qovluğu görür.

`node_modules/.bin/vitest run tests/pwa.test.ts --testTimeout=90000` lokal Chromium profilini açır, yalnız loopback üzərində sınaq serverinə qoşulur, keş versiyasını dəyişir, silinməni yoxlayır və bağlantını kəsir. Sonda köhnə versiya açarı ilə ümumi oflayn səhifə yenidən yoxlanır.
