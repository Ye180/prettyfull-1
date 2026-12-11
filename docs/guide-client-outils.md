# Prettyfull : le guide de vos outils

Ce guide explique, en mots simples, **tous les outils qui font fonctionner votre boutique en ligne** : à quoi chacun sert, comment s'y connecter, et ce qu'il ne faut pas toucher.

> **Important : les identifiants de ce document sont des exemples.** Remplacez-les par vos vrais identifiants, puis gardez ce guide dans un endroit privé (jamais dans un e-mail ni un groupe WhatsApp). Un gestionnaire de mots de passe gratuit comme Bitwarden est le meilleur endroit pour les ranger.

---

## 1. Vue d'ensemble : comment tout s'assemble

Pensez à votre boutique comme à un magasin réel :

| Dans un magasin réel | Dans votre boutique en ligne | Outil |
|---|---|---|
| L'adresse de la rue | Le nom du site : `prettyfull.shop` | **Namecheap** |
| Le local, les murs | L'ordinateur qui héberge le site, allumé 24 h sur 24 | **Contabo** |
| Le gérant qui installe et surveille | L'outil qui met le site en ligne et le surveille | **Dokploy** |
| La vitrine | Le site que voient vos clientes | **Le site** (`www.prettyfull.shop`) |
| L'arrière-boutique et le bureau | Là où vous ajoutez les produits et suivez les commandes | **Le panneau d'administration** |
| Le rayonnage et les photos | Le stockage des photos de produits | **Cloudflare R2** |
| La caisse | Le paiement par carte bancaire | **Stripe** |
| La boîte aux lettres | Les e-mails de la boutique | **Gmail** |
| L'affiche dans l'annuaire | La présence sur Google | **Google Search Console** |

**Ce que vous utiliserez au quotidien : seulement le panneau d'administration** (section 4), et parfois Stripe et Gmail. Les autres outils servent rarement : ils sont décrits ici pour que vous sachiez où tout se trouve.

---

## 2. Tableau récapitulatif

| Outil | Site web | Vous l'utilisez | Si vous le perdez ou le laissez expirer |
|---|---|---|---|
| Panneau d'administration | `https://admin.prettyfull.shop` | Tous les jours | Vous ne pouvez plus gérer produits et commandes |
| Le site (boutique) | `https://www.prettyfull.shop` | Vos clientes, tous les jours | Plus de ventes |
| Stripe | `https://dashboard.stripe.com` | Chaque semaine | Plus de paiements par carte |
| Gmail | `https://mail.google.com` | Tous les jours | Vous ne recevez plus les messages clientes |
| Namecheap | `https://www.namecheap.com` | Une fois par an (renouvellement) | **Le site disparaît** |
| Contabo | `https://my.contabo.com` | Presque jamais (paiement mensuel) | **Le site s'arrête** |
| Dokploy | `http://92.242.189.154:3000` | Presque jamais | Plus de mises à jour du site |
| Cloudflare R2 | `https://dash.cloudflare.com` | Presque jamais | Les photos de produits disparaissent |
| Google Search Console | `https://search.google.com/search-console` | Une fois par mois | Rien d'immédiat, mais moins de visites |

---

## 3. Vos identifiants (exemples à remplacer)

| Outil | Identifiant (e-mail) | Mot de passe | Notes |
|---|---|---|---|
| Panneau d'administration | `votre-adresse@exemple.com` | `Exemple-Admin-2026-a` | Compte principal : tous les droits |
| Gmail de la boutique | `boutique.exemple@gmail.com` | `Exemple-Gmail-2026-b` | Sert aussi à créer les autres comptes |
| Stripe | `boutique.exemple@gmail.com` | `Exemple-Stripe-2026-c` | Code de sécurité demandé à chaque connexion |
| Namecheap | `boutique.exemple@gmail.com` | `Exemple-Domaine-2026-d` | Renouvellement une fois par an |
| Contabo | `boutique.exemple@gmail.com` | `Exemple-Serveur-2026-e` | Paiement mensuel |
| Dokploy | `boutique.exemple@gmail.com` | `Exemple-Deploy-2026-f` | À ne pas toucher sans votre développeur |
| Cloudflare | `boutique.exemple@gmail.com` | `Exemple-Photos-2026-g` | Stockage des photos |
| Google Search Console | `boutique.exemple@gmail.com` | (compte Google) | Suivi des visites depuis Google |

