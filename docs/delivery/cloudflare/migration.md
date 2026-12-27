# CF-03 · Məlumat keçidinin lokal məşqi

[İstinad sınağı](https://github.com/fuadoglu/LavbeEtiraf/commit/ef9b9328b6236640e855d32069ff48fe4a9857ca) və [iş #278](https://github.com/fuadoglu/LavbeEtiraf/issues/278). Test CLI-si heç bir uzaq giriş parametri qəbul etmir. Müvəqqəti MariaDB şəbəkəyə qulaq asmır. Lokal D1 hər işə salınmada boş yaradılır. İstehsal ixracı, işlək girişlər və hesab məlumatları burada yoxdur.

## Əmrlər

Təmiz checkout, PHP pdo_mysql, MariaDB server və klient, Composer, Node 24 və cloudflare qovluğunun lock asılılıqları tələb olunur.

```sh
cd cloudflare
npm run migration -- --check
npm run rehearse -- --check
python3 -B scripts/locks.py
```

Birinci əmr 67 Laravel miqrasiyasını müvəqqəti MariaDB-də tətbiq edir, yalnız sxemi çıxarır və DDL-i yoxlayır. İkinci əmr 17 dildə sintetik məlumat üzərində idxal və geri dönüşü icra edir. Üçüncü əmr kodun çağırış yerlərini yoxlayır. Müvəqqəti çıxışlarda yalnız sxem saxlanır.

## Məlumat və məhdudiyyətlər

- [Sxem](schema.json) 62 cədvəl, 619 sütun, əsas açarlar daxil 201 açar və indeks, 55 xarici açar əlaqəsi, nullable, mənbə tipləri, default, müqayisə qaydası və yoxlama şərtlərini göstərir. D1 üçün ayrıca import sxemində cədvəllər lv_ prefiksi alır. JSON üçün json_valid, xarici açarlar üçün silmə və yeniləmə davranışı saxlanır.
- Discover üçün Laravel-də saxlanılan gündəlik göstəricilərin ayrıca idxal cədvəli var. Bu, lokal məşq üçündür. Canlı Worker öz mövcud cədvəllərindən istifadə edir.
- BIGINT və DECIMAL itkisiz mətn kimi oxunur. 9 007 199 254 740 993-dən başlayan ID-lər ilkin dəyərinə uyğun qaytarılır. Tarixlər UTC, mətn UTF-8 formatında daşınır. Eyni görünən birləşik işarələr dəyişdirilmir. Sətirlər açarlara görə sabit ardıcıllıqla alınır. Hər cədvəlin sayı və məzmununun SHA-256 xülasəsi yoxlanır.
- Sxem tam sətir idxalı üçündür. MariaDB collation, avtomatik artım, sayların mətn kimi sıralanması, sütun uzunluğu və default qiymətlərin tətbiq qaydası yazma imkanı açılmadan ayrıca həll olunmalıdır. Şəxsi sessiyaların ötürülməsinə icazə verilmir. Heyət yenidən daxil olmalı və MFA keçməlidir.
- [Tranzaksiya xəritəsində](transactions.csv) LAV-201 zamanı 67 tranzaksiya çağırışı, 119 sətir kilidi və 2 keş kilidi var. D1 strategiyası xidmətə və metoda görə göstərilir. Sınaq əmrləri bütün həmin xidmətləri əvəz etmir. Durable Objects və KV tələb edilməyib.

## Qəbul və qalan risk

136 sınaq qeydi, 7-ci qeyddən sonra kəsilmə, natamam idxalın rəddi, checkpoint-dən davam, tam təkrar idxal, dairəvi etiraf və versiya əlaqəsi, status dəyişməsi, təkrar dəyişiklik, yetim əlaqənin rəddi və orijinal xülasəyə qayıdış yoxlanır. Eyni sorğunun ardıcıl yazmaları JSON qrupu ilə birləşdirilir. Tək atomik əməliyyat üçün 50 sorğu və 500 000 baytlıq giriş qrupu hədləri var. İmtina zamanı qismən uğur elan edilmir. Şifrəli MFA test dəyərini Laravel xidməti D1-dən sonra aça bilir. Canlı açarlar və MFA sessiyası testə daxil deyil.

Yeni sintetik yazı, təsdiqlənmiş versiya və sahiblik qeydi D1-də yaradılır. MariaDB-yə tək tranzaksiyada geri qaytarılır. Dövrü xarici açar versiyadan sonra bağlanır. İkinci tətbiq eyni sətirləri çoxaltmır. Lokalda bir ölçmədə ilkin vəziyyətə qayıdış və xülasə yoxlaması 40,2 ms, yeni yazının geriyə ötürülməsi və yoxlanması 180,1 ms çəkdi. Bu, bütöv saytın bərpa müddətini müəyyən etmir.

**Canlı keçid bağlıdır.** Bu miqyasda mənbə bazasına yalnız sınaq prosesi yazır. Paralel dəyişən istehsal bazası üçün ardıcıl snapshot, atomik keçid nöqtəsi, davamlı checkpoint, bütün cədvəllər üzrə əks jurnal, silinmə konfliktləri, real tutum və rol yoxlaması tələb olunur. Lokal Worker oxuma görünüşünü idxal sxeminə bağlayır. 17 dil üzrə lent, mövzu, detal, axtarış və XML yoxlanır. Birinci yazının gizlənməsi və bərpası da həmin beş səthdə yoxlanır. Ümumilikdə 95 sorğudur. Yazma icazəsi və tam dizayn bu sınaqda yoxdur.

Əlavə [HTTP yazma və əks sinxronizasiya məşqi](bridge.md) real Laravel sahiblik qaydaları ilə dəstəklənən bərpa hallarını ayrıca yoxlayır.
