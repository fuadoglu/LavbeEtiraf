# Lavbe illüstrasiyaları

Şəkilləri daxili ImageGen aləti ilə hazırladıq. Mənbə PNG-lərindən `cwebp` ilə layihədəki WebP faylları alındı. Brauzer şəkilləri yerli Vite yığımından alır. Başlıq, menyu və mətnlər HTML-də qalır.

## Xatirə dəftərinin üz səhifəsi

`resources/images/journal.webp` (1480 px) və `resources/images/journal-small.webp` (740 px) eyni şəffaf rəsmin iki ölçüsüdür. CSS dəftəri və zərfi iki yana ayırır. Mərkəzdəki başlıq və izah hər dildə HTML mətnidir.

```text
Create a transparent 3:1 landscape sprite sheet of TWO separate lovingly hand illustrated watercolor still life vignettes for the margins of a private memory journal. Isolated on pure transparency. Place them side by side with a clear generous empty vertical gap of transparency at the exact center. Both groups short and WIDE and similar size. No part cut off. A beautiful, airy and charming artist's travel sketchbook in soft pastel gouache, tactile dry colored pencils and loose wandering dark warm sepia pen outlines. Charming confident sketchy marks, a few tiny paint flecks and loose line doodle stars and hearts around each cluster. No words, no lettering, no labels, absolutely no background or base surface, no rectangular frames enclosing the illustrations. LEFT cluster centered at 25% width: open small cream diary angled slightly counterclockwise, scribbled indistinct handwritten lines and a tiny watercolor heart, a coral ribbon bookmark, a pretty sage fountain pen diagonally on the page, delicate pressed dusty-pink wildflowers and eucalyptus reaching out to the left, next to a pale blush ceramic cup of black coffee viewed from above to its right. RIGHT cluster centered at 75% width: a tilted instant photograph with a hand-painted idyllic lavender mountain valley, river and little apricot setting sun, a piece of torn sage washi tape holding it at the top. Leaning against this is a pale blush pink folded envelope with a dark rose heart seal. A delicate little branch of pastel golden daisies sprouting to the right. Soft pastel pink, periwinkle, apricot, muted sage and butter yellow washes. Designed as sophisticated art for adults, personal, cozy and nostalgic. No drop shadow, highly legible silhouettes, absolutely no white sticker outline, just lightly imperfect sketchy sepia ink.
```

## Kateqoriya başlıqları

`resources/images/category-art/` qovluğunda hər açar üçün `{açar}-left.webp` və `{açar}-right.webp` var. Mənbə rəsmlərinin hər biri 1448 × 1086 px ölçüsündə 4 sütun və 3 sıradan ibarətdir. Hər 362 × 362 px xananı ayrıca `cwebp` ilə 272 × 272 px ölçüsündə kodladıq. Vite bütün faylları versiyalayır. Başlığa yalnız seçilmiş cüt daxil edilir.

| Açar | Sol kənar | Sağ kənar |
| --- | --- | --- |
| relationships | Möhürlü sevgi məktubu | Budaqda iki quş |
| family | Çiçəkli ev | Lentli açar |
| friends | İki fincan | Dostluq bilərzikləri |
| money | Pul kisəsi | Sikkələrdən boy atan cücərti |
| work | Yazı makinası | Masa lampası |
| identity | Ay işığını əks etdirən güzgü | Kəpənək |
| grief | Oyuncaq ayı | Körpə üçün toxunmuş başmaqlar |
| education | Kitablar və qələm | Kağız təyyarə |
| wellbeing | Dibçəkdə gül | Stetoskop |
| everyday | Qutuda pişik | İp yumağı |
| values | Tərəzi | Yanan şam |
| life-changes | Çamadan | Dimdiyində budaq olan qaranquş |

`grief` valideynlik kateqoriyasının qorunan tarixi açarıdır. Alt mövzu və kateqoriya üzrə bədii hekayələr də həmin açara uyğun rəsmlərdən istifadə edir. Başlıq, izah və keçidlər HTML-də qalır. Şəkillərin `alt` dəyəri boşdur. Mobil ekranda izah bütün eni tutur, başlığın yanındakı kiçik ikon gizlənir. Menyu və favicon dəyişmir.