**Règles simples pour les mots de passe :**
- Un mot de passe **différent** pour chaque outil. Jamais le même partout.
- Au moins 12 caractères, avec majuscules, minuscules, chiffres.
- Activez la **double vérification** (un code envoyé sur le téléphone) sur Gmail, Stripe, Namecheap, Contabo et Cloudflare. C'est la protection la plus efficace contre le piratage.
- Ne donnez jamais un mot de passe par message. Pour donner un accès à quelqu'un, créez-lui son propre compte dans l'outil.

---

## 4. Le panneau d'administration : votre outil de tous les jours

**C'est quoi ?** L'arrière-boutique de votre site. C'est ici que vous gérez tout ce que voient vos clientes.

**Adresse :** `https://admin.prettyfull.shop`

**Les menus à gauche de l'écran :**
- **Tableau de bord** : le résumé de l'activité (ventes, commandes récentes).
- **Catalogue** : ajouter un produit, changer un prix, modifier une photo, retirer un produit de la vente. Les catégories (Naturium, Complément alimentaire, Soins du visage, etc.) s'organisent aussi ici.
- **Stocks** : voir et corriger les quantités disponibles.
- **Commandes** : voir les nouvelles commandes, les marquer comme expédiées, faire un remboursement.
- **Clients** : la liste de vos clientes et leurs commandes.
- **Agrégateurs** : les services branchés au site, comme le paiement (Stripe) et la livraison. Votre développeur les configure.
- **Contenu** : les bannières de la page d'accueil, les produits mis en avant et les textes des pages.
- **Codes promo** : créer une réduction (par exemple « BIENVENUE10 »).
- **Utilisateurs & rôles** : les personnes qui ont accès au panneau.
- **Paramètres** : nom de la boutique, e-mail de contact, taux de change, devises.

**Pour ajouter un produit :** Catalogue, bouton « Nouveau produit », puis renseignez le nom, le prix en FCFA, une description, des photos et la catégorie, et enregistrez. Ajoutez ensuite la quantité disponible dans **Stocks**. Le produit apparaît sur le site dans les minutes qui suivent, à condition d'être au statut **Publié**.

**Le taux de change :** le site affiche les prix en FCFA et en dollars. La conversion se règle dans *Paramètres* (actuellement 1 dollar = 700 FCFA). Les paiements restent toujours en FCFA.

**Un guide détaillé** de chaque page du panneau se trouve dans le fichier `docs/guide-panel-admin.md`.

**Ne faites pas :** supprimer une catégorie qui contient des produits sans les avoir déplacés avant, ni partager votre compte administrateur. Créez un compte par personne (menu *Utilisateurs & rôles*), avec un rôle adapté : gestionnaire catalogue, gestionnaire commandes ou support.

---

## 5. Le site (la boutique)

**C'est quoi ?** Le site que voient vos clientes.

**Adresse :** `https://www.prettyfull.shop`

Tout ce qui s'y affiche vient de ce que vous avez saisi dans le panneau d'administration. Vous ne modifiez jamais le site directement.

**Particularité :** le site peut s'installer comme une application sur le téléphone (bouton « Installer l'application » en bas de page).

**Adresses « test » :** vous verrez peut-être `dev.prettyfull.shop` ou `admin-dev.prettyfull.shop`. Ce sont des copies de test pour votre développeur. Les modifications qu'on y fait ne touchent pas le vrai site. Elles ne sont pas visibles sur Google.

---

## 6. Stripe : les paiements par carte

**C'est quoi ?** Le service qui encaisse les paiements par carte bancaire de vos clientes, de façon sécurisée. Vous ne voyez et ne stockez jamais les numéros de carte.

**Adresse :** `https://dashboard.stripe.com`

**Ce que vous y faites :**
- Voir les paiements reçus (menu *Paiements*).
- Voir les virements de Stripe vers votre compte bancaire (menu *Soldes*).
- Faire un remboursement : de préférence depuis le panneau d'administration (commande, bouton « Rembourser »), qui prévient Stripe automatiquement.

