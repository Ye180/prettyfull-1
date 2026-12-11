import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { decidePaymentAction } from "@prettyfull/contracts";
import { buildCollectPayload, buildSendPayload, isUnknownOutcomeStatus } from "./client.js";
import { pixelinnovAdapter, buildPaymentAction } from "./index.js";
import { extractIpnTransactionId, parseIpnBody } from "./ipn.js";
import {
	PIXELINNOV_OPERATORS,
	ServiceIdError,
	assertCollectServiceId,
	assertSendServiceId,
	findCountry,
	findOperator,
	publicCatalog,
	toCollectServiceId,
	toNationalNumber,
	toSendServiceId,
} from "./operators.js";
import { MASK, redact, redactText } from "./redact.js";
import { extractStatus, normalizeState } from "./status.js";

/** `pnpm test` - Pixelinnov, sans réseau (fetch simulé). */

const API_KEY = "PIX_live_secret_1234567890";
const config = {
	environment: "live" as const,
	credentials: { api_key: API_KEY },
	config: {},
};

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

type Call = { url: string; body: Record<string, unknown> };

const mockFetch = (respond: (call: Call) => Response | Promise<Response>): Call[] => {
	const calls: Call[] = [];
	globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
		const call = { url: String(url), body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown> };
		calls.push(call);
		return respond(call);
	}) as typeof fetch;
	return calls;
};

const json = (status: number, body: unknown) =>
	new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// --- Normalisation des états -------------------------------------------------

test("états payés : correspondance exacte, casse et espaces ignorés", () => {
	for (const word of ["SUCCESSFUL", "success", " Completed ", "PAID", "succeeded"]) {
		assert.deepEqual(normalizeState(word), { state: "paid", known: true }, word);
	}
});

test("états échoués : préfixes FAIL, CANCEL, EXPIR, REJECT, REFUS, ERROR, DECLIN, TIMEOUT", () => {
	for (const word of [
		"FAILED",
		"failure",
		"CANCELLED",
		"canceled",
		"EXPIRED",
		"REJECTED",
		"REFUSED",
		"refusé",
		"ERROR_OPERATOR",
		"DECLINED",
		"TIMEOUT",
		"timed out",
	]) {
		assert.equal(normalizeState(word).state, "failed", word);
	}
});

test("états en attente : PENDING*, PROCESS*, dont PENDING1", () => {
	for (const word of ["PENDING", "PENDING1", "pending_validation", "PROCESSING", "processed?"]) {
		assert.deepEqual(normalizeState(word), { state: "pending", known: true }, word);
	}
});

test("mot inconnu : jamais un succès, en attente et signalé", () => {
	for (const word of ["SUCCESS_PENDING", "OK", "VALIDATED", "", "???", null, undefined, 1, {}]) {
		const verdict = normalizeState(word);
		assert.equal(verdict.state, "pending", String(word));
		assert.equal(verdict.known, false, String(word));
	}
});

test("statut : data objet ou liste, identifiant nombre ou texte, state/status/statut, amount/montant", () => {
	const fromObject = extractStatus(
		{ statut_code: 200, data: { transaction_id: 4521, state: "SUCCESSFUL", amount: "1500" } },
		"4521",
	);
	assert.equal(fromObject.found, true);
	assert.equal(fromObject.verdict.state, "paid");
	assert.equal(fromObject.amount, 1500);

	const fromList = extractStatus(
		{
			data: [
				{ transaction_id: "999", status: "SUCCESSFUL", montant: 50_000 },
				{ transaction_id: "4521", statut: "FAILED", montant: 1500 },
			],
		},
		"4521",
	);
	assert.equal(fromList.verdict.state, "failed");
	assert.equal(fromList.amount, 1500);
	assert.equal(fromList.rawState, "FAILED");

	// Dans une liste, seul l'élément de la bonne transaction compte.
	const absent = extractStatus({ data: [{ transaction_id: "999", state: "SUCCESSFUL" }] }, "4521");
	assert.equal(absent.found, false);
	assert.equal(absent.verdict.state, "pending");

	// Un objet portant un autre identifiant n'est pas le nôtre.
	assert.equal(extractStatus({ data: { transaction_id: 1, state: "SUCCESSFUL" } }, "2").found, false);
	assert.equal(extractStatus("n'importe quoi", "2").found, false);
});

