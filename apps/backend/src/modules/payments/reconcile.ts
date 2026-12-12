import {
	paymentActionSchema,
	toMajorUnit,
	type CurrencyCode,
	type OrderPaymentProgress,
} from "@prettyfull/contracts";
import { and, asc, desc, eq, gte, inArray, isNotNull, lte } from "drizzle-orm";
import { db } from "../../db/index.js";
import * as t from "../../db/schema/index.js";
import { decryptCredentials, safeCompare } from "../../lib/crypto.js";
import { notFound } from "../../lib/errors.js";
import {
	getPaymentAdapter,
	listPaymentAdapters,
	resolveCredentials,
} from "../../integrations/payment/registry.js";
import {
	PaymentStatusUnavailableError,
	type PaymentAdapter,
	type PaymentStatusReading,
	type ProviderRuntimeConfig,
} from "../../integrations/payment/types.js";
import { confirmationTokenFor, markOrderPaid, markPaymentFailed } from "../orders/service.js";

/**
 * Rapprochement des paiements dont le statut se relit chez le prestataire
 * (Mobile Money).
 *
 * Une seule logique pour trois déclencheurs : le webhook (simple signal), la
 * page de retour (relecture toutes les 5 s) et la tâche périodique. Le
 * contenu d'une notification n'est jamais cru : seul le statut relu fait foi.
 *
 * Idempotent : `markOrderPaid` ignore une commande déjà payée, et chaque mise
 * à jour de transaction est conditionnée à son état « en attente ». Deux
 * déclencheurs simultanés aboutissent au même résultat.
 */

export type ReconcileOutcome =
	| "paid"
	| "failed"
	| "pending"
	/** Transaction inconnue, ou prestataire sans relecture de statut. */
	| "ignored";

type TransactionRow = typeof t.transactions.$inferSelect;

const loadRuntime = async (
	adapter: PaymentAdapter,
): Promise<ProviderRuntimeConfig> => {
	// Pas de filtre sur `isEnabled` : un prestataire désactivé après des
	// paiements lancés doit pouvoir les solder.
	const [row] = await db
		.select()
		.from(t.paymentProviders)
		.where(eq(t.paymentProviders.key, adapter.key))
		.limit(1);

	return {
		environment: row?.environment ?? "test",
		credentials: resolveCredentials(
			adapter.requiredCredentials,
			decryptCredentials(row?.credentials ?? {}),
		),
		config: row?.config ?? {},
	};
};

const setTransaction = async (
	id: string,
	values: Partial<Pick<TransactionRow, "status" | "errorMessage">>,
	onlyIfPending = true,
): Promise<void> => {
	await db
		.update(t.transactions)
		.set({ ...values, updatedAt: new Date() })
		.where(
			onlyIfPending
				? and(eq(t.transactions.id, id), eq(t.transactions.status, "pending"))
				: eq(t.transactions.id, id),
		);
};

