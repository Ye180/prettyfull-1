import { toMajorUnit, type PaymentAction } from "@prettyfull/contracts";
import {
	PaymentStatusUnavailableError,
	type PaymentAdapter,
	type PaymentInitiateContext,
	type PaymentInitiateResult,
	type PaymentStatusReading,
	type ProviderRuntimeConfig,
	type RefundResult,
} from "../../types.js";
import {
	MIN_COLLECT_AMOUNT,
	collect,
	fetchTransactionStatus,
	resolveEndpoints,
	send,
	transactionIdOf,
	type Json,
} from "./client.js";
import {
	ServiceIdError,
	findCountry,
	findOperator,
	publicCatalog,
	toNationalNumber,
	toSendServiceId,
	type PixelinnovCountry,
	type PixelinnovOperator,
} from "./operators.js";
import { redactRecord } from "./redact.js";
import { extractStatus } from "./status.js";

/**
 * Pixelinnov - agrégateur Mobile Money (Orange Money, MTN MoMo, Moov Money,
 * Wave) en Côte d'Ivoire, au Sénégal, au Mali, au Burkina Faso et au Bénin -
 * les corridors de l'offre commerciale PIXPAY.
 *
 *   1. `initiate` pousse une demande de paiement au numéro du client ;
 *   2. le client valide sur son téléphone, sur la page Wave ou par QR code ;
 *   3. le résultat est relu par `fetchStatus` - depuis le webhook (simple
 *      signal, jamais cru sur parole), la page de retour et la tâche de
 *      rapprochement, Pixelinnov n'appelant pas toujours l'`ipn_url`.
 *
 * Aucun secret n'est écrit : la clé API est masquée dans tout ce qui part au
 * journal ou en base, réponses d'erreur de Pixelinnov comprises.
 */

const KEY = "pixelinnov";

/** Une demande plus récente peut encore être validée : pas de seconde demande. */
const RETRY_GUARD_MS = 3 * 60_000;

export interface PayerDetails {
	country: PixelinnovCountry;
	operator: PixelinnovOperator;
	/** Numéro national, chiffres seuls. */
	phone: string;
}

const enabledCountries = (config: ProviderRuntimeConfig): string | undefined =>
	config.credentials.countries;

/** Opérateur proposé : Wave Sénégal exige un `business_name_id` configuré. */
const operatorAvailable = (operator: PixelinnovOperator, config: ProviderRuntimeConfig): boolean =>
	!operator.needsBusinessNameId || Boolean(config.credentials.business_name_id);

/** Contrôle pays / opérateur / numéro ; renvoie un message client en cas d'erreur. */
export const parsePayerDetails = (
	details: Record<string, unknown> | undefined | null,
	config: ProviderRuntimeConfig,
): PayerDetails | string => {
	const countryCode = typeof details?.country === "string" ? details.country.toLowerCase() : "";
	const operatorId = typeof details?.operator === "string" ? details.operator : "";
	const phoneInput = typeof details?.phone === "string" ? details.phone : "";

	const catalog = publicCatalog(enabledCountries(config));
	const country = findCountry(countryCode);
	if (!country || !catalog.some((entry) => entry.code === country.code)) {
		return "Choisissez le pays de votre compte Mobile Money.";
	}

	const operator = findOperator(operatorId);
	if (!operator || operator.country !== country.code || !operatorAvailable(operator, config)) {
		return "Choisissez votre opérateur Mobile Money.";
	}

	const phone = toNationalNumber(country, phoneInput);
	if (!phone) {
		return `Numéro ${operator.name} invalide : ${country.phoneLength} chiffres attendus pour ${country.name}.`;
	}

	return { country, operator, phone };
};