// --- Conversion collecte / envoi ----------------------------------------------

// Identifiants « Intégration Unifiée » de docs.pixpay.sn (collecte, envoi).
const TABLE: [string, number, number][] = [
	["Orange CI", 1000, 1001],
	["MTN CI", 1002, 1003],
	["Moov CI", 1004, 1005],
	["Wave CI", 1006, 1007],
	["Wave SN", 1008, 1009],
	["Orange SN", 1010, 1011],
	["Moov ML", 1014, 1015],
	["Orange ML", 1016, 1017],
	["MTN BJ", 1038, 1039],
];

test("opérateurs proposés = corridors de l'offre PIXPAY aux identifiants confirmés par la doc", () => {
	const offered = publicCatalog("").map(
		(country) => `${country.code}:${country.operators.map((entry) => entry.name).sort().join("+")}`,
	);
	assert.deepEqual(offered, [
		"ci:MTN MoMo+Moov Money+Orange Money+Wave",
		"sn:Orange Money+Wave",
		"ml:Moov Money+Orange Money",
		// Burkina absent : Moov BF a les identifiants de Coris dans la doc.
		"bj:MTN MoMo",
	]);
	// Anciens identifiants à 3 chiffres (« Marchand not have provider ») : refusés.
	for (const legacy of [231, 230, 431, 211, 213, 239]) {
		assert.throws(() => toSendServiceId(legacy), ServiceIdError, String(legacy));
	}
	// Le Cameroun n'est pas dans l'offre : ses identifiants sont refusés.
	assert.throws(() => toSendServiceId(229), ServiceIdError);
});

test("table collecte → envoi conforme, dans les deux sens", () => {
	for (const [name, collectId, sendId] of TABLE) {
		assert.equal(toSendServiceId(collectId), sendId, name);
		assert.equal(toSendServiceId(sendId), sendId, `${name} (déjà envoi)`);
		assert.equal(toCollectServiceId(sendId), collectId, name);
		assert.equal(toCollectServiceId(collectId), collectId, `${name} (déjà collecte)`);
	}
	assert.equal(PIXELINNOV_OPERATORS.length, TABLE.length);
});

test("collecte avec un identifiant d'envoi, et inversement : bloqué", () => {
	for (const [name, collectId, sendId] of TABLE) {
		assert.doesNotThrow(() => assertCollectServiceId(collectId), name);
		assert.doesNotThrow(() => assertSendServiceId(sendId), name);
		assert.throws(() => assertCollectServiceId(sendId), ServiceIdError, name);
		assert.throws(() => assertSendServiceId(collectId), ServiceIdError, name);
	}
	assert.throws(() => toSendServiceId(999), ServiceIdError);
	assert.throws(() => assertSendServiceId(999), ServiceIdError);
});

