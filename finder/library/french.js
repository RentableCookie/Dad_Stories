// French versions for the English classics.
// Simple beginner-level retellings, not the La Fontaine verse originals.
// Loaded after the English files; turns each matching story into "en+fr".
(function () {
  var FR = {
"tortoise-and-hare": `Il était une fois un lièvre qui courait très, très vite. Et il aimait le dire à tout le monde.

« Je suis le plus rapide de la forêt, disait le lièvre. Personne ne peut me battre. Et surtout pas toi, Tortue. Tu es si lente ! »

La tortue cligna des yeux, tout doucement. « Alors faisons une course », dit-elle.

Le lièvre rit si fort qu'il tomba par terre. « Une course ? Avec toi ? D'accord. Du grand chêne jusqu'en haut de la colline. »

Tous les animaux vinrent regarder. Le hibou dit : « À vos marques, prêts, partez ! »

Hop ! Le lièvre partit comme une flèche. La tortue avança une patte, puis une autre patte, puis encore une autre.

Le lièvre courut si vite qu'il ne voyait plus du tout la tortue. Il s'arrêta sous un arbre, à l'ombre. « Elle va mettre toute la journée, dit-il en bâillant. Je vais faire une petite sieste. » Il se coucha dans l'herbe fraîche, ferma les yeux et s'endormit.

La tortue continuait. Une patte, puis une autre patte. Elle passa le grand chêne. Elle passa la rivière. Elle passa devant l'arbre où le lièvre dormait. Elle ne s'arrêta pas. Elle ne se pressa pas. Elle continua, tout simplement.

Le lièvre se réveilla et s'étira. « Bon, maintenant, je vais gagner. » Il regarda derrière lui. Pas de tortue. « Ha ! Elle est encore loin. »

Puis il entendit des cris de joie en haut de la colline. Il leva les yeux. La tortue était là, juste devant la ligne d'arrivée !

Le lièvre courut plus vite que jamais. Mais c'était trop tard. La tortue passa la ligne, et tous les animaux applaudirent.

« Comment as-tu fait ? » demanda le lièvre, tout essoufflé.

La tortue sourit. « Rien ne sert de courir, dit-elle. Il faut partir à point. Et ne pas faire la sieste ! »`,

"goldilocks": `Il était une fois, dans une petite maison au milieu des bois, trois ours. Il y avait un grand Papa Ours, une Maman Ours moyenne et un tout petit Bébé Ours.

Un matin, Maman Ours prépara de la soupe pour le petit déjeuner. Elle était trop chaude. Alors les trois ours allèrent se promener dans les bois.

Pendant ce temps, une petite fille aux cheveux dorés arriva. On l'appelait Boucle d'or. Elle vit la petite maison. Elle frappa, mais personne ne répondit. Alors elle poussa la porte et elle entra.

Sur la table, il y avait trois bols. Boucle d'or goûta la soupe du grand bol. « Trop chaud ! » Elle goûta la soupe du bol moyen. « Trop froid ! » Elle goûta la soupe du petit bol. « Juste bien ! » Et elle la mangea toute.

Puis elle vit trois chaises. Elle s'assit sur la grande chaise. « Trop dure ! » Elle s'assit sur la chaise moyenne. « Trop molle ! » Elle s'assit sur la petite chaise. « Juste bien ! » Mais crac ! La petite chaise se cassa.

Boucle d'or avait sommeil. Elle monta l'escalier et trouva trois lits. Elle se coucha dans le grand lit. « Trop haut ! » Elle se coucha dans le lit moyen. « Trop bas ! » Elle se coucha dans le petit lit. « Juste bien », dit-elle. Et elle s'endormit.

Les trois ours rentrèrent à la maison.

« Quelqu'un a mangé ma soupe », dit Papa Ours d'une grosse voix.

« Quelqu'un a mangé ma soupe », dit Maman Ours.

« Quelqu'un a mangé ma soupe, dit Bébé Ours d'une toute petite voix, et il n'en reste plus du tout ! »

« Quelqu'un s'est assis sur ma chaise », dit Papa Ours. « Quelqu'un s'est assis sur ma chaise », dit Maman Ours. « Quelqu'un s'est assis sur ma chaise, dit Bébé Ours, et elle est cassée ! »

Les trois ours montèrent l'escalier sur la pointe des pieds.

« Quelqu'un s'est couché dans mon lit », dit Papa Ours. « Quelqu'un s'est couché dans mon lit », dit Maman Ours. « Quelqu'un s'est couché dans mon lit, dit Bébé Ours, et elle est encore là ! »

Boucle d'or ouvrit les yeux. Elle vit les trois ours. Elle sauta du lit, descendit l'escalier, sortit par la porte et courut jusqu'à chez elle sans s'arrêter.

Papa Ours répara la petite chaise. Maman Ours refit de la soupe. Et Boucle d'or apprit qu'il faut toujours attendre qu'on lui dise : « Entrez ! »`
  };
  (window.LIBRARY || []).forEach(function (s) {
    if (FR[s.id]) { s.textFr = FR[s.id]; s.language = "en+fr"; }
  });
})();
