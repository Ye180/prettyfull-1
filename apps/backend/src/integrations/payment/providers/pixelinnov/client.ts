import {
  assertCollectServiceId,
  assertSendServiceId,
  requiresBusinessNameId,
} from "./operators.js";
import { redactRecord, redactText } from "./redact.js";

/**
 * Client HTTP Pixelinnov : encaisser, envoyer, relire un statut.
 *
 * Trois issues possibles pour chaque appel, jamais confondues :
 *   - `ok`       : réponse 2xx lisible ;
 *   - `rejected` : refus explicite (souvent 422 ; 400 « Attributs non autorisés ») ;
 *   - `unknown`  : pas de réponse exploitable (délai, 502/503/504/52x). Pour un
 *                  envoi d'argent, l'argent est peut-être parti : on ne relance
 *                  JAMAIS automatiquement.
 *
 * Aucun champ hors liste n'est transmis : Pixelinnov refuse toute requête
 * portant un attribut inconnu.
 */

export const DEFAULT_PAYMENT_URL =
  "https://proxy-coreapi.pixelinnov.net/api_v1/transaction/airtime";
export const DEFAULT_STATUS_URL =
  "https://proxy-coreapi.pixelinnov.net/api_v1/transaction/status";

const INITIATE_TIMEOUT_MS = 20_000;
const STATUS_TIMEOUT_MS = 10_000;

/** Montant minimum accepté à l'encaissement, en FCFA. */
export const MIN_COLLECT_AMOUNT = 200;

export interface PixelinnovEndpoints {
  apiKey: string;
  paymentUrl: string;
  statusUrl: string;
}

/**
 * Points d'accès : clés `payment_url` / `status_url` du panel, sinon variables
 * `API_PAYMENT` / `PAYMENT_STATUS_URL` (résolues par le registre), sinon
 * production Pixelinnov.
 */
export const resolveEndpoints = (
  credentials: Record<string, string>,
): PixelinnovEndpoints => ({
  apiKey: credentials.api_key ?? "",
  paymentUrl: credentials.payment_url?.trim() || DEFAULT_PAYMENT_URL,
  statusUrl: credentials.status_url?.trim() || DEFAULT_STATUS_URL,
});

export type Json = Record<string, unknown>;

export type CallOutcome =
  | { kind: "ok"; status: number; body: Json }
  | { kind: "rejected"; status: number; body: Json; message: string }
  | { kind: "unknown"; status: number | null; reason: string };

/** Codes où la réponse ne dit rien de l'issue (passerelle, Cloudflare). */
export const isUnknownOutcomeStatus = (status: number): boolean =>
  status === 502 ||
  status === 503 ||
  status === 504 ||
  (status >= 520 && status <= 529);

const messageOf = (body: Json, status: number, apiKey: string): string => {
  const raw =
    typeof body.message === "string"
      ? body.message
      : typeof body.error === "string"
        ? body.error
        : `Pixelinnov a répondu HTTP ${status}.`;

  // « you are not authorize » : mauvaise URL API_PAYMENT ou IP non autorisée.
  const hint = /not\s+authori[sz]/i.test(raw)
    ? " (vérifier l'URL API_PAYMENT et l'IP autorisée chez Pixelinnov)"
    : "";

  return `${redactText(raw, [apiKey])}${hint}`.slice(0, 500);
};

const post = async (
  url: string,
  payload: Json,
  apiKey: string,
  timeoutMs: number,
): Promise<CallOutcome> => {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const reason =
      error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError")
        ? `délai de ${timeoutMs / 1_000} s dépassé`
        : error instanceof Error
          ? redactText(error.message, [apiKey])
          : "réseau injoignable";
    return { kind: "unknown", status: null, reason };
  }

  const text = await response.text().catch(() => "");
  let body: Json = {};
  try {
    const parsed: unknown = text ? JSON.parse(text) : {};
    body =
      parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Json)
        : { data: parsed };
  } catch {
    body = { message: text.slice(0, 300) };
  }

  if (response.ok) return { kind: "ok", status: response.status, body };

  if (isUnknownOutcomeStatus(response.status)) {
    return {
      kind: "unknown",
      status: response.status,
      reason: `HTTP ${response.status} (${messageOf(body, response.status, apiKey)})`,
    };
  }

  return {
    kind: "rejected",
    status: response.status,
    body: redactRecord(body, [apiKey]),
    message: messageOf(body, response.status, apiKey),
  };
};

