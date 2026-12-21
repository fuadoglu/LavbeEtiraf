# Yazı və mobil oxu üzrə qəbul protokolu

[#342](https://github.com/fuadoglu/LavbeEtiraf/issues/342) · LAV-166 · `codex/lav-166-writing-mobile`

Müqayisə bazası `cc1b080`, tətbiq kodu `d31e97a`. Müqayisə Cloudflare Worker və D1-in yerli Miniflare mühitində eyni sintetik yazılarla aparılır. Ortaq JS və CSS həm Worker, həm də Laravel tərəfindən istifadə olunur. Laravel marşrutlarının HTML-i və Worker cavabları ayrıca müqayisə edilir. İstehsal bazası, real yazılar, xidmət hesabları, AI, reklam və ödənişli şəbəkə çağırışları sınağa daxil deyil.

## Tapıntılar

| ID və növ | Ekran, dil, ölçü, rejim | Təkrar və səbəb | Dəyişiklik və yoxlama |
|---|---|---|---|
| W01 · P0 xəta | /az/write, 390×844, gündüz | 48 simvol və 17 simvolluq başlıq yaz, aktiv “Yaz”a toxun. Keçid yeni GET açırdı. | `feed.tsx`, `view.tsx`, `site-header`, `site-navigation`, `app.js` eyni sənədin formasına aparır. JS açıq və bağlı halda 0 yeni sorğu, hər iki dəyər və 7–13 seçimi qalır. WebKit-də sahənin özünə anker seçimi sıfırladığı üçün forma hədəflənir. |
| W02 · P0 xəta | Eyni forma, 390, gündüz | 5 999 simvolun əvvəlinə 23 əlavə et. Sayğac dəyəri kəsdiyi üçün 22 son simvol itirdi. | `app.js`, `write.tsx`, `comment.tsx`, Blade formaları və 17 dil paketi. 6 022 simvol, 22 artıq, kursor 23, göndəriş 0. Bir geri qaytarma ilə ilk dəyər bərpa olunur. IME, 5 999/6 000/6 001/6 022, emoji və seçimi əvəzləmə sınaqları var. |
| W02 · P1 xəta | Bütün mətn redaktorları, hər iki mövzu | Sərhəddə yeni sətir və emoji göndər. HTML forması sətir keçidini CRLF ilə göndərə bilir. | `NormalizeEditorNewlines.php`, `write.tsx`, `comment.tsx` LF ilə sayır. PHP və Worker sərhəd testi keçdi. Mətn sahələrində UTF-16 `maxlength` aradan qaldırıldı. Kod və axtarış sahələri öz hədlərini saxlayır. |
| W03 · P0 xəta | Qonaq və heyət, 320/390, gündüz | Limit aşımı, dolu və bloklanmış yaddaş, iki tab, köhnə qəbul səhifəsi. Əvvəlki nüsxə əvəzlənə bilirdi. | `app.js` açıq razılıq, versiya, rol, müddət və göndəriş nişanını yoxlayır. Düzgün nüsxə qalır, son səhv görünür. Şəxsi ad və yaş razılığı saxlanmır. İlkin seçim bağlıdır. |
| W03 · P0 xəta | Qonaq, 390, üç mühərrik | Göndərişi yarıda kəs, 419/422/429/503 və gözlənilməz 200 qaytar, iki dəfə göndər. | `app.js` tanınan qəbul cavabına qədər redaktoru saxlayır. Təkrar cəhd eyni açarı daşıyır. İkili göndərişdən bir POST və 201 alındı. Vaxt həddi 30 saniyədir. Şəbəkə kəsilməsi sınağında lokal sorğu dayandırıldı. |
| M01 · P1 xəta | Lent, yazı, rəy, AZ 320×568 və 360×640, hər iki rejim | İlk girişdə panel 320-də mətni örtürdü. Səbəb bildirişin sənədin sonuna daşınması və sabitlənməsi idi. | `app.js`, `lavbe.css`, `consent.tsx`. Bildiriş dolu lentdə ikinci kartdan sonra, redaktorun altında öz yerindədir. Eyni ölçülü qəbul və imtina saxlanır. X seçim vermir. |
| M02 · P1 xəta | DE, NL, RU, ES, FI, PT-BR, 320–390, hər iki rejim | Dar düymədə yan-yana nişan və mətn sözləri bölürdü. Səhifə daşması sıfır idi. | `valley.css` 430 px-dək nişanı yuxarı alır. DOM Range ilə əvvəl 20 bölünmə, sonra 0. |
| M03 · P1 dizayn | /az/write, 390×844, gündüz və gecə | Sahə hündürlüyü və təkrarlanan boşluqlar göndərişi aşağı itələyirdi. | `reading.css`, `_form.blade.php`, `write.tsx`. Redaktor 222 → 219 px, göndəriş 1 642 → 1 436 px. Mövzu seçimində moderatorun rolu izah edilir. Açıq ad və gözlənti sahələri görünür. |
| M04 · P1 dizayn | Etiraf, 320/390/1440, iki rejim | Rəy keçidi tövsiyələrdən sonra idi. Üç əməliyyat eyni vurğuda idi. | `detail.tsx`, `comment.tsx`, `public.blade.php`, `reading.css`. Keçid tövsiyələrdən əvvəl mövcud formaya fokuslanır. Bağlı müzakirədə çıxmır. Dəstək, paylaşma, şikayət yanaşıdır. |
| UI-27 · P1 xəta | Rəy, birbaşa və müəllif cavabı, davam, JS bağlı | Server limiti aşanda Worker yalnız xəta və geri keçid qaytarırdı. | `comment.tsx` eyni sorğudakı mətni yalnız şəxsi 422 formasında düzəltməyə verir. İcazə yoxlaması yenidən işləyir. `no-store`, `noindex` və xarici etiket izolyasiyası saxlanır. |
| UI-17 · P2 xəta | Lent və mövzu, bütün dillər | Uzun sözü olan kartda simvol sayı qədər kəsilən mətn izahsız bitə bilirdi. | `view.tsx`, `feed-items.blade.php` təsdiqlənmiş mətndən mövcud təsvir funksiyası ilə cümlə, söz sərhədi və ya üç nöqtə alır. Axtarışdakı vurğu ayrıca qalır. |

## Ekran və rol əhatəsi

| İstifadəçi | Marşrutlar və halları | Yoxlama mənbəyi |
|---|---|---|
| Oxucu | Ana səhifə, mövzu və alt mövzu, yeni/həftəlik/məşhur, boş və dolu lent, səhifələmə, axtarış, dəstək, etiraf, şikayət, hüquqi səhifələr, 404, oflayn | UI-01–17, UI-19–24, UI-28–33, UI-39–41, UI-43. Worker inventarı, `parity`, `navigation`, `interaction`, `reader-standards`, `pwa`, `matrix`, `locales` |
| Yazı müəllifi və cihaz sahibi | Yazı, redaktə, rəy, cavab, davam, bərpa, Mənim, etiraz, geri çəkmə, silmə, qadağan və köhnə icazə | UI-03, UI-18, UI-25–27, CFG-02, PWA-03. `write`, `reader`, `detail`, `appeal`, `device-privacy`, `draft-storage`, `check` |
| Moderator | Giriş, MFA, dil səlahiyyəti, növbə, qərar, şikayət, etiraz, versiyalar, yazı | UI-34–38, UI-42. `staff-auth`, `staff-queue`, `staff-grants`, `staff-cases`, `staff-stories`, `staff-layout` |
| Admin | Məhdud menyular, axtarış, 900/901 sərhədi, cədvəl, toplu önbaxış və xəta, təqvim, hesabat, ayarlar | UI-34–38, UI-42. `staff-layout`, `staff-settings`, `staff-bulk`, `staff-growth`, `staff-workspace`, `jobs` |
| Ümumi | Bütün dillər, razılıq, analitika, indeksləmə, URL və sitemap, PWA aktivləri, şəxsi sahələr | LOC-01–08, ADV-02/03, PWA-03, SEO. `consent`, `production-entry`, `release-seo`, `sitemap`, `pwa` və sənəd yoxlamaları |

Marşrutların maşınla oxunan siyahısı [inventarda](cloudflare/inventory.json), Laravel ilə müqayisə [uyğunluq cədvəlində](cloudflare/parity.csv) saxlanır. Rol cədvəli avtomatik və brauzer sınaqlarını qruplaşdırır. Hər bir vəziyyətin hər bir real cihazda əl ilə yoxlandığını bildirmir.

## Təkrar icra

Təmiz iş ağacında README-dəki PHP, Composer, Node və Python mühitini hazırla. Yalnız təcrid edilmiş test bazası istifadə et. Aşağıdakı addımlarda test sirlərini və login məlumatlarını qeyd etmə. MariaDB qrupu ayrıca boş test bazasında miqrasiyalardan sonra işlədilir.

```sh
composer install --no-interaction --prefer-dist
npm ci --ignore-scripts --no-audit
npm run build
npm run test:js
composer test
python3 scripts/check_docs.py
python3 -B -m unittest discover -s scripts
node scripts/check_wireframes.mjs
python3 scripts/check_wireframes_browser.py
git diff --check
cd cloudflare
npm ci --ignore-scripts --no-audit
npm run build
npm run typecheck
npm run inventory
LAVBE_FULL_CRAWL=1 npm run test:evidence
export UX_STRICT=1
for browser in chromium webkit firefox
do
    UX_BROWSER="$browser" node --import tsx bench/reading-audit.mjs check
done
for suite in stress matrix locales measure
do
    node --import tsx bench/reading-audit.mjs "$suite"
done
```

Playwright mühərrikləri yoxdursa lock faylındakı versiya ilə quraşdır. `--chromium` yerli Chrome yolunu seçə bilər. Müqayisə zamanı `UX_OUTPUT` üçün iki ayrı yerli qovluq seç. Baza ağacının yığılmış `cloudflare` qovluğunda yeni ssenarinin mütləq yolunu işlət. `probe` köhnə qüsuru təkrar edir və ilkin ağacda uğursuz olmalıdır. Baza matrisini `UX_STRICT` olmadan qeyd et. `check` və `stress` son versiyanın qəbul sınaqlarıdır. Brauzer sessiyaları birdəfəlikdir. WebKit-in təhlükəsiz sessiya kukiləri üçün HTTPS yalnız lokal sınaq serverində işləyir.

Əlavə ölçmələr üçün sınaq alətlərini repodan kənar qovluqda saxla. `LH_MODULES` Lighthouse 13.9.1 və Puppeteer Core 26.3.0 paketlərinin `node_modules` qovluğudur. `AXE_PATH` axe-core 4.14.1 paketinin `axe.min.js` faylına, `PNG_MODULES` isə pngjs 7.0.0 paketinin `node_modules` qovluğuna aparır. Bu asılılıqlar istehsal yığımına daxil edilmir.

```sh
node --import tsx bench/reading-audit.mjs a11y
node --import tsx bench/lighthouse.mjs ux
```

## Sürət və əlçatanlıq

Lighthouse 13.9.1 və Chrome 159 ilə yerli HTTP/1.1, mətn üçün gzip səviyyə 6. Eyni sintetik nümunələrlə hər xana üç soyuq açılışın medianıdır. Kök URL dil seçiminə görə eyni hosta yönləndirir. İlkin nəticələr ayrıca saxlanır. CPU və şəbəkə simulyasiyası real istifadəçi məlumatını əvəz etmir.

| Profil və səhifə | LCP, ms əvvəl → sonra | TBT, ms əvvəl → sonra | CLS əvvəl → sonra | Sorğu əvvəl → sonra |
|---|---:|---:|---:|---:|
| Mobil / | 1 308 → 1 374 | 109 → 0 | 0 → 0 | 43 → 43 |
| Mobil /az | 1 216 → 1 213 | 179 → 0 | 0 → 0 | 43 → 43 |
| Mobil etiraf | 1 115 → 1 064 | 27 → 35 | 0 → 0 | 33 → 33 |
| Mobil /az/write | 1 075 → 1 070 | 151 → 111 | 0 → 0 | 29 → 29 |
| Masaüstü / | 778 → 745 | 0 → 0 | 0 → 0 | 50 → 50 |
| Masaüstü /az | 692 → 726 | 0 → 0 | 0 → 0 | 50 → 50 |
| Masaüstü etiraf | 294 → 293 | 0 → 0 | 0 → 0 | 36 → 36 |
| Masaüstü /az/write | 620 → 625 | 0 → 0 | 0 → 0 | 30 → 30 |

Sıxılmış CSS 25 400 → 25 509 bayt, JS 6 406 → 7 879 bayt. Razılıq idarəsi birinci tərəf HTML/CSS/JS daxilindədir. Xarici analitika, reklam və ayrıca CMP bu ölçmədə 0 sorğu, 0 baytdır. Real reklam hərracı və real INP ölçülmür. Mobil kök səhifəsinin median LCP-si təxminən 65 ms, masaüstü AZ lentininki 34 ms artdı. Üç sınaq səbəbi və ya statistik əhəmiyyəti sübut etmir.

`a11y` iki rejimdə 9 səhifəni axe-core ilə yoxlayır. Seçilmiş idarələrdə ön rəng və yazı şəffaf ediləndən sonra ekrandakı fon pikselləri müqayisə olunur. Teksturalı fonlarda nəticə nümunənin 5-ci persentilidir. Tam WCAG sertifikatı verilmir. 320 px dar ekranın artırılmış sətir, söz və hərf məsafəsi ayrıca yoxlanılır.

## Geri dönüş və məhdudiyyətlər

Mənbə ağacında ardıcıllıq `ff6cd3a` → `31c26d2` → `d9b4f4c` → `d31e97a` şəklindədir. Eyni JS, şablon və CSS fayllarına sonrakı mərhələlər də toxunur. Geri dönüş lazımdırsa əvvəlki təsdiqlənmiş ağacı ayrı mühitdə bütöv yığ, sına və yalnız razılaşdırılmış buraxılışla JavaScript, CSS və serveri birlikdə dəyiş. D1 və MySQL sxemi dəyişmir. Qaralama v2, cihaz və rol açarları saxlanır. Brauzer yaddaşını toplu təmizləmə. Köhnə paket yenidən mətn itkisi yarada bildiyi üçün redaktə açıqkən məcburi yeniləmə etmə.

Fiziki iPhone Safari, Android Chrome, sistem klaviaturası, VoiceOver, TalkBack, real quraşdırılmış standalone PWA və yeni ifadələrin sahibi tərəfindən dil baxışı açıqdır. Emulyasiya edilmiş brauzerdə keçən sınaqlar bu maddələri bağlamır. Bu dəyişikliklər üçün ayrıca merge və istehsal yayımı qərarı tələb olunur.