test("corps d'encaissement : uniquement les champs autorisés, business_name_id pour Wave Sénégal (1008) seulement", () => {
	const base = {
		amount: 1000,
		destination: "0700000000",
		customData: "order:x",
		ipnUrl: "https://api/ipn",
		redirectUrl: "https://shop/ok",
		redirectErrorUrl: "https://shop/ko",
		currency: "XOF" as const,
		businessNameId: "BN1",
	};
	const allowed = [
		"amount",
		"api_key",
		"destination",
		"service_id",
		"custom_data",
		"ipn_url",
		"redirect_url",
		"redirect_error_url",
		"currency",
	];

	const ci = buildCollectPayload(API_KEY, { ...base, serviceId: 1000 });
	assert.deepEqual(Object.keys(ci).sort(), [...allowed].sort());

	const sn = buildCollectPayload(API_KEY, { ...base, serviceId: 1008 });
	assert.equal(buildCollectPayload(API_KEY, { ...base, serviceId: 1010 }).business_name_id, undefined);
	assert.equal(sn.business_name_id, "BN1");

	assert.throws(() => buildCollectPayload(API_KEY, { ...base, serviceId: 1001 }), ServiceIdError);

	const sendBody = buildSendPayload(API_KEY, {
		amount: 1000,
		destination: "0700000000",
		serviceId: 1001,
		customData: "refund:x",
		ipnUrl: "https://api/ipn",
	});
	assert.deepEqual(
		Object.keys(sendBody).sort(),
		["amount", "api_key", "custom_data", "destination", "ipn_url", "service_id"],
	);
	assert.throws(
		() => buildSendPayload(API_KEY, { amount: 1, destination: "1", serviceId: 1000, customData: "", ipnUrl: "" }),
		ServiceIdError,
	);
});

test("numéro national : indicatif et séparateurs retirés, longueur contrôlée", () => {
	const ci = findCountry("ci")!;
	assert.equal(toNationalNumber(ci, "+225 07 00 00 00 00"), "0700000000");
	assert.equal(toNationalNumber(ci, "00225-0700000000"), "0700000000");
	assert.equal(toNationalNumber(ci, "07 00 00 00 00"), "0700000000");
	assert.equal(toNationalNumber(ci, "070000000"), null);

	const sn = findCountry("sn")!;
	assert.equal(toNationalNumber(sn, "+221 77 123 45 67"), "771234567");
	assert.equal(toNationalNumber(sn, "77123456"), null);

	const ml = findCountry("ml")!;
	assert.equal(toNationalNumber(ml, "+223 76 12 34 56"), "76123456");
	assert.equal(toNationalNumber(ml, "7612345"), null);

	const bf = findCountry("bf")!;
	assert.equal(toNationalNumber(bf, "00226 70 12 34 56"), "70123456");

	const bj = findCountry("bj")!;
	assert.equal(toNationalNumber(bj, "+229 01 97 12 34 56"), "0197123456");
	assert.equal(toNationalNumber(bj, "97123456"), null);

	assert.equal(findCountry("cm"), null);
});

test("catalogue : restriction par pays, Wave SN masqué sans business_name_id", () => {
	assert.deepEqual(publicCatalog("ci, ml").map((country) => country.code), ["ci", "ml"]);
	assert.deepEqual(publicCatalog("cm").map((country) => country.code), []);
	// 4 pays : le Burkina n'a plus d'opérateur confirmé.
	assert.equal(publicCatalog("").length, 4);
	assert.deepEqual(publicCatalog("bf"), []);

	const withoutBn = pixelinnovAdapter.mobileMoneyCatalog!(config);
	const senegal = withoutBn.find((country) => country.code === "sn")!;
	assert.deepEqual(senegal.operators.map((entry) => entry.id), ["orange_sn"]);

	const withBn = pixelinnovAdapter.mobileMoneyCatalog!({
		...config,
		credentials: { ...config.credentials, business_name_id: "BN1" },
	});
	assert.ok(withBn.find((country) => country.code === "sn")!.operators.some((entry) => entry.id === "wave_sn"));
});

test("validation avant commande : minimum 200 FCFA, opérateur du bon pays, numéro valide", () => {
	const details = { country: "ci", operator: "mtn_ci", phone: "0500000000" };
	const validate = (amount: number, d: Record<string, string> | undefined = details) =>
		pixelinnovAdapter.validatePayment!({ amount, currency: "xof", details: d, config });

	assert.equal(validate(200), null);
	assert.match(validate(199) ?? "", /200 FCFA/);
	assert.match(validate(1000, { ...details, operator: "wave_sn" }) ?? "", /opérateur/);
	assert.match(validate(1000, { ...details, phone: "123" }) ?? "", /10 chiffres/);
	assert.match(
		pixelinnovAdapter.validatePayment!({ amount: 1000, currency: "xof", details: undefined, config }) ?? "",
		/pays/,
	);
	assert.match(
		pixelinnovAdapter.validatePayment!({ amount: 1000, currency: "eur", details, config }) ?? "",
		/FCFA/,
	);
});

