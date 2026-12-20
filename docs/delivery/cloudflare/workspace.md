# LAV-156 · Qapalı dinamik iş mühiti

[İş #322](https://github.com/fuadoglu/LavbeEtiraf/issues/322) · CF-04, CF-05, CF-06, CF-07, CF-08, CF-10, CF-11.

Sahibin yeni tətbiqi köhnə bazanı daşımadan yoxlaması üçün Workers Free və D1 üzərində iki ayrılmış mühit qurulur. Birinci bazada ilk admin və sistem ayarları olur. İkinci bazada saxta hesab və mətnlərlə yazı sınaqları aparılır. Hər mühitə ayrıca sirr, giriş kodu, ünvan və baza təyin olunur. Əsas domen və mövcud Laravel sistemi dəyişmir. Köhnə nüsxəni idxal etmə.

## Sərhədlər

- `src/workspace.ts` yalnız təyin olunmuş HTTPS hostunu qəbul edir. Giriş kodu POST ilə yoxlanır. Yeddi günlük Secure, HttpOnly və SameSite=Lax kukisi yalnız həmin hostda işləyir. Kodun dəyişdirilməsi əvvəlki girişləri ləğv edir. İctimai robots cavabı bütün yolları bağlayır. WebKit kukisiz müraciət etdiyi üçün yalnız kataloqdan yaradılan dil manifesti və onun üç sabit loqo faylı girişsiz açılır. Bu cavablar bazaya müraciət etmir. Qalan sorğular girişdən keçir. Cavablar noindex və no-store alır.
- Giriş kodu heyətə səlahiyyət vermir. Şifrə və MFA ayrıca yoxlanır. İlk girişdə administrator öz cihazında QR kodu qoşur. Profil daxilində şifrənin yenilənməsi cari şifrə və təzə MFA tələb edir. Dəyişiklik sessiyaları ləğv edir. Məxfi məlumatı ekran görüntüsünə, sorğu sətrinə və ya jurnala yazma.
- Serverin seçdiyi cari UTC vaxtı, DB və daxili mühit hüququ hər sorğuda yenidən bağlanır. Host və bazanın möhürü uyğun deyilsə dinamik sorğu 503 alır. Lokal müqayisə rejimi, poçt imitasiyası və sintetik növbə bu mühitə keçmir. LAV-155 oxu xidmətinin giriş qaydası dəyişmir.
- Dəqiqəlik tapşırıq hər çağırışda ən çox 10 vaxtı çatmış yazını yoxlayır. Səlahiyyət, təkrar dərc və gecikmə qaydaları qüvvədədir. Saatbaşı texniki təmizlik, kataloqda təyin olunan vaxtda oxucu məlumatlarının təmizliyi işləyir. Saat uğurla tamamlanan çağırışda irəli çəkilir. Girişdən sonra `/ready` sxemi, `/scheduler-health` isə son icranı yoxlayır.
- Qeydiyyat yoxdur. Köhnə cihaz sahibliyi, xarici e-poçt dəvəti və ünvan dəyişikliyi, reklam, trafik ölçümü, AI sorğuları və axtarış xidmətlərinə göndəriş bağlıdır. Admin parametrlərini saxlamaq xarici xidməti işə salmır. Yalnız sınaq məzmunundan istifadə et.

## Təkrarlama

[Quraşdırma](../../../cloudflare/README.md) addımlarından sonra `cloudflare/` daxilində icra et.

```sh
npm run typecheck
npm run test:evidence
```

Qısa yoxlama üçün aşağıdakı əmrlər kifayətdir.

```sh
npm run build
node_modules/.bin/vitest run tests/workspace.test.ts tests/staff-password.test.ts tests/staff-layout.test.ts --testTimeout=90000 --hookTimeout=90000
```

1. Hər mühit üçün sıfırdan ayrıca boş D1 yarat. `migrations/` altındakı 30 miqrasiyanı sıra ilə, sonra yalnız bu mühitə `scripts/workspace-identity.sql` tətbiq et. Fixture, idxal və test məlumatı yükləmə. Sxem, rol və məzmun sayını yoxla.
2. Repozitoriyadan kənarda qorunan qovluqda `wrangler.workspace.jsonc` şablonunu uyğunlaşdır. Real D1 identifikatoru, xidmət adı və icazəli ünvan yalnız orada qalır. Şablonun özündə açıq marşrut, taymer və sirr yoxdur. Aktivlər üçün `run_worker_first` tələb olunur. Yalnız həmin xidmət üçün workers.dev ünvanını aç, versiya önbaxışlarını bağlı saxla.
3. `WORKSPACE_MODE=private-v1` və `WORKSPACE_HOST` ver. Ayrı-ayrı təsadüfi 32 baytdan `APP_KEY` və `MFA_KEY` yarat, hər birini `base64:` prefiksi ilə saxla. Yeni 32 baytlıq mühit kodunu base64url ilə doldurmasız yaz. Bu sətrin SHA-256 hex dəyərini `ACCESS_HASH`, ayrıca 32 baytın hex dəyərini `DATABASE_SEAL` kimi yaz. Bunları və `OPERATOR_EMAIL` dəyərini Workers Secrets ilə ötür. D1-də `workspace_identity` cədvəlinə uyğun host, möhür və active=1 yaz. Giriş kodunu və admin şifrəsini ayrıca təhvil ver.
4. İlk admin üçün `staff_users` daxilində id=1 və `owner@example.invalid` daxili ünvanı ilə aktiv hesab, `staff_grants` daxilində bütün dilləri əhatə edən admin rolu yarat. Şifrə müstəqil 32 təsadüfi baytın doldurmasız base64url dəyəridir. `src/staff-password.ts` formatı yalnız serverin yaratdığı yüksək entropiyalı dəyərlərə aiddir. Hərf və rəqəmlərdən istifadəçinin seçdiyi adi şifrəni bu üsulla saxlama. Həqiqi giriş ünvanı sirrdən daxili ünvana çevrilir.
5. Əvvəlcə qapalı yoxlama mühitində Worker-i yığ və yayımla. Girişsiz cavabları, MFA, CSRF, qonaq, heyət, toplu dərc və vaxtı çatmış yazını yoxla. Xarici çağırışları bağla. Boş mühitə yalnız eyni yığımı ayrıca parametrlərlə ötür. Dəqiqəlik cron üçün `* * * * *` istifadə et. Yeni [Cloudflare Cron](https://developers.cloudflare.com/workers/configuration/cron-triggers/) qaydasının bütün şəbəkədə yayılması vaxt ala bilər. Təkcə qeydiyyat uğurlu sınaq sayılmır.
6. Dayandırmaq üçün müvafiq bazada active=0 yaz, həmin xidmətin cron qaydasını və ünvanını söndür. Qəza zamanı əvvəlki uyğun Worker versiyasını bərpa et. Bazaları bir-birinə yönəltmə, iş mühitini istehsala çevirmə və miqrasiyanı geriyə çevirməzdən əvvəl məlumatı qoru.

## Yoxlama nəticələri

- Etiraf və rəy sayı sıfır olan iş mühitində 17 dil üzrə 170 HTTP yoxlaması keçdi. Admin girişinin ilk MFA quraşdırmasına keçidi təsdiqləndi. Sahibin MFA sirri yaradılmadı.
- Ayrı yoxlama bazasında bütün 17 dil, 14 idarəetmə bölməsi, ilk MFA quraşdırması, sahibliyin ayrılması, baxış, təsdiq, axtarış, rəy, davam, dəstək və birbaşa yayım yoxlandı. İki sətirlik CSV-nin təkrar göndərişi dublikat yaratmadı.
- Planlaşdırıcı işə düşəndə ilk yazı təxminən beş dəqiqə gecikdi. Sonrakı yazı təyin edilmiş UTC dəqiqəsində göründü. Hər ikisi bir dəfə yayımlandı. D1-də hər iki status published, yenidən cəhd sayı sıfır oldu. Aktivləşdirməzdən əvvəl son uğurlu çağırışı yoxla.
- Qapalı girişdən sonra admin yolu saxlanır. MFA zamanı dil seçimi yalnız təsdiq və qoşulma yollarını növbəti dilə daşıyır. Mobil WebKit-in kukisiz manifest sorğusu ayrıca sınaqdan keçirilir. Köhnə statik önbaxış keçidi 303 cavabı ilə dinamik mühitə aparır. Sorğu parametrləri və POST məlumatları daşınmır.
- [Workers Free limitləri](https://developers.cloudflare.com/workers/platform/limits/) və [D1 kvotaları](https://developers.cloudflare.com/d1/platform/pricing/) nəzərə alınmalıdır. Kiçik nümunə yüksək trafiki və böyük CSV paketlərini təsdiqləmir. Əsl məlumatların bərpası və [istehsal keçidi](runbook.md) ayrıca qərardır.

## CF-07 · Heyət ekranları

Giriş səhifəsi, MFA və panel ortaq başlıqdan istifadə edir. Yığım zamanı heyətin rəngləri `config/staff-theme.php` faylından götürülür. Heyət üçün stil faylları palitra, ortaq `app.css` və `staff.css` ardıcıllığı ilə verilir. Brauzerdə faylların 200 cavabı kifayət etmir. Hesablanmış rənglər, giriş sahələrinin görünməsi, düymə ölçüləri və klaviatura keçidi də yoxlanır.

- Girişdə ilk Tab düyməsi əsas məzmuna keçidi göstərir. Enter fokusu əsas məzmuna keçirir. Adi açılışda həmin keçid yer tutmur.
- Dil menyusunda uyğunluq tapılmayan sorğu vəziyyət mətnini göstərir. Escape menyunu bağlayır. Rəng seçimi girişdən panelə keçəndə saxlanır.
- JavaScript aktivdirsə, eni 900 pikselədək olan ekranda heyət menyusu yığcam açılır. Daha geniş ekranda yan menyu görünür. JavaScript söndürüldükdə naviqasiya açıq qalır.
- Ayrı yoxlama mühitində sintetik admin girişi, MFA, 14 menyu keçidi, cari bölmə, menyunun ölçüyə reaksiyası və çıxış Chromium və WebKit ilə yoxlandı. Hər bölmədə 320, 390, 901 və 1440 piksel enlərində üfüqi daşma ölçüldü. Fiziki cihaz yoxlaması ayrıca qalır.