**Important :**
- Stripe a deux modes : **Test** (faux paiements, pour essayer) et **Production** (vrais paiements). Pour recevoir de l'argent réel, l'interrupteur doit être sur **Production**. Il se trouve en haut de l'écran.
- Pour que l'argent arrive sur votre compte, Stripe demande de renseigner une pièce d'identité et un compte bancaire (menu *Paramètres*, puis *Informations de l'entreprise*).
- Ne partagez jamais les « clés secrètes » (menu *Développeurs*, puis *Clés API*). Votre développeur les a déjà installées sur le site.

---

## 7. Gmail : les e-mails de la boutique

**C'est quoi ?** La boîte e-mail de la boutique. Elle reçoit les messages du formulaire de contact du site et sert d'adresse de connexion pour les autres outils.

**Adresse :** `https://mail.google.com`

Conservez cette adresse précieusement : c'est elle qui permet de **récupérer** les autres comptes si vous oubliez un mot de passe. Si vous perdez l'accès à ce Gmail, vous risquez de perdre l'accès à tout le reste. Activez la double vérification et notez les codes de secours dans un endroit sûr.

---

## 8. Namecheap : le nom du site

**C'est quoi ?** Le service où vous avez acheté le nom `prettyfull.shop`. C'est comme l'adresse de votre boutique : sans elle, personne ne trouve le site.

**Adresse :** `https://www.namecheap.com`

**Ce que vous y faites :** une seule chose, **renouveler le nom une fois par an**. Activez le renouvellement automatique et gardez une carte valide.

**Attention : si le nom expire, le site disparaît** et quelqu'un d'autre peut l'acheter.

**À ne pas toucher :** la section *Advanced DNS*. Elle contient les réglages qui relient le nom au site (les lignes `A Record`). Une erreur coupe le site. Pour toute modification, passez par votre développeur.

---

## 9. Contabo : l'ordinateur qui héberge le site

**C'est quoi ?** Une location d'ordinateur à distance (un « serveur »), allumé en permanence, où est installé votre site avec sa base de données. C'est le « local » de votre magasin.

**Adresse :** `https://my.contabo.com`

**Ce que vous y faites :** **payer l'abonnement** (mensuel ou annuel). Rien d'autre.

**Attention : si l'abonnement n'est pas payé, le serveur s'arrête et le site est coupé.** Gardez une carte valide et regardez les e-mails de Contabo : ils préviennent avant toute coupure.

**À ne pas faire :** redémarrer, réinstaller ou supprimer le serveur depuis cette page sans votre développeur. Une réinstallation efface tout.

---

## 10. Dokploy : l'outil qui met le site en ligne

**C'est quoi ?** Un tableau de bord technique, installé sur le serveur Contabo. Il lance et surveille les trois parties du site : la boutique, le panneau d'administration et la base de données qui contient les produits et les commandes.

**Adresse :** `http://92.242.189.154:3000`

**Vous n'en avez presque jamais besoin.** C'est l'outil de votre développeur. Ce que vous pouvez y regarder, sans rien modifier :
- Les pastilles **vertes** à côté de chaque service : tout fonctionne.
- Une pastille **rouge** : un service est arrêté. Prévenez votre développeur.

**Les services que vous y verrez :**

| Nom | Rôle |
|---|---|
| `frontend` / `web` | La boutique que voient vos clientes |
| `admin` | Le panneau d'administration |
| `backend` / `api` | Le « cerveau » du site |
| `database` | La base de données (produits, commandes, clientes) |

**Il y a deux environnements :** « Production » (le vrai site) et « Développement » (la copie de test). Ne modifiez jamais « Production » sans votre développeur.

**Sauvegardes :** la base de données contient toute votre activité. Demandez à votre développeur d'activer les **sauvegardes automatiques** et de vous dire où elles sont stockées.

---

## 11. Cloudflare R2 : les photos des produits

**C'est quoi ?** Un grand classeur en ligne où sont rangées **toutes les photos** de vos produits. Quand vous ajoutez une photo dans le panneau d'administration, elle est envoyée ici automatiquement.

**Adresse :** `https://dash.cloudflare.com`, puis menu *R2 Object Storage*.

**Vous n'avez rien à faire ici.** Ne supprimez jamais de fichiers dans ce classeur : les produits concernés perdraient leur photo.

**Coût :** gratuit jusqu'à une certaine quantité de photos (10 Go), ce qui est très largement suffisant pour une boutique. Cloudflare peut demander une carte bancaire à l'inscription.

---

## 12. Google Search Console : être trouvée sur Google

**C'est quoi ?** Un outil gratuit de Google qui montre comment votre site apparaît dans les recherches : combien de personnes vous trouvent, avec quels mots, et si Google voit bien vos produits.

**Adresse :** `https://search.google.com/search-console`

**Ce que vous y faites (une fois par mois) :**
- Menu *Performances* : le nombre de visites venues de Google.
- Menu *Pages* : les pages que Google a retenues, et celles qu'il refuse avec la raison.
- Menu *Sitemaps* : doit afficher `sitemap.xml` avec le statut « Réussi ».

Le référencement prend du temps : un site neuf met souvent quelques semaines à apparaître dans les résultats.

---

## 13. Les petits problèmes du quotidien

| Situation | Que faire |
|---|---|
| Je ne peux pas me connecter au panneau d'administration | Vérifiez l'adresse et le mot de passe. Sinon, utilisez « mot de passe oublié » s'il est proposé, ou contactez votre développeur |
| Un produit n'apparaît pas sur le site | Dans le panneau : Catalogue, ouvrez le produit, vérifiez que le statut est **Publié** (et non Brouillon ou Archivé), qu'il a une catégorie et du stock |
| Une cliente dit avoir payé mais n'a pas de confirmation | Regardez dans Stripe (menu *Paiements*), puis dans le panneau (menu *Commandes*). Si le paiement est dans Stripe mais pas dans le panneau, contactez votre développeur |
| Le site est lent ou affiche une erreur | Attendez 5 minutes. Si ça continue, regardez si Contabo a prévenu par e-mail, puis contactez votre développeur |
| Le site ne s'ouvre plus du tout | Vérifiez dans l'ordre : le nom de domaine est-il à jour dans Namecheap ? L'abonnement Contabo est-il payé ? Sinon, contactez votre développeur |
| Je veux donner accès à une collaboratrice | Panneau d'administration, menu *Utilisateurs & rôles*, bouton pour ajouter un utilisateur, avec le rôle qui convient. Ne partagez jamais votre compte |
| Je veux changer un prix ou un stock | Panneau d'administration, Catalogue, ouvrez le produit, modifiez, enregistrez |

---

## 14. Les dates et paiements à ne pas oublier

À compléter avec votre développeur :

| Quoi | Où | Fréquence | Date du prochain paiement | Montant |
|---|---|---|---|---|
| Nom de domaine `prettyfull.shop` | Namecheap | 1 fois par an | __ / __ / ____ | _______ |
| Serveur | Contabo | Chaque mois ou chaque année | __ / __ / ____ | _______ |
| Stripe | (commission sur chaque paiement, rien à payer d'avance) | Automatique | , | , |
| Photos (R2) | Cloudflare | Gratuit à votre volume actuel | , | , |

---

## 15. À qui s'adresser

| Besoin | Contact |
|---|---|
| Problème technique sur le site | Votre développeur : ______________________ |
| Question sur un paiement ou un remboursement | Support Stripe (dans le tableau de bord, bouton d'aide) |
| Problème de nom de domaine | Support Namecheap (chat en ligne, 24 h sur 24) |
| Problème de serveur | Support Contabo |

---

## Les 5 règles à retenir

1. **Renouvelez le nom de domaine et payez le serveur à temps.** Sinon le site disparaît.
2. **Un mot de passe différent par outil, avec la double vérification.**
3. **Gardez l'accès à votre Gmail** : c'est la clé de tous les autres comptes.
4. **N'utilisez que le panneau d'administration** pour gérer votre boutique.
5. **Au moindre doute, contactez votre développeur avant de toucher à Dokploy, Contabo ou Namecheap.**