// --- Écran à montrer -----------------------------------------------------------

test("écran : Wave → sms_link ; ordinateur + QR → QR ; page → redirection ; sinon attente", () => {
	const wave = findOperator("wave_ci")!;
	const orange = findOperator("orange_ci")!;
	const qr = "iVBORw0KGgo".padEnd(200, "A");

	const waveAction = buildPaymentAction(wave, {
		data: { sms_link: "https://pay.wave.com/x", sms_link2: qr },
	});
	assert.deepEqual(decidePaymentAction(waveAction, true), { type: "redirect", url: "https://pay.wave.com/x" });

	const orangeQr = buildPaymentAction(orange, { data: { sms_link2: qr, payment_url: "https://om/pay" } });
	assert.equal(orangeQr.qrCode, `data:image/png;base64,${qr}`);
	assert.deepEqual(decidePaymentAction(orangeQr, true), { type: "qr", qrCode: orangeQr.qrCode });
	assert.deepEqual(decidePaymentAction(orangeQr, false), { type: "redirect", url: "https://om/pay" });

	// Orange CI : flow « Redirection » (portail Orange) comme Wave.
	const orangePortal = buildPaymentAction(orange, { data: { sms_link: "https://om.ci/portal", sms_link2: qr } });
	assert.deepEqual(decidePaymentAction(orangePortal, true), { type: "redirect", url: "https://om.ci/portal" });

	const push = buildPaymentAction(findOperator("mtn_ci")!, { data: { transaction_id: 1 } });
	assert.deepEqual(decidePaymentAction(push, true), { type: "wait" });

	// Un lien non http(s) n'est jamais suivi.
	const hostile = buildPaymentAction(orange, { data: { redirect_url: "javascript:alert(1)", sms_link2: "javascript:x" } });
	assert.deepEqual(decidePaymentAction(hostile, true), { type: "wait" });
});

// --- Webhook -------------------------------------------------------------------

test("webhook : identifiant dans le corps, data, liste, formulaire ou query ; nombre ou texte", () => {
	assert.equal(extractIpnTransactionId({ transaction_id: 42 }, {}), "42");
	assert.equal(extractIpnTransactionId({ data: { transaction_id: "abc-1" } }, {}), "abc-1");
	assert.equal(extractIpnTransactionId({ data: [{ transaction_id: 7 }] }, {}), "7");
	assert.equal(extractIpnTransactionId({}, { transaction_id: "99" }), "99");
	assert.equal(
		extractIpnTransactionId(parseIpnBody("transaction_id=55&state=SUCCESSFUL", "application/x-www-form-urlencoded"), {}),
		"55",
	);
	assert.equal(
		extractIpnTransactionId(parseIpnBody('data={"transaction_id":12}', "application/x-www-form-urlencoded"), {}),
		"12",
	);
	assert.equal(extractIpnTransactionId(parseIpnBody("pas du json", "application/json"), {}), null);
	assert.equal(extractIpnTransactionId({ transaction_id: "1; DROP TABLE" }, {}), null);
});

// --- Masquage --------------------------------------------------------------------

test("journaux : clé API et numéros masqués, identifiants et liens conservés", () => {
	const echoed = {
		message: `Attributs non autorisés: {"api_key":"${API_KEY}","destination":"0700000000"}`,
		data: {
			api_key: API_KEY,
			destination: "0700000012",
			transaction_id: 123456789012,
			sms_link: "https://pay.wave.com/abc",
		},
	};
	const output = JSON.stringify(redact(echoed, [API_KEY]));

	assert.ok(!output.includes(API_KEY), output);
	assert.ok(!output.includes("0700000000"), output);
	assert.ok(output.includes("••••••••12"), output);
	assert.ok(output.includes("123456789012"), output);
	assert.ok(output.includes("https://pay.wave.com/abc"), output);
	assert.ok(output.includes(MASK));

	assert.ok(!redactText(`api_key=${API_KEY}&x=1`).includes(API_KEY));
	// Numéros à 8 chiffres (Mali, Burkina Faso) masqués aussi.
	assert.ok(!redactText("Échec pour le 76123456").includes("76123456"));
});

