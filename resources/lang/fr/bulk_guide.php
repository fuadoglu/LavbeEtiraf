<?php

return [
    'guide' => 'Format et colonnes du CSV',
    'example' => 'Exemple de CSV prêt à l’emploi',
    'format' => 'Utilisez l’UTF-8 et la virgule comme séparateur. Entourez de guillemets droits les champs contenant une virgule, un guillemet ou un retour à la ligne. Doublez chaque guillemet droit à l’intérieur du champ.',
    'sample_title' => 'J’ai cru mon père quand il m’a dit que ça allait',
    'sample_body' => 'Dimanche, mon père a encore pris la bouilloire. Sa main tremblait, et je lui ai dit : "Laisse, je vais servir." Je lui demandais depuis des mois comment il allait. J’ai compris que je ne lui avais jamais proposé d’aide parce que j’avais peur de sa réponse.',
    'prompt_title' => 'Consigne prête à copier',
    'prompt_steps' => 'Choisissez les langues, les catégories et le nombre de récits. Ajoutez des sous-thèmes si vous le souhaitez. Vérifiez la répartition, copiez la consigne et collez le CSV obtenu ci-dessous.',
    'copy' => 'Copier la consigne',
    'copied' => 'Texte copié.',
    'copy_manually' => 'Le texte est sélectionné. Utilisez la fonction de copie de votre navigateur.',
    'fields' => [
        'locale' => 'Saisissez exactement l’un des codes de langue autorisés pour votre compte. Par exemple, pt-br désigne le portugais du Brésil.',
        'category' => 'Indiquez sur chaque ligne le code de la catégorie principale du récit.',
        'subtopic' => 'Placez cette colonne après category. Recopiez le code d’un seul sous-thème de la catégorie ou laissez le champ vide pour la sélection automatique. Vous pouvez omettre la colonne si aucun sous-thème n’est prévu dans le lot.',
        'title' => 'Obligatoire. Écrivez un titre naturel dans la langue du récit. :title_limit caractères maximum.',
        'body' => 'Obligatoire. Rédigez le récit dans la même langue que le titre. :body_limit caractères maximum.',
        'author' => 'En import direct, ajoutez la colonne author en dernier pour afficher un nom public. Exemple d’en-tête — :author_header. Limite de :author_limit caractères. Pour garder l’anonymat, laissez le dernier champ vide.',
    ],
    'prompt' => <<<'PROMPT'
Écrivez exactement :count confessions fictives à la première personne pour Lavbe. Respectez les quantités par groupe, le périmètre des sujets et la répartition des longueurs. Imaginez des histoires différentes pour chaque langue.

{pairs}

{topics}

{lengths}

Donne une voix propre à chaque narrateur adulte. Pars d’une scène ordinaire, d’un détail concret et d’une raison personnelle de se confier maintenant. Fais sonner le quotidien, les relations et les dialogues naturellement dans la langue choisie. Choisis des détails locaux qui conviennent au personnage sans réduire toute une communauté à une seule façon de vivre.

Chaque personne doit avoir du mal à avouer une vérité précise. Faites-la apparaître dans un geste, un silence volontaire ou une réaction qui la surprend. Laissez certains récits aller droit au but, d’autres jouer de l’autodérision ou garder leur colère. Variez ce qui reste en suspens. Évitez de gonfler les textes courts. Dans les longs, chaque détail doit éclairer un événement ou une décision. Répartissez les longueurs entre catégories si possible.

Varie les situations, les rythmes, les émotions, les débuts et les fins. Laisse aussi de la place aux moments discrets, drôles ou tendres. Tire chaque titre du récit. Évite les titres racoleurs, les formules toutes faites, les traductions littérales et les morales forcées. Invente les histoires, sans personnes réelles ni données identifiantes. Respecte les règles de la communauté 18+.

Renvoyez uniquement du CSV brut en UTF-8. La première ligne doit être exactement `:header`, suivie de :count lignes de données avec les codes indiqués. Titre et texte sont limités à :title_limit et :body_limit caractères. Entourez-les de guillemets doubles droits et doublez les guillemets internes. Gardez un récit par ligne physique. Omettez Markdown, explications, numéros, lignes vides et colonne auteur. Vérifiez le total, les quantités par groupe et les longueurs. Assurez-vous que les colonnes correspondent à l’en-tête et repérez les intrigues répétées.
PROMPT,
];
