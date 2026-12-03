<?php

return [
    'guide' => 'Exemple CSV et consigne de rédaction',
    'example' => 'Exemple de CSV prêt à l’emploi',
    'format' => 'Utilisez l’UTF-8 et la virgule comme séparateur. Entourez de guillemets droits les champs contenant une virgule, un guillemet ou un retour à la ligne. Doublez chaque guillemet droit à l’intérieur du champ.',
    'sample_title' => 'J’ai cru mon père quand il m’a dit que ça allait',
    'sample_body' => 'Dimanche, mon père a encore pris la bouilloire. Sa main tremblait, et je lui ai dit : "Laisse, je vais servir." Je lui demandais depuis des mois comment il allait. J’ai compris que je ne lui avais jamais proposé d’aide parce que j’avais peur de sa réponse.',
    'prompt_title' => 'Consigne prête à copier',
    'prompt_steps' => 'Choisissez la langue et la catégorie, puis copiez la consigne. Collez le CSV obtenu dans le formulaire et vérifiez l’aperçu.',
    'copy' => 'Copier la consigne',
    'copied' => 'Consigne copiée.',
    'copy_manually' => 'Le texte est sélectionné. Utilisez la fonction de copie de votre navigateur.',
    'fields' => [
        'locale' => 'Saisissez exactement l’un des codes de langue autorisés pour votre compte. Par exemple, pt-br désigne le portugais du Brésil.',
        'category' => 'Choisissez le code d’une catégorie. Sa description s’affiche sous le sélecteur.',
        'title' => 'Obligatoire. Écrivez un titre naturel dans la langue du récit. :title_limit caractères maximum.',
        'body' => 'Obligatoire. Rédigez le récit dans la même langue que le titre. :body_limit caractères maximum.',
        'author' => 'Nom public facultatif. Utilisez :author_header et gardez le cinquième champ dans chaque ligne. Laissez-le vide pour rester anonyme. :author_limit caractères maximum.',
    ],
    'prompt' => <<<'PROMPT'
Rédige exactement :count confidences fictives à la première personne pour Lavbe, en {language}. Utilise les codes {locale} et {category} ({topic}) sur chaque ligne. Périmètre du thème — {description}

Donne une voix propre à chaque narrateur adulte. Pars d’une scène ordinaire, d’un détail concret et d’une raison personnelle de se confier maintenant. Fais sonner le quotidien, les relations et les dialogues naturellement dans la langue choisie. Choisis des détails locaux qui conviennent au personnage sans réduire toute une communauté à une seule façon de vivre.

Varie les situations, les rythmes, les émotions, les débuts et les fins. Laisse aussi de la place aux moments discrets, drôles ou tendres. Tire chaque titre du récit. Évite les titres racoleurs, les formules toutes faites, les traductions littérales et les morales forcées. Invente les histoires, sans personnes réelles ni données identifiantes. Respecte les règles de la communauté 18+.

Renvoie uniquement du CSV UTF-8 brut. Écris d’abord `:header`, puis exactement :count lignes de données. Répète {locale} et {category} sur chaque ligne. Les titres sont limités à :title_limit caractères et les textes à :body_limit. Entoure les titres et les textes de guillemets droits et double tout guillemet droit à l’intérieur. Une ligne physique par confidence. Aucun Markdown, commentaire, champ auteur, numéro ou ligne vide. Vérifie les lignes, les colonnes, les limites et les doublons.
PROMPT,
];
