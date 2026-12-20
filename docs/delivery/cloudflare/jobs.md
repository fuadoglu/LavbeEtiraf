# Fon işləri və bərpa

LAV-150 · CF-08 · [planlayıcı](../../../cloudflare/src/scheduler.ts) · [mənbə](../../../routes/console.php). Bir dəqiqəlik UTC hadisəsi tətbiq daxilində on iki əmri bölüşdürür. Ayrıca on iki trigger və daimi proses yoxdur. Standart konfiqurasiya iş sahibi seçmir. Yerli sınaqda LAB=synthetic, SCHEDULER_OWNER=worker-lab, sınaq saatı və yalnız həmin prosesdəki təsadüfi açar tələb edilir. Köhnə planlayıcıya sahiblik veriləndə növbə işlənmir. Hər iki mühitin real vəziyyətinin eyni anda dəyişdirilməsi hələ sınaqdan keçirilməyib.

| İş | Vaxt | İşə düşmə səbəbi | İcarə |
|---|---|---|---|
| heartbeat | hər dəqiqə | yazı sahibi aktivdir | eyni dəqiqə təkrarlanmır |
| indexnow | hər dəqiqə | sintetik axtarış və çatdırılmamış hadisə | 5 dəq |
| sitemap | hər saatın 02-ci dəqiqəsi | sintetik axtarış, həmin sayt üçün uğurlu qəbz yoxdur | 10 dəq |
| reports | hər 5 dəqiqə | sintetik göstəricilərin növbəti dil və tarix aralığı | 10 dəq |
| inspect | saatda 03, 08, …, 58 | aktiv ünvan, görünürlük versiyası və qalan kvota | 10 dəq |
| cache | 00:00 UTC | müddəti bitən sessiya, dəvət, poçt, önbaxış, məhdudiyyət və forma qeydləri | 10 dəq |
| readers | analytics.unique_read_cleanup_schedule, hazırda 03:30 UTC | saxlanma müddəti bitən oxucu qeydləri | 10 dəq |
| retention | 00:00 UTC | ayrı sınaq müddətləri, müsbət gün sayı, aktiv iş və saxlama qadağası yoxdur | 10 dəq |
| monitor | hər 5 dəqiqə | yerli sayğac qəbuledicisi aktivdir | 5 dəq |
| ai_review | hər dəqiqə | sınaq rejimi, qayda, açıqlama vaxtı, icazə və büdcə | 5 dəq |
| ai_generation | hər 15 dəqiqə | sınaq rejimi, plan, icazə və büdcə | 10 dəq |
| ai_expiry | Bakı vaxtı 00:05 | saxlanmış qaralama və ya rezerv var | 10 dəq |
| calendar | hər dəqiqə | vaxtı çatmış qeyd var, müəllifin səlahiyyəti yenidən yoxlanır | 5 dəq |

## Növbə

1. D1-də dəqiqə üzrə qəbz, həmin dəqiqənin tapşırıqları və ən son uğurlu oyanış eyni batch-də qeyd olunur. Daha yeni oyanışın əvvəl tamamlanması gecikmiş əmri silmir. Qısa boşluqlar beş dəqiqə daxilində tamamlanır. Daha uzun kəsintidə mənbə növbələrini yoxla və buraxılmış işlərə ayrıca qərar ver.
2. Eyni əmrin iki aktiv icarəsinə unikal indeks mane olur. Vaxtı keçmiş icarəni növbəti işləyici götürə bilər. Köhnə işləyicinin gecikmiş nəticəsi yeni vəziyyəti dəyişə bilməz. Sıradan çıxan iş 60 və 120 saniyədən sonra təkrarlanır. Üçüncü uğursuzluqdan sonra dead qalır. Bu qeydlər avtomatik silinmir.
3. D1 davamlı iş mənbəyidir. Əlavə Queues hadisəsi yalnız iş və dəqiqə açarını ötürür. Cari laboratoriya uzaq növbə yaratmır. Eyni hadisənin təkrar gəlməsi yeni işi və məxfi məlumat olan mesajı yaratmır. Adi tamamlanmış işlər yeddi gündən sonra məhdud qruplarla silinir.
4. Provayder səviyyəsində imtina zamanı təkrar qərarını adapter saxlayır. Kvota günü Los-Anceles vaxtına bağlıdır. Daxili cəhdin uğuru real indekslənməni sübut etmir. Axtarış əməliyyatları yalnız sintetik müşahidə ilə işləyir. Aktivləşdirmə, OAuth məlumatı, xarici bildiriş və real xidmət çağırışı yoxdur.
5. Operator yalnız cəmləri görməlidir. Nəticə yoxdursa son xəta silinmir. Sıradan çıxmış hadisəni təkrarlamazdan əvvəl nəşr, kvota və ya göndəriş qəbzini, işin sahibini və icarənin bitdiyini yoxla. Həll edilməmiş dublikat riski varsa işi dayandır. Qəbzi silərək yenidən göndərmə.

```sql
SELECT job, state, count(*) AS total, min(tick) AS oldest
FROM job_queue WHERE state <> 'done' GROUP BY job, state;
SELECT job, succeeded, failed, failures, work FROM job_signals;
SELECT state, count(*) AS total FROM discovery_outbox GROUP BY state;
```

## Sağlamlıq

- /up yalnız prosesin cavab verdiyini bildirir. /ready sxemin əsas sütunlarını yoxlayır. /scheduler-health yalnız son beş dəqiqədə uğurlu heartbeat olduqda 204 cavabı verir. Gələcək vaxt və əlçatmaz baza üçün cavab 503-dür. Ayrı-ayrı işlərin uğuru üçün job_signals da yoxlanmalıdır.
- /admin 404 qaytarır. Çərçivənin lokal fayl ünvanlarında imzasız oxuma və yazma bağlanır. Keçmiş imzalı fayl ünvanlarının daşınması nəzərdə tutulmur. /_ui/admin-preview yalnız müqayisə rejimində uydurma, dəyişdirilə bilməyən nümunədir.
- Qəbul yalnız təcrid olunmuş D1 və saxta xidmətlər üçündür. İstehsaldakı cron, DNS, provayderlər, monitorinq bildirişləri və real hesab kvotaları ayrıca səlahiyyət və ölçmə tələb edir.
