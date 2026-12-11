import type { useRouter } from "next/navigation";

/**
 * Redirection après connexion/inscription.
 *
 * Navigation client (pas `window.location`) : le jeton d'accès vit en mémoire
 * et un rechargement complet le perdrait. Quand l'API est sur un autre domaine
 * que le site, le cookie de rafraîchissement n'est pas renvoyé au
 * rechargement : la cliente arrivait déconnectée sur son profil.
 *
 * `refresh()` après `replace()` : le cache du routeur client peut garder le
 * renvoi du proxy vers `/login` obtenu avant connexion. Le rafraîchissement
 * redemande la route au serveur, où le proxy voit maintenant la session.
 *
 * Seuls les chemins internes sont suivis (open redirect). La cible est
 * résolue par le parseur d'URL du navigateur puis son origine comparée :
 * tester des préfixes laisserait passer `/\site.com` ou `/%09/site.com`, que
 * le navigateur transforme en `//site.com`.
 */
export const safeInternalUrl = (target: string | null, fallback = "/account"): string => {
	if (!target) return fallback;
	try {
		const url = new URL(target, window.location.origin);
		// URL absolue, pas seulement le chemin : `/.//site.com` se normalise en
		// `//site.com`, qui redeviendrait une adresse externe. Le routeur Next
		// traite une URL absolue de même origine comme une navigation interne.
		return url.origin === window.location.origin ? url.href : fallback;
	} catch {
		return fallback;
	}
};

export const redirectAfterAuth = (
	router: ReturnType<typeof useRouter>,
	target: string | null,
) => {
	router.replace(safeInternalUrl(target));
	router.refresh();
};
