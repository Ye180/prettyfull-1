import type {
	CurrencyCode,
	IntegrationEnvironment,
	MobileMoneyCountry,
	PaymentAction,
} from "@prettyfull/contracts";

/**
 * Interface commune des agrégateurs de paiement (§2.5).
 *
 * C'est le contrat qui rend le système extensible « sans refonte » : ajouter
 * un prestataire consiste à écrire un objet conforme à `PaymentAdapter` et à
 * l'enregistrer dans le registre. Le cœur - panier, commandes, stock - ne
 * connaît que cette interface et n'est jamais modifié.
 *
 * L'adaptateur est **sans état** : toute sa configuration lui est passée à
 * l'appel, ce qui permet de servir plusieurs environnements et de recharger
 * les clés depuis le panel sans redémarrage.
 */

/** Déclaration d'une clé attendue, utilisée pour générer le formulaire du panel. */
export interface CredentialField {
	key: string;
	label: string;
	/** `true` : la valeur est chiffrée et jamais réaffichée. */
	secret: boolean;
	/** `true` : la clé n'est pas exigée pour activer le prestataire. */
	optional?: boolean;
	placeholder?: string;
	/**
	 * Variable d'environnement de repli, lue quand la clé n'est pas saisie
	 * dans le panel. Permet de fournir les secrets par l'hébergeur plutôt
	 * qu'en base ; une valeur saisie dans le panel reste prioritaire.
	 */
	env?: string;
}

export interface ProviderRuntimeConfig {
	environment: IntegrationEnvironment;
	credentials: Record<string, string>;
	config: Record<string, unknown>;
}

export interface PaymentOrderSnapshot {
	id: string;
	displayId: number;
	amount: number;
	currency: CurrencyCode;
	email: string;
	phone: string | null;
	description: string;
}

export interface PaymentInitiateContext extends ProviderRuntimeConfig {
	order: PaymentOrderSnapshot;
	/** URL de retour storefront après un paiement réussi. */
	successUrl: string;
	/** URL de retour après abandon ou échec. */
	cancelUrl: string;
	/** URL publique que le prestataire doit appeler pour notifier le résultat. */
	webhookUrl: string;
	/** Fin de la réservation de stock : au-delà, le paiement ne doit plus aboutir. */
	expiresAt: Date;
	/**
	 * Tentative précédente, lors d'une reprise de paiement. L'adaptateur peut
	 * la réutiliser si elle est encore ouverte, plutôt que d'en créer une
	 * seconde que la cliente pourrait régler en double.
	 */
	previousTransactionId?: string | null;
	/** Date de la tentative précédente : une demande trop récente peut encore être validée. */
	previousAttemptAt?: Date | null;
	/**
	 * Données saisies au paiement (Mobile Money : pays, opérateur, numéro).
	 * Déjà contrôlées par `validatePayment` au passage en commande.
	 */
	paymentDetails?: Record<string, string>;
}

export interface PaymentInitiateResult {
	/**
	 * `pending` : le client doit être redirigé et le résultat arrivera par
	 * webhook. `succeeded` : encaissement immédiat, sans aller-retour externe
	 * (paiement à la livraison). `failed` : refus immédiat.
	 */
	status: "pending" | "succeeded" | "failed";
	providerTransactionId: string | null;
	/** Page de paiement du prestataire ; `null` si aucune redirection n'est requise. */
	redirectUrl: string | null;
	raw?: Record<string, unknown>;
	errorMessage?: string;
	/**
	 * Requête envoyée, **sans secret**, conservée au journal des transactions.
	 * Une reprise de paiement ou un remboursement en relit `paymentDetails`.
	 */
	request?: Record<string, unknown>;
	/** Mobile Money : écran à montrer au client (redirection, QR code, attente). */
	action?: PaymentAction;
}

export interface WebhookRequest {
	/** Corps brut, indispensable : re-sérialiser le JSON invaliderait la signature. */
	rawBody: string;
	headers: Headers;
}

export interface WebhookVerdict {
	/** `false` : signature invalide - l'événement est journalisé mais jamais appliqué. */
	valid: boolean;
	/** Identifiant de l'événement chez le prestataire, clé d'idempotence. */
	externalId: string;
	eventType: string;
	providerTransactionId: string | null;
	/** Référence de commande transmise à l'aller (`client_reference`). */
	orderReference: string | null;
	status: "success" | "failed" | "cancelled" | "pending";
	/** Montant notifié, comparé au total de la commande avant validation. */
	amount: number | null;
	currency: string | null;
	raw: Record<string, unknown>;
}

