/**
 * Lecture d'une notification Pixelinnov (`ipn_url`).
 *
 * Elle n'est qu'un SIGNAL : on n'en retient que l'identifiant de transaction,
 * le statut étant toujours relu chez Pixelinnov. L'identifiant peut arriver
 * dans le corps, dans `data`, ou dans la query ; en nombre ou en texte.
 */

const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;

const asId = (value: unknown): string | null => {
	if (typeof value === "number" && Number.isFinite(value)) return String(value);
	if (typeof value === "string") {
		const trimmed = value.trim();
		return ID_PATTERN.test(trimmed) ? trimmed : null;
	}
	return null;
};

const fromObject = (value: unknown): string | null => {
	if (!value || typeof value !== "object") return null;
	if (Array.isArray(value)) {
		for (const item of value) {
			const found = fromObject(item);
			if (found) return found;
		}
		return null;
	}
	const record = value as Record<string, unknown>;
	return asId(record.transaction_id) ?? asId(record.transactionId);
};

/** Corps JSON ou formulaire ; un corps illisible vaut objet vide. */
export const parseIpnBody = (raw: string, contentType: string | null): unknown => {
	const text = raw.trim();
	if (!text) return {};

	if (!contentType?.includes("application/x-www-form-urlencoded")) {
		try {
			return JSON.parse(text) as unknown;
		} catch {
			// Pas du JSON : on tente le format formulaire.
		}
	}

	const form = Object.fromEntries(new URLSearchParams(text));
	// `data` parfois transmis en JSON dans un champ de formulaire.
	if (typeof form.data === "string") {
		try {
			return { ...form, data: JSON.parse(form.data) as unknown };
		} catch {
			return form;
		}
	}
	return form;
};

export const extractIpnTransactionId = (
	body: unknown,
	query: Record<string, string | undefined>,
): string | null => {
	const record = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
	return (
		fromObject(record) ??
		fromObject(record.data) ??
		asId(query.transaction_id) ??
		asId(query.transactionId)
	);
};
