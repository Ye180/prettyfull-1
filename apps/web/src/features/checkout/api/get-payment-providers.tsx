"use client";

import { fetchPaymentOptions } from "@/lib/store-api";
import type { MobileMoneyCountry } from "@prettyfull/contracts";
import { useQuery } from "@tanstack/react-query";

const PAYMENT_PROVIDERS_QUERY_KEY = "payment-providers";

export interface PaymentProviderOption {
	id: string;
	name: string;
	/** Présent pour un agrégateur Mobile Money : pays et opérateurs proposés. */
	mobileMoney?: { countries: MobileMoneyCountry[] };
}

/**
 * Moyens de paiement réellement disponibles.
 *
 * L'API n'expose que les agrégateurs activés **et** complètement configurés :
 * un prestataire dont les clés manquent n'apparaît pas, plutôt que d'échouer
 * au clic.
 */
export const useGetPaymentProviders = () =>
	useQuery({
		queryKey: [PAYMENT_PROVIDERS_QUERY_KEY],
		queryFn: async (): Promise<PaymentProviderOption[]> => {
			const options = await fetchPaymentOptions();
			return options.map((option) => ({
				id: option.key,
				name: option.name,
				...(option.mobileMoney ? { mobileMoney: option.mobileMoney } : {}),
			}));
		},
		staleTime: 5 * 60 * 1000,
	});
