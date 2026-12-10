import { reconcilePendingTransactions } from "../modules/payments/reconcile.js";

/**
 * Rapprochement périodique des paiements en attente (Mobile Money).
 *
 * Pixelinnov n'appelle pas toujours l'`ipn_url`, et le client peut fermer la
 * page de retour avant la fin : sans cette tâche, une commande réglée
 * resterait « en attente de paiement ». Comme le balayage des réservations,
 * elle tourne dans le processus API (instance unique) ; une API répliquée
 * devrait la déplacer dans un travailleur dédié.
 */
const RECONCILE_INTERVAL_MS = 2 * 60_000;

let timer: NodeJS.Timeout | null = null;
let running = false;

const pass = async (): Promise<void> => {
	// Une passe lente (prestataire qui répond mal) ne doit pas se chevaucher.
	if (running) return;
	running = true;
	try {
		const { checked, settled, unavailable } = await reconcilePendingTransactions();
		if (settled > 0 || unavailable > 0) {
			console.log(
				`[rapprochement] ${checked} transaction(s) relue(s), ${settled} soldée(s), ${unavailable} statut(s) illisible(s)`,
			);
		}
	} catch (error) {
		console.error("[rapprochement] passe en échec", error);
	} finally {
		running = false;
	}
};

export const startPaymentReconciler = (): void => {
	if (timer) return;
	timer = setInterval(() => void pass(), RECONCILE_INTERVAL_MS);
	timer.unref();
	void pass();
};

export const stopPaymentReconciler = (): void => {
	if (!timer) return;
	clearInterval(timer);
	timer = null;
};