İki rəsm üçün daxili ImageGen alətinə verilmiş ortaq mətnin sonuna müvafiq olaraq sol və ya sağ kənar üçün təsvir əlavə olunub.

```text
Create one landscape-format sprite sheet on a TRUE TRANSPARENT BACKGROUND. Exactly 12 separate small still life illustrations. STRICT invisible grid, FOUR COLUMNS by THREE ROWS with identical cell sizes. Each still life centered in its cell with generous completely transparent space around all edges, no touching other cells, clear gaps between rows. Each drawing occupies about 75% of the cell width and 72% height. No visible gridlines, no border, no text or type or numbers anywhere. All 12 illustrations are different. Art direction: a private memory journal, intimate and nostalgic, a beautifully hand-drawn adult watercolor travel diary, soft pastel gouache washes with tactile dry colored pencils, visibly fine wandering warm sepia sketch pen outlines, tiny hatching, little glints and a couple of loose golden hand doodled stars or paint flecks close to each object. Soft dusty rose, muted sage, apricot, lavender, aged ivory and butter yellow. Gentle expressive imperfect detail. Strong charming silhouettes for small website header use, slightly tilted. Rich colored pigment and opaque objects with transparent negative space. No white sticker outline, no cast shadow, no paper background, no surface under objects, no frames. Every still life is separate.
```

### Sol kənar

```text
TOP ROW left to right: (1) blush pink love letter envelope with red heart wax seal, little pink flowers tucked behind; (2) cozy cream cottage with terracotta roof, warm window and sage shrubs; (3) two mismatched mugs, dusty blue and peach, close together like friends with wisps of steam; (4) a cinnamon leather clasp coin purse with a few golden coins. MIDDLE ROW left to right: (1) mint green vintage typewriter holding blank ivory paper; (2) ornate oval handheld mirror at an angle reflecting a tiny crescent moon and lavender sky; (3) honey brown cuddly seated teddy bear with a dusty blue bow; (4) small stack of colorful worn schoolbooks with a yellow pencil. BOTTOM ROW left to right: (1) healthy leafy green plant with a single coral heart-shaped flower in a terracotta pot; (2) playful orange tabby kitten peeking out of a little cardboard box; (3) antique brass balance scales with two pans and a tiny olive leaf sprig; (4) a small vintage warm ochre suitcase with travel tags, daisy tucked by the handle. Preserve the exact 4 across / 3 down grid and broad transparent separation.
```

### Sağ kənar

```text
Each is a delicate, simple vignette. TOP ROW left to right: (1) a pair of soft blue and pink songbirds close together on a short blossoming twig; (2) an old brass front-door key tied with a dusty rose ribbon bow, a tiny sprig of flowers; (3) a pair of woven friendship bracelets in coral, lavender and turquoise with short knotted tassels; (4) little sage green seedling sprouting from a small stack of golden coins. MIDDLE ROW left to right: (1) a bent vintage desk lamp with sage green shade and warm bulb; (2) beautiful periwinkle blue butterfly with open wings and a tiny sparkle; (3) a pair of pale rose knitted baby booties; (4) a folded ivory paper plane with a short whimsical looping dotted trail. BOTTOM ROW left to right: (1) a doctor's stethoscope with teal tubing curling into a heart, tiny coral heart alongside; (2) a ball of coral pink yarn with a loose curling end; (3) a honey candle with a warm flame, tiny olive branch by its base; (4) a beautiful blue swallow in flight carrying a small green twig, wings spread. Preserve the exact 4 across / 3 down grid and broad transparent separation.
```

## Səhifə kənarındakı rəsmlər

`resources/images/margins.webp` (760 × 760 px) dörd bərabər hissəyə bölünür. Solda çiçək, sağda səhifəyə görə qələm, marka və ya kağız təyyarə görünür. Dar ekranda yazı və hüquqi səhifənin başlığı yanında kiçik rəsm qalır.

