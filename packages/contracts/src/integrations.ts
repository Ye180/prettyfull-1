import { z } from "zod";
import {
	INTEGRATION_ENVIRONMENTS,
	SHIPPING_RATE_KINDS,
	TRANSACTION_KINDS,
	TRANSACTION_STATUSES,
} from "./enums.js";
import {
	currencySchema,
	moneySchema,
	paginationQuerySchema,
	uuidSchema,
	partialForUpdate,
} from "./common.js";

/**
 * Configuration d'un agrégateur, paiement ou livraison (§2.5).
 *
 * `credentials` n'est jamais renvoyé en clair par l'API : la lecture expose
 * `configuredKeys` (les noms des clés renseignées) pour que le panel puisse
 * afficher l'état de configuration sans divulguer les secrets.
 */
const providerConfigBaseSchema = z.object({
	isEnabled: z.boolean().default(false),
	environment: z.enum(INTEGRATION_ENVIRONMENTS).default("test"),
	/** Clés API du prestataire, chiffrées au repos. */
	credentials: z.record(z.string(), z.string()).default({}),
	/** Réglages non secrets (libellés, options, délais). */
	config: z.record(z.string(), z.unknown()).default({}),
	position: z.number().int().min(0).default(0),
});

export const updateProviderConfigSchema = partialForUpdate(providerConfigBaseSchema);

export type UpdateProviderConfigInput = z.infer<typeof updateProviderConfigSchema>;

export const providerConfigSchema = providerConfigBaseSchema
	.omit({ credentials: true })
	.extend({
		id: uuidSchema,
		key: z.string(),
		name: z.string(),
		description: z.string().nullable(),
		logoUrl: z.string().nullable(),
		/** Clés attendues par l'adaptateur, pour générer le formulaire du panel. */
		requiredCredentials: z.array(
			z.object({
				key: z.string(),
				label: z.string(),
				secret: z.boolean(),
			}),
		),
		configuredKeys: z.array(z.string()),
		/** `false` tant qu'une clé obligatoire manque : l'activation est bloquée. */
		isConfigured: z.boolean(),
		supportsWebhooks: z.boolean(),
		webhookUrl: z.string().nullable(),
		updatedAt: z.string(),
	});

export type ProviderConfig = z.infer<typeof providerConfigSchema>;

// --- Livraison -------------------------------------------------------------

export const shippingZoneInputSchema = z.object({
	name: z.string().trim().min(1).max(120),
	/** ISO 3166-1 alpha-2 en minuscules. */
	countryCodes: z.array(z.string().trim().toLowerCase().length(2)).min(1),
	isActive: z.boolean().default(true),
});

export const shippingZoneSchema = shippingZoneInputSchema.extend({
	id: uuidSchema,
	createdAt: z.string(),
});

export type ShippingZone = z.infer<typeof shippingZoneSchema>;

/**
 * Tarif de port. `flat` : montant fixe. `weight` : montant appliqué dans une
 * tranche de poids. `api` : le montant est demandé au transporteur (§2.5).
 */
/**
 * Champs d'un tarif, sans contrôle croisé.
 *
 * Séparé du schéma raffiné parce que Zod interdit `.partial()` sur un objet
 * porteur de refinements : les mises à jour partielles dérivent donc de cette
 * base, et le contrôle de cohérence des poids est refait côté service après
 * fusion avec l'existant.
 */
export const shippingRateBaseSchema = z
	.object({
		zoneId: uuidSchema,
		providerKey: z.string().min(1).max(64),
		name: z.string().trim().min(1).max(120),
		kind: z.enum(SHIPPING_RATE_KINDS).default("flat"),
		amount: moneySchema.default(0),
		currency: currencySchema,
		minWeightGrams: z.number().int().min(0).nullish(),
		maxWeightGrams: z.number().int().min(0).nullish(),
		/** Au-delà de ce total, le port est offert. */
		freeAboveTotal: moneySchema.nullish(),
		estimatedDaysMin: z.number().int().min(0).nullish(),
		estimatedDaysMax: z.number().int().min(0).nullish(),
		isActive: z.boolean().default(true),
		position: z.number().int().min(0).default(0),
	});