/** `sms_link2` : accepté seulement en image base64 ou en lien https. */
const toQrCode = (value: unknown): string | null => {
	if (typeof value !== "string") return null;
	const trimmed = value.trim();
	if (trimmed.startsWith("data:image/")) return trimmed;
	if (/^https:\/\//i.test(trimmed)) return trimmed;
	if (/^[A-Za-z0-9+/=\s]{100,}$/.test(trimmed)) {
		return `data:image/png;base64,${trimmed.replace(/\s/g, "")}`;
	}
	return null;
};

const httpsUrl = (value: unknown): string | null =>
	typeof value === "string" && /^https?:\/\//i.test(value.trim()) ? value.trim() : null;

/**
 * Écran à montrer au client : flow « Redirection » (Wave, Orange CI) →
 * `sms_link` ; sinon `redirect_url` ou `payment_url` ; QR code (`sms_link2`)
 * gardé pour l'affichage sur ordinateur.
 */
export const buildPaymentAction = (operator: PixelinnovOperator, body: Json): PaymentAction => {
	const data = (body.data && typeof body.data === "object" ? body.data : {}) as Json;
	const smsLink = httpsUrl(data.sms_link);
	const pageUrl = httpsUrl(data.redirect_url) ?? httpsUrl(data.payment_url);

	return {
		redirectUrl: operator.redirects ? (smsLink ?? pageUrl) : pageUrl,
		forceRedirect: operator.redirects && smsLink !== null,
		qrCode: toQrCode(data.sms_link2),
	};
};

const failed = (
	errorMessage: string,
	extra: Partial<PaymentInitiateResult> = {},
): PaymentInitiateResult => ({
	status: "failed",
	providerTransactionId: null,
	redirectUrl: null,
	errorMessage,
	...extra,
});

const readStatus = async (
	transactionId: string,
	config: ProviderRuntimeConfig,
): Promise<PaymentStatusReading> => {
	const apiKey = config.credentials.api_key;
	if (!apiKey) throw new PaymentStatusUnavailableError("Clé API Pixelinnov non configurée.");

	const outcome = await fetchTransactionStatus(resolveEndpoints(config.credentials), transactionId);
	if (outcome.kind === "unknown") {
		throw new PaymentStatusUnavailableError(`Statut Pixelinnov illisible : ${outcome.reason}.`);
	}
	if (outcome.kind === "rejected") {
		throw new PaymentStatusUnavailableError(`Statut Pixelinnov refusé : ${outcome.message}`);
	}

	const extraction = extractStatus(outcome.body, transactionId);
	if (!extraction.found) {
		throw new PaymentStatusUnavailableError(
			`Transaction ${transactionId} absente de la réponse de statut Pixelinnov.`,
		);
	}

	return {
		status:
			extraction.verdict.state === "paid"
				? "success"
				: extraction.verdict.state === "failed"
					? "failed"
					: "pending",
		unknownState: !extraction.verdict.known,
		rawState: extraction.rawState,
		amount: extraction.amount,
		raw: redactRecord(outcome.body, [apiKey]),
	};
};

/**
 * Reprise de paiement : une demande précédente payée n'en appelle pas une
 * seconde ; une demande récente encore en attente peut toujours être validée
 * sur le téléphone - en pousser une autre exposerait à un double débit.
 */
const guardPreviousAttempt = async (
	context: PaymentInitiateContext,
): Promise<PaymentInitiateResult | null> => {
	const previousId = context.previousTransactionId;
	if (!previousId) return null;

	const reading = await readStatus(previousId, context).catch(() => null);

	if (reading?.status === "success") {
		return {
			status: "pending",
			providerTransactionId: previousId,
			redirectUrl: null,
			action: { redirectUrl: null, forceRedirect: false, qrCode: null },
		};
	}

	const recent =
		context.previousAttemptAt instanceof Date &&
		Date.now() - context.previousAttemptAt.getTime() < RETRY_GUARD_MS;

	if (recent && (reading === null || reading.status === "pending")) {
		return failed(
			"Une demande de paiement attend encore votre validation sur votre téléphone. Validez-la, ou réessayez dans quelques minutes.",
			{ providerTransactionId: previousId },
		);
	}

	return null;
};

export const pixelinnovAdapter: PaymentAdapter = {
	key: KEY,
	name: "Mobile Money",
	description:
		"Orange Money, MTN MoMo, Moov Money et Wave - Côte d'Ivoire, Sénégal, Mali, Burkina Faso, Bénin. Le client valide depuis son téléphone.",
	logoUrl: null,
	supportsWebhooks: true,
	supportsRefunds: true,
	supportsPartialRefunds: true,
	// Le client doit sortir son téléphone et valider : la réservation de stock
	// doit lui en laisser le temps.
	sessionMinutes: 20,

	requiredCredentials: [
		{
			key: "api_key",
			label: "Clé API partenaire Pixelinnov",
			secret: true,
			placeholder: "(ou variable PARTNER_PAYMENT_API_KEY)",
			env: "PARTNER_PAYMENT_API_KEY",
		},
		{
			key: "countries",
			label: "Pays proposés (ci, sn, ml, bf, bj ; vide = tous)",
			secret: false,
			optional: true,
			placeholder: "ci,sn,ml,bf,bj",
		},
		{
			// Wave Sénégal (1008) uniquement ; sans lui, l'opérateur est masqué.
			key: "business_name_id",
			label: "Business name ID (Wave Sénégal uniquement)",
			secret: false,
			optional: true,
		},
		{
			key: "payment_url",
			label: "URL d'encaissement / envoi (facultatif)",
			secret: false,
			optional: true,
			placeholder: "(ou variable API_PAYMENT) https://proxy-coreapi.pixelinnov.net/api_v1/transaction/airtime",
			env: "API_PAYMENT",
		},
		{
			key: "status_url",
			label: "URL de statut (facultatif)",
			secret: false,
			optional: true,
			placeholder: "(ou variable PAYMENT_STATUS_URL) https://proxy-coreapi.pixelinnov.net/api_v1/transaction/status",
			env: "PAYMENT_STATUS_URL",
		},
	],

	mobileMoneyCatalog: (config) =>
		publicCatalog(enabledCountries(config)).map((country) => ({
			...country,
			operators: country.operators.filter((entry) => {
				const operator = findOperator(entry.id);
				return operator !== null && operatorAvailable(operator, config);
			}),
		})),

	validatePayment: ({ amount, currency, details, config }) => {
		if (currency !== "xof") return "Le Mobile Money n'est disponible qu'en FCFA.";
		if (toMajorUnit(amount, currency) < MIN_COLLECT_AMOUNT) {
			return `Montant minimum pour un paiement Mobile Money : ${MIN_COLLECT_AMOUNT} FCFA.`;
		}
		const payer = parsePayerDetails(details, config);
		return typeof payer === "string" ? payer : null;
	},

	initiate: async (context) => {
		const apiKey = context.credentials.api_key;
		if (!apiKey) return failed("Clé API Pixelinnov non configurée.");

		if (context.order.currency !== "xof") {
			return failed("Le Mobile Money n'est disponible qu'en FCFA.");
		}

		const payer = parsePayerDetails(context.paymentDetails, context);
		if (typeof payer === "string") return failed(payer);

		const amount = toMajorUnit(context.order.amount, context.order.currency);
		if (amount < MIN_COLLECT_AMOUNT) {
			return failed(`Montant minimum pour un paiement Mobile Money : ${MIN_COLLECT_AMOUNT} FCFA.`);
		}

		const guarded = await guardPreviousAttempt(context);
		if (guarded) return guarded;

		const customData = `order:${context.order.id}`;
		const serviceId = payer.operator.collectServiceId;

		// Conservé au journal, sans la clé : une reprise ou un remboursement
		// y relit l'opérateur et le numéro du payeur.
		const request: Record<string, unknown> = {
			paymentDetails: {
				country: payer.country.code,
				operator: payer.operator.id,
				phone: payer.phone,
			},
			service_id: serviceId,
			amount,
			currency: payer.country.currency,
			custom_data: customData,
		};

		let outcome;
		try {
			outcome = await collect(resolveEndpoints(context.credentials), {
				amount,
				destination: payer.phone,
				serviceId,
				customData,
				ipnUrl: context.webhookUrl,
				redirectUrl: context.successUrl,
				redirectErrorUrl: context.cancelUrl,
				currency: payer.country.currency,
				businessNameId: context.credentials.business_name_id,
			});
		} catch (error) {
			if (error instanceof ServiceIdError) return failed(error.message, { request });
			throw error;
		}

		if (outcome.kind === "unknown") {
			console.warn(`[pixelinnov] encaissement ${customData} sans réponse : ${outcome.reason}`);
			return failed(
				"Le service Mobile Money ne répond pas. Réessayez dans quelques instants.",
				{ request, raw: { _outcome: "unknown", reason: outcome.reason } },
			);
		}

		if (outcome.kind === "rejected") {
			console.warn(`[pixelinnov] encaissement ${customData} refusé (HTTP ${outcome.status}) : ${outcome.message}`);
			return failed(`Paiement refusé : ${outcome.message}`, { request, raw: outcome.body });
		}

		const raw = redactRecord(outcome.body, [apiKey]);
		const transactionId = transactionIdOf(outcome.body);
		if (!transactionId) {
			return failed("Réponse Pixelinnov incomplète : identifiant de transaction absent.", {
				request,
				raw,
			});
		}

		const action = buildPaymentAction(payer.operator, outcome.body);

		return {
			status: "pending",
			providerTransactionId: transactionId,
			redirectUrl: action.redirectUrl,
			action,
			request,
			// `PENDING1` : état initial d'une demande poussée, avant validation.
			raw: { ...raw, _state: "PENDING1", _action: action },
		};
	},

	fetchStatus: readStatus,

	/**
	 * Remboursement = ENVOI d'argent au numéro qui a payé, avec l'identifiant
	 * d'envoi de l'opérateur (jamais celui de collecte).
	 */
	refund: async (context): Promise<RefundResult> => {
		const apiKey = context.credentials.api_key;
		if (!apiKey) {
			return { status: "failed", providerRefundId: null, errorMessage: "Clé API Pixelinnov non configurée." };
		}

		const original = context.paymentRequest ?? {};
		const payer = parsePayerDetails(original.paymentDetails as Record<string, unknown> | undefined, {
			...context,
			// Le pays a pu être retiré du storefront depuis : il reste remboursable.
			credentials: { ...context.credentials, countries: "" },
		});
		if (typeof payer === "string") {
			return {
				status: "failed",
				providerRefundId: null,
				errorMessage: "Numéro ou opérateur du paiement d'origine introuvable : remboursement à faire depuis le tableau de bord Pixelinnov.",
			};
		}

		let serviceId: number;
		try {
			const originalServiceId =
				typeof original.service_id === "number" ? original.service_id : payer.operator.collectServiceId;
			serviceId = toSendServiceId(originalServiceId);
		} catch (error) {
			return {
				status: "failed",
				providerRefundId: null,
				errorMessage: error instanceof Error ? error.message : "service_id d'envoi introuvable.",
			};
		}

		const customData = `refund:${context.order.id}`;
		const outcome = await send(resolveEndpoints(context.credentials), {
			amount: toMajorUnit(context.amount, context.order.currency),
			destination: payer.phone,
			serviceId,
			customData,
			ipnUrl: context.webhookUrl ?? "",
		});

		if (outcome.kind === "unknown") {
			const manualCheck = `Envoi sans réponse de Pixelinnov (${outcome.reason}) : issue inconnue, à vérifier sur le tableau de bord Pixelinnov (custom_data « ${customData} »). Ne pas relancer.`;
			console.error(`[pixelinnov] ${manualCheck}`);
			return { status: "pending", providerRefundId: null, manualCheck };
		}

		if (outcome.kind === "rejected") {
			return {
				status: "failed",
				providerRefundId: null,
				raw: outcome.body,
				errorMessage: `Pixelinnov a refusé l'envoi : ${outcome.message}`,
			};
		}

		// Accepté : l'envoi est en cours, la tâche de rapprochement suivra son issue.
		return {
			status: "pending",
			providerRefundId: transactionIdOf(outcome.body),
			raw: redactRecord(outcome.body, [apiKey]),
		};
	},

	test: async (config) => {
		const apiKey = config.credentials.api_key;
		if (!apiKey) return { ok: false, message: "Clé API Pixelinnov non renseignée." };

		// Statut d'une transaction inexistante : seule compte l'acceptation de la clé.
		const outcome = await fetchTransactionStatus(resolveEndpoints(config.credentials), "0");
		if (outcome.kind === "unknown") {
			return { ok: false, message: `Pixelinnov injoignable : ${outcome.reason}.` };
		}
		// Refus de clé documentés par PixPay (docs.pixpay.sn/fr/mobile-money/errors).
		// « access denied » = clé absente ou invalide : sans lui, une mauvaise clé
		// passait pour une connexion établie.
		const keyRefused =
			/authori[sz]|api[_ ]?key|admin_key|cl[ée]|access denied|permission|bla(c)?klist/i;
		if (outcome.kind === "rejected" && keyRefused.test(outcome.message)) {
			return { ok: false, message: outcome.message };
		}
		return { ok: true, message: "Connexion à Pixelinnov établie." };
	},
};
