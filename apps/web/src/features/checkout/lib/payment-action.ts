import {
  decidePaymentAction,
  type PaymentAction,
  type PaymentActionDecision,
} from "@prettyfull/contracts";

/**
 * Ordinateur : pointeur précis et navigateur non mobile. Sert à préférer le
 * QR code (scanné depuis le téléphone) à une redirection.
 */
export const isDesktopDevice = (): boolean => {
  if (typeof window === "undefined") return false;
  const mobileAgent =
    /Android|iPhone|iPad|iPod|Mobile|Opera Mini|IEMobile/i.test(
      navigator.userAgent,
    );
  return !mobileAgent && window.matchMedia("(pointer: fine)").matches;
};

/** Écran à montrer après l'initiation d'un paiement Mobile Money. */
export const resolvePaymentAction = (
  action: PaymentAction,
): PaymentActionDecision => decidePaymentAction(action, isDesktopDevice());
