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
	/** Wave : le client valide sur une page Wave (`sms_link`). */
	wave: boolean;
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
	options: { wave?: boolean; needsBusinessNameId?: boolean } = {},
): PixelinnovOperator => ({
	id,
	name,
	country,
	collectServiceId,
	sendServiceId,
	wave: options.wave ?? false,
	needsBusinessNameId: options.needsBusinessNameId ?? false,
});

/**
 * Dans les tables Pixelinnov, `cashOutId` est la COLLECTE (le client paie)
 * et `cashInId` l'ENVOI : collecte = cashOut, envoi = cashIn.
 *
 * Free Sénégal figure dans l'offre mais n'a pas encore d'identifiant
 * communiqué : à ajouter ici dès réception, jamais avec un nombre supposé.
 */
export const PIXELINNOV_OPERATORS: readonly PixelinnovOperator[] = [
	// Côte d'Ivoire
	operator("orange_ci", "Orange Money", "ci", 431, 430),
	operator("mtn_ci", "MTN MoMo", "ci", 525, 524),
	operator("moov_ci", "Moov Money", "ci", 333, 332),
	operator("wave_ci", "Wave", "ci", 231, 230, { wave: true }),
	// Sénégal
	operator("orange_sn", "Orange Money", "sn", 213, 214),
	operator("wave_sn", "Wave", "sn", 211, 210, { wave: true, needsBusinessNameId: true }),
	// Mali
	operator("moov_ml", "Moov Money", "ml", 355, 354),
	operator("orange_ml", "Orange Money", "ml", 387, 386),
	// Burkina Faso
	operator("moov_bf", "Moov Money", "bf", 239, 238),
	// Bénin
	operator("mtn_bj", "MTN MoMo", "bj", 523, 522),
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
	).map((country) => ({
		code: country.code,
		name: country.name,
		dialCode: country.dialCode,
		phoneLength: country.phoneLength,
		operators: PIXELINNOV_OPERATORS.filter((entry) => entry.country === country.code).map(
			(entry) => ({ id: entry.id, name: entry.name, redirects: entry.wave }),
		),
	}));
};

/** `business_name_id` à joindre à la collecte (Wave Sénégal, 211). */
export const requiresBusinessNameId = (collectServiceId: number): boolean =>
	byCollect.get(collectServiceId)?.needsBusinessNameId ?? false;
