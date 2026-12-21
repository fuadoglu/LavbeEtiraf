# CF-01–11 · Marşrutların sübut xəritəsi

LAV-153-dəki ilkin `parity.csv` 119 metod və yol sətrini əhatə edir. 59 GET, 59 POST və 1 PUT var. Bu sətirlərdəki 56 qonaq, 26 heyət, 24 admin, 9 sahib və 4 qorunan sistem rolu nəzərdə tutulan giriş qrupudur. Laravel 119 sorğunun hamısını anonim və sahəsiz icra edib. Hər birində `db_effect=-` olması uğurlu yazını yoxlamır. Köhnə generator 20 HTTP, 1 manifest və 98 axın sətrinə fayl xəritəsindən avtomatik PASS yazırdı. `test_id` Laravel sorğusunun açarı idi. Dəyişiklikdən əvvəlki bu nəticələr marşrut bərabərliyinin sübutu sayıla bilməz.

[Cari cədvəldə](parity.csv) PLANNED müqavilədə nəzərdə tutulmuş yoxlamanı göstərir. Anonim istinad sorğusunun rolu, faktiki nəticəsi və bazaya təsiri həmin sorğuya aiddir. `expected_effect` səlahiyyətli axında gözlənən ayrıca təsirdir. Hər metod üçün bir və ya bir neçə ssenari müəyyən olunur. Yalnız bütün əlaqəli testlər uğurlu olarsa həmin sətir icra nəticəsində PASS alır. Qismən əhatə edilən rol, şərt və variantların hamısının eyniliyi buradan çıxmır. Test adları `cloudflare/tests` qovluğuna aiddir.

| Mərhələ | Hansı yoxlamanı dəqiq göstərmək olar | Açıq risk |
|---|---|---|
| CF-01 | `inventory.py` Artisan siyahısını və Laravel-in anonim cavablarını toplayır. `parity.test.ts` seçilmiş sintetik HTTP cavablarını müqayisə edir. | Anonim sorğuda yazma baş verməməsi səlahiyyətli sorğunun asılılıqlarını əvəz etmir. Test, ssenari və real nəticə ayrı saxlanır. |
| CF-02 | `parallel.test.ts` testində “10 rounds × 20 concurrent calls per operation with duplicates and rollback” yoxlanır. `bench/scale.ts` və `load.json` ayrıca yükü ölçür. | Paralellik sınağının bu hissəsi `operations.ts` əmrlərini çağırır. Hər sonrakı inzibati HTTP əməliyyatının 200 təkrarı kimi təqdim olunmasın. |
| CF-03 | `npm run rehearse` sintetik köçürməni yoxlayır. `transfer-compat.test.ts` “Laravel → Worker → Laravel” seçilmiş sahibliyin bərpasını sınaqdan keçirir. | Oxu proyeksiyası yazılan bütün Worker cədvəllərinin geri köçürülməsinə təminat vermir. Canlı mutasiyaların geri dönüşü ayrıca keçid şərtidir. |
| CF-04 | `browser.test.ts` “Chromium without JS” 17 dildə lent, mövzu, alt mövzu, 2-ci səhifə və detalı yoxlayır. `parity.test.ts` 17 manifestin JSON məzmununu, `pwa.test.ts` oflayn qabığı və versiya dəyişməsini yoxlayır. | HTML müqayisəsi seçilmiş sahələrlə məhduddur. Fiziki telefon və Safari ayrıca sınaq istəyir. |
| CF-05 | `parity.test.ts` 1 939 standart, geniş rejimdə 3 129 sorğunu müqayisə edir. XML müqayisəsi tam mətn üzrədir. `release-seo.test.ts` 50 100 açıq yazı, boş dil və buraxılış yoxlayıcısını əhatə edir. | 50 185 ünvan sabit sintetik kataloqdur. Canlı indekslənmə və paralel dərc zamanı hər hissənin eyni anı əks etdirməsi ölçülməyib. |
| CF-06 | `ownership.test.ts` bərpa və geriçəkmə, `appeal.test.ts` etiraz, `public-visibility.test.ts` təsdiqlənmiş cari versiya, `device-privacy.test.ts` brauzerin unudulması üçündür. | Sahib sorğuları üzrə Laravel ilə eyni başlanğıc vəziyyətində ayrı-ayrı HTTP müqayisələri hələ tələb olunur. |
| CF-07 | `staff-auth`, `staff-grants`, `staff-cases`, `staff-stories`, `staff-participation`, `staff-growth`, `staff-write`, `staff-bulk` və `staff-automation` testləri səlahiyyətli Worker ssenariləridir. | Lokal məktub və süni provayderlər real çatdırılmanı sübut etmir. Rol yoxlaması anonim PHP yönləndirməsindən ayrıdır. |
| CF-08 | `scheduler.test.ts` hazırlıq və qorunan sistem yollarını, `discovery-jobs.test.ts` sintetik provayder keçidlərini sınaqdan keçirir. | Həqiqi planlayıcı, növbə və provayderlərdə icra təsdiqi ayrıca tələb olunur. |
| CF-09 | `staff-settings.test.ts` “signed feed” və “analytics, ads and aggregate opt-ins” ayrı qərarları yoxlayır. `mobile.json` 75+75 ölçmədə düzəlişdən sonra 15 qrupun 15-də median, 11-də ən pis həddin keçdiyini göstərir. | LAV-154 sınağında imzasız `feed/ad-check` 403, düzgün imza ilə razılıqsız sorğu 404, cari versiya və icazə ilə 204 qaytarır. Dörd zəif qrup və real p75 açıqdır. |
| CF-10 | `costs.csv` 100 yazı/gün, 100 min baxış/ay üçün iki ssenaridə pik D1 oxunuşunu 1 815 034 və 5 406 571 hesablayır. | İkinci ssenaridə pulsuz kvota aşılır. Hesabın faktiki ortaq istifadəsi təsdiqlənməyib. |
| CF-11 | `runbook.md` keçidi planlaşdırır. `npm run check` inventar, yerli yığım, Vitest, tip, miqyas və yük sınaqlarını işə salır. | Lokal [məşq](bridge.md) məhdud sintetik dəyişikliklər üçündür. İcazəli staging, bütün dəyişikliklərin əks sinxronizasiyası və tam qəza məşqi açıqdır. |

