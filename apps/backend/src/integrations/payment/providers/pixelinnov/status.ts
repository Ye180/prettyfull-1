/**
 * Lecture et normalisation des états de transaction Pixelinnov.
 *
 * Règle de sûreté : seul un mot de la liste des succès vaut « payé ». Tout
 * mot inconnu reste « en attente » et déclenche une alerte au journal -
 * jamais un succès, qui livrerait une commande non réglée.
 */

export type NormalizedState = "paid" | "failed" | "pending";

export interface StateVerdict {
	state: NormalizedState;
	/** `false` : mot absent des listes, traité en attente par prudence. */
	known: boolean;
}

/** Correspondance exacte uniquement : « SUCCESS_PENDING » n'est pas un succès. */
const PAID_WORDS = new Set(["SUCCESSFUL", "SUCCESSFULL", "SUCCESS", "SUCCEEDED", "COMPLETED", "PAID"]);

const FAILED_PREFIXES = [
	"FAIL",
	"CANCEL",
	"EXPIR",
	"REJECT",
	"REFUS",
	"ERROR",
	"ERREUR",
	"DECLIN",
	"TIMEOUT",
	"TIMED_OUT",
	"ABORT",
	"ANNUL",
	"ECHEC",
];

const PENDING_PREFIXES = ["PENDING", "PROCESS", "INITIA", "WAITING", "EN_ATTENTE", "EN_COURS", "CREATED"];

/** Majuscules, sans accents, séparateurs ramenés à `_`. */
const canonical = (word: string): string =>
	word
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.trim()
		.toUpperCase()
		.replace(/[\s-]+/g, "_");

export const normalizeState = (word: unknown): StateVerdict => {
	if (typeof word !== "string" && typeof word !== "number") {
		return { state: "pending", known: false };
	}

	const value = canonical(String(word));
	if (!value) return { state: "pending", known: false };

	if (PAID_WORDS.has(value)) return { state: "paid", known: true };
	if (FAILED_PREFIXES.some((prefix) => value.startsWith(prefix))) {
		return { state: "failed", known: true };
	}
	if (PENDING_PREFIXES.some((prefix) => value.startsWith(prefix))) {
		return { state: "pending", known: true };
	}
	return { state: "pending", known: false };
};

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const sameId = (candidate: unknown, transactionId: string): boolean =>
	(typeof candidate === "string" || typeof candidate === "number") &&
	String(candidate).trim() === transactionId.trim();

const toAmount = (value: unknown): number | null => {
	if (typeof value === "number") return Number.isFinite(value) ? value : null;
	if (typeof value === "string" && value.trim() !== "") {
		const parsed = Number(value.replace(/\s/g, "").replace(",", "."));
		return Number.isFinite(parsed) ? parsed : null;
	}
	return null;
};

export interface StatusExtraction {
	/** `false` : la réponse ne contient pas la transaction demandée. */
	found: boolean;
	rawState: string | null;
	verdict: StateVerdict;
	amount: number | null;
}

/**
 * Retrouve la transaction dans la réponse de statut.
 *
 * `data` est un objet ou une liste ; l'identifiant y est un nombre ou un
 * texte. Un objet unique sans `transaction_id` est accepté (une seule
 * transaction a été demandée) ; dans une liste, seul l'élément dont
 * l'identifiant correspond compte.
 */
export const extractStatus = (body: unknown, transactionId: string): StatusExtraction => {
	const notFound: StatusExtraction = {
		found: false,
		rawState: null,
		verdict: { state: "pending", known: false },
		amount: null,
	};

	if (!isObject(body)) return notFound;

	const data = body.data;
	const candidates = Array.isArray(data) ? data.filter(isObject) : isObject(data) ? [data] : [];

	const entry =
		candidates.find((item) => sameId(item.transaction_id, transactionId)) ??
		(!Array.isArray(data) && candidates[0] && candidates[0].transaction_id === undefined
			? candidates[0]
			: undefined);

	if (!entry) return notFound;

	const state = entry.state ?? entry.status ?? entry.statut;
	return {
		found: true,
		rawState: typeof state === "string" || typeof state === "number" ? String(state) : null,
		verdict: normalizeState(state),
		amount: toAmount(entry.amount ?? entry.montant),
	};
};