export interface CollectInput {
  amount: number;
  destination: string;
  serviceId: number;
  customData: string;
  ipnUrl: string;
  redirectUrl: string;
  redirectErrorUrl: string;
  currency: "XOF";
  /** Wave Sénégal (1008) uniquement. */
  businessNameId?: string;
}

/** Corps exact d'un encaissement : uniquement les champs acceptés. */
export const buildCollectPayload = (
  apiKey: string,
  input: CollectInput,
): Json => {
  assertCollectServiceId(input.serviceId);
  return {
    amount: input.amount,
    api_key: apiKey,
    destination: input.destination,
    service_id: input.serviceId,
    custom_data: input.customData,
    ipn_url: input.ipnUrl,
    redirect_url: input.redirectUrl,
    redirect_error_url: input.redirectErrorUrl,
    currency: input.currency,
    ...(requiresBusinessNameId(input.serviceId) && input.businessNameId
      ? { business_name_id: input.businessNameId }
      : {}),
  };
};

export interface SendInput {
  amount: number;
  destination: string;
  serviceId: number;
  customData: string;
  ipnUrl: string;
}

/** Corps exact d'un envoi : uniquement les champs acceptés. */
export const buildSendPayload = (apiKey: string, input: SendInput): Json => {
  assertSendServiceId(input.serviceId);
  return {
    amount: input.amount,
    api_key: apiKey,
    destination: input.destination,
    service_id: input.serviceId,
    custom_data: input.customData,
    ipn_url: input.ipnUrl,
  };
};

export const collect = (
  endpoints: PixelinnovEndpoints,
  input: CollectInput,
): Promise<CallOutcome> => {
  if (input.amount < MIN_COLLECT_AMOUNT) {
    return Promise.resolve({
      kind: "rejected",
      status: 0,
      body: {},
      message: `Montant minimum : ${MIN_COLLECT_AMOUNT} FCFA.`,
    });
  }
  return post(
    endpoints.paymentUrl,
    buildCollectPayload(endpoints.apiKey, input),
    endpoints.apiKey,
    INITIATE_TIMEOUT_MS,
  );
};

/**
 * Envoi d'argent (remboursement, reversement). Une issue `unknown` doit être
 * marquée « à vérifier sur le tableau de bord Pixelinnov » et jamais relancée.
 */
export const send = (
  endpoints: PixelinnovEndpoints,
  input: SendInput,
): Promise<CallOutcome> =>
  post(
    endpoints.paymentUrl,
    buildSendPayload(endpoints.apiKey, input),
    endpoints.apiKey,
    INITIATE_TIMEOUT_MS,
  );

export const fetchTransactionStatus = (
  endpoints: PixelinnovEndpoints,
  transactionId: string,
): Promise<CallOutcome> =>
  post(
    endpoints.statusUrl,
    { api_key: endpoints.apiKey, transaction_ids: transactionId },
    endpoints.apiKey,
    STATUS_TIMEOUT_MS,
  );

/** `data.transaction_id`, en nombre ou en texte. */
export const transactionIdOf = (body: Json): string | null => {
  const data = body.data;
  const candidate =
    data && typeof data === "object" && !Array.isArray(data)
      ? (data as Json).transaction_id
      : body.transaction_id;
  if (typeof candidate === "number" && Number.isFinite(candidate))
    return String(candidate);
  if (typeof candidate === "string" && candidate.trim())
    return candidate.trim();
  return null;
};
