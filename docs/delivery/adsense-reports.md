# AdSense üzrə aylıq ölkə və dil hesabatı

Adminin artım panelində API ilə alınan təxmini USD gəliri və göstərim sayı ayrıca görünür. Dil ölkədən təxmin edilmir. Hər dilin öz URL kanalı olmalıdır. Eyni göstərimin iki dəfə hesablanmaması üçün nəticələr CSV göstəricilərinə əlavə edilmir. Reklamı göstərmək və hesabatı almaq müstəqil qərarlardır.

## İstehsaldan əvvəl

1. Təsdiqlənmiş AdSense hesabında hər dilin sabit URL prefiksinə uyğun ayrıca kanal yaradın. Tək domen daxilində yolları və üst-üstə düşmədiklərini yoxlayın. [URL kanallarının API təsvirindəki](https://developers.google.com/adsense/management/reference/rest/v2/accounts.adclients.urlchannels) `reportingDimensionId` dəyərindən istifadə edin. Reklam yerinin ID-si və səhifə URL-i bu məqsədə uyğun gəlmir.
2. `LAVBE_ADSENSE_ACCOUNT` dəyərini `pub-` və on altı rəqəm formatında verin. Admin ayarındakı `ca-pub-` nəşriyyatçı kodu həmin hesaba aid olmalıdır. `LAVBE_ADSENSE_CHANNELS` üçün sxem `en=<kanal-id>,pt-BR=<digər-kanal-id>` formasındadır. Bucaq mötərizələrini dəyərlərlə əvəz edin. Hər kanal və kataloqdakı hər dil ən çox bir dəfə yazılır. Yalnız yoxlanmış dilləri əlavə edin.
3. AdSense Management API v2 üçün ayrıca OAuth icazəsini yalnız `https://www.googleapis.com/auth/adsense.readonly` əhatəsi ilə verin. Giriş tokenini qısamüddətli yaradıb təkcə tapşırıq prosesinin `LAVBE_ADSENSE_READ_TOKEN` mühit dəyişəninə təhlükəsiz ötürün. Sirri tətbiqin `.env` faylına, veb prosesinə, CLI arqumentinə, cron sətirinə və jurnala yazmayın. Tokeni yeniləyən xidmət operatorun ayrıca infrastrukturudur. Tətbiq həmin tokenin əhatəsini və hesabdakı kanalın faktiki URL bölgüsünü müstəqil yoxlamır.
4. Miqrasiyaları tətbiq edib mühitin `production` olduğunu, debug rejiminin söndüyünü və demo məlumatlarının olmadığını yoxlayın. Yalnız təsdiqdən sonra `LAVBE_ADSENSE_REPORTS=true` edin və konfiqurasiya keşini yeniləyin. Standart seçim bağlıdır.

## Aylıq əməliyyat

Ayrıca təhlükəsiz cron tapşırığı ayın üçüncü günü Los-Anceles vaxtı ilə 04:00-da tokeni yeniləyib `php artisan lavbe:adsense-report` işlətsin. Adi veb scheduler-ə bu token verilmir. Tətbiq xüsusi ay və ya hesab parametrini qəbul etmir. Yalnız `America/Los_Angeles` saat qurşağında bitmiş son təqvim ayını sorğulayır.

- [Hesabat sorğusu](https://developers.google.com/adsense/management/reference/rest/v2/accounts.reports/generate) HTTPS ilə Google-a yönləndirməsiz göndərilir. [Kanal filtri](https://developers.google.com/adsense/management/reporting/filtering) yalnız göstərilən kanalları əhatə edir. [Ölçülər](https://developers.google.com/adsense/management/metrics-dimensions) `COUNTRY_CODE`, `URL_CHANNEL_ID`, göstəricilər `IMPRESSIONS`, `ESTIMATED_EARNINGS` və valyuta USD-dir.
- [Nəticənin](https://developers.google.com/adsense/management/reference/rest/v2/ReportResult) tarixləri, başlıqları, valyutası, sətir sayı və dəyərləri yoxlanır. Boş, xəbərdarlıqlı, natamam, təkrar, 5000 sətirdən çox və ya naməlum kanallı cavab əvvəlki hesabatı dəyişmir. Açar və xidmət cavabı konsola yazılmır. Çıxış kodu 2 olarsa konfiqurasiyanı, 1 olarsa xidmət icazəsini və nəticənin tamlığını yoxlayın. Ay bitməmiş eyni əmri təhlükəsiz təkrarlamaq olar.
- Uğurlu nəticə həmin ayın API cədvəlini bir tranzaksiyada əvəz edir. Yalnız ay, kanaldan müəyyən edilən dil, ölkə kodu, göstərimlər, dolların milyonda biri ilə təxmini gəlir və yenilənmə vaxtı saxlanır. Dil bölgüsünü dəyişən yeni xəritə ilə təkrar idxalda əhatə dairəsi də dəyişir. Paneldə məlumat yoxdursa naməlum göstərilir. Təchizatçının verdiyi həqiqi sıfır ayrıca göstərilir.
- Ölkə filtrinin üçhərfli kodları [BMT M49](https://unstats.un.org/unsd/methodology/m49/overview/) və [Unicode CLDR](https://github.com/unicode-org/cldr/blob/main/common/supplemental/supplementalData.xml) cədvəlləri ilə ikihərfli regionlara uyğunlaşdırılır. Uyğunluğu olmayan regionlar ümumi siyahıda öz kodu ilə qalır. Digər hesabatların saat qurşağı və ölçmə bazası fərqlənə bilər.
- İlk nəticəni eyni ay, saat qurşağı, kanallar və valyuta ilə provayder panelində ayrıca müqayisə edin. Bağlamaq üçün cron-u dayandırın, tokeni ləğv edin və açarı `false` edin. Əvvəlki nəticələr və CSV saxlanır.

Avtomatik sınaq sintetik HTTP cavablarından istifadə edir. Həqiqi hesabla təsdiqləmə və aylıq cron quraşdırılması operatorun buraxılış işləridir.
