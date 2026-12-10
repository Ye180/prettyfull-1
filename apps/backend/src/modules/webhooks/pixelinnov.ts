import { randomUUID } from "node:crypto";
import { Hono, type Context } from "hono";
import { db } from "../../db/index.js";
import * as t from "../../db/schema/index.js";
import { PaymentStatusUnavailableError } from "../../integrations/payment/types.js";
import {
	extractIpnTransactionId,
	parseIpnBody,
} from "../../integrations/payment/providers/pixelinnov/ipn.js";
import { redactRecord } from "../../integrations/payment/providers/pixelinnov/redact.js";
import { MINUTE, rateLimit } from "../../middleware/rate-limit.js";
import type { AppEnv } from "../../middleware/request-context.js";
import { reconcileByProviderTransactionId } from "../payments/reconcile.js";

/**
 * Notification Pixelinnov (`ipn_url`) - `/api/webhooks/pixelinnov`.
 *
 * Pixelinnov ne signe pas ses notifications : leur contenu n'est donc jamais
 * cru. La route ne retient que l'identifiant de transaction, relit le statut
 * chez Pixelinnov, puis valide la commande de façon idempotente - un second
 * appel ne change rien.
 *
 *  - POST et GET acceptés ; identifiant dans le corps, `data.*` ou la query.
 *  - Statut illisible : 503, pour que Pixelinnov réessaie.
 *  - 300 requêtes par minute et par IP.
 *
 * Pixelinnov n'appelant pas toujours cette URL, la page de retour et la tâche
 * de rapprochement relisent aussi les paiements en attente.
 */
const PROVIDER_KEY = "pixelinnov";

export const pixelinnovWebhookRoutes = new Hono<AppEnv>();

const journal = async (
	transactionId: string | null,
	payload: unknown,
	verified: boolean,
	errorMessage: string | null,
): Promise<void> => {
	try {
		await db.insert(t.webhookEvents).values({
			providerKey: PROVIDER_KEY,
			eventType: "ipn",
			// Chaque signal est tracé : l'idempotence repose sur la relecture du
			// statut, pas sur l'identifiant de l'événement.
			externalId: `ipn_${transactionId ?? "inconnu"}_${randomUUID()}`,
			payload: redactRecord(
				payload && typeof payload === "object" && !Array.isArray(payload)
					? (payload as Record<string, unknown>)
					: { value: payload },
			),
			// Pas de signature chez Pixelinnov : « vérifié » = statut relu chez lui.
			signatureValid: verified,
			processedAt: new Date(),
			errorMessage,
		});
	} catch (error) {
		console.error("[webhook] pixelinnov : journalisation impossible", error);
	}
};

const handle = async (c: Context<AppEnv>) => {
	const body =
		c.req.method === "POST"
			? parseIpnBody(await c.req.text(), c.req.header("content-type") ?? null)
			: {};
	const query = c.req.query();
	const transactionId = extractIpnTransactionId(body, query);

	if (!transactionId) {
		await journal(null, { body, query }, false, "Identifiant de transaction absent.");
		return c.json({ received: false }, 400);
	}

	try {
		const outcome = await reconcileByProviderTransactionId(PROVIDER_KEY, transactionId);
		await journal(
			transactionId,
			{ body, query },
			outcome !== "ignored",
			outcome === "ignored" ? "Transaction inconnue." : null,
		);
		return c.json({ received: true });
	} catch (error) {
		if (error instanceof PaymentStatusUnavailableError) {
			await journal(transactionId, { body, query }, false, error.message);
			console.warn(`[webhook] pixelinnov : ${error.message}`);
			return c.json({ received: false }, 503);
		}

		console.error(`[webhook] pixelinnov : traitement de ${transactionId} en échec`, error);
		return c.json({ received: false }, 500);
	}
};

const limit = rateLimit("webhook-pixelinnov", 300, MINUTE);

pixelinnovWebhookRoutes.get("/", limit, handle);
pixelinnovWebhookRoutes.post("/", limit, handle);
