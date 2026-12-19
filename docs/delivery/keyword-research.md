# Lavbe üçün 17 dildə axtarış ifadələri

19 dekabr 2026 · [LAV-121](backlog.md) · LOC-08, DISC-04, SEO-16, AI-08

## Məhsul qərarı

12 mövzunu və sabit açarları saxladıq. İnsanlar həm anonim hekayə oxumaq, həm də konkret bir vəziyyətlə bağlı başqasının yaşadıqlarını öyrənmək istəyə bilər. Həmin iki niyyəti ayrı ölçürük. Məsələn, ABŞ-da “anonymous confessions” və “I hate my job” üçün təxminlər bir-birinə yaxındır. Polşada “anonimowe wyznania” güclü görünür. Fransada “je me sens seul” daha çox axtarılır. Bu fərqlər bütün dillərdə eyni sözü önə çıxarmaq üçün əsas vermir.

- Menyuda [qısa mövzu adları](../../spec/catalog.json), axtarış nəticələri üçün hər dilə uyğun 12 təsviri başlıq var. Hekayənin müəllif başlığı dəyişmir.
- [72 alt mövzu](../../spec/subtopics.json) məzmuna görə seçilir. Məsələn, evlilik, ayrılıq və qarşılıqsız sevgi eyni əsas mövzunun fərqli oxu yollarıdır. Yazı və axtarış formalarında əsas kateqoriyaya uyğun alt mövzu seçmək mümkündür. Alt mövzu könüllüdür. İlk təsdiqli uyğun yazıdan oxuma keçidi görünür. Yazı olmayan mövzular ideya kimi təqdim olunur. Beş fərqli uyğun mətndən sonra səhifə indekslənməyə təklif edilir.
- Hər dildə 12 redaksiya nümunəsi adminin mövzu planında görünür. Aşağıdakı tarixi bazar təxminləri iş vaxtı analitikaya qarışmır. [Canlı müşahidələr](search-automation.md) ayrıca toplanır.

## Əhatə və məhdudiyyətlər