## LAV-154 · Faktiki icra

[İcra nəticəsi](scenarios.json) 119 metod və yol üçün seçilmiş 493 test əlaqəsini əhatə edir. 21 sətir PHP və Worker arasında seçilmiş HTTP cavablarını müqayisə edir. 98 sətir yalnız Worker-in xüsusi sınaqlarına bağlanır. Nəticə 119/119 PASS-dır. 493 sayına eyni testin müxtəlif marşrutlarla əlaqəsi də daxil ola bilər. 3 129 sorğulu geniş HTTP dəsti bu əlaqələrdən ayrıca ölçülür. Hər rolun və hər yan təsirin eyniliyi üzrə qəbul açıqdır.

- İmzasız reklam yoxlaması 17 dildə 403 qaytarır. Təsdiqlənmiş imza olsa da razılıq və uyğun versiya yoxdursa nəticə 404-dür. İcazəli yol 204-dür. Rəy səhifəsində birbaşa giriş, olmayan rəy üçün 404, mövcud gözləyən rəyin bərpası və şəxsi başlıqlar yoxlanıb.
- `contention.test.ts` həqiqi yerli POST sorğularında 10 dövrənin hər birində eyni qərar üçün 20 rəqabətli təsdiq, habelə 20 təkrar və müstəqil reaksiya göndərir. Tək audit, tək yayım, düzgün say və oxucuya görünən nəticə yoxlanır.
- `jobs.test.ts` eyni prinsiplə 200 büdcə rezervini və 200 planlayıcı çağırışını yoxlayır. İlk, yüklü keçiddə təqvimin 45 saniyəlik sınaq həddi bitdi. Sınağın həddi 120 saniyəyə qaldırıldı. Bütün yoxlamalar və paralel sorğular saxlanıldı. Təkrar sınaqda təqvim 8,45 saniyəyə keçdi. Heç bir real xidmətə çıxış yoxdur.

## Təkrar sınaq

Təmiz checkout-da asılılıqlar və kök Vite yığımı hazır olduqdan sonra aşağıdakı əmrlər `cloudflare` qovluğunda işlədilir. Standart paket geniş HTTP müqayisəsini və MariaDB məşqini əvəz etmir.

```sh
LAVBE_FULL_CRAWL=1 npm run check
python3 -B scripts/inventory.py --check --results .generated/results.json --report .generated/scenarios.json
./node_modules/.bin/vitest run tests/public-visibility.test.ts tests/device-privacy.test.ts tests/staff-settings.test.ts tests/parallel.test.ts --maxWorkers=1 --testTimeout=90000 --hookTimeout=90000
npm run rehearse -- --check
python3 -B scripts/bridge/drill.py
```

Şəxsi sınaq nəticələri, prosesin tam çıxışı və müvəqqəti qovluqlar paylaşılmır. Ssenari hesabatında yalnız məlum test identifikatorları, sınaq əhatəsi, say və nəticə yer alır. Eyni sınaq birdən çox marşrutun birgə davranışını əhatə edə bilər. Ümumi sınaq sayını hesablamaq üçün sətirlər üzrə sayları toplamaq olmaz.
