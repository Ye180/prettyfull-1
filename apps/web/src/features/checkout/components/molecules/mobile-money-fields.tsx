"use client";

import type { MobileMoneyCountry } from "@prettyfull/contracts";
import { Input } from "@prettyfull/ui";
import { cn } from "@prettyfull/utils";
import { useTranslations } from "next-intl";

export interface MobileMoneyValue {
	country: string;
	operator: string;
	phone: string;
}

interface MobileMoneyFieldsProps {
	countries: MobileMoneyCountry[];
	value: MobileMoneyValue;
	onChange: (value: MobileMoneyValue) => void;
	/** Message de validation à afficher sous le numéro. */
	phoneError?: string | null;
}

/** Chiffres nationaux saisis, indicatif et séparateurs retirés. */
export const nationalDigits = (country: MobileMoneyCountry, input: string): string => {
	let digits = input.replace(/\D/g, "");
	if (digits.startsWith("00")) digits = digits.slice(2);
	if (digits.length === country.dialCode.length + country.phoneLength && digits.startsWith(country.dialCode)) {
		digits = digits.slice(country.dialCode.length);
	}
	return digits;
};

/** Contrôle côté client ; le serveur refait la même vérification. */
export const isMobileMoneyComplete = (countries: MobileMoneyCountry[], value: MobileMoneyValue): boolean => {
	const country = countries.find((entry) => entry.code === value.country);
	if (!country) return false;
	if (!country.operators.some((entry) => entry.id === value.operator)) return false;
	return nationalDigits(country, value.phone).length === country.phoneLength;
};

/**
 * Pays, puis opérateur, puis numéro du payeur : trois choix, dans l'ordre où
 * le client se les pose. Seuls les opérateurs du pays choisi sont proposés.
 */
export function MobileMoneyFields({ countries, value, onChange, phoneError }: MobileMoneyFieldsProps) {
	const t = useTranslations("CheckoutPage.payment.mobileMoney");
	const country = countries.find((entry) => entry.code === value.country) ?? null;
	const operator = country?.operators.find((entry) => entry.id === value.operator) ?? null;

	const selectCountry = (code: string) => {
		if (code === value.country) return;
		// Changer de pays invalide l'opérateur : il n'existe pas ailleurs.
		onChange({ country: code, operator: "", phone: value.phone });
	};

	return (
		<div className="p-4 space-y-6 rounded-lg border border-gray-200 sm:p-6">
			{/* Pays */}
			<fieldset className="space-y-3">
				<legend className="mb-3 text-sm font-medium text-gray-900">{t("countryLabel")}</legend>
				<div className="flex flex-wrap gap-3">
					{countries.map((entry) => (
						<button
							key={entry.code}
							type="button"
							onClick={() => selectCountry(entry.code)}
							aria-pressed={value.country === entry.code}
							className={cn(
								"px-4 py-3 text-sm rounded-lg border transition-all",
								value.country === entry.code
									? "border-black bg-gray-50 font-medium"
									: "border-gray-200 hover:border-gray-400",
							)}
						>
							{entry.name} <span className="text-gray-500">+{entry.dialCode}</span>
						</button>
					))}
				</div>
			</fieldset>

			{/* Opérateur */}
			{country && (
				<fieldset className="space-y-3">
					<legend className="mb-3 text-sm font-medium text-gray-900">{t("operatorLabel")}</legend>
					<div className="grid grid-cols-1 gap-3 md:grid-cols-2">
						{country.operators.map((entry) => (
							<label
								key={entry.id}
								className={cn(
									"flex items-center gap-4 px-4 py-5 rounded-lg border cursor-pointer transition-all",
									value.operator === entry.id
										? "border-black bg-gray-50"
										: "border-gray-200 hover:border-gray-400",
								)}
							>
								<input
									type="radio"
									name="mobile-money-operator"
									value={entry.id}
									checked={value.operator === entry.id}
									onChange={() => onChange({ ...value, operator: entry.id })}
									className="w-4 h-4 text-black border-gray-300 focus:ring-black"
								/>
								<span className="font-medium">{entry.name}</span>
							</label>
						))}
					</div>
				</fieldset>
			)}

			{/* Numéro */}
			{country && operator && (
				<div className="space-y-2">
					<label htmlFor="mobile-money-phone" className="block text-sm font-medium text-gray-900">
						{t("phoneLabel", { operator: operator.name })}
					</label>
					<div className="flex items-stretch">
						<span className="flex items-center px-4 text-sm font-medium text-gray-600 bg-gray-50 rounded-l-lg border border-r-0 border-gray-300">
							+{country.dialCode}
						</span>
						<div className="flex-1">
							<Input
								id="mobile-money-phone"
								type="tel"
								inputMode="tel"
								autoComplete="tel-national"
								variant="outline"
								value={value.phone}
								onChange={(event) => onChange({ ...value, phone: event.target.value })}
								placeholder={t("phonePlaceholder", { digits: country.phoneLength })}
								className="py-6 rounded-r-lg"
								aria-invalid={Boolean(phoneError)}
							/>
						</div>
					</div>
					{phoneError ? (
						<p className="text-sm text-red-600">{phoneError}</p>
					) : (
						<p className="text-xs text-gray-500">
							{operator.redirects ? t("redirectHint", { operator: operator.name }) : t("pushHint")}
						</p>
					)}
				</div>
			)}
		</div>
	);
}

export default MobileMoneyFields;