export interface RefundContext extends ProviderRuntimeConfig {
	order: PaymentOrderSnapshot;
	providerTransactionId: string | null;
	amount: number;
	reason: string;
	/** Requête du paiement d'origine (`transactions.raw_request`), sans secret. */
	paymentRequest?: Record<string, unknown> | null;
	/** URL de notification à transmettre si le prestataire en attend une. */
	webhookUrl?: string;
}

export interface RefundResult {
	status: "succeeded" | "pending" | "failed";
	providerRefundId: string | null;
	raw?: Record<string, unknown>;
	errorMessage?: string;
	/**
	 * Issue inconnue (pas de réponse du prestataire) : l'argent est peut-être
	 * parti. Le remboursement est tracé « en attente » avec ce message, et ne
	 * doit jamais être relancé automatiquement.
	 */
	manualCheck?: string;
}

/** Statut d'une transaction relu chez le prestataire. */
export interface PaymentStatusReading {
	status: "success" | "failed" | "pending";
	/** Mot d'état inconnu du prestataire : traité « en attente », à surveiller. */
	unknownState: boolean;
	/** État brut renvoyé par le prestataire, pour le journal. */
	rawState: string | null;
	/** Montant encaissé, en unité principale ; `null` s'il n'est pas renvoyé. */
	amount: number | null;
	raw: Record<string, unknown>;
}

/** Le statut n'a pas pu être relu : ni succès ni échec, l'issue reste à établir. */
export class PaymentStatusUnavailableError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "PaymentStatusUnavailableError";
	}
}

export interface ProviderTestResult {
	ok: boolean;
	message: string;
	details?: Record<string, unknown>;
}

export interface PaymentAdapter {
	readonly key: string;
	readonly name: string;
	readonly description: string;
	readonly logoUrl: string | null;
	/** `true` : le résultat arrive par notification asynchrone. */
	readonly supportsWebhooks: boolean;
	readonly supportsRefunds: boolean;
	/** `false` : le prestataire ne rembourse que la totalité (Wave). Défaut : partiel possible. */
	readonly supportsPartialRefunds?: boolean;
	readonly requiredCredentials: CredentialField[];
	/**
	 * Durée de vie minimale de la page de paiement hébergée, en minutes. La
	 * réservation de stock est allongée d'autant : un paiement accepté après
	 * la libération du stock serait une vente sans marchandise.
	 */
	readonly sessionMinutes?: number;

	initiate(context: PaymentInitiateContext): Promise<PaymentInitiateResult>;

	/** Obligatoire dès que `supportsWebhooks` est vrai. */
	verifyWebhook?(
		request: WebhookRequest,
		config: ProviderRuntimeConfig,
	): Promise<WebhookVerdict>;

	/** Obligatoire dès que `supportsRefunds` est vrai. */
	refund?(context: RefundContext): Promise<RefundResult>;

	/** Vérification de configuration déclenchée depuis le panel avant activation. */
	test?(config: ProviderRuntimeConfig): Promise<ProviderTestResult>;

	/**
	 * Contrôle des données de paiement **avant** la création de la commande
	 * (montant minimum, opérateur, numéro). Renvoie le message d'erreur à
	 * montrer au client, ou `null`.
	 */
	validatePayment?(input: {
		amount: number;
		currency: CurrencyCode;
		details: Record<string, string> | undefined;
		config: ProviderRuntimeConfig;
	}): string | null;

	/**
	 * Relit le statut d'une transaction chez le prestataire. Lève
	 * `PaymentStatusUnavailableError` si la réponse manque ou est illisible.
	 * Sert au webhook « signal », à la page de retour et au rapprochement.
	 */
	fetchStatus?(
		providerTransactionId: string,
		config: ProviderRuntimeConfig,
	): Promise<PaymentStatusReading>;

	/** Mobile Money : pays et opérateurs proposés au storefront. */
	mobileMoneyCatalog?(config: ProviderRuntimeConfig): MobileMoneyCountry[];
}
