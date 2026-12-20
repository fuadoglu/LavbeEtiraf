# Axtarışın buraxılış yoxlaması

LAV-143 · A8 · SEO-19–SEO-22 · [#294](https://github.com/fuadoglu/LavbeEtiraf/issues/294). Əvvəl [#276](https://github.com/fuadoglu/LavbeEtiraf/pull/276) və [#281](https://github.com/fuadoglu/LavbeEtiraf/pull/281), sonra [#295](https://github.com/fuadoglu/LavbeEtiraf/pull/295) və bu dəyişiklik. Əməliyyat qaydaları [avtomatlaşdırma](search-automation.md) və [provayderlər](search-providers.md) sənədlərindədir.

## İkinci audit

- PASS · Gec oxunan XML axınında görünürlüğü dəyişmiş və silinmiş yazı, boş dil, səhv host, arxivdəki property, yanlış OAuth scope, token tipi və müddəti, söndürülmüş təqdimat, 429 və provayderin yeni kvota gününə keçidi. Sitemap hissəsi yayımdan dərhal əvvəl məlumatı yenidən yoxlayır. Bu, hissə üçün əlavə bir SQL sorğusuna başa gəlir.
- PASS · Mövzu hədlərində təkrar mətnlər və ümumi yazı sayı ayrıdır. SQLite üçün sıx alt mövzu sorğusu dəyişdi. MariaDB sınağında DISTINCT və OFFSET kombinasiyası pt-BR nəticəsini itirdiyinə görə həmin mühərrikdə tam qruplaşdırma saxlanılıb.
- PASS · Əvvəlki mərhələlərin giriş, köhnə MFA, CSV təkrarı, yönləndirmə, gizlənmə və yenidən yayım, xarici xidmət xətası sınaqları da ümumi paketdədir. Xarici göndərişlər sintetik nəqliyyatla əvəz olunur. İndekslənmiş URL sayı yalnız təsdiqlənmiş müşahidəyə bağlanır.

## Performans

[Ölçülər və protokol](seo-benchmark.json). İki təmiz, asılılıqları qurulmuş nüsxədə `python3 -B scripts/seo_bench.py --root ../baseline --compare .` işə salınır. Baza [831d3c3](https://github.com/fuadoglu/LavbeEtiraf/commit/831d3c3). Hər hal üçün 20 nümunə, eyni kompüter, ayrıca SQLite, 17 dil, boş fi, 12 kateqoriya, 72 alt mövzu, son gündə 100 yeni yazı. Cədvəldə p50 / p95 millisaniyə ilə verilib. Kompüterdə paralel işlərin yükü dəyişib. Nəticənin hamısını kod dəyişikliyinə aid etmək olmaz. CPU vaxtı da JSON-da saxlanılıb.

| Cavab | 1 000 əvvəl → sonra | 100 000 əvvəl → sonra | SQL əvvəl → sonra |
|---|---|---|---|
| Lent | 17,8 / 36 → 13,6 / 15,6 | 115,4 / 336,5 → 26,8 / 28,9 | 3 → 3 |
| Kateqoriya | 19,4 / 35,7 → 13,7 / 18 | 82,5 / 137,3 → 46 / 47,4 | 4 → 4 |
| Alt mövzu | 22,6 / 26,6 → 13,9 / 17 | 100,3 / 199,3 → 46,5 / 50 | 2 → 2 |
| Etiraf | 15,6 / 23,4 → 13,2 / 14,6 | 34,9 / 54,6 → 17,9 / 19,4 | 10 → 10 |
| Sitemap indeksi | 4,5 / 4,9 → 4,1 / 5,1 | 329,2 / 415,3 → 182,4 / 209,9 | 2 → 2 |
| Məhdud XML hissəsi | 7,3 / 12,9 → 5,3 / 6,5 | 287,1 / 315,8 → 212,1 / 226,8 | 5 → 6 |

PASS · Hər versiyada kataloq böyüyəndə SQL sayı sabit qaldı. 100 minlik kataloqda ən yüksək əlavə PHP yaddaşı 854 928 baytdan 1 170 376 bayta yüksəldi. İki paralel cron prosesindən biri 100 hadisəni emal etdi, ikincisi sıfır. Əsas iş 206,4 ms-dən 151,8 ms-ə keçdi. Hissə sərhədi kiçik limitlə də yoxlanıb.

## Mobil brauzer

[Üç təkrarın medianı](seo-lighthouse.json). Lokal Chrome, Lighthouse 13.6.0, mobil simulyasiya, təmiz brauzer konteksti, xarici şəbəkə bağlıdır. Lent, kateqoriya və etiraf üçün performans 91, 94, 98, hər üçündə əlçatanlıq və SEO 100. LCP müvafiq olaraq 966, 1 268 və 942 ms. CLS 0,123, 0,026 və 0,006. Lentdə yer dəyişməsinin səbəbi gec yüklənən şrift idi. A8 bal hədləri keçib. Real cihazlarda p75 LCP, INP, CLS və CF-09 hədəfləri ayrıca ölçülməlidir.

[Şrift dəyişikliyindən sonrakı ölçmə](seo-lighthouse-stable.json). Üç lokal şrift ailəsində səkkiz variant üçün font-display optional seçildi. Gec yüklənən şrift artıq ekranda oxunan mətni yenidən sətirlərə bölmür. Zəif bağlantıda ilk ziyarətdə ehtiyat şrift qala bilər. İkinci üçlü ölçmədə hər üç səhifənin median CLS-i 0, LCP-si 961, 1 076 və 752 ms, performans, əlçatanlıq və SEO balları 100 oldu. İlk nəticə də saxlanılıb. Kompüterin yükü, o cümlədən paralel testlər TBT və ümumi bala təsir edir. Buradakı rəqəmlər həmin lokal ölçmələrə aiddir.

[Əlyazma şriftinin erkən yüklənməsi ilə yekun ölçmə](seo-lighthouse-preload.json). Soyuq keşdə əlyazma görünüşünü qorumaq üçün oxucu səhifəsi yalnız istifadə etdiyi Caveat faylını erkən istəyir. Rus dili kiril, digər uyğun dillər latın alt dəstini seçir. Yapon, Koreya və heyət ekranlarında bu istək yoxdur. 17 dildə başlıq yoxlaması və heyət istisnası sınağa əlavə olundu. Üç təkrarın yekun medianları lent, kateqoriya və etiraf sırası ilə performans üçün 100, 99 və 100, LCP üçün 1 087, 1 186 və 925 ms oldu. Hər üçündə CLS 0, əlçatanlıq və SEO 100 oldu.

```bash
work=$(mktemp -d)
npm install --prefix "$work" --ignore-scripts --no-audit --no-fund --save-exact lighthouse@13.6.0 puppeteer-core@25.19.0
cp scripts/seo_lighthouse.mjs "$work"
TMPDIR="$work" node "$work/seo_lighthouse.mjs" "$PWD"
```

## Qəbul və geri dönüş

- PASS · `composer install --no-interaction --prefer-dist`, `npm ci --ignore-scripts`, `npm run build`, `php artisan schedule:list`, `composer test` (544 test), `npm run test:js` (61), `vendor/bin/pint --test`, `python3 scripts/check_docs.py` və `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s scripts` (17). Yalnız boş, təcrid olunmuş test mühiti istifadə edilir.
- PASS · `python3 -B scripts/seo_local_smoke.py` eyni müvəqqəti tətbiq və test bazasında check_seo_release.py və lavbe:seo-audit işlədir. `python3 scripts/check_local_release.py` ayrıca yerli MariaDB 12.1 ilə migration, 14 DB testi, paralel sorğular, bərpa, rollback və təkrar migration sınağını yerinə yetirdi. PHP və verilənlər bazasının digər versiyaları üçün mövcud CI saxlanılıb.
- BLOCKED · Real operator mülkiyyəti, xarici provayderin cavabı, ictimai sitemap təqdimatı, canlı trafikin p75 göstəriciləri və indeks sayı təsdiq edilməyib. Lokal nəticə ilə istehsal buraxılışına qərar verilmir.
- A8 yeni cədvəl tələb etmir. Geri dönüş zamanı yeni inteqrasiyaların keçidlərini bağlı saxla, planlı işləri dayandır, məlumatların nüsxəsini yoxla, əvvəlki tətbiq və asset cütünü bərpa et, keşləri yenilə və nümunə URL-ləri yenidən yoxla. Əvvəlki mərhələlərin müşahidə və növbə cədvəllərini silmə. Son təsdiqlənmiş vəziyyətlə tutuşdurmadan xarici göndərişləri başlatma.