// --- Appels simulés ---------------------------------------------------------------

const initiateContext = (overrides: Record<string, unknown> = {}) => ({
	...config,
	order: {
		id: "11111111-1111-1111-1111-111111111111",
		displayId: 1,
		amount: 15_000,
		currency: "xof" as const,
		email: "a@b.c",
		phone: null,
		description: "PF-1",
	},
	successUrl: "https://shop/ok",
	cancelUrl: "https://shop/ko",
	webhookUrl: "https://api/api/webhooks/pixelinnov",
	expiresAt: new Date(Date.now() + 20 * 60_000),
	paymentDetails: { country: "ci", operator: "orange_ci", phone: "+225 07 00 00 00 00" },
	...overrides,
});

test("encaissement : corps exact, transaction_id retenu, état PENDING1, clé jamais conservée", async () => {
	const calls = mockFetch(() =>
		json(200, { statut_code: 200, message: "ok", data: { transaction_id: 777, api_key: API_KEY } }),
	);

	const result = await pixelinnovAdapter.initiate(initiateContext());

	assert.equal(calls.length, 1);
	assert.equal(calls[0]!.body.service_id, 1000);
	assert.equal(calls[0]!.body.destination, "0700000000");
	assert.equal(calls[0]!.body.amount, 15_000);
	assert.equal(calls[0]!.body.currency, "XOF");
	assert.equal(calls[0]!.body.custom_data, "order:11111111-1111-1111-1111-111111111111");
	assert.equal(result.status, "pending");
	assert.equal(result.providerTransactionId, "777");
	assert.equal(result.raw?._state, "PENDING1");
	assert.ok(!JSON.stringify(result).includes(API_KEY));
});

test("encaissement sans réponse (502) : échec propre, rien de conservé de la clé", async () => {
	mockFetch(() => new Response("Bad gateway", { status: 502 }));
	const result = await pixelinnovAdapter.initiate(initiateContext());
	assert.equal(result.status, "failed");
	assert.equal(result.providerTransactionId, null);
	assert.ok(!JSON.stringify(result).includes(API_KEY));
});

test("refus 422 : message de Pixelinnov repris, clé masquée", async () => {
	mockFetch(() => json(422, { message: `Solde insuffisant pour api_key ${API_KEY}` }));
	const result = await pixelinnovAdapter.initiate(initiateContext());
	assert.equal(result.status, "failed");
	assert.match(result.errorMessage ?? "", /Solde insuffisant/);
	assert.ok(!(result.errorMessage ?? "").includes(API_KEY));
});

test("reprise : demande précédente payée → aucune nouvelle demande", async () => {
	const calls = mockFetch((call) =>
		call.url.includes("status")
			? json(200, { data: { transaction_id: "500", state: "SUCCESSFUL", amount: 15_000 } })
			: json(200, { data: { transaction_id: 501 } }),
	);
	const result = await pixelinnovAdapter.initiate(
		initiateContext({ previousTransactionId: "500", previousAttemptAt: new Date() }),
	);
	assert.equal(result.providerTransactionId, "500");
	assert.equal(calls.filter((call) => !call.url.includes("status")).length, 0);
});