const applyPaymentReading = async (
	transaction: TransactionRow,
	adapter: PaymentAdapter,
	reading: PaymentStatusReading,
): Promise<ReconcileOutcome> => {
	if (reading.status === "pending") {
		if (reading.unknownState) {
			console.warn(
				`[paiement] ${adapter.key} : état inconnu « ${reading.rawState ?? "(vide)"} » pour la transaction ${transaction.providerTransactionId} - traité en attente`,
			);
		}
		return "pending";
	}

	const [order] = await db
		.select({
			id: t.orders.id,
			status: t.orders.status,
			paymentStatus: t.orders.paymentStatus,
			currency: t.orders.currency,
		})
		.from(t.orders)
		.where(eq(t.orders.id, transaction.orderId))
		.limit(1);

	if (!order) return "ignored";

	if (reading.status === "failed") {
		// Déjà soldée : un webhook rejoué ne doit rien réécrire.
		if (transaction.status !== "pending") return "failed";

		await setTransaction(transaction.id, {
			status: "failed",
			errorMessage: `Paiement non abouti (${reading.rawState ?? "échec"}).`,
		});

		// Une reprise a pu ouvrir une autre tentative : la commande ne passe en
		// échec que si plus aucune n'est en cours.
		const [stillPending] = await db
			.select({ id: t.transactions.id })
			.from(t.transactions)
			.where(
				and(
					eq(t.transactions.orderId, order.id),
					eq(t.transactions.kind, "payment"),
					eq(t.transactions.status, "pending"),
				),
			)
			.limit(1);

		if (!stillPending && order.status === "pending_payment") {
			await markPaymentFailed(
				order.id,
				`Paiement ${adapter.name} non abouti (${reading.rawState ?? "échec"})`,
				adapter.key,
			);
		}
		return "failed";
	}

	// Succès annoncé : le montant encaissé doit couvrir le montant attendu.
	const expected = toMajorUnit(transaction.amount, order.currency as CurrencyCode);
	if (reading.amount === null || reading.amount < expected) {
		const message = `Montant encaissé (${reading.amount ?? "absent"}) inférieur au montant attendu (${expected}) : commande non validée, à vérifier.`;
		console.error(`[paiement] ${adapter.key} : ${message} - transaction ${transaction.providerTransactionId}`);
		await setTransaction(transaction.id, { errorMessage: message });
		return "pending";
	}

	if (order.paymentStatus === "paid") {
		await setTransaction(transaction.id, { status: "success" });
		return "paid";
	}

	// Annulée ou remboursée entre-temps : un encaissement tardif ne la
	// ressuscite pas, mais l'argent reçu doit être rendu.
	if (order.status !== "pending_payment") {
		const message = `Paiement reçu pour une commande « ${order.status} » : à rembourser depuis ${adapter.name}.`;
		console.warn(`[paiement] ${adapter.key} : ${message} (${order.id})`);
		await setTransaction(transaction.id, { status: "success", errorMessage: message });
		return "paid";
	}

	await markOrderPaid(order.id, { comment: `Paiement confirmé par ${adapter.name}` });
	// `markOrderPaid` solde les tentatives en attente ; celle-ci a pu être
	// marquée en échec par une relecture antérieure.
	await setTransaction(transaction.id, { status: "success", errorMessage: null }, false);
	return "paid";
};

const applyRefundReading = async (
	transaction: TransactionRow,
	adapter: PaymentAdapter,
	reading: PaymentStatusReading,
): Promise<ReconcileOutcome> => {
	if (reading.status === "pending") return "pending";

	if (reading.status === "success") {
		await setTransaction(transaction.id, { status: "success", errorMessage: null });
		return "paid";
	}

	// Jamais de nouvel envoi automatique : l'humain décide.
	const message = `Envoi refusé par ${adapter.name} (${reading.rawState ?? "échec"}) : remboursement NON effectué, à refaire manuellement.`;
	console.error(`[remboursement] ${message} - commande ${transaction.orderId}`);
	await setTransaction(transaction.id, { status: "failed", errorMessage: message });
	return "failed";
};

/**
 * Relit et applique le statut d'une transaction. Lève
 * `PaymentStatusUnavailableError` si le prestataire ne répond pas.
 */
export const reconcileTransaction = async (transaction: TransactionRow): Promise<ReconcileOutcome> => {
	const adapter = getPaymentAdapter(transaction.providerKey);
	if (!adapter?.fetchStatus || !transaction.providerTransactionId) return "ignored";

	const reading = await adapter.fetchStatus(
		transaction.providerTransactionId,
		await loadRuntime(adapter),
	);

	return transaction.kind === "refund"
		? applyRefundReading(transaction, adapter, reading)
		: applyPaymentReading(transaction, adapter, reading);
};

/** Webhook : retrouve la transaction par son identifiant chez le prestataire. */
export const reconcileByProviderTransactionId = async (
	providerKey: string,
	providerTransactionId: string,
): Promise<ReconcileOutcome> => {
	const [transaction] = await db
		.select()
		.from(t.transactions)
		.where(
			and(
				eq(t.transactions.providerKey, providerKey),
				eq(t.transactions.providerTransactionId, providerTransactionId),
			),
		)
		.limit(1);

	return transaction ? reconcileTransaction(transaction) : "ignored";
};

