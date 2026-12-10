/**
 * Masquage avant toute écriture (journaux, base).
 *
 * Pixelinnov renvoie la requête complète - clé API comprise - dans ses
 * messages d'erreur : rien de ce qu'il répond ne s'écrit tel quel. Les
 * numéros de téléphone sont masqués aussi, sauf les deux derniers chiffres.
 */

const SECRET_KEYS = new Set(["api_key", "apikey", "api-key", "key", "token", "secret", "authorization", "password"]);

const PHONE_KEYS = new Set(["destination", "phone", "msisdn", "numero", "telephone", "phone_number", "customer_phone"]);

/** Valeurs à conserver intactes : identifiants et liens utiles au parcours. */
const PRESERVED_KEYS = new Set([
	"transaction_id",
	"sms_link",
	"sms_link2",
	"redirect_url",
	"payment_url",
	"redirect_error_url",
	"ipn_url",
	"qrCode",
	"redirectUrl",
]);

export const MASK = "[masqué]";

export const maskPhone = (value: string): string => {
	const digits = value.replace(/\D/g, "");
	return digits.length <= 2 ? MASK : `${"•".repeat(Math.max(0, digits.length - 2))}${digits.slice(-2)}`;
};

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Texte libre : clé API (valeur connue ou motif `api_key…`) et suites de chiffres. */
export const redactText = (text: string, secrets: readonly string[] = []): string => {
	let output = text;
	for (const secret of secrets) {
		if (secret && secret.length >= 4) {
			output = output.replace(new RegExp(escapeRegExp(secret), "g"), MASK);
		}
	}
	return output
		.replace(/(["']?api[_-]?key["']?\s*[:=]\s*["']?)[^"'\s,&}]+/gi, `$1${MASK}`)
		.replace(/\+?\d[\d\s]{6,16}\d/g, (match) => maskPhone(match));
};

export const redact = (value: unknown, secrets: readonly string[] = [], key?: string): unknown => {
	const lowered = key?.toLowerCase();

	if (lowered && SECRET_KEYS.has(lowered)) return MASK;

	if (typeof value === "string") {
		if (key && PRESERVED_KEYS.has(key)) {
			// Même un lien conservé ne doit pas porter la clé.
			return secrets.some((secret) => secret && value.includes(secret))
				? redactText(value, secrets)
				: value;
		}
		if (lowered && PHONE_KEYS.has(lowered)) return maskPhone(value);
		return redactText(value, secrets);
	}

	if (typeof value === "number" && lowered && PHONE_KEYS.has(lowered)) {
		return maskPhone(String(value));
	}

	if (Array.isArray(value)) return value.map((item) => redact(item, secrets));

	if (value && typeof value === "object") {
		return Object.fromEntries(
			Object.entries(value as Record<string, unknown>).map(([name, item]) => [
				name,
				redact(item, secrets, name),
			]),
		);
	}

	return value;
};

export const redactRecord = (
	value: Record<string, unknown>,
	secrets: readonly string[] = [],
): Record<string, unknown> => redact(value, secrets) as Record<string, unknown>;
