import { useId, useState } from "react";
import { cardNumberDigits, downPaymentNotice, formatCardNumber, formatPeso, mockPaymentErrors, mockPaymentResult, restaurantPaymentBreakdown, type MockPaymentResult, type MockPaymentValue, type PaymentBreakdown } from "../mockPayment";

/** H113: hotel and combined bookings list the room total, any Senior/PWD discount, the 50% down payment and the balance due at check-in. */
function PaymentBreakdownLines({ breakdown }: { breakdown: Exclude<PaymentBreakdown, { kind: "restaurant" }> }) {
    const { room } = breakdown;
    const lines: Array<[label: string, value: string, className?: string]> = [
        ["Room total", formatPeso(room.subtotal)],
        ...(breakdown.seniorPwd ? [["Senior/PWD discount", `−${formatPeso(room.discount)}`, "is-discount"] as [string, string, string]] : []),
        ["Total", formatPeso(room.total), "is-total"],
        ...(breakdown.kind === "combined" ? [["Table deposit", formatPeso(breakdown.tableDeposit)] as [string, string]] : []),
        ["Down payment due now (50%)", formatPeso(room.downPayment), "is-due"],
        ["Balance due at check-in", formatPeso(room.balance)],
    ];
    return <dl className="mock-payment-breakdown" aria-label="Payment breakdown">
        {lines.map(([label, value, className]) => <div key={label} className={className}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>;
}

export function MockPaymentStep({ breakdown: breakdownProp, amount, value, error, onChange, onPay, onBack, headingLevel = 2 }: {
    /** Hotel, combined or restaurant amounts; `amount` alone is a plain deposit (restaurant). */
    breakdown?: PaymentBreakdown; amount?: number;
    value: MockPaymentValue; error: string; onChange: (value: MockPaymentValue) => void; onPay: (result: MockPaymentResult) => Promise<void>;
    onBack?: () => void; headingLevel?: 2 | 3;
}) {
    const baseId = useId();
    const [touched, setTouched] = useState<Record<string, boolean>>({});
    const [processing, setProcessing] = useState(false);
    const breakdown = breakdownProp ?? restaurantPaymentBreakdown(amount);
    const validation = mockPaymentErrors(value);
    const update = (field: keyof MockPaymentValue, next: string) => onChange({ ...value, [field]: next });
    const pay = async () => {
        if (Object.values(validation).some(Boolean) || processing) return;
        setProcessing(true);
        await new Promise((resolve) => setTimeout(resolve, 1000));
        try { await onPay(mockPaymentResult(value.cardNumber)); }
        finally { setProcessing(false); }
    };
    // Restaurant deposits keep their whole-peso wording; room payments show centavos.
    const formatted = breakdown.kind === "restaurant" ? `₱${breakdown.dueNow.toLocaleString("en-PH")}` : formatPeso(breakdown.dueNow);
    const notice = downPaymentNotice(breakdown);
    const Heading = headingLevel === 3 ? "h3" : "h2";
    const field = (name: keyof MockPaymentValue, label: string, type = "text", autoComplete?: string, inputMode?: "numeric") => {
        // The card number is stored as digits and shown in groups of four.
        const isCard = name === "cardNumber";
        const invalid = Boolean(touched[name] && validation[name]);
        const inputId = `${baseId}-${name}`;
        const errorId = `${inputId}-error`;
        return <div className="booking-field">
            <label htmlFor={inputId}>{label}</label>
            <input id={inputId} type={type} inputMode={inputMode} value={isCard ? formatCardNumber(value[name]) : value[name]} autoComplete={autoComplete} onChange={(event) => update(name, isCard ? cardNumberDigits(event.target.value) : event.target.value)} onBlur={() => setTouched({ ...touched, [name]: true })} aria-invalid={invalid} aria-describedby={invalid ? errorId : undefined} />
            {invalid && <small id={errorId} className="booking-field-error" role="alert">{validation[name]}</small>}
        </div>;
    };
    return <section className="booking-form mock-payment-step" aria-label="Mock payment">
        <Heading className="mock-payment-title">Payment</Heading>
        {breakdown.kind === "restaurant"
            ? <p className="mock-payment-amount"><span>Amount due</span><strong>{formatted}</strong></p>
            : <PaymentBreakdownLines breakdown={breakdown} />}
        <p className="mock-payment-note">Mock payment: no real charge.</p>
        {error && <p className="booking-error" role="alert">{error}</p>}
        {field("cardholderName", "Cardholder name", "text", "cc-name")}
        {field("cardNumber", "Card number", "text", "cc-number", "numeric")}
        <div className="booking-form-row">{field("expiry", "Expiry (MM/YY)", "text", "cc-exp")}{field("cvc", "CVC", "password", "cc-csc")}</div>
        {notice.length > 0 && <div className="down-payment-notice" role="note">{notice.map((line) => <p key={line}>{line}</p>)}</div>}
        <div className="booking-actions">
            {onBack && <button type="button" className="booking-secondary-button" onClick={onBack}>Back</button>}
            <button type="button" className="booking-submit-button" disabled={Object.values(validation).some(Boolean) || processing} onClick={() => void pay()}>{processing ? "Processing…" : `Pay ${formatted}`}</button>
        </div>
    </section>;
}