test("reprise : demande récente encore en attente → pas de seconde demande", async () => {
	const calls = mockFetch((call) =>
		call.url.includes("status")
			? json(200, { data: { transaction_id: "500", state: "PENDING1" } })
			: json(200, { data: { transaction_id: 501 } }),
	);
	const result = await pixelinnovAdapter.initiate(
		initiateContext({ previousTransactionId: "500", previousAttemptAt: new Date() }),
	);
	assert.equal(result.status, "failed");
	assert.equal(calls.filter((call) => !call.url.includes("status")).length, 0);
});

const refundContext = {
	...config,
	order: initiateContext().order,
	providerTransactionId: "777",
	amount: 5_000,
	reason: "Retour",
	webhookUrl: "https://api/api/webhooks/pixelinnov",
	paymentRequest: {
		paymentDetails: { country: "ci", operator: "orange_ci", phone: "0700000000" },
		service_id: 1000,
	},
};

test("remboursement : ENVOI avec l'identifiant d'envoi (1001), jamais celui de collecte (1000)", async () => {
	const calls = mockFetch(() => json(200, { data: { transaction_id: 888 } }));
	const result = await pixelinnovAdapter.refund!(refundContext);

	assert.equal(calls[0]!.body.service_id, 1001);
	assert.equal(calls[0]!.body.amount, 5_000);
	assert.equal(calls[0]!.body.destination, "0700000000");
	assert.equal(calls[0]!.body.redirect_url, undefined);
	assert.equal(result.status, "pending");
	assert.equal(result.providerRefundId, "888");
});

test("remboursement sans réponse : issue inconnue, à vérifier, un seul appel", async () => {
	for (const failure of [
		() => new Response("", { status: 504 }),
		() => new Response("", { status: 524 }),
		() => {
			throw Object.assign(new Error("timeout"), { name: "TimeoutError" });
		},
	]) {
		const calls = mockFetch(failure);
		const result = await pixelinnovAdapter.refund!(refundContext);
		assert.equal(calls.length, 1, "jamais de relance automatique");
		assert.equal(result.status, "pending");
		assert.match(result.manualCheck ?? "", /tableau de bord Pixelinnov/);
	}
});

test("codes d'issue inconnue : 502, 503, 504, 520-529 ; 422 et 500 sont des refus", () => {
	for (const status of [502, 503, 504, 520, 524, 529]) assert.equal(isUnknownOutcomeStatus(status), true);
	for (const status of [400, 401, 422, 500]) assert.equal(isUnknownOutcomeStatus(status), false);
});

test("statut relu : succès avec montant ; réponse illisible → indisponible", async () => {
	mockFetch(() => json(200, { data: [{ transaction_id: 777, state: "SUCCESSFUL", amount: 15_000 }] }));
	const reading = await pixelinnovAdapter.fetchStatus!("777", config);
	assert.equal(reading.status, "success");
	assert.equal(reading.amount, 15_000);

	mockFetch(() => new Response("", { status: 503 }));
	await assert.rejects(() => pixelinnovAdapter.fetchStatus!("777", config), {
		name: "PaymentStatusUnavailableError",
	});

	mockFetch(() => json(200, { data: [] }));
	await assert.rejects(() => pixelinnovAdapter.fetchStatus!("777", config), {
		name: "PaymentStatusUnavailableError",
	});
});

test("test de connexion : les refus de clé documentés par PixPay sont des échecs", async () => {
	// Messages verbatim de docs.pixpay.sn/fr/mobile-money/errors (+ variante « resource »).
	for (const message of [
		"access denied to this resource",
		"access denied to this ressource",
		"you are not authorized",
		"you dont have permission to access this ressources. please contact support.",
		"related admin_key not found in registry.",
		"related partners is blaklisted to system.",
	]) {
		mockFetch(() => json(500, { statut_code: 500, message, data: [] }));
		const result = await pixelinnovAdapter.test!(config);
		assert.equal(result.ok, false, message);
	}

	// Transaction « 0 » inconnue mais clé acceptée : connexion valide.
	mockFetch(() => json(500, { statut_code: 500, message: "transaction not found", data: [] }));
	assert.equal((await pixelinnovAdapter.test!(config)).ok, true);
});
