import type { MobileMoneyCountry } from "@prettyfull/contracts";

/**
 * Pays et opérateurs Mobile Money servis par Pixelinnov.
 *
 * DANGER : chaque opérateur a un identifiant de COLLECTE (le client paie) et
 * un identifiant d'ENVOI (on lui verse de l'argent). Envoyer avec un
 * identifiant de collecte demande au bénéficiaire de PAYER : un remboursement
 * deviendrait un second débit. Toute conversion passe donc par les fonctions
 * de ce fichier, jamais par un nombre écrit ailleurs.
 *
 * Ajouter un pays ou un opérateur : une ligne ici, rien d'autre.
 */

export type PixelinnovCountryCode = "ci" | "sn" | "ml" | "bf" | "bj";

export interface PixelinnovCountry {
	code: PixelinnovCountryCode;
	name: string;
	/** Indicatif international, sans « + ». */
	dialCode: string;
	/** Nombre de chiffres du numéro national. */
	phoneLength: number;
	/** Devise transmise à Pixelinnov (`currency`). Tous les pays de l'offre sont en zone UEMOA. */
	currency: "XOF";
}

export interface PixelinnovOperator {
	/** Identifiant public, choisi par le storefront. */
	id: string;
	name: string;
	country: PixelinnovCountryCode;
	/** `service_id` de collecte : le client paie. */
	collectServiceId: number;
	/** `service_id` d'envoi : remboursement, reversement. */
	sendServiceId: number;
	/** Flow « Redirection » : le client valide sur une page de l'opérateur (`sms_link`). */
	redirects: boolean;
	/** Wave Sénégal : `business_name_id` exigé à la collecte. */
	needsBusinessNameId: boolean;
}

/**
 * Pays et opérateurs : ceux de l'offre commerciale PIXPAY (Annexe 1,
 * tarification par corridor), et eux seuls.
 */
export const PIXELINNOV_COUNTRIES: readonly PixelinnovCountry[] = [
	{ code: "ci", name: "Côte d'Ivoire", dialCode: "225", phoneLength: 10, currency: "XOF" },
	{ code: "sn", name: "Sénégal", dialCode: "221", phoneLength: 9, currency: "XOF" },
	{ code: "ml", name: "Mali", dialCode: "223", phoneLength: 8, currency: "XOF" },
	{ code: "bf", name: "Burkina Faso", dialCode: "226", phoneLength: 8, currency: "XOF" },
	// Numérotation à 10 chiffres (préfixe 01) depuis novembre 2024.
	{ code: "bj", name: "Bénin", dialCode: "229", phoneLength: 10, currency: "XOF" },
];

const operator = (
	id: string,
	name: string,
	country: PixelinnovCountryCode,
	collectServiceId: number,
	sendServiceId: number,
	options: { redirects?: boolean; needsBusinessNameId?: boolean } = {},
): PixelinnovOperator => ({
	id,
	name,
	country,
	collectServiceId,
	sendServiceId,
	redirects: options.redirects ?? false,
	needsBusinessNameId: options.needsBusinessNameId ?? false,
});

/**
 * Identifiants « Intégration Unifiée » de docs.pixpay.sn/fr/mobile-money/<pays>
 * (relevés le 2026-12-11). « Collecte (cashout) » = le client paie,
 * « Reversement (cashin) » = envoi. Les anciens identifiants à 3 chiffres de
 * l'annexe commerciale (ex. Wave CI 231) sont refusés par PixPay :
 * « Marchand not have provider ».
 *
 * Volontairement absents, jamais avec un nombre supposé :
 *  - Moov Burkina : la doc lui donne 1030/1031, les identifiants de Coris ;
 *  - Orange Burkina : flow OTP (`om_otp`), non géré par le storefront ;
 *  - Wave Mali : la doc lui donne 1008/1009, ceux de Wave Sénégal ;
 *  - YAS Sénégal (1012/1013) : hors offre commerciale.
 */
export const PIXELINNOV_OPERATORS: readonly PixelinnovOperator[] = [
	// Côte d'Ivoire
	operator("orange_ci", "Orange Money", "ci", 1000, 1001, { redirects: true }),
	operator("mtn_ci", "MTN MoMo", "ci", 1002, 1003),
	operator("moov_ci", "Moov Money", "ci", 1004, 1005),
	operator("wave_ci", "Wave", "ci", 1006, 1007, { redirects: true }),
	// Sénégal
	operator("orange_sn", "Orange Money", "sn", 1010, 1011),
	operator("wave_sn", "Wave", "sn", 1008, 1009, { redirects: true, needsBusinessNameId: true }),
	// Mali
	operator("moov_ml", "Moov Money", "ml", 1014, 1015),
	operator("orange_ml", "Orange Money", "ml", 1016, 1017),
	// Bénin
	operator("mtn_bj", "MTN MoMo", "bj", 1038, 1039),
];