/** Dernière tentative de paiement d'une commande. */
export const latestPaymentTransaction = async (orderId: string): Promise<TransactionRow | null> => {
	const [transaction] = await db
		.select()
		.from(t.transactions)
		.where(and(eq(t.transactions.orderId, orderId), eq(t.transactions.kind, "payment")))
		.orderBy(desc(t.transactions.createdAt))
		.limit(1);
	return transaction ?? null;
};

/**
 * Suivi du paiement depuis la page de retour (relue toutes les 5 s).
 *
 * Pixelinnov n'appelant pas toujours l'`ipn_url`, chaque appel relit le
 * statut chez le prestataire tant que la tentative est en attente. Une
 * relecture impossible n'est pas une erreur pour le client : la page
 * réessaiera, et la tâche de rapprochement prendra le relais.
 */
export const getPaymentProgress = async (
	orderId: string,
	token: string,
): Promise<OrderPaymentProgress> => {
	if (!safeCompare(token, confirmationTokenFor(orderId))) throw notFound("Commande");

	const transaction = await latestPaymentTransaction(orderId);
	const adapter = transaction ? getPaymentAdapter(transaction.providerKey) : null;
	const pollable = Boolean(adapter?.fetchStatus);

	if (pollable && transaction?.status === "pending" && transaction.providerTransactionId) {
		try {
			await reconcileTransaction(transaction);
		} catch (error) {
			if (!(error instanceof PaymentStatusUnavailableError)) {
				console.error(`[paiement] relecture du statut de la commande ${orderId} en échec`, error);
			}
		}
	}

	const [order] = await db
		.select({ status: t.orders.status, paymentStatus: t.orders.paymentStatus })
		.from(t.orders)
		.where(eq(t.orders.id, orderId))
		.limit(1);
	if (!order) throw notFound("Commande");

	const action =
		order.paymentStatus === "pending"
			? paymentActionSchema.safeParse(transaction?.rawResponse?._action)
			: null;

	return {
		status: order.status,
		paymentStatus: order.paymentStatus,
		providerKey: transaction?.providerKey ?? null,
		pollable,
		action: action?.success ? action.data : null,
	};
};

/** Au-delà, une transaction jamais soldée n'est plus relue automatiquement. */
const RECONCILE_WINDOW_MS = 48 * 60 * 60_000;
/** Laisse au client le temps de valider avant la première relecture. */
const RECONCILE_MIN_AGE_MS = 30_000;
const RECONCILE_BATCH = 50;

/**
 * Passe de rapprochement : relit les transactions encore en attente chez les
 * prestataires qui le permettent. Séquentielle, pour ne pas inonder l'API.
 */
export const reconcilePendingTransactions = async (): Promise<{
	checked: number;
	settled: number;
	unavailable: number;
}> => {
	const providerKeys = listPaymentAdapters()
		.filter((adapter) => adapter.fetchStatus)
		.map((adapter) => adapter.key);
	if (providerKeys.length === 0) return { checked: 0, settled: 0, unavailable: 0 };

	const now = Date.now();
	const candidates = await db
		.select()
		.from(t.transactions)
		.where(
			and(
				inArray(t.transactions.providerKey, providerKeys),
				eq(t.transactions.status, "pending"),
				isNotNull(t.transactions.providerTransactionId),
				gte(t.transactions.createdAt, new Date(now - RECONCILE_WINDOW_MS)),
				lte(t.transactions.createdAt, new Date(now - RECONCILE_MIN_AGE_MS)),
			),
		)
		.orderBy(asc(t.transactions.createdAt))
		.limit(RECONCILE_BATCH);

	let settled = 0;
	let unavailable = 0;

	for (const row of candidates) {
		try {
			const outcome = await reconcileTransaction(row);
			if (outcome === "paid" || outcome === "failed") settled += 1;
		} catch (error) {
			unavailable += 1;
			console.warn(
				`[rapprochement] ${row.providerKey} ${row.providerTransactionId} : ${error instanceof Error ? error.message : "erreur"}`,
			);
		}
	}

	return { checked: candidates.length, settled, unavailable };
};