```text
Square sprite sheet. FOUR separate transparent watercolor illustrations on a perfectly EVEN, INVISIBLE 2 by 2 grid. A visual vocabulary of hand-drawn marginalia for a personal memory diary. Each of the FOUR illustrations is a SINGLE SMALL isolated object or group at the exact center of its own square quadrant with generous transparent margins. Important: leave broad EMPTY gutters across the center and edges of the image. NO panel frames, NO grid lines or backgrounds. High-end travel sketchbook style using delicate lively dark sepia pen lines, dry colored pencils and loose soft pastel watercolor and gouache, natural textures, tiny handdrawn four pointed decorative stars and sepia dots. Sophisticated, nostalgic, intimate and graceful. Gentle muted sage greens, pale blush, terracotta and soft butter pastel yellow. TOP LEFT: a beautiful slender loose sprig of pressed wildflowers with sage leaves, two small pink cosmos flowers and one daisy, fixed in a diary at an angle with a single strip of torn pale yellow check washi tape near the base of the stem. TOP RIGHT: an elegant sage green vintage fountain pen with gold nib angled, nib at bottom left, drawing a delicate curling line of ink in shape of a tiny heart, with one tiny coral heart doodle. BOTTOM LEFT: an origami paper airplane from cream lined paper, angled upward to right, with a curling dashed whimsical flight path. BOTTOM RIGHT: a single tilted small scalloped postage stamp of a pastel lavender valley at sunset, tiny birds in the sky and two thin wavy hand-drawn cancellation lines, no writing. NO lettering or numbers anywhere, NO shadow, no surface, no rectangular backing. Pure alpha.
```

Kağız fakturası, qrafit xətləri, karandaş vurğuları, fırça izi və ürək yerli SVG-lərdir. Onlar `resources/css/paper.css` və `resources/css/valley.css` vasitəsilə tətbiq olunur. Düymələr və keçidlər öz semantikasını saxlayır.

## Etiraf nişanları

`resources/images/` qovluğundakı `valley-marks.webp`

```text
A square unbordered perfectly regular 3 by 3 contact sheet of NINE SEPARATE, small square full bleed illustrations for a literary site, each one a separate square landscape painting, edge to edge no gaps, no gutters, no outlines, no text. Each exactly one third of canvas width and one third height. The middle of each panel will be clipped into a tiny round badge later in CSS so keep each small landscape subject dead center and composition extremely simple, a clear dark silhouette and a colored sky. Artistic gouache vintage travel poster style, visible subtle ink grain like a woodblock print, poetic and serene landscapes, each with a **different** striking hue and bold subject, as follows.
Top row left: lone dark windswept pine on a ridge against apricot sunset, coral sun. Top middle: snowy mountain peak against a mint sky. Top right: sailboat at dusk on a pastel lavender lake.
Middle row left: flying cranes over a honey colored sunrise. Middle center: ochre cottage among evergreens on a green hillside beneath turquoise sky. Middle right: a white crescent moon over indigo layered mountains with stars.
Bottom row left: tall coral poppies on cream background, sage leaves. Bottom center: a solitary lighthouse by a dusky pink sea. Bottom right: a waterfall in deep jade-green forest.
Perfect 3x3 grid with all nine artworks also square, no frames or white space. No people, no lettering, no logo.
```

## Boş vəziyyətlər və axtarış

`resources/images/` qovluğundakı `valley-spots.webp`

```text
A perfectly regular 2x2 sprite sheet of FOUR individual charming literary illustrations for a reader website, isolated on transparent background. Overall image square. The four individual drawings MUST be wholly separate with broad transparent margins. Center each at the exact center of its own square quadrant and keep their size uniform at about 70% within each quadrant. No visible gridlines. Distinctive Japanese travel journal painterly gouache illustration with delicate textured grain and deliberately simple forms, no strokes, a consistent palette of evergreen teal, warm apricot orange, sage leaf and ivory. Top left illustration: an ivory sealed envelope with a coral red heart sealing it, two small leafy sprigs peeking out behind. Top right: a beautiful simple magnifying glass with a teal handle, the lens revealing a tiny mountain landscape with a peach sun, sparse leaves. Bottom left: a teal-green closed personal journal with a gold key on top, a warm ribbon and a daisy tucked into it. Bottom right: a single neatly folded white paper airplane flying over two tiny soft sage hills, one small orange sun. No writing or any letters, no UI, no outline border, no squares, no shadows. Handcrafted textured book illustrations that work on both light and dark backgrounds, composed to be seen at small scale.
```