const byId = new Map(PIXELINNOV_OPERATORS.map((entry) => [entry.id, entry]));
const byCollect = new Map(PIXELINNOV_OPERATORS.map((entry) => [entry.collectServiceId, entry]));
const bySend = new Map(PIXELINNOV_OPERATORS.map((entry) => [entry.sendServiceId, entry]));

export const findOperator = (id: string): PixelinnovOperator | null => byId.get(id) ?? null;

export const findCountry = (code: string): PixelinnovCountry | null =>
	PIXELINNOV_COUNTRIES.find((country) => country.code === code) ?? null;

/** Erreur de programmation ou de configuration : jamais rattrapée en silence. */
export class ServiceIdError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ServiceIdError";
	}
}

/**
 * Identifiant d'ENVOI correspondant à un identifiant de collecte (ou déjà
 * d'envoi). C'est la seule porte d'entrée pour un remboursement.
 */
export const toSendServiceId = (serviceId: number): number => {
	const send = bySend.get(serviceId);
	if (send) return send.sendServiceId;

	const collect = byCollect.get(serviceId);
	if (collect) return collect.sendServiceId;

	throw new ServiceIdError(`service_id ${serviceId} inconnu : envoi refusé.`);
};

/** Identifiant de COLLECTE correspondant à un identifiant d'envoi (ou déjà de collecte). */
export const toCollectServiceId = (serviceId: number): number => {
	const collect = byCollect.get(serviceId);
	if (collect) return collect.collectServiceId;

	const send = bySend.get(serviceId);
	if (send) return send.collectServiceId;

	throw new ServiceIdError(`service_id ${serviceId} inconnu : collecte refusée.`);
};

/** Bloque une collecte lancée avec un identifiant d'envoi. */
export const assertCollectServiceId = (serviceId: number): void => {
	if (bySend.has(serviceId)) {
		throw new ServiceIdError(
			`service_id ${serviceId} est un identifiant d'ENVOI : collecte bloquée.`,
		);
	}
	if (!byCollect.has(serviceId)) {
		throw new ServiceIdError(`service_id ${serviceId} inconnu : collecte bloquée.`);
	}
};

/** Bloque un envoi lancé avec un identifiant de collecte. */
export const assertSendServiceId = (serviceId: number): void => {
	if (byCollect.has(serviceId)) {
		throw new ServiceIdError(
			`service_id ${serviceId} est un identifiant de COLLECTE : envoi bloqué (le bénéficiaire serait débité).`,
		);
	}
	if (!bySend.has(serviceId)) {
		throw new ServiceIdError(`service_id ${serviceId} inconnu : envoi bloqué.`);
	}
};

/**
 * Numéro national du payeur, tel qu'attendu dans `destination`.
 *
 * Accepte les saisies courantes (« +225 07 00 00 00 00 », « 00225… »,
 * « 0700000000 ») et renvoie les seuls chiffres nationaux, ou `null` si la
 * longueur ne correspond pas au pays.
 */
export const toNationalNumber = (country: PixelinnovCountry, input: string): string | null => {
	let digits = input.replace(/\D/g, "");
	if (digits.startsWith("00")) digits = digits.slice(2);
	if (
		digits.length === country.dialCode.length + country.phoneLength &&
		digits.startsWith(country.dialCode)
	) {
		digits = digits.slice(country.dialCode.length);
	}
	return digits.length === country.phoneLength ? digits : null;
};

/**
 * Pays proposés au storefront. `enabled` (réglage du panel, ex. « ci,sn »)
 * restreint la liste ; vide, tous les pays sont proposés.
 */
export const publicCatalog = (enabled?: string): MobileMoneyCountry[] => {
	const wanted = (enabled ?? "")
		.split(/[\s,;]+/)
		.map((code) => code.trim().toLowerCase())
		.filter(Boolean);

	return PIXELINNOV_COUNTRIES.filter(
		(country) => wanted.length === 0 || wanted.includes(country.code),
	)
		.map((country) => ({
			code: country.code,
			name: country.name,
			dialCode: country.dialCode,
			phoneLength: country.phoneLength,
			operators: PIXELINNOV_OPERATORS.filter((entry) => entry.country === country.code).map(
				(entry) => ({ id: entry.id, name: entry.name, redirects: entry.redirects }),
			),
		}))
		// Un pays sans opérateur utilisable (Burkina, voir plus haut) n'est pas proposé.
		.filter((country) => country.operators.length > 0);
};

/** `business_name_id` à joindre à la collecte (Wave Sénégal, 1008). */
export const requiresBusinessNameId = (collectServiceId: number): boolean =>
	byCollect.get(collectServiceId)?.needsBusinessNameId ?? false;