1. Ümumi etiraf axtarışı və hər əsas kateqoriya üçün bir gündəlik ifadə seçdik. 31 dil və ölkə cütündə 403 sınaq keçirdik. 29 ölkədə dil və ölkə parametrləri ilə Google-un avtomatik təkliflərini yoxladıq. 329 halda başlanğıc ifadə təkliflər arasında bütöv göründü. [Avtomatik təkliflərə](https://support.google.com/websearch/answer/7368877?hl=en) yer, dil və zaman təsir edir. Bu yoxlama axtarış sayını göstərmir.
2. HYPD AI vasitəsilə ümumi ifadələri, gündəlik vəziyyətləri, menyu və alt mövzu adlarından seçməni 16 dil və 20 ölkə üzrə yoxladıq. 1 752 ifadə və ölkə cütünün 1 418-i üçün orta aylıq təxmin, 334-ü üçün boş nəticə aldıq. Aylıq sıra 2025-ci ilin dekabrından 2026-cı ilin noyabrına qədərdir. Mənbə bağlantıdan asılı olaraq Keyword Planner və ya üçüncü tərəf ola bilər. Konkret təchizatçı təsdiqlənməyib. [Yaxın variantlar və yuvarlaqlaşdırma](https://support.google.com/google-ads/answer/3022575?hl=en) nəticəyə təsir edə bilər. Yapon dilində provayderin sözlər arasına qoyduğu boşluqlar cədvəldə oxunuş üçün çıxarılıb.
3. Əsas aylıq bazarlar aşağıdadır. İngilis dili Böyük Britaniyada da yoxlanıb. Avstriya, fransızdilli Kanada və Meksika üçün daha kiçik seçmə götürülüb. Eyni sorğunun müxtəlif ölkələrdəki nəticələrini ayrı saxladıq. Bütün mümkün ifadələrin siyahısı və ya ölkə reytinqi hazırlamamışıq.
4. Azərbaycan dili üçün aylıq həcm əlçatan olmadı. Azərbaycan üzrə eyni dövrdə beş ifadəni [Google Trends](https://support.google.com/trends/answer/4365533?hl=en) ilə müqayisə etdik. 53 həftəlik intervalın 34-də “ayrılıq” üçün nisbi göstərici var. “etiraflar”, “tənhalıq”, “ailə problemləri” və “sevgi etirafları” üçün göstərici gəlmədi. Boş nəticə tələbin sıfır olması demək deyil. Rus dili üçün aylıq təxminlər Qazaxıstana aiddir. Rusiya üzrə yalnız avtomatik təkliflər yoxlanıb.

## Hər dil üzrə bir nümunə

Nümunələr mövzunun necə ifadə olunduğunu göstərir. Rəqəmlər Lavbe-yə gələcək ziyarətçi, klik və ya bütün mövzu üzrə tələb sayı kimi istifadə edilə bilməz. İşdən ayrılmaq istəyənlərin bir hissəsi iş qaydaları, bir hissəsi isə bənzər təcrübə axtara bilər.

| Dil və bazar | İfadə | Aylıq təxmin | İlk araşdırılacaq mövzu |
|---|---|---:|---|
| en · ABŞ | I hate my job | 5 400 | İş yerində narazılıq |
| de · Almaniya | ich fühle mich einsam | 880 | Tənhalıq |
| fr · Fransa | je me sens seul | 1 300 | Tənhalıq |
| nl · Niderland | ik mis mijn vader | 70 | Ata həsrəti |
| sv · İsveç | jag känner mig ensam | 90 | Tənhalıq |
| nb · Norveç | anonyme bekjennelser | 880 | Anonim hekayə oxumaq |
| da · Danimarka | pinlige historier | 30 | Utandıran anlar |
| fi · Finlandiya | eron jälkeen | 110 | Ayrılıqdan sonrakı həyat |
| ja · Yaponiya | 仕事を辞めたい | 40 500 | İşdən ayrılmaq istəyi |
| ko · Cənubi Koreya | 헤어진 후 | 20 | Ayrılıqdan sonrakı həyat |
| es · İspaniya | me siento solo | 880 | Tənhalıq |
| it · İtaliya | mi sento solo | 1 600 | Tənhalıq |
| pt-BR · Braziliya | histórias constrangedoras | 880 | Utandıran anlar |
| pl · Polşa | anonimowe wyznania | 3 600 | Anonim etiraflar |
| tr · Türkiyə | borçlarımı ödeyemiyorum | 260 | Borcu qaytara bilməmək |
| az · Azərbaycan | ailə problemləri | — | Ailədaxili münasibətlər |
| ru · Qazaxıstan | стыдные истории | 720 | Utandıran anlar |

Azərbaycanda “ailə problemləri”, “dost xəyanəti”, “işdən çıxmaq”, “ana olmaq”, “ixtisas seçimi”, “gülməli etiraflar” və “vicdan əzabı” təkliflərdə tam göründü. Bu ifadələrə görə menyu adını uzatmaq əvəzinə uyğun nümunə və başlıqları fərqləndirdik.

## Kateqoriyalara təsir

Bu nümunələrdən eyni mövzunu yaşayan oxucunun niyyətini başa düşmək üçün istifadə etdik. Bazarlardakı ümumi axtarış sayı və seçimlərin ölçüsü fərqli olduğundan sətirlər arasında sıralama aparmırıq.

| Əsas açar | Nümunə, ölkə və aylıq təxmin | Məzmunla bağlı qərar |
|---|---|---|
| relationships | how to get over a breakup · ABŞ · 9 900 | Ayrılıq hekayələrini sevgi kateqoriyası daxilində tapmaq asanlaşır. Məsləhət axtaran şəxsə vəd edilən nəticə şəxsi təcrübədir. |
| family | aile sorunları · Türkiyə · 170 | Ailə üzvü ilə münasibəti, təzyiqi və ailə sirrini ayırırıq. |
| friends | I have no friends · ABŞ · 5 400 | Tənhalıq konkret dost çevrəsi ilə bağlıdırsa dostluğun altında qalır. |
| money | mam długi · Polşa · 320 | Borc kateqoriya adında da aydın görünür. |
| work | ich hasse meinen Job · Almaniya · 480 | Rəhbər, iş yoldaşları, yorğunluq və işdən ayrılmaq ayrı mövzulardır. |
| identity | me siento solo · Meksika · 1 600 | Daxili hisslərə aid yazılar üçün tənhalıq və özünəinam kimi ifadələr işlənir. |
| grief | ser mãe de primeira viagem · Braziliya · 140 | Tarixi açar valideynliyə aiddir. İlk dəfə ana olmaqla övlad böyütmək ayrılır. |
| education | me equivoqué de carrera · Meksika · 40 | İxtisas seçimində peşmanlıq təhsil mövzusunda saxlanılır. |
| wellbeing | I feel insecure about my body · ABŞ · 50 | Görünüşlə bağlı tərəddüdləri müəllifin dilində saxlayırıq. Diaqnoz çıxarılmır. |
| everyday | embarrassing stories · ABŞ · 880 | Gülməli xatirələr və utandıran anlar bir-birindən ayrılır. |
| values | mi sento in colpa · İtaliya · 140 | Peşmanlıq və vicdan əzabı inancdan ayrıca tapıla bilir. |
| life-changes | mon père me manque · Fransa · 70 | Həsrət və yas ayrılır. İtki açıq deyilmədikdə ölüm barədə nəticə çıxarılmır. |

## Canlı nəticəni necə ölçürük

İlk iki tam ayda eyni dil, ölkə və mövzu üçün göstərim, klik, CTR və açıq yazı sayı yanaşı nəzərdən keçirilməlidir. Başlıq dəyişikliyini qiymətləndirərkən eyni səhifə, axtarış mövqeyi və mövsüm də nəzərə alınır. Göstərim artıb klik zəif qalırsa əvvəl məzmunla başlığın uyğunluğunu yoxla. Aşağı həcmlərdə qərarı daha uzun müşahidəyə saxla. Axtarış sorğularının mətnlərini və şəxsi məlumatları tətbiqə gətirmə.

[Google başlıq qaydaları](https://developers.google.com/search/docs/appearance/title-link) aydın, fərqli başlıqları tövsiyə edir. [Axtarış qaydalarına](https://developers.google.com/search/docs/essentials/spam-policies) uyğun olaraq ölkə kombinasiyaları üçün boş səhifələr, açar söz yığınları və sırf trafik üçün avtomatik yazı kvotası yaratmırıq. Səhifənin indeksə düşməsi və mövqeyi xarici axtarış sisteminin qərarıdır.