const enforceWeightRange = (
	value: { minWeightGrams?: number | null; maxWeightGrams?: number | null },
	ctx: z.RefinementCtx,
): void => {
	if (
		value.minWeightGrams != null &&
		value.maxWeightGrams != null &&
		value.maxWeightGrams <= value.minWeightGrams
	) {
		ctx.addIssue({
			code: "custom",
			path: ["maxWeightGrams"],
			message: "Le poids maximum doit être supérieur au poids minimum.",
		});
	}
};

export const shippingRateInputSchema =
	shippingRateBaseSchema.superRefine(enforceWeightRange);

export const updateShippingRateSchema =
	partialForUpdate(shippingRateBaseSchema).superRefine(enforceWeightRange);

export type ShippingRateInput = z.infer<typeof shippingRateInputSchema>;
export type UpdateShippingRateInput = z.infer<typeof updateShippingRateSchema>;

export const shippingRateSchema = z.object({
	id: uuidSchema,
	zoneId: uuidSchema,
	zoneName: z.string().optional(),
	providerKey: z.string(),
	name: z.string(),
	kind: z.enum(SHIPPING_RATE_KINDS),
	amount: moneySchema,
	currency: currencySchema,
	minWeightGrams: z.number().int().nullable(),
	maxWeightGrams: z.number().int().nullable(),
	freeAboveTotal: moneySchema.nullable(),
	estimatedDaysMin: z.number().int().nullable(),
	estimatedDaysMax: z.number().int().nullable(),
	isActive: z.boolean(),
	position: z.number().int(),
});

export type ShippingRate = z.infer<typeof shippingRateSchema>;

/** Option de livraison résolue pour un panier donné, prête à afficher. */
export const shippingOptionSchema = z.object({
	rateId: uuidSchema,
	providerKey: z.string(),
	name: z.string(),
	amount: moneySchema,
	currency: currencySchema,
	estimatedDaysMin: z.number().int().nullable(),
	estimatedDaysMax: z.number().int().nullable(),
});

export type ShippingOption = z.infer<typeof shippingOptionSchema>;

/**
 * Opérateur Mobile Money proposé au storefront. Seul l'identifiant public est
 * exposé : les `service_id` de collecte et d'envoi restent côté serveur.
 */
export const mobileMoneyOperatorSchema = z.object({
	id: z.string(),
	name: z.string(),
	/** `true` : le paiement se valide sur une page de l'opérateur (Wave). */
	redirects: z.boolean(),
});

export type MobileMoneyOperator = z.infer<typeof mobileMoneyOperatorSchema>;

/** Pays couvert par un agrégateur Mobile Money, avec ses opérateurs. */
export const mobileMoneyCountrySchema = z.object({
	/** ISO 3166-1 alpha-2 en minuscules. */
	code: z.string(),
	name: z.string(),
	/** Indicatif sans « + » (225, 221…). */
	dialCode: z.string(),
	/** Nombre de chiffres du numéro national. */
	phoneLength: z.number().int(),
	operators: z.array(mobileMoneyOperatorSchema),
});

export type MobileMoneyCountry = z.infer<typeof mobileMoneyCountrySchema>;

/** Moyen de paiement exposé au storefront (jamais de clés). */
export const paymentOptionSchema = z.object({
	key: z.string(),
	name: z.string(),
	description: z.string().nullable(),
	logoUrl: z.string().nullable(),
	/**
	 * Présent pour un agrégateur Mobile Money : le storefront demande alors
	 * pays, opérateur et numéro du payeur. Absent pour les autres moyens.
	 */
	mobileMoney: z.object({ countries: z.array(mobileMoneyCountrySchema) }).optional(),
});

export type PaymentOption = z.infer<typeof paymentOptionSchema>;

export const transactionListQuerySchema = paginationQuerySchema.extend({
	orderId: uuidSchema.optional(),
	providerKey: z.string().max(64).optional(),
	kind: z.enum(TRANSACTION_KINDS).optional(),
	status: z.enum(TRANSACTION_STATUSES).optional(),
	from: z.iso.datetime().optional(),
	to: z.iso.datetime().optional(),
});

/** Test de configuration déclenché depuis le panel avant activation. */
export const testProviderSchema = z.object({
	environment: z.enum(INTEGRATION_ENVIRONMENTS).optional(),
});

export const testProviderResultSchema = z.object({
	ok: z.boolean(),
	message: z.string(),
	details: z.record(z.string(), z.unknown()).optional(),
});
